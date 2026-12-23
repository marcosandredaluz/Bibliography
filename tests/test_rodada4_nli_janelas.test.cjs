/**
 * tests/test_rodada4_nli_janelas.test.cjs
 *
 * Rodada 4, correcao C: o Cross-Encoder NLI passa a avaliar cada bloco da fonte
 * em janelas de 2 frases consecutivas, escolhidas pela pontuacao lexica, e o
 * bloco recebe as probabilidades da janela mais decisiva.
 *
 * Motivo (benchmark SciFact da rodada 3, modo resumo): com o bloco inteiro,
 * o modelo marcou SUPPORTS em 320 de 339 pares, inclusive em 123 de 130 NEI.
 * No experimento com janelas de 2 frases e ate 3 janelas por bloco, a acuracia
 * subiu de 0,419 para 0,546 e o macro-F1 de 0,240 para 0,460.
 *
 * O classificador e simulado; nenhum modelo e carregado.
 */
'use strict';

const assert = require('assert');
const onnx = require('../electron/search/semantic_onnx.cjs');

const casos = [];
function caso(nome, fn) {
  casos.push({ nome, fn });
}

const NEUTRO = [
  { label: 'neutral', score: 0.8 },
  { label: 'entailment', score: 0.15 },
  { label: 'contradiction', score: 0.05 },
];
const SUSTENTA = [
  { label: 'entailment', score: 0.93 },
  { label: 'neutral', score: 0.05 },
  { label: 'contradiction', score: 0.02 },
];
const CONTRADIZ = [
  { label: 'contradiction', score: 0.9 },
  { label: 'neutral', score: 0.07 },
  { label: 'entailment', score: 0.03 },
];

function premissaDe(entrada) {
  const t = typeof entrada === 'string' ? entrada : entrada?.text || '';
  return t.split(' [SEP] ')[0];
}

// Bloco de 6 frases; so a 4a fala do desfecho da afirmacao
const BLOCO = [
  'Patients were recruited from ten primary care clinics between 2015 and 2017.',
  'Baseline characteristics were balanced across the two arms of the study.',
  'The intervention consisted of weekly telemonitoring sessions with a nurse.',
  'Telemonitoring reduced systolic blood pressure by 11.4 mmHg at 12 months.',
  'Adverse events were rare and similar between groups during follow-up.',
  'Costs were estimated from the perspective of the public health system.',
].join(' ');
const HIPOTESE = 'Telemonitoring reduced systolic blood pressure after twelve months.';

caso('1. frases: separa por ponto final sem quebrar em et al., Fig., e.g. nem em decimais', () => {
  assert.strictEqual(
    typeof onnx.separarFrasesNli,
    'function',
    'separarFrasesNli precisa ser exportada'
  );
  const f = onnx.separarFrasesNli(
    'Smith et al. (2010) found an effect of 0.45 in Fig. 2 of the trial. Effects were large, e.g. in older adults. Dr. Silva confirmed it! Was it replicated? Yes.'
  );
  assert.deepStrictEqual(f, [
    'Smith et al. (2010) found an effect of 0.45 in Fig. 2 of the trial.',
    'Effects were large, e.g. in older adults.',
    'Dr. Silva confirmed it!',
    'Was it replicated? Yes.',
  ]);
});

caso(
  '2. janelas: 2 frases consecutivas, no maximo 3 por bloco, escolhidas pela pontuacao lexica',
  () => {
    assert.strictEqual(
      typeof onnx.montarJanelasNli,
      'function',
      'montarJanelasNli precisa ser exportada'
    );
    const js = onnx.montarJanelasNli(HIPOTESE, BLOCO);
    assert.ok(js.length <= 3 && js.length >= 1);
    assert.ok(
      js.every((j) => onnx.separarFrasesNli(j.texto).length === 2),
      'cada janela tem 2 frases'
    );
    assert.ok(
      js.some((j) => j.texto.includes('reduced systolic blood pressure by 11.4')),
      'a janela do desfecho entra'
    );
    assert.deepStrictEqual(onnx.montarJanelasNli(HIPOTESE, BLOCO), js, 'deterministico');
    // ordem original preservada entre as escolhidas
    const pos = js.map((j) => j.inicio);
    assert.deepStrictEqual(
      pos,
      [...pos].sort((a, b) => a - b)
    );
  }
);

caso('3. bloco curto (ate 2 frases) e avaliado inteiro, como antes', () => {
  const curto = 'The trial showed no reduction in mortality. Follow-up lasted two years.';
  const js = onnx.montarJanelasNli(HIPOTESE, curto);
  assert.strictEqual(js.length, 1);
  assert.strictEqual(js[0].texto, curto);
});

