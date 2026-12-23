/**
 * Rodada 2, item A5: priorização da fila de triagem por aprendizado ativo.
 * Modelo local (TF-IDF + Naive Bayes multinomial), sem decisão automática.
 * Inspiração conceitual: ASReview (Apache-2.0), van de Schoot et al., Nat Mach Intell 2021;3:125-133.
 */
const assert = require('assert');

(async () => {
  const p = await import('../src/lib/analysis/priorizacao.mjs');
  const r = (id, status, title, abstract = '', extra = {}) => ({
    id,
    status,
    csl: { title, abstract },
    ...extra,
  });

  const relevantes = [
    r(
      'i1',
      'consultada',
      'Mammography screening for breast cancer in women',
      'Breast cancer screening with mammography reduced mortality.'
    ),
    r(
      'i2',
      'citada',
      'Breast cancer early detection programs',
      'Screening mammography and breast tumor detection in primary care.'
    ),
    r(
      'i3',
      'descartada',
      'Breast cancer screening adherence',
      'Mammography adherence among women.',
      { faseExclusao: 'texto_completo' }
    ),
  ];
  const irrelevantes = [
    r(
      'e1',
      'descartada',
      'Cardiac surgery outcomes in elderly patients',
      'Coronary bypass surgery and heart valve outcomes.',
      { faseExclusao: 'triagem' }
    ),
    r(
      'e2',
      'descartada',
      'Heart failure management after surgery',
      'Cardiac rehabilitation after valve surgery.'
    ),
  ];
  const pendentes = [
    r('p1', 'a_ler', 'Outcomes of valve surgery in heart patients', 'Cardiac surgical outcomes.'),
    r(
      'p2',
      'a_ler',
      'Breast cancer mammography screening in rural women',
      'Screening uptake for breast cancer.'
    ),
    r('p3', 'a_ler', 'Unrelated topic about soil chemistry', 'Nitrogen in agricultural soil.'),
  ];
  const refs = [...relevantes, ...irrelevantes, ...pendentes];
  const copia = JSON.parse(JSON.stringify(refs));

  // 1. Rótulos vêm de decisões humanas já tomadas
  const rot = p.rotulosDaBiblioteca(refs);
  assert.deepStrictEqual(
    rot.relevantes.sort(),
    ['i1', 'i2', 'i3'],
    'aprovados na triagem contam como relevantes, mesmo excluídos depois no texto completo'
  );
  assert.deepStrictEqual(rot.irrelevantes.sort(), ['e1', 'e2']);
  console.log('✓ 1. Rótulos derivados das decisões humanas.');

  // 2. Priorização coloca o provável relevante no topo
  const res = p.priorizarFila({ refs });
  assert.strictEqual(res.modeloAtivo, true);
  assert.strictEqual(res.ordenados[0].ref.id, 'p2');
  assert.ok(res.ordenados[0].pontuacao > res.ordenados[res.ordenados.length - 1].pontuacao);
  assert.ok(
    Array.isArray(res.ordenados[0].termos) && res.ordenados[0].termos.length > 0,
    'explica os termos que pesaram'
  );
  assert.deepStrictEqual(
    res.ordenados.map((o) => o.ref.id).sort(),
    ['p1', 'p2', 'p3'],
    'só ordena a fila pendente'
  );
  console.log('✓ 2. Fila ordenada por relevância provável, com termos explicativos.');

  // 3. Nenhuma decisão automática: entrada intacta, nenhum campo de decisão no resultado
  assert.deepStrictEqual(refs, copia, 'a biblioteca não é alterada');
  for (const o of res.ordenados) {
    assert.strictEqual(o.ref.status, 'a_ler');
    assert.strictEqual('decisao' in o, false);
  }
  console.log('✓ 3. Nenhuma decisão automática.');

  // 4. Sem rótulos suficientes, mantém a ordem original
  const semModelo = p.priorizarFila({ refs: [relevantes[0], ...pendentes] });
  assert.strictEqual(semModelo.modeloAtivo, false);
  assert.match(semModelo.motivo, /irrelevante|exclu/i);
  assert.deepStrictEqual(
    semModelo.ordenados.map((o) => o.ref.id),
    ['p1', 'p2', 'p3']
  );
  console.log('✓ 4. Sem exemplos das duas classes, a ordem original é preservada.');

  // 5. Determinismo
  assert.deepStrictEqual(
    p.priorizarFila({ refs }).ordenados.map((o) => o.ref.id),
    res.ordenados.map((o) => o.ref.id)
  );
  console.log('✓ 5. Resultado determinístico.');

  // 6. Critério de parada: sugestão, nunca ação
  const triados = [];
  const base = Date.parse('2026-11-01T00:00:00Z');
  triados.push(r('t0', 'consultada', 'x', '', { triadoEm: new Date(base).toISOString() }));
  for (let i = 1; i <= 60; i++)
    triados.push(
      r(`t${i}`, 'descartada', 'y', '', {
        faseExclusao: 'triagem',
        triadoEm: new Date(base + i * 1000).toISOString(),
      })
    );
  const par = p.avaliarParada({ refs: [...triados, ...pendentes], limiarConsecutivo: 50 });
  assert.strictEqual(par.consecutivosIrrelevantes, 60);
  assert.strictEqual(par.atingido, true);
  assert.strictEqual(par.pendentes, 3);
  assert.match(par.mensagem, /protocolo/i, 'orienta a documentar a regra no protocolo');
  const par2 = p.avaliarParada({
    refs: [...triados.slice(0, 10), ...pendentes],
    limiarConsecutivo: 50,
  });
  assert.strictEqual(par2.atingido, false);
  const parPadrao = p.avaliarParada({ refs: [...triados, ...pendentes] });
  assert.ok(parPadrao.limiar >= 50, 'limiar padrão conservador');
  console.log('✓ 6. Critério de parada calculado como sugestão documentável.');

  console.log('🎉 TODOS OS TESTES DA RODADA 2 (PRIORIZAÇÃO) PASSARAM!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
