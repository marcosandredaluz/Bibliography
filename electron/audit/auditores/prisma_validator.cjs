'use strict';

/**
 * electron/prisma_validator.cjs
 *
 * Validador formal do fluxograma PRISMA 2020 (Page et al., 2021, BMJ 372:n71).
 *
 * Garante que o fluxo gerado por electron/src/lib/prisma2020.mjs (e usado em
 * electron/submission_packager.cjs) segue as fases obrigatórias do PRISMA 2020:
 * Identificação → Triagem → Relatórios → Incluídos, rejeitando fases do PRISMA 2009
 * (ex: "Elegibilidade") e verificando consistência interna das contagens.
 *
 * Módulo puro (Node.js stdlib), sem React, sem Electron.
 */

const FASES_PRISMA_2009_PROIBIDAS = [/elegibilidade/i, /eligibility/i, /fase\s*elegibilidade/i];

const CAIXAS_OBRIGATORIAS_SVG = [
  'identificados',
  'duplicatasRemovidas',
  'triados',
  'excluidos',
  'buscados',
  'naoRecuperados',
  'avaliados',
  'excluidosTextoCompleto',
  'incluidos',
];

function ehFasePrisma2009(chave) {
  return FASES_PRISMA_2009_PROIBIDAS.some((re) => re.test(String(chave)));
}

/**
 * Valida a consistência interna de um fluxo PRISMA 2020.
 *
 * Consistência esperada:
 *   avaliados = buscados - naoRecuperados
 *   excluidosTextoCompleto (ou excluidos na triagem de texto completo) <= avaliados
 *   incluídos <= avaliados - excluídosTextoCompleto (+ aguardandoDecisão)
 *
 * @param {object} fluxo - Saída de calcularFluxoPrisma2020 (src/lib/prisma2020.mjs)
 * @returns {{ valido: boolean, erros: Array, avisos: Array }}
 */
function validarFluxoPrisma2020(fluxo = {}) {
  const erros = [];
  const avisos = [];

  // 1. Detecta fases proibidas do PRISMA 2009 em qualquer nível
  function percorrerObjeto(obj, caminho = '') {
    if (!obj || typeof obj !== 'object') return;
    for (const [chave, valor] of Object.entries(obj)) {
      const caminhoAtual = caminho ? `${caminho}.${chave}` : chave;
      if (ehFasePrisma2009(chave)) {
        erros.push({
          codigo: 'FASE_PRISMA_2009_PROIBIDA',
          mensagem: `Fase "${chave}" pertence ao PRISMA 2009, não ao PRISMA 2020. Remova "${caminhoAtual}".`,
          caminho: caminhoAtual,
        });
      }
      if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
        percorrerObjeto(valor, caminhoAtual);
      }
    }
  }
  percorrerObjeto(fluxo);

  // 2. Consistência: avaliados = buscados - naoRecuperados (quando ambos informados)
  const relatorios = fluxo.relatorios || {};
  const identificacao = fluxo.identificacao || {};
  const triagem = fluxo.triagem || {};
  const incluidos = fluxo.incluidos || {};

  const buscados = Number(relatorios.buscados || 0);
  const naoRecuperados = Number(relatorios.naoRecuperados || 0);
  const avaliados = Number(relatorios.avaliados || 0);
  const excluidosTexto = Number(relatorios.excluidos || 0);
  const incluidosEstudos = Number(incluidos.estudos || 0);
  const aguardando = Number(relatorios.aguardandoDecisao || 0);

  if (buscados > 0 && naoRecuperados >= 0) {
    const avaliadosEsperado = buscados - naoRecuperados;
    if (avaliados !== avaliadosEsperado && avaliadosEsperado >= 0) {
      erros.push({
        codigo: 'CONSISTENCIA_AVALIADOS',
        mensagem: `Relatórios avaliados (${avaliados}) deve ser igual a buscados (${buscados}) menos não recuperados (${naoRecuperados}) = ${avaliadosEsperado}.`,
        esperado: avaliadosEsperado,
        atual: avaliados,
      });
    }
  }

  // 3. Incluídos não podem exceder avaliados menos excluídos no texto completo (salvo aguardando)
  const disponiveisParaInclusao = avaliados - excluidosTexto;
  if (incluidosEstudos > disponiveisParaInclusao + aguardando) {
    erros.push({
      codigo: 'CONSISTENCIA_INCLUIDOS',
      mensagem: `Estudos incluídos (${incluidosEstudos}) excedem avaliados menos excluídos no texto completo (${disponiveisParaInclusao}) mais aguardando decisão (${aguardando}).`,
    });
  }

  // 4. Avisos preservados (duplicatas pendentes, triagem pendente, elegibilidade pendente)
  if (Array.isArray(fluxo.avisos)) {
    avisos.push(...fluxo.avisos);
  }

  return {
    valido: erros.length === 0,
    erros,
    avisos,
    caixasValidadas: Object.keys(identificacao).concat(
      Object.keys(triagem),
      Object.keys(relatorios),
      Object.keys(incluidos)
    ),
    referencia: 'PRISMA 2020 (Page et al., BMJ 2021;372:n71)',
  };
}

