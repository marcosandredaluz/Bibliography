/**
 * Rodada 2, item A4: desduplicação em dois níveis.
 * Nível 1: identificadores e título exatos (prisma2020.mjs). Nível 2: similaridade
 * aproximada com pontuação explicada, revisão par a par e memória de "não são duplicatas".
 * Implementação própria (clean-room); nenhum código de ASySD (GPL-3) foi usado.
 */
const assert = require('assert');

(async () => {
  const d = await import('../src/lib/analysis/deduplicacao.mjs');
  const r = (id, csl, extra = {}) => ({ id, status: 'a_ler', csl, ...extra });
  const autor = (family) => [{ family, given: 'A.' }];
  const ano = (y) => ({ 'date-parts': [[y]] });

  const a = r('a', {
    title: 'Telemonitoring in breast cancer care: a systematic review',
    author: autor('Silva'),
    issued: ano(2021),
    page: '101-110',
    'container-title': 'Journal of Telemedicine',
  });
  // Mesmo estudo com erro de digitação vindo de outra base: escapa da regra exata do nível 1
  const b = r('b', {
    title: 'Telemonitoring in breast-cancer care - a sytematic review.',
    author: autor('Silva'),
    issued: ano(2021),
    page: '101',
    'container-title': 'J Telemed',
  });
  const c = r('c', {
    title: 'Telemonitoring in heart failure care: a randomized trial',
    author: autor('Souza'),
    issued: ano(2015),
    'container-title': 'Cardiology Today',
  });
  const e = r('e', {
    title: 'Mammography screening uptake in rural Brazil',
    author: autor('Lima'),
    issued: ano(2020),
  });

  // 1. Similaridade de título robusta a pontuação, hífen e caixa
  assert.ok(d.similaridadeTitulo(a.csl.title, b.csl.title) > 0.9);
  assert.ok(d.similaridadeTitulo(a.csl.title, e.csl.title) < 0.4);
  assert.strictEqual(d.similaridadeTitulo('', 'x'), 0);
  console.log('✓ 1. Similaridade de título normalizada.');

  // 2. Comparação com pontuação explicada
  const ab = d.compararRegistros(a, b);
  assert.ok(ab.score >= 0.85, `a x b deveria ser candidato (score ${ab.score})`);
  for (const k of ['titulo', 'autor', 'ano']) assert.ok(k in ab.componentes, `componente ${k}`);
  const ac = d.compararRegistros(a, c);
  assert.ok(ac.score < 0.85, `a x c não deveria ser candidato (score ${ac.score})`);
  console.log('✓ 2. Pontuação combina título, autor, ano, páginas e periódico.');

  // 3. DOIs diferentes indicam registros distintos (ex.: errata, versões)
  const x1 = r('x1', { ...a.csl, DOI: '10.1/aaa' });
  const x2 = r('x2', { ...b.csl, DOI: '10.1/bbb' });
  const cx = d.compararRegistros(x1, x2);
  assert.ok(cx.score < 0.85, 'DOIs diferentes não podem virar candidato');
  assert.ok(cx.alertas.includes('doi_diferente'));
  console.log('✓ 3. DOIs conflitantes bloqueiam a sugestão.');

  // 4. Candidatos aproximados: exclui pares exatos e pares marcados como distintos
  const exato1 = r('ex1', { title: 'Same exact title for testing duplicates', DOI: '10.9/z' });
  const exato2 = r('ex2', { title: 'Another title entirely different here', DOI: '10.9/Z' });
  const lista = [a, b, c, e, exato1, exato2];
  const cands = d.encontrarCandidatosAproximados(lista);
  assert.deepStrictEqual(
    cands.map((p) => [p.a.id, p.b.id].sort().join('|')),
    ['a|b']
  );
  assert.ok(cands[0].score >= 0.85 && cands[0].componentes);
  const marcado = d.marcarNaoDuplicatas(a, b);
  assert.deepStrictEqual(marcado[a.id].naoDuplicatas, ['b']);
  assert.deepStrictEqual(marcado[b.id].naoDuplicatas, ['a']);
  const lista2 = [{ ...a, ...marcado[a.id] }, { ...b, ...marcado[b.id] }, c, e];
  assert.strictEqual(
    d.encontrarCandidatosAproximados(lista2).length,
    0,
    'par marcado como distinto não volta'
  );
  console.log('✓ 4. Pares exatos ficam no nível 1; decisões "não são duplicatas" são lembradas.');

  // 5. Determinismo e escala
  assert.deepStrictEqual(
    d.encontrarCandidatosAproximados(lista).map((p) => p.score),
    d.encontrarCandidatosAproximados([...lista].reverse()).map((p) => p.score)
  );
  const muitos = [];
  for (let i = 0; i < 2000; i++)
    muitos.push(
      r(`m${i}`, {
        title: `Distinct study number ${i} about topic ${i % 37} and factor ${i * 7}`,
        author: autor(`Autor${i}`),
        issued: ano(2000 + (i % 20)),
      })
    );
  const t0 = Date.now();
  d.encontrarCandidatosAproximados(muitos);
  assert.ok(Date.now() - t0 < 8000, 'deve rodar em tempo aceitável em 2.000 registros');
  console.log('✓ 5. Resultado determinístico e com blocagem eficiente.');

  // 6. Mesclar em lote só com confirmação explícita e apenas nível 1
  const plano = d.planejarMesclaEmLote([
    { id: 'g1', itens: [exato1, exato2], principalSugerido: exato1, copias: [exato2] },
  ]);
  assert.strictEqual(plano.totalCopias, 1);
  assert.match(plano.mensagemConfirmacao, /1/);
  assert.match(plano.mensagemConfirmacao, /n[aã]o pode ser desfeit|irrevers/i);
  console.log('✓ 6. Mescla em lote exige confirmação com resumo do impacto.');

  console.log('🎉 TODOS OS TESTES DA RODADA 2 (DESDUPLICAÇÃO) PASSARAM!');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
