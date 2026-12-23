'use strict';

/**
 * Fase 6: Validador formal do fluxograma PRISMA 2020 (Page et al., 2021, BMJ 372:n71).
 *
 * TDD: escrever primeiro os testes que definem o comportamento esperado, depois implementar
 * electron/prisma_validator.cjs.
 *
 * O validador deve:
 * 1. Verificar que todas as caixas obrigatórias do PRISMA 2020 estão presentes
 * 2. Rejeitar fases do PRISMA 2009 (ex: "Elegibilidade" / "Eligibility")
 * 3. Verificar consistência interna das contagens
 * 4. Validar métricas para geração de SVG
 * 5. Exportar relatório de conformidade em JSON
 */

const assert = require('assert');

async function runTests() {
  console.log('=== Fase 6 Tests: PRISMA 2020 Schema Validation ===');

  // ------------------------------------------------------------------
  // 1. Módulo de validação existe e exporta a API esperada
  // ------------------------------------------------------------------
  let prismaValidator;
  try {
    prismaValidator = require('../electron/audit/auditores/prisma_validator.cjs');
  } catch (e) {
    console.error('Módulo electron/prisma_validator.cjs ainda não implementado:', e.message);
    process.exit(1);
  }

  assert.strictEqual(
    typeof prismaValidator.validarFluxoPrisma2020,
    'function',
    'validarFluxoPrisma2020 deve ser uma função'
  );
  assert.strictEqual(
    typeof prismaValidator.validarMetricasSvg,
    'function',
    'validarMetricasSvg deve ser uma função'
  );
  assert.strictEqual(
    typeof prismaValidator.gerarRelatorioConformidade,
    'function',
    'gerarRelatorioConformidade deve ser uma função'
  );
  console.log('✓ 1. API do validador PRISMA 2020 exposta');

  // ------------------------------------------------------------------
  // 2. Fluxo válido (todos os campos obrigatórios presentes)
  // ------------------------------------------------------------------
  const fluxoValido = {
    identificacao: {
      registrosIdentificados: 120,
      duplicatasRemovidas: 20,
      duplicatasPendentes: 0,
      gruposDuplicadosPendentes: 0,
      fonteContagem: 'biblioteca',
      registrosNaBiblioteca: 100,
    },
    triagem: {
      registrosTriados: 100,
      pendentes: 0,
      registrosExcluidos: 35,
      motivos: { 'População diferente': 20, 'Fora do escopo': 15 },
    },
    relatorios: {
      buscados: 65,
      naoRecuperados: 5,
      avaliados: 60,
      excluidos: 25,
      motivos: { 'Delineamento inadequado': 20, 'Resultado não reportado': 5 },
      aguardandoDecisao: 0,
    },
    incluidos: {
      estudos: 35,
    },
    citadosNoManuscrito: 10,
    avisos: [],
  };

  const resultadoValido = prismaValidator.validarFluxoPrisma2020(fluxoValido);
  assert.strictEqual(resultadoValido.valido, true, 'Fluxo completo e consistente deve ser válido');
  assert.strictEqual(resultadoValido.erros.length, 0, 'Não deve haver erros de validação');
  console.log('✓ 2. Fluxo PRISMA 2020 válido é aprovado');

  // ------------------------------------------------------------------
  // 3. Rejeita fases do PRISMA 2009 ("Elegibilidade" / "Eligibility")
  // ------------------------------------------------------------------
  const fluxoComFase2009 = {
    ...fluxoValido,
    relatorios: {
      ...fluxoValido.relatorios,
      faseElegibilidade: 40, // fase inexistente no PRISMA 2020
    },
  };
  const resultado2009 = prismaValidator.validarFluxoPrisma2020(fluxoComFase2009);
  assert.strictEqual(
    resultado2009.valido,
    false,
    'PRISMA 2020 não deve conter fase "Elegibilidade" (do PRISMA 2009)'
  );
  assert(
    resultado2009.erros.some((e) =>
      /elegibilidade|eligibility/i.test(String(e.codigo) + ' ' + String(e.mensagem || ''))
    ),
    'Erro deve mencionar fase PRISMA 2009'
  );
  console.log('✓ 3. Fases do PRISMA 2009 (Elegibilidade) são rejeitadas');

  // ------------------------------------------------------------------
  // 4. Inconsistência: avaliados != excluídos + incluídos + aguardando
  // ------------------------------------------------------------------
  const fluxoInconsistente = {
    ...fluxoValido,
    relatorios: {
      ...fluxoValido.relatorios,
      avaliados: 999, // valor inconsistente
    },
  };
  const resultadoInc = prismaValidator.validarFluxoPrisma2020(fluxoInconsistente);
  assert.strictEqual(resultadoInc.valido, false, 'Contagens inconsistentes devem ser rejeitadas');
  assert(
    resultadoInc.erros.some((e) =>
      /avaliados|consist/i.test(String(e.codigo) + ' ' + String(e.mensagem || ''))
    ),
    'Erro deve mencionar consistência de avaliados'
  );
  console.log(
    '✓ 4. Inconsistência de contagens (avaliados ≠ excluídos + incluídos + aguardando) é detectada'
  );

  // ------------------------------------------------------------------
  // 5. Duplicatas pendentes geram aviso (não erro)
  // ------------------------------------------------------------------
  const fluxoComDuplicatas = {
    ...fluxoValido,
    identificacao: {
      ...fluxoValido.identificacao,
      duplicatasPendentes: 3,
      gruposDuplicadosPendentes: 1,
    },
    avisos: [{ codigo: 'DUPLICATAS_PENDENTES', mensagem: '3 registros duplicados não mesclados' }],
  };
  const resultadoDup = prismaValidator.validarFluxoPrisma2020(fluxoComDuplicatas);
  assert.strictEqual(resultadoDup.valido, true, 'Duplicatas pendentes são aviso, não erro');
  assert(
    resultadoDup.avisos.some((a) => a.codigo === 'DUPLICATAS_PENDENTES'),
    'Aviso de duplicatas pendentes deve ser preservado'
  );
  console.log('✓ 5. Duplicatas pendentes geram aviso, não erro de validação');

  // ------------------------------------------------------------------
  // 6. Validação de métricas para SVG
  // ------------------------------------------------------------------
  const metricasSvgValidas = {
    identificados: 120,
    duplicatasRemovidas: 20,
    triados: 100,
    excluidos: 35,
    buscados: 65,
    naoRecuperados: 5,
    avaliados: 60,
    excluidosTextoCompleto: 25,
    motivosTextoCompleto: { 'Delineamento inadequado': 20, 'Resultado não reportado': 5 },
    incluidos: 35,
  };
  const resSvg = prismaValidator.validarMetricasSvg(metricasSvgValidas);
  assert.strictEqual(resSvg.valido, true, 'Métricas para SVG válidas devem ser aprovadas');
  assert.strictEqual(
    resSvg.caixasObrigatorias.length > 0,
    true,
    'Deve listar caixas obrigatórias do SVG'
  );
  console.log('✓ 6. Métricas para SVG são validadas');

  // Métricas SVG incompletas
  const metricasSvgIncompletas = { identificados: 120 }; // faltando muitas
  const resSvgInc = prismaValidator.validarMetricasSvg(metricasSvgIncompletas);
  assert.strictEqual(resSvgInc.valido, false, 'Métricas incompletas para SVG devem ser rejeitadas');
  console.log('✓ 7. Métricas incompletas para SVG são rejeitadas');

  // ------------------------------------------------------------------
  // 8. Relatório de conformidade em JSON
  // ------------------------------------------------------------------
  const relatorio = prismaValidator.gerarRelatorioConformidade(fluxoValido);
  assert.strictEqual(typeof relatorio, 'object', 'Relatório deve ser um objeto');
  assert.strictEqual(relatorio.valido, true);
  assert(
    relatorio.versaoPrisma === '2020' || relatorio.referencia === 'PRISMA 2020',
    'Deve referenciar PRISMA 2020'
  );
  assert(Array.isArray(relatorio.caixasValidadas), 'Deve listar caixas validadas');
  console.log('✓ 8. Relatório de conformidade JSON gerado');

  // ------------------------------------------------------------------
  // 9. Validação contra referências da biblioteca (integração com prisma2020.mjs)
  // ------------------------------------------------------------------
  const prisma2020 = await import('../src/lib/analysis/prisma2020.mjs');
  const { calcularFluxoPrisma2020 } = prisma2020;

  const refs = [
    {
      id: 'r1',
      status: 'descartada',
      faseExclusao: 'triagem',
      motivoExclusao: 'População diferente',
    },
    {
      id: 'r2',
      status: 'descartada',
      faseExclusao: 'texto_completo',
      motivoExclusao: 'Delineamento inadequado',
    },
    { id: 'r3', status: 'consultada', incluidaRevisao: true },
    { id: 'r4', status: 'citada', incluidaRevisao: true },
    { id: 'r5', status: 'a_ler' },
  ];
  const fluxoDaBiblioteca = calcularFluxoPrisma2020({ refs });
  const resIntegracao = prismaValidator.validarFluxoPrisma2020(fluxoDaBiblioteca);
  assert.strictEqual(
    resIntegracao.valido,
    true,
    'Fluxo gerado por prisma2020.mjs deve passar na validação formal'
  );
  console.log('✓ 9. Integração com src/lib/prisma2020.mjs validada');

  console.log('TODOS OS TESTES DE VALIDAÇÃO PRISMA 2020 PASSARAM!');
}

runTests().catch((err) => {
  console.error('FALHOU:', err);
  process.exit(1);
});
