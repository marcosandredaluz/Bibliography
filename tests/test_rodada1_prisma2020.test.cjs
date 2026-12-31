/**
 * Rodada 1, item A3: contagens do fluxograma PRISMA 2020.
 *
 * Referências:
 * - Page MJ et al. The PRISMA 2020 statement. BMJ 2021;372:n71. https://www.bmj.com/content/372/bmj.n71
 * - https://www.prisma-statement.org/prisma-2020-flow-diagram
 */
const assert = require('assert');

(async () => {
  const prisma = await import('../src/lib/analysis/prisma2020.mjs');
  const {
    calcularFluxoPrisma2020,
    detectarGruposDuplicados,
    gerarRelatorioPrismaTexto,
    gerarTabelaPrismaMarkdown,
  } = prisma;

  const ref = (id, extra = {}, csl = {}) => ({
    id,
    status: 'a_ler',
    csl: { title: `Estudo distinto numero ${id}`, ...csl },
    ...extra,
  });

  const refs = [
    // 2 registros pendentes de triagem
    ref('p1'),
    ref('p2'),
    // 3 excluídos na triagem (um legado, sem faseExclusao)
    ref('t1', {
      status: 'descartada',
      motivoExclusao: 'População diferente',
      faseExclusao: 'triagem',
    }),
    ref('t2', {
      status: 'descartada',
      motivoExclusao: 'População diferente',
      faseExclusao: 'triagem',
    }),
    ref('t3', { status: 'descartada', motivoExclusao: 'Fora do escopo / PICO' }),
    // 1 relatório não recuperado
    ref('n1', { status: 'descartada', faseExclusao: 'nao_recuperado' }),
    // 2 excluídos no texto completo
    ref('f1', {
      status: 'descartada',
      faseExclusao: 'texto_completo',
      motivoExclusao: 'Delineamento inadequado',
    }),
    ref('f2', {
      status: 'descartada',
      faseExclusao: 'texto_completo',
      motivoExclusao: 'Delineamento inadequado',
    }),
    // incluídos: 1 explícito consultada, 1 citada legada (sem campo), 1 citada explícita
    ref('i1', { status: 'consultada', incluidaRevisao: true, duplicatasMescladas: 2 }),
    ref('i2', { status: 'citada' }),
    ref('i3', { status: 'citada', incluidaRevisao: true, duplicatasMescladas: 1 }),
    // 1 consultada aguardando decisão de elegibilidade
    ref('a1', { status: 'consultada' }),
    // 1 citada no manuscrito como contexto, ainda sem decisão de inclusão na revisão
    ref('c1', { status: 'citada', incluidaRevisao: false }),
  ];

  const f = calcularFluxoPrisma2020({ refs, totalIdentificadosBases: 0 });

  // Identificação
  assert.strictEqual(
    f.identificacao.duplicatasRemovidas,
    3,
    'duplicatas removidas = soma de duplicatasMescladas'
  );
  assert.strictEqual(
    f.identificacao.registrosIdentificados,
    refs.length + 3,
    'sem histórico: biblioteca + duplicatas removidas'
  );
  assert.strictEqual(f.identificacao.fonteContagem, 'biblioteca');
  // Triagem
  assert.strictEqual(f.triagem.pendentes, 2);
  assert.strictEqual(
    f.triagem.registrosTriados,
    refs.length - 2,
    'triados = registros com decisão de triagem'
  );
  assert.strictEqual(
    f.triagem.registrosExcluidos,
    3,
    'exclusões legadas sem fase contam como triagem'
  );
  assert.deepStrictEqual(f.triagem.motivos, {
    'População diferente': 2,
    'Fora do escopo / PICO': 1,
  });
  // Relatórios (texto completo)
  assert.strictEqual(f.relatorios.buscados, refs.length - 2 - 3);
  assert.strictEqual(f.relatorios.naoRecuperados, 1);
  assert.strictEqual(f.relatorios.avaliados, f.relatorios.buscados - 1);
  assert.strictEqual(f.relatorios.excluidos, 2);
  assert.deepStrictEqual(f.relatorios.motivos, { 'Delineamento inadequado': 2 });
  assert.strictEqual(f.relatorios.aguardandoDecisao, 2, 'a1 e c1 aguardam decisão de inclusão');
  // Incluídos x citados
  assert.strictEqual(f.incluidos.estudos, 3, 'i1, i2 (legado) e i3');
  assert.strictEqual(f.citadosNoManuscrito, 3, 'i2, i3 e c1 estão citados no manuscrito');
  // Avisos
  assert(f.avisos.some((a) => a.codigo === 'TRIAGEM_PENDENTE'));
  assert(f.avisos.some((a) => a.codigo === 'ELEGIBILIDADE_PENDENTE'));
  // Conservação: avaliados = excluídos + incluídos + aguardando
  assert.strictEqual(
    f.relatorios.avaliados,
    f.relatorios.excluidos + f.incluidos.estudos + f.relatorios.aguardandoDecisao
  );
  console.log('✓ 1. Contagens PRISMA 2020 separam registros, relatórios, incluídos e citados.');

  // Histórico de buscas como fonte da identificação
  const fh = calcularFluxoPrisma2020({ refs, totalIdentificadosBases: 500 });
  assert.strictEqual(fh.identificacao.registrosIdentificados, 500);
  assert.strictEqual(fh.identificacao.fonteContagem, 'historico');
  const fBaixo = calcularFluxoPrisma2020({ refs, totalIdentificadosBases: 5 });
  assert(fBaixo.avisos.some((a) => a.codigo === 'HISTORICO_INCONSISTENTE'));
  console.log('✓ 2. Histórico de buscas usado na identificação, com aviso de inconsistência.');

  // Duplicatas: conta CÓPIAS pendentes, não grupos
  const dups = [
    ref('d1', {}, { DOI: '10.1/ABC', title: 'Telemonitoring in breast cancer care' }),
    ref('d2', {}, { DOI: '10.1/abc', title: 'Telemonitoring in breast cancer care.' }),
    ref('d3', {}, { DOI: '10.1/abc' }),
    ref('d4', {}, { PMID: '123' }),
    ref('d5', {}, { PMID: '123' }),
  ];
  const grupos = detectarGruposDuplicados(dups);
  assert.strictEqual(grupos.length, 2, 'um grupo por DOI e outro por PMID');
  const fd = calcularFluxoPrisma2020({ refs: dups });
  assert.strictEqual(
    fd.identificacao.duplicatasPendentes,
    3,
    '2 cópias no grupo DOI + 1 no grupo PMID'
  );
  assert(fd.avisos.some((a) => a.codigo === 'DUPLICATAS_PENDENTES'));
  console.log('✓ 3. Duplicatas pendentes contadas por registro, não por grupo.');

  // Relatórios exportados usam a nomenclatura PRISMA 2020
  const txt = gerarRelatorioPrismaTexto(f);
  const md = gerarTabelaPrismaMarkdown(f);
  for (const saida of [txt, md]) {
    assert(
      !/ELEGIBILIDADE|Eligibility/i.test(saida.replace(/avaliados quanto à elegibilidade/gi, '')),
      'não deve existir a fase "Elegibilidade" do PRISMA 2009'
    );
    assert(/Identifica/i.test(saida) && /Triagem/i.test(saida) && /Inclu/i.test(saida));
    assert(/n[aã]o recuperad/i.test(saida), 'deve informar relatórios não recuperados');
  }
  assert(txt.includes(`${f.incluidos.estudos}`));
  console.log('✓ 4. Relatórios em texto e Markdown seguem as fases do PRISMA 2020.');

  // SVG do pacote de submissão aceita as novas métricas
  const { gerarSvgPrisma2020 } = require('../electron/core/submission_packager.cjs');
  const svg = gerarSvgPrisma2020(prisma.metricasParaSvg(f));
  assert(svg.includes(`n = ${f.relatorios.naoRecuperados}`) && /n[aã]o recuperados/i.test(svg));
  assert(/avaliados quanto à elegibilidade/i.test(svg));
  console.log(
    '✓ 5. SVG do pacote de submissão inclui relatórios buscados, não recuperados e avaliados.'
  );

  // Cópia com o autor invertido ("F, Aminpour") não pode ser a mantida, mesmo com mais dados
  const autor = (family, given) => ({ author: [{ family, given }], PMID: '26060634' });
  const certo = ref('certo', {}, autor('Aminpour', 'F'));
  const invertido = ref('invertido', { pdf: 'x.pdf', notas: 'n' }, autor('F', 'Aminpour'));
  for (const ordem of [
    [certo, invertido],
    [invertido, certo],
  ]) {
    assert.strictEqual(detectarGruposDuplicados(ordem)[0].principalSugerido.id, 'certo');
  }
  // Sobrenome curto verdadeiro ("Li", "Xu") e entidade não são confundidos com nome invertido
  for (const [family, given] of [
    ['Li', 'Wei'],
    ['OMS', undefined],
  ]) {
    const comPdf = ref('comPdf', { pdf: 'x.pdf' }, autor(family, given));
    const semPdf = ref('semPdf', {}, autor(family, given));
    assert.strictEqual(
      detectarGruposDuplicados([semPdf, comPdf])[0].principalSugerido.id,
      'comPdf'
    );
  }
  console.log('✓ 6. Principal sugerido ignora a cópia com o nome do autor invertido.');

  console.log('🎉 TODOS OS TESTES DA RODADA 1 (PRISMA 2020) PASSARAM!');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