/**
 * Valida métricas para geração do SVG do PRISMA 2020 (submission_packager.cjs).
 * Verifica que todas as caixas obrigatórias estão presentes e com valores válidos.
 *
 * @param {object} metricas - Objeto de métricas para gerarSvgPrisma2020
 * @returns {{ valido: boolean, erros: Array, caixasObrigatorias: string[] }}
 */
function validarMetricasSvg(metricas = {}) {
  const erros = [];
  const caixasObrigatorias = [];

  for (const caixa of CAIXAS_OBRIGATORIAS_SVG) {
    caixasObrigatorias.push(caixa);
    const valor = metricas[caixa];
    if (valor === undefined || valor === null) {
      erros.push({
        codigo: 'METRICA_SVG_AUSENTE',
        mensagem: `Métrica obrigatória para o SVG ausente: "${caixa}".`,
        caixa,
      });
    } else if (!Number.isFinite(Number(valor))) {
      erros.push({
        codigo: 'METRICA_SVG_INVALIDA',
        mensagem: `Métrica "${caixa}" deve ser numérica finita, encontrado: ${valor}.`,
        caixa,
        valor,
      });
    }
  }

  // Consistência lógica mínima para o SVG
  const identificados = Number(metricas.identificados || 0);
  const duplicatas = Number(metricas.duplicatasRemovidas || 0);
  const triados = Number(metricas.triados || 0);
  if (triados > identificados) {
    erros.push({
      codigo: 'METRICA_SVG_TRIADOS_EXCEDEM_IDENTIFICADOS',
      mensagem: `Triados (${triados}) não podem exceder identificados (${identificados}).`,
    });
  }

  return {
    valido: erros.length === 0,
    erros,
    caixasObrigatorias,
  };
}

/**
 * Gera um relatório de conformidade PRISMA 2020 em formato JSON (puro).
 * Adequado para incluir no pacote de submissão ou para auditoria externa.
 *
 * @param {object} fluxo - Saída de calcularFluxoPrisma2020
 * @returns {object}
 */
function gerarRelatorioConformidade(fluxo = {}) {
  const validacao = validarFluxoPrisma2020(fluxo);
  const identificacao = fluxo.identificacao || {};
  const triagem = fluxo.triagem || {};
  const relatorios = fluxo.relatorios || {};
  const incluidos = fluxo.incluidos || {};

  return {
    versaoPrisma: '2020',
    referencia: 'Page MJ et al. The PRISMA 2020 statement. BMJ 2021;372:n71.',
    geradoEm: new Date().toISOString(),
    valido: validacao.valido,
    totalErros: validacao.erros.length,
    totalAvisos: validacao.avisos.length,
    erros: validacao.erros,
    avisos: validacao.avisos,
    caixasValidadas: validacao.caixasValidadas,
    resumo: {
      identificados: identificacao.registrosIdentificados ?? 0,
      duplicatasRemovidas: identificacao.duplicatasRemovidas ?? 0,
      triados: triagem.registrosTriados ?? 0,
      excluidosTriagem: triagem.registrosExcluidos ?? 0,
      buscados: relatorios.buscados ?? 0,
      naoRecuperados: relatorios.naoRecuperados ?? 0,
      avaliados: relatorios.avaliados ?? 0,
      excluidosTextoCompleto: relatorios.excluidos ?? 0,
      incluidos: incluidos.estudos ?? 0,
      citadosNoManuscrito: fluxo.citadosNoManuscrito ?? 0,
    },
  };
}

module.exports = {
  validarFluxoPrisma2020,
  validarMetricasSvg,
  gerarRelatorioConformidade,
  FASES_PRISMA_2009_PROIBIDAS,
  CAIXAS_OBRIGATORIAS_SVG,
};
