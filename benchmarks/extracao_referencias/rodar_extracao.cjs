#!/usr/bin/env node
/**
 * benchmarks/extracao_referencias/rodar_extracao.cjs
 *
 * Mede a extracao de referencias de PDF no corpus eLife da bancada:
 * pipeline atual do aplicativo e, se houver servico, GROBID.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..', '..');
const AJUDA = `Benchmark de extracao de referencias de PDF

Uso:
  node benchmarks/extracao_referencias/rodar_extracao.cjs [opcoes]

Opcoes:
  --corpus <pasta>    PDFs e gabaritos (padrao tests/bancada/corpus/reais/reais)
  --jats <pasta>      JATS originais (padrao tests/bancada/src/elife)
  --variante <nome>   limpo (padrao), perturbado ou erros
  --grobid <url>      URL de um servico GROBID (ex.: http://localhost:8070)
  --tei-dir <pasta>   TEI ja gerados pelo GROBID (<id>.tei.xml), em vez do servico
  --limite <n>        avalia so os n primeiros documentos, em ordem alfabetica
  --saida <pasta>     onde gravar o relatorio (padrao benchmarks/resultados)
  --ajuda             mostra esta mensagem
`;

function lerArgs(argv) {
  const a = { variante: 'limpo', limite: 0 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--ajuda' || k === '-h' || k === '--help') a.ajuda = true;
    else if (k === '--corpus') ((a.corpus = v), i++);
    else if (k === '--jats') ((a.jats = v), i++);
    else if (k === '--variante') ((a.variante = v), i++);
    else if (k === '--grobid') ((a.grobid = v), i++);
    else if (k === '--tei-dir') ((a.teiDir = v), i++);
    else if (k === '--limite') ((a.limite = Number(v)), i++);
    else if (k === '--saida') ((a.saida = v), i++);
    else throw new Error(`Opcao desconhecida: ${k}`);
  }
  return a;
}

async function principal() {
  const args = lerArgs(process.argv.slice(2));
  if (args.ajuda) {
    process.stdout.write(AJUDA);
    return 0;
  }
  const metricas = require('../lib/metricas.cjs');
  const { montarOuro } = require('./ouro_jats.cjs');
  const avaliacao = require('./avaliacao.cjs');
  const pipelineAtual = require('./pipeline_atual.cjs');
  const grobid = require('./grobid.cjs');
  const { lerReferenciasTei } = require('./tei.cjs');
  const { gerarRelatorioExtracao } = require('./relatorio.cjs');

  const dirCorpus = path.resolve(
    args.corpus || path.join(RAIZ, 'tests', 'bancada', 'corpus', 'reais', 'reais')
  );
  const dirJats = path.resolve(args.jats || path.join(RAIZ, 'tests', 'bancada', 'src', 'elife'));
  const sufixo = `_${args.variante}.gabarito.json`;
  let gabaritos = fs
    .readdirSync(dirCorpus)
    .filter((f) => f.endsWith(sufixo))
    .sort();
  if (args.limite > 0) gabaritos = gabaritos.slice(0, args.limite);
  if (!gabaritos.length) throw new Error(`Nenhum gabarito *${sufixo} em ${dirCorpus}`);

  // Estado do GROBID
  let usarGrobid = null;
  let motivoGrobid = 'nenhum serviço informado (--grobid) nem pasta de TEI (--tei-dir)';
  if (args.teiDir) {
    usarGrobid = 'tei';
  } else if (args.grobid) {
    if (await grobid.verificarGrobid(args.grobid)) usarGrobid = 'servico';
    else motivoGrobid = `serviço não respondeu em ${args.grobid}`;
  }

  const listaHash = [];
  const contagensAtual = [];
  const contagensGrobid = [];
  const porDocumento = [];
  let falhasAtual = 0;
  const extratoresTexto = {};
  let falhasGrobid = 0;
  let totalOuro = 0;

  for (const nomeGab of gabaritos) {
    const id = nomeGab.slice(0, -'.gabarito.json'.length);
    const arqGab = path.join(dirCorpus, nomeGab);
    const arqPdf = path.join(dirCorpus, `${id}.pdf`);
    const gabarito = JSON.parse(fs.readFileSync(arqGab, 'utf8'));
    const arqJats = path.join(dirJats, gabarito.fonte || `${id.split('_')[0]}.xml`);
    if (!fs.existsSync(arqPdf) || !fs.existsSync(arqJats)) continue;
    listaHash.push(
      `${path.basename(arqPdf)}:${metricas.sha256Arquivo(arqPdf)}`,
      `${nomeGab}:${metricas.sha256Arquivo(arqGab)}`
    );
    const ouro = montarOuro(fs.readFileSync(arqJats, 'utf8'), gabarito);
    totalOuro += ouro.length;
    const linha = { id, referenciasOuro: ouro.length };

    try {
      const { referencias, extratorTexto } = await pipelineAtual.extrairDoPdf(arqPdf);
      extratoresTexto[extratorTexto] = (extratoresTexto[extratorTexto] || 0) + 1;
      const c = avaliacao.avaliarDocumento(ouro, referencias, {
        camposSuportados: pipelineAtual.CAMPOS_SUPORTADOS,
      });
      contagensAtual.push(c);
      linha.atual = { extratorTexto, extraidas: referencias.length, ...c.segmentacao };
    } catch (e) {
      falhasAtual++;
      linha.atual = { erro: String(e.message || e) };
    }

    if (usarGrobid) {
      let r;
      if (usarGrobid === 'tei') {
        const arqTei = path.join(path.resolve(args.teiDir), `${id}.tei.xml`);
        r = fs.existsSync(arqTei)
          ? { disponivel: true, referencias: lerReferenciasTei(fs.readFileSync(arqTei, 'utf8')) }
          : { disponivel: false, erro: `TEI ausente: ${path.basename(arqTei)}` };
      } else {
        r = await grobid.extrairComGrobid(arqPdf, { url: args.grobid });
      }
      if (r.disponivel) {
        const c = avaliacao.avaliarDocumento(ouro, r.referencias);
        contagensGrobid.push(c);
        linha.grobid = { extraidas: r.referencias.length, ...c.segmentacao };
      } else {
        falhasGrobid++;
        linha.grobid = { erro: r.erro };
      }
    }
    porDocumento.push(linha);
    process.stderr.write(`\r${porDocumento.length}/${gabaritos.length} documentos`);
  }
  process.stderr.write('\n');

  const entrada = {
    corpus: {
      variante: args.variante,
      documentos: porDocumento.length,
      referenciasOuro: totalOuro,
      sha256Lista: metricas.sha256Texto(listaHash.join('\n')),
    },
    extratores: {
      atual: {
        disponivel: true,
        documentos: contagensAtual.length,
        falhas: falhasAtual,
        camposSuportados: pipelineAtual.CAMPOS_SUPORTADOS,
        extratoresTexto,
        contagens: avaliacao.somarContagens(contagensAtual),
      },
      grobid:
        usarGrobid && contagensGrobid.length
          ? {
              disponivel: true,
              documentos: contagensGrobid.length,
              falhas: falhasGrobid,
              contagens: avaliacao.somarContagens(contagensGrobid),
              versao:
                usarGrobid === 'tei'
                  ? `TEI em ${path.basename(path.resolve(args.teiDir))}`
                  : args.grobid,
            }
          : {
              disponivel: false,
              motivo: usarGrobid ? 'nenhum documento processado' : motivoGrobid,
            },
    },
    porDocumento,
  };
  const { json, markdown } = gerarRelatorioExtracao(entrada);
  const saida = path.resolve(args.saida || path.join(RAIZ, 'benchmarks', 'resultados'));
  fs.mkdirSync(saida, { recursive: true });
  const base = path.join(saida, `extracao_referencias_${args.variante}`);
  fs.writeFileSync(`${base}.json`, json);
  fs.writeFileSync(`${base}.md`, markdown);
  const s = avaliacao.metricasDeContagens(entrada.extratores.atual.contagens).segmentacao;
  process.stdout.write(
    `Documentos: ${porDocumento.length} | referencias no gabarito: ${totalOuro} | pipeline atual: segmentacao F1 ${s.f1} (TP ${s.tp}, FP ${s.fp}, FN ${s.fn})\n` +
      `GROBID: ${entrada.extratores.grobid.disponivel ? 'executado' : `nao executado (${entrada.extratores.grobid.motivo})`}\n` +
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

module.exports = { lerArgs };
