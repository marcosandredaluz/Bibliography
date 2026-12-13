/**
 * tests/test_rodada3_scifact.test.cjs
 *
 * Rodada 3, item 6 da matriz: benchmark SciFact (SUPPORTS, REFUTES e NEI)
 * para o Cross-Encoder NLI ONNX, com relatorio reproduzivel.
 *
 * Os testes nao dependem do modelo nem do conjunto SciFact: usam um
 * classificador simulado e um corpus minimo no formato oficial.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const metricas = require('../benchmarks/lib/metricas.cjs');
const scifact = require('../benchmarks/scifact/scifact.cjs');

const casos = [];
function caso(nome, fn) {
  casos.push({ nome, fn });
}

const quase = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;

// ---------------------------------------------------------------------------
// Metricas
// ---------------------------------------------------------------------------
caso('1. matriz de confusao, P/R/F1 por classe, macro-F1 e acuracia', () => {
  const classes = ['SUPPORTS', 'REFUTES', 'NEI'];
  const ouro = ['SUPPORTS', 'SUPPORTS', 'REFUTES', 'NEI', 'NEI'];
  const prev = ['SUPPORTS', 'REFUTES', 'REFUTES', 'NEI', 'SUPPORTS'];
  const m = metricas.metricasClassificacao(classes, ouro, prev);
  assert.strictEqual(m.n, 5);
  assert.ok(quase(m.acuracia, 0.6));
  assert.ok(quase(m.porClasse.SUPPORTS.precisao, 0.5));
  assert.ok(quase(m.porClasse.SUPPORTS.revocacao, 0.5));
  assert.ok(quase(m.porClasse.REFUTES.precisao, 0.5));
  assert.ok(quase(m.porClasse.REFUTES.revocacao, 1));
  assert.ok(quase(m.porClasse.REFUTES.f1, 0.6667));
  assert.ok(quase(m.porClasse.NEI.precisao, 1));
  assert.ok(quase(m.porClasse.NEI.revocacao, 0.5));
  assert.ok(quase(m.macroF1, 0.6111));
  assert.strictEqual(m.porClasse.NEI.suporte, 2);
  assert.strictEqual(m.matriz.SUPPORTS.REFUTES, 1);
  assert.strictEqual(m.matriz.NEI.SUPPORTS, 1);
});

caso('2. divisao por zero vira 0, nunca NaN', () => {
  const r = metricas.prf(0, 0, 0);
  assert.deepStrictEqual(r, { precisao: 0, revocacao: 0, f1: 0 });
  const m = metricas.metricasClassificacao(['A', 'B'], ['A', 'A'], ['A', 'A']);
  assert.strictEqual(m.porClasse.B.f1, 0);
  assert.ok(!JSON.stringify(m).includes('null'));
});

caso('3. intervalo de Wilson de 95%', () => {
  const [lo, hi] = metricas.intervaloWilson(6, 10);
  assert.ok(quase(lo, 0.3127), `lo=${lo}`);
  assert.ok(quase(hi, 0.8318), `hi=${hi}`);
  assert.deepStrictEqual(metricas.intervaloWilson(0, 0), [0, 0]);
});

caso('4. embaralhamento deterministico pela semente', () => {
  const base = Array.from({ length: 20 }, (_, i) => i);
  const a = metricas.embaralharDeterministico(base, 13);
  const b = metricas.embaralharDeterministico(base, 13);
  assert.deepStrictEqual(a, b);
  assert.deepStrictEqual(
    [...a].sort((x, y) => x - y),
    base,
    'nao pode perder nem duplicar itens'
  );
  assert.deepStrictEqual(
    base,
    Array.from({ length: 20 }, (_, i) => i),
    'nao pode alterar a entrada'
  );
});

// ---------------------------------------------------------------------------
// Leitura do SciFact e montagem dos pares
// ---------------------------------------------------------------------------
const corpusJsonl = [
  JSON.stringify({
    doc_id: 10,
    title: 'Doc dez',
    abstract: ['S0 do dez.', 'S1 do dez.', 'S2 do dez.', 'S3 do dez.'],
    structured: false,
  }),
  JSON.stringify({
    doc_id: 20,
    title: 'Doc vinte',
    abstract: ['S0 do vinte.', 'S1 do vinte.', 'S2 do vinte.'],
    structured: false,
  }),
  JSON.stringify({
    doc_id: 30,
    title: 'Doc trinta',
    abstract: ['S0 do trinta.', 'S1 do trinta.', 'S2 do trinta.', 'S3 do trinta.', 'S4 do trinta.'],
    structured: false,
  }),
  '',
].join('\n');

const claimsJsonl = [
  JSON.stringify({
    id: 2,
    claim: 'Afirmacao dois.',
    evidence: { 20: [{ sentences: [1], label: 'CONTRADICT' }] },
    cited_doc_ids: [20, 30],
  }),
  JSON.stringify({
    id: 1,
    claim: 'Afirmacao um.',
    evidence: {
      10: [
        { sentences: [2, 0], label: 'SUPPORT' },
        { sentences: [3], label: 'SUPPORT' },
      ],
    },
    cited_doc_ids: [10],
  }),
  JSON.stringify({
    id: 3,
    claim: 'Afirmacao tres sem evidencia.',
    evidence: {},
    cited_doc_ids: [30, 99],
  }),
].join('\r\n');

caso('5. leitura JSONL tolera linhas vazias e CRLF', () => {
  const claims = scifact.lerJsonl(claimsJsonl);
  const docs = scifact.lerJsonl(corpusJsonl);
  assert.strictEqual(claims.length, 3);
  assert.strictEqual(docs.length, 3);
});

caso(
  '6. modo racional: SUPPORT, CONTRADICT e NEI mapeados e premissa com as sentencas do racional',
  () => {
    const corpus = scifact.indexarCorpus(scifact.lerJsonl(corpusJsonl));
    const pares = scifact.montarPares(scifact.lerJsonl(claimsJsonl), corpus, {
      modo: 'racional',
      semente: 13,
    });
    // 1x10 (SUPPORTS), 2x20 (REFUTES), 2x30 (NEI), 3x30 (NEI); doc 99 nao existe no corpus
    assert.deepStrictEqual(
      pares.map((p) => [p.claimId, p.docId, p.rotulo]),
      [
        [1, 10, 'SUPPORTS'],
        [2, 20, 'REFUTES'],
        [2, 30, 'NEI'],
        [3, 30, 'NEI'],
      ]
    );
    assert.strictEqual(pares[0].premissa, 'S0 do dez. S2 do dez. S3 do dez.');
    assert.strictEqual(pares[0].hipotese, 'Afirmacao um.');
    assert.strictEqual(pares[1].premissa, 'S1 do vinte.');
    // NEI: duas sentencas sorteadas pela semente, em ordem do resumo
    const sentNei = pares[2].premissa.split(/(?<=\.)\s+/);
    assert.strictEqual(sentNei.length, 2);
    const again = scifact.montarPares(scifact.lerJsonl(claimsJsonl), corpus, {
      modo: 'racional',
      semente: 13,
    });
    assert.deepStrictEqual(again, pares, 'mesma semente, mesmos pares');
  }
);

caso('7. modo resumo usa titulo e resumo completos', () => {
  const corpus = scifact.indexarCorpus(scifact.lerJsonl(corpusJsonl));
  const pares = scifact.montarPares(scifact.lerJsonl(claimsJsonl), corpus, { modo: 'resumo' });
  assert.strictEqual(pares[0].premissa, 'Doc dez. S0 do dez. S1 do dez. S2 do dez. S3 do dez.');
  assert.strictEqual(pares.length, 4);
});

caso('8. mapeamento NLI para SciFact', () => {
  assert.strictEqual(scifact.mapearVereditoNli('entailment'), 'SUPPORTS');
  assert.strictEqual(scifact.mapearVereditoNli('contradiction'), 'REFUTES');
  assert.strictEqual(scifact.mapearVereditoNli('neutral'), 'NEI');
  assert.strictEqual(scifact.mapearVereditoNli('indisponivel'), 'NEI');
  assert.deepStrictEqual(scifact.ROTULOS, ['SUPPORTS', 'REFUTES', 'NEI']);
});

// ---------------------------------------------------------------------------
// Avaliacao com classificador simulado
// ---------------------------------------------------------------------------
function classificadorSimulado(premissa, hipotese) {
  if (/vinte/.test(premissa)) return { entailment: 0.1, neutral: 0.15, contradiction: 0.75 };
  if (/dez/.test(premissa)) return { entailment: 0.8, neutral: 0.15, contradiction: 0.05 };
  if (/tres/.test(hipotese)) return { entailment: 0.2, neutral: 0.2, contradiction: 0.6 };
  return { entailment: 0.1, neutral: 0.8, contradiction: 0.1 };
}

caso(
  '9. avaliarPares produz previsoes, metricas, alerta de contradicao e curva de limiares',
  async () => {
    const corpus = scifact.indexarCorpus(scifact.lerJsonl(corpusJsonl));
    const pares = scifact.montarPares(scifact.lerJsonl(claimsJsonl), corpus, {
      modo: 'racional',
      semente: 13,
    });
    const r = await scifact.avaliarPares(pares, async (p, h) => classificadorSimulado(p, h), {
      limiarContradicao: 0.72,
    });
    assert.deepStrictEqual(
      r.previsoes.map((p) => p.previsto),
      ['SUPPORTS', 'REFUTES', 'NEI', 'REFUTES']
    );
    assert.ok(quase(r.metricas.acuracia, 0.75));
    // alerta de contradicao com limiar 0,72: so o par 2x20 (0,75) dispara; o 3x30 (0,60) nao
    assert.strictEqual(r.alertaContradicao.limiar, 0.72);
    assert.ok(quase(r.alertaContradicao.precisao, 1));
    assert.ok(quase(r.alertaContradicao.revocacao, 1));
    const l05 = r.curvaContradicao.find((c) => c.limiar === 0.5);
    assert.ok(l05, 'curva deve incluir o limiar 0,5');
    assert.ok(quase(l05.precisao, 0.5));
    assert.ok(Array.isArray(r.ic95Acuracia) && r.ic95Acuracia.length === 2);
    assert.strictEqual(r.falhas, 0);
  }
);

caso('10. falha do classificador conta como falha e nao derruba a execucao', async () => {
  const pares = [{ claimId: 1, docId: 1, hipotese: 'h', premissa: 'p', rotulo: 'NEI' }];
  const r = await scifact.avaliarPares(pares, async () => {
    throw new Error('quebrou');
  });
  assert.strictEqual(r.falhas, 1);
  assert.strictEqual(r.previsoes.length, 0);
  assert.strictEqual(r.metricas.n, 0);
});

caso(
  '11. entrada no formato do aplicativo reproduz premissa [SEP] hipotese com os mesmos cortes',
  () => {
    const premissa = 'p'.repeat(1500);
    const hipotese = 'h'.repeat(1000);
    const e = scifact.montarEntradaApp(premissa, hipotese);
    assert.strictEqual(e, `${'p'.repeat(1200)} [SEP] ${'h'.repeat(900)}`);
  }
);

// ---------------------------------------------------------------------------
// Relatorio reproduzivel
// ---------------------------------------------------------------------------
caso('12. relatorio JSON deterministico e Markdown com classes, licencas e sem NaN', async () => {
  const corpus = scifact.indexarCorpus(scifact.lerJsonl(corpusJsonl));
  const pares = scifact.montarPares(scifact.lerJsonl(claimsJsonl), corpus, {
    modo: 'racional',
    semente: 13,
  });
  const r = await scifact.avaliarPares(pares, async (p, h) => classificadorSimulado(p, h));
  const meta = {
    modelo: 'custom-forensic-nli-int8',
    sha256Modelo: 'abc',
    split: 'dev',
    modo: 'racional',
    formato: 'app',
    semente: 13,
    arquivos: { claims: 'h1', corpus: 'h2' },
  };
  const a = scifact.gerarRelatorio(r, meta);
  const b = scifact.gerarRelatorio(r, meta);
  assert.strictEqual(a.json, b.json, 'mesma entrada, mesmo JSON');
  const j = JSON.parse(a.json);
  assert.strictEqual(j.meta.semente, 13);
  assert.strictEqual(j.meta.arquivos.claims, 'h1');
  assert.strictEqual(j.resultado.nPares, 4);
  for (const termo of [
    'SUPPORTS',
    'REFUTES',
    'NEI',
    'macro-F1',
    'CC BY 4.0',
    'ODC-By 1.0',
    'Wadden',
  ]) {
    assert.ok(a.markdown.includes(termo), `markdown sem "${termo}"`);
  }
  assert.ok(!/NaN|undefined/.test(a.markdown));
  assert.ok(!/NaN/.test(a.json));
});

caso('13. CLI rodar_scifact.cjs existe e responde a --ajuda', () => {
  const cli = path.join(__dirname, '..', 'benchmarks', 'scifact', 'rodar_scifact.cjs');
  assert.ok(fs.existsSync(cli), 'CLI ausente');
  const r = spawnSync(process.execPath, [cli, '--ajuda'], { encoding: 'utf8' });
  if (r.error && r.error.code === 'EPERM') {
    console.log(
      '   (aviso: spawn bloqueado neste ambiente; so a existencia do CLI foi verificada)'
    );
    return;
  }
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(/--dados/.test(r.stdout) && /--modo/.test(r.stdout));
});

caso('14. sha256 de arquivo para registrar a versao exata dos dados', () => {
  const tmp = path.join(os.tmpdir(), `scifact_sha_${process.pid}.txt`);
  fs.writeFileSync(tmp, 'abc');
  try {
    assert.strictEqual(
      metricas.sha256Arquivo(tmp),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  } finally {
    fs.unlinkSync(tmp);
  }
});

(async () => {
  console.log('--- RODADA 3: BENCHMARK SCIFACT DO NLI ---');
  let falhas = 0;
  for (const c of casos) {
    try {
      await c.fn();
      console.log(`OK   ${c.nome}`);
    } catch (e) {
      falhas++;
      console.log(`FALHA ${c.nome}\n      ${e.message}`);
    }
  }
  console.log(`${casos.length - falhas}/${casos.length} casos aprovados`);
  process.exit(falhas ? 1 : 0);
})();