caso(
  '4. veredito vem da janela decisiva: bloco inteiro neutro, janela do desfecho sustenta',
  async () => {
    const chamadas = [];
    const mock = async (entrada) => {
      const p = premissaDe(entrada);
      chamadas.push(p);
      // simula o vies: com o bloco inteiro o modelo fica neutro
      if (p === BLOCO) return NEUTRO;
      return p.includes('by 11.4 mmHg') ? SUSTENTA : NEUTRO;
    };
    const r = await onnx.avaliarSustentacaoNliTop3(HIPOTESE, [BLOCO], {
      classificadorCustom: mock,
    });
    assert.strictEqual(r.disponivel, true);
    assert.strictEqual(r.veredito, 'entailment');
    assert.strictEqual(
      r.melhorBloco.texto,
      BLOCO,
      'o texto do bloco continua o mesmo (compatibilidade)'
    );
    assert.ok(r.melhorBloco.trechoNli.includes('by 11.4 mmHg'), 'trechoNli mostra a janela usada');
    assert.ok(!chamadas.includes(BLOCO), 'no modo janela o bloco inteiro nao e enviado');
    assert.ok(chamadas.length <= 3, `no maximo 3 inferencias por bloco, foram ${chamadas.length}`);
  }
);

caso('5. contradicao numa janela e detectada mesmo com o resto do bloco neutro', async () => {
  const bloco = BLOCO.replace(
    'Telemonitoring reduced systolic blood pressure by 11.4 mmHg at 12 months.',
    'Telemonitoring did not reduce systolic blood pressure at 12 months.'
  );
  const mock = async (entrada) =>
    premissaDe(entrada).includes('did not reduce') ? CONTRADIZ : NEUTRO;
  const r = await onnx.avaliarSustentacaoNliTop3(HIPOTESE, [bloco], { classificadorCustom: mock });
  assert.strictEqual(r.veredito, 'contradiction');
  assert.strictEqual(r.contradicaoDetectada, true);
  assert.ok(r.melhorBloco.probabilidades.contradiction >= 0.72);
});

caso(
  '6. granularidade "bloco" restaura o comportamento anterior (1 inferencia por bloco)',
  async () => {
    const chamadas = [];
    const mock = async (entrada) => {
      chamadas.push(premissaDe(entrada));
      return NEUTRO;
    };
    const r = await onnx.avaliarSustentacaoNliTop3(HIPOTESE, [BLOCO, BLOCO + ' Extra.'], {
      classificadorCustom: mock,
      granularidade: 'bloco',
    });
    assert.strictEqual(chamadas.length, 2);
    assert.strictEqual(chamadas[0], BLOCO);
    assert.strictEqual(r.melhorBloco.trechoNli, BLOCO);
  }
);

caso('7. regressao: estrutura do retorno e Top-3 deterministico com 3 blocos curtos', async () => {
  const mockPipe = async (entrada) =>
    premissaDe(entrada).includes('no reduction') ? CONTRADIZ : NEUTRO;
  const blocos = [
    'Background methods described patient enrollment in primary care.',
    'The trial showed no reduction in mortality among treated patients.',
    'Follow-up visits occurred at week 12 and week 24.',
  ];
  const a = await onnx.avaliarSustentacaoNliTop3(
    'The drug significantly reduced mortality.',
    blocos,
    { classificadorCustom: mockPipe }
  );
  const b = await onnx.avaliarSustentacaoNliTop3(
    'The drug significantly reduced mortality.',
    blocos,
    { classificadorCustom: mockPipe }
  );
  assert.deepStrictEqual(a, b);
  for (const k of [
    'disponivel',
    'modelo',
    'veredito',
    'contradicaoDetectada',
    'maxEntailment',
    'maxContradiction',
    'melhorBloco',
    'avaliacoes',
  ]) {
    assert.ok(k in a, `campo ${k}`);
  }
  for (const k of ['indice', 'texto', 'veredito', 'forcaDecisao', 'probabilidades'])
    assert.ok(k in a.melhorBloco, `melhorBloco.${k}`);
  assert.strictEqual(a.melhorBloco.indice, 1);
  assert.strictEqual(a.veredito, 'contradiction');
  assert.strictEqual(a.avaliacoes.length, 3);
});

caso('8. falha em uma janela nao derruba o bloco; todas falhando dao indisponivel', async () => {
  let n = 0;
  const instavel = async (entrada) => {
    n++;
    if (n === 1) throw new Error('falha simulada');
    return premissaDe(entrada).includes('by 11.4 mmHg') ? SUSTENTA : NEUTRO;
  };
  const r = await onnx.avaliarSustentacaoNliTop3(HIPOTESE, [BLOCO], {
    classificadorCustom: instavel,
  });
  assert.strictEqual(r.disponivel, true);
  const sempreFalha = async () => {
    throw new Error('x');
  };
  const r2 = await onnx.avaliarSustentacaoNliTop3(HIPOTESE, [BLOCO], {
    classificadorCustom: sempreFalha,
  });
  assert.strictEqual(r2.disponivel, false);
});

(async () => {
  console.log('--- RODADA 4: NLI EM JANELAS DE FRASES ---');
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
  if (typeof onnx.encerrarWorkerOnnx === 'function') onnx.encerrarWorkerOnnx();
  process.exit(falhas ? 1 : 0);
})();
