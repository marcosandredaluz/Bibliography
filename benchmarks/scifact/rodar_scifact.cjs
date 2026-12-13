#!/usr/bin/env node
/**
 * benchmarks/scifact/rodar_scifact.cjs
 *
 * Executa o benchmark SciFact com o Cross-Encoder NLI local do aplicativo
 * (custom-forensic-nli-int8) e grava um relatorio JSON e Markdown.
 *
 * Uso:
 *   node benchmarks/scifact/rodar_scifact.cjs --dados <pasta> [opcoes]
 *   node benchmarks/scifact/rodar_scifact.cjs --ajuda
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..', '..');
const AJUDA = `Benchmark SciFact do NLI ONNX

Uso:
  node benchmarks/scifact/rodar_scifact.cjs --dados <pasta> [opcoes]

Opcoes:
  --dados <pasta>     pasta com claims_<split>.jsonl e corpus.jsonl (obrigatoria)
  --split <nome>      dev (padrao) ou train; o test do SciFact nao tem rotulos
  --modo <modo>       racional (padrao) ou resumo
  --formato <fmt>     app (padrao, igual ao aplicativo: premissa [SEP] hipotese)
                      ou par (par de textos do tokenizador)
  --semente <n>       semente do sorteio (padrao 13)
  --limite <n>        avalia so n pares, sorteados pela semente
  --modelo <pasta>    pasta que contem custom-forensic-nli-int8 (padrao calibration_gate)
  --saida <pasta>     onde gravar o relatorio (padrao benchmarks/resultados)
  --ajuda             mostra esta mensagem

Dados (nao versionados): https://scifact.s3-us-west-2.amazonaws.com/release/latest/data.tar.gz
  claims_*.jsonl sob CC BY 4.0; corpus.jsonl sob ODC-By 1.0.
`;

function lerArgs(argv) {
  const a = { split: 'dev', modo: 'racional', formato: 'app', semente: 13, limite: 0 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--ajuda' || k === '-h' || k === '--help') a.ajuda = true;
    else if (k === '--dados') ((a.dados = v), i++);
    else if (k === '--split') ((a.split = v), i++);
    else if (k === '--modo') ((a.modo = v), i++);
    else if (k === '--formato') ((a.formato = v), i++);
    else if (k === '--semente') ((a.semente = Number(v)), i++);
    else if (k === '--limite') ((a.limite = Number(v)), i++);
    else if (k === '--modelo') ((a.modelo = v), i++);
    else if (k === '--saida') ((a.saida = v), i++);
    else throw new Error(`Opcao desconhecida: ${k}`);
  }
  return a;
}

function softmax(v) {
  const m = Math.max(...v);
  const e = v.map((x) => Math.exp(x - m));
  const s = e.reduce((x, y) => x + y, 0);
  return e.map((x) => x / s);
}

async function criarClassificador(formato, raizModelo) {
  const onnx = require(path.join(RAIZ, 'electron', 'semantic_onnx.cjs'));
  const local = onnx.localizarModeloNliNosCaminhos([raizModelo]);
  if (!local) throw new Error(`Modelo NLI nao encontrado em ${raizModelo}`);
  const pipe = await onnx.obterClassificadorNli({
    raizesBusca: [raizModelo],
    ignorarSingleton: true,
  });
  if (!pipe) throw new Error('Falha ao carregar o pipeline NLI (@huggingface/transformers)');
  const arquivoModelo = path.join(
    local.rootDir,
    local.modelId,
    'onnx',
    local.dtype === 'q8' ? 'model_quantized.onnx' : 'model.onnx'
  );

  let classificar;
  if (formato === 'par') {
    const id2label = pipe.model?.config?.id2label || {
      0: 'entailment',
      1: 'neutral',
      2: 'contradiction',
    };
    classificar = async (premissa, hipotese) => {
      const entradas = await pipe.tokenizer(String(premissa).slice(0, 1200), {
        text_pair: String(hipotese).slice(0, 900),
        truncation: true,
        max_length: 512,
      });
      const { logits } = await pipe.model(entradas);
      const probs = softmax(Array.from(logits.data));
      const saida = { entailment: 0, neutral: 0, contradiction: 0 };
      probs.forEach((p, i) => {
        const r = String(id2label[i] || '').toLowerCase();
        if (r.includes('entail')) saida.entailment = p;
        else if (r.includes('neutr')) saida.neutral = p;
        else if (r.includes('contra')) saida.contradiction = p;
      });
      return saida;
    };
  } else {
    // Caminho do aplicativo: avaliarSustentacaoNliTop3 com um unico bloco
    classificar = async (premissa, hipotese) => {
      const r = await onnx.avaliarSustentacaoNliTop3(hipotese, [premissa], {
        classificadorCustom: pipe,
      });
      if (!r.disponivel || !r.avaliacoes.length) return null;
      return r.avaliacoes[0].probabilidades;
    };
  }
  return { classificar, modeloId: local.modelId, arquivoModelo };
}

async function principal() {
  const args = lerArgs(process.argv.slice(2));
  if (args.ajuda) {
    process.stdout.write(AJUDA);
    return 0;
  }
  if (!args.dados) {
    process.stderr.write('Informe --dados <pasta>. Use --ajuda para ver as opcoes.\n');
    return 2;
  }
  if (!['racional', 'resumo'].includes(args.modo))
    throw new Error('--modo deve ser racional ou resumo');
  if (!['app', 'par'].includes(args.formato)) throw new Error('--formato deve ser app ou par');

  const metricas = require('../lib/metricas.cjs');
  const scifact = require('./scifact.cjs');

  const arqClaims = path.join(args.dados, `claims_${args.split}.jsonl`);
  const arqCorpus = path.join(args.dados, 'corpus.jsonl');
  for (const f of [arqClaims, arqCorpus])
    if (!fs.existsSync(f)) throw new Error(`Arquivo ausente: ${f}`);

  const claims = scifact.lerJsonl(fs.readFileSync(arqClaims, 'utf8'));
  const corpus = scifact.indexarCorpus(scifact.lerJsonl(fs.readFileSync(arqCorpus, 'utf8')));
  let pares = scifact.montarPares(claims, corpus, { modo: args.modo, semente: args.semente });
  if (args.limite > 0 && args.limite < pares.length) {
    pares = metricas
      .embaralharDeterministico(pares, args.semente)
      .slice(0, args.limite)
      .sort((a, b) => a.claimId - b.claimId || a.docId - b.docId);
  }

  const raizModelo = path.resolve(args.modelo || path.join(RAIZ, 'calibration_gate'));
  const { classificar, modeloId, arquivoModelo } = await criarClassificador(
    args.formato,
    raizModelo
  );

  let versaoTransformers = null;
  try {
    versaoTransformers = require(
      path.join(RAIZ, 'node_modules', '@huggingface', 'transformers', 'package.json')
    ).version;
  } catch {
    /* ignorado propositalmente */
  }

  const inicio = Date.now();
  const resultado = await scifact.avaliarPares(pares, classificar, {
    aoProgredir: (i, n) => {
      if (i % 25 === 0 || i === n) process.stderr.write(`\r${i}/${n} pares`);
    },
  });
  process.stderr.write('\n');

  const meta = {
    modelo: modeloId,
    sha256Modelo: metricas.sha256Arquivo(arquivoModelo),
    split: args.split,
    modo: args.modo,
    formato: args.formato,
    semente: args.semente,
    limite: args.limite || null,
    arquivos: {
      [`claims_${args.split}.jsonl`]: metricas.sha256Arquivo(arqClaims),
      'corpus.jsonl': metricas.sha256Arquivo(arqCorpus),
    },
    ambiente: { node: process.version, transformers: versaoTransformers },
  };
  const { json, markdown } = scifact.gerarRelatorio(resultado, meta);
  const saida = path.resolve(args.saida || path.join(RAIZ, 'benchmarks', 'resultados'));
  fs.mkdirSync(saida, { recursive: true });
  const base = path.join(saida, `scifact_${args.split}_${args.modo}_${args.formato}`);
  fs.writeFileSync(`${base}.json`, json);
  fs.writeFileSync(`${base}.md`, markdown);
  const m = resultado.metricas;
  process.stdout.write(
    `Pares: ${resultado.previsoes.length}/${resultado.nPares} (falhas ${resultado.falhas}) | acuracia ${m.acuracia} | macro-F1 ${m.macroF1} | ${((Date.now() - inicio) / 1000).toFixed(1)} s\n` +
      `Relatorio: ${base}.md\n`
  );
  return 0;
}

if (require.main === module) {
  principal()
    .then((c) => process.exit(c))
    .catch((e) => {
      process.stderr.write(`Erro: ${e.message}\n`);
      process.exit(1);
    });
}

module.exports = { lerArgs, softmax };
