/**
 * Rodada 2, item A2: triagem por dois revisores independentes.
 * Decisões cegas, detecção de conflitos, resolução registrada e kappa de Cohen.
 * Ref.: Cohen J. A coefficient of agreement for nominal scales. Educ Psychol Meas. 1960;20(1):37-46.
 *       Cochrane Handbook, cap. 4 (seleção de estudos por dois revisores independentes).
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

(async () => {
  const t = await import('../src/lib/analysis/triagemDupla.mjs');
  const ref = (id, extra = {}) => ({
    id,
    status: 'a_ler',
    csl: { title: `Estudo ${id}` },
    ...extra,
  });
  const T0 = '2026-11-28T10:00:00.000Z';

  // 1. Identificação do revisor
  assert.strictEqual(t.normalizarRevisor('  Marcos André '), 'marcos-andre');
  assert.throws(() => t.normalizarRevisor('   '), /revisor/i);
  console.log('✓ 1. Revisor identificado de forma estável.');

  // 2. Registro de decisões é imutável e validado
  let r1 = ref('r1');
  const tri1 = t.registrarDecisao(r1.triagem, { revisor: 'ana', decisao: 'incluir', em: T0 });
  assert.strictEqual(r1.triagem, undefined, 'não altera o objeto original');
  assert.strictEqual(tri1.decisoes.ana.decisao, 'incluir');
  assert.throws(() => t.registrarDecisao(tri1, { revisor: 'ana', decisao: 'aprovar' }), /decis/i);
  assert.throws(
    () => t.registrarDecisao(tri1, { revisor: 'bia', decisao: 'excluir' }),
    /motivo/i,
    'exclusão exige motivo'
  );
  console.log('✓ 2. Decisões validadas, com motivo obrigatório na exclusão.');

  // 3. Cegamento: um revisor não vê a decisão do outro na fila
  r1 = { ...r1, triagem: tri1 };
  const visaoBia = t.visaoCega(r1, 'bia');
  assert.strictEqual(visaoBia.minhaDecisao, null);
  assert.strictEqual(
    JSON.stringify(visaoBia).includes('incluir'),
    false,
    'nenhum vestígio da decisão de Ana'
  );
  const visaoAna = t.visaoCega(r1, 'ana');
  assert.strictEqual(visaoAna.minhaDecisao.decisao, 'incluir');
  // fila de cada revisor
  const r2 = ref('r2');
  assert.deepStrictEqual(
    t.filaDoRevisor([r1, r2], 'ana').map((r) => r.id),
    ['r2']
  );
  assert.deepStrictEqual(
    t.filaDoRevisor([r1, r2], 'bia').map((r) => r.id),
    ['r1', 'r2']
  );
  console.log('✓ 3. Fila e visão cegas por revisor.');

  // 4. Consenso e conflito
  const comDecisoes = (id, a, b, extra = {}) => {
    let tri;
    tri = t.registrarDecisao(tri, {
      revisor: 'ana',
      decisao: a,
      motivo: a === 'excluir' ? 'População diferente' : undefined,
      em: T0,
    });
    if (b)
      tri = t.registrarDecisao(tri, {
        revisor: 'bia',
        decisao: b,
        motivo: b === 'excluir' ? 'Fora do escopo / PICO' : undefined,
        em: T0,
      });
    return ref(id, { triagem: tri, ...extra });
  };
  assert.strictEqual(t.situacaoConsenso(ref('x')), 'pendente');
  assert.strictEqual(t.situacaoConsenso(comDecisoes('a', 'incluir')), 'aguardando_segundo');
  assert.strictEqual(t.situacaoConsenso(comDecisoes('b', 'incluir', 'incluir')), 'acordo_incluir');
  assert.strictEqual(t.situacaoConsenso(comDecisoes('c', 'excluir', 'excluir')), 'acordo_excluir');
  assert.strictEqual(t.situacaoConsenso(comDecisoes('d', 'incluir', 'excluir')), 'conflito');
  assert.strictEqual(
    t.situacaoConsenso(comDecisoes('e', 'talvez', 'incluir')),
    'conflito',
    '"talvez" vai para discussão'
  );
  assert.strictEqual(t.situacaoConsenso(comDecisoes('f', 'talvez', 'talvez')), 'conflito');

  const pInc = t.aplicarConsenso(comDecisoes('b', 'incluir', 'incluir'));
  assert.strictEqual(pInc.status, 'consultada');
  const pExc = t.aplicarConsenso(comDecisoes('c', 'excluir', 'excluir'));
  assert.strictEqual(pExc.status, 'descartada');
  assert.strictEqual(pExc.faseExclusao, 'triagem');
  assert.ok(pExc.motivoExclusao, 'motivo de exclusão preservado');
  assert.strictEqual(
    t.aplicarConsenso(comDecisoes('d', 'incluir', 'excluir')),
    null,
    'conflito não muda status'
  );
  assert.strictEqual(
    t.aplicarConsenso(comDecisoes('a', 'incluir')),
    null,
    'uma decisão só não muda status'
  );

  const conflitos = t.listarConflitos([
    comDecisoes('b', 'incluir', 'incluir'),
    comDecisoes('d', 'incluir', 'excluir'),
  ]);
  assert.deepStrictEqual(
    conflitos.map((r) => r.id),
    ['d']
  );
  console.log('✓ 4. Acordo aplica a decisão; conflito e "talvez" vão para resolução.');

  // 5. Resolução de conflito registrada
  const dConf = comDecisoes('d', 'incluir', 'excluir');
  assert.throws(() => t.resolverConflito(dConf, { decisao: 'excluir', por: 'ana' }), /motivo/i);
  const res = t.resolverConflito(dConf, {
    decisao: 'excluir',
    motivo: 'Delineamento inadequado',
    por: 'ana',
    justificativa: 'Consenso em reunião',
    em: T0,
  });
  assert.strictEqual(res.status, 'descartada');
  assert.strictEqual(res.faseExclusao, 'triagem');
  assert.strictEqual(res.triagem.resolucao.por, 'ana');
  assert.strictEqual(res.triagem.decisoes.ana.decisao, 'incluir', 'decisões originais preservadas');
  assert.strictEqual(res.triagem.decisoes.bia.decisao, 'excluir');
  assert.strictEqual(t.situacaoConsenso({ ...dConf, ...res }), 'resolvido');
  console.log('✓ 5. Resolução registra autor e justificativa, sem apagar as decisões originais.');

  // 6. Kappa de Cohen (exemplo clássico: 50 itens, po = 0,70, pe = 0,50, kappa = 0,40)
  const amostra = [];
  const add = (n, a, b) => {
    for (let i = 0; i < n; i++) amostra.push(comDecisoes(`k${amostra.length}`, a, b));
  };
  add(20, 'incluir', 'incluir');
  add(5, 'incluir', 'excluir');
  add(10, 'excluir', 'incluir');
  add(15, 'excluir', 'excluir');
  amostra.push(comDecisoes('so-ana', 'incluir')); // ignorado: só um revisor
  const k = t.kappaCohen(amostra, 'ana', 'bia');
  assert.strictEqual(k.n, 50);
  assert.ok(Math.abs(k.concordanciaObservada - 0.7) < 1e-9);
  assert.ok(Math.abs(k.concordanciaEsperada - 0.5) < 1e-9);
  assert.ok(Math.abs(k.kappa - 0.4) < 1e-9);
  assert.match(k.interpretacao, /razo[aá]vel|fair/i, 'Landis e Koch: 0,21 a 0,40 é razoável');
  assert.strictEqual(t.kappaCohen([], 'ana', 'bia').kappa, null);
  const k1 = t.kappaCohen(
    [comDecisoes('u1', 'incluir', 'incluir'), comDecisoes('u2', 'incluir', 'incluir')],
    'ana',
    'bia'
  );
  assert.strictEqual(k1.kappa, null, 'uma só categoria: kappa indefinido');
  assert.strictEqual(k1.concordanciaObservada, 1);
  assert.deepStrictEqual(t.revisoresDaBiblioteca(amostra), ['ana', 'bia']);
  console.log('✓ 6. Kappa de Cohen correto, com casos indefinidos tratados.');

  // 7. Interface e documentação não prometem "duplo-cego" sem os recursos
  const raiz = path.join(__dirname, '..');
  const arquivos = [
    'README.md',
    'README_pt.md',
    'src/components/word/WordAndPrismaView.jsx',
    'src/components/sistema/HelpGuideView.jsx',
    'src/locales/pt-BR.json',
    'src/locales/en.json',
    'src/locales/es.json',
    'src/locales/fr.json',
  ];
  for (const a of arquivos) {
    const txt = fs.readFileSync(path.join(raiz, a), 'utf8');
    assert(
      !/Duplo-Cego|duplo-cego\b|Double-Blind\)|double-blind screening|dual-blind|Doble Ciego|Double Aveugle/.test(
        txt
      ),
      `${a} ainda anuncia triagem duplo-cego`
    );
  }
  console.log('✓ 7. Rótulos de triagem descrevem o que o sistema faz.');

  console.log('🎉 TODOS OS TESTES DA RODADA 2 (TRIAGEM POR DOIS REVISORES) PASSARAM!');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
