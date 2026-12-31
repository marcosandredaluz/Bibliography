'use strict';

const assert = require('assert');
const {
  extrairAutorETituloDeReferencia,
  extrairCitacoesDoCorpo,
} = require('../electron/audit/auditores/auditor.cjs');
const {
  validarConteudoPdfPertenceAReferencia,
} = require('./../electron/audit/engines/pdf_snapshot.cjs');
const {
  extrairAssinaturasIntra,
} = require('../electron/analysis/document/intra_doc_reconciler.cjs');
const {
  auditarPareamentoSimbolico,
  verificarApudOcultoNaIntroducao,
} = require('../electron/core/guard/forensic_symbolic_guard.cjs');

console.log(
  '--- TESTANDO REGRESSÃO: VANCOUVER CAIXA ALTA, PDF GUARD, IC 95% E GUARDIÃO SIMBÓLICO ---'
);

// 1. Autores Vancouver em CAIXA ALTA (pessoais vs corporativos)
const rRawla = extrairAutorETituloDeReferencia(
  'RAWLA P. Epidemiology of Prostate Cancer. World J Oncol. 2019;10(2):63-89.'
);
assert.strictEqual(rRawla.chaveAutor, 'rawla');
assert.ok(rRawla.tituloExtraido.startsWith('Epidemiology of Prostate Cancer'));

const rEvang = extrairAutorETituloDeReferencia(
  'EVANGELISTA FM, et al. Incidência, mortalidade e sobrevida do câncer de próstata em dois municípios de Mato Grosso. Rev Bras Epidemiol. 2022;25:e220016.'
);
assert.strictEqual(rEvang.chaveAutor, 'evangelista');
assert.ok(rEvang.tituloExtraido.startsWith('Incidência, mortalidade e sobrevida'));

const rShimada = extrairAutorETituloDeReferencia(
  'PEREIRA SHIMADA GD, et al. Time-to-treatment initiation in prostate cancer. Public Health. 2022;209:1-8.'
);
assert.strictEqual(rShimada.chaveAutor, 'pereirashimada');
assert.ok(rShimada.chavesAutorAlias.includes('shimada'));

const rMendonca = extrairAutorETituloDeReferencia(
  'MENDONÇA E SILVA DR, et al. Cancer stage at diagnosis during COVID-19. Semin Oncol. 2023;50:1-7.'
);
assert.strictEqual(rMendonca.chaveAutor, 'mendoncaesilva');
assert.ok(rMendonca.chavesAutorAlias.includes('silva'));

const rFiocruz = extrairAutorETituloDeReferencia(
  'FUNDAÇÃO OSWALDO CRUZ. Relatório anual de vigilância em saúde. Rio de Janeiro: Fiocruz, 2024.'
);
assert.strictEqual(rFiocruz.chaveAutor, 'fundacaooswaldocruz');

// 2. Validação forense de PDF contaminado (ato normativo trocado vs legítimo)
const textoAtaErrada =
  'Ata da Reunião Semanal de Alinhamento Técnico do Projeto de Pesquisa em Saúde Pública. '.repeat(
    20
  );
const valLeiErrada = validarConteudoPdfPertenceAReferencia(textoAtaErrada, {
  refDoc: {
    textoOriginal:
      'BRASIL. Lei nº 12.732, de 22 de novembro de 2012. Dispõe sobre o primeiro tratamento.',
  },
});
assert.strictEqual(valLeiErrada.valido, false, 'PDF de ata sem Lei 12.732 deve ser rejeitado');

const textoLeiCerta =
  'PRESIDÊNCIA DA REPÚBLICA. LEI Nº 12.732, DE 22 DE NOVEMBRO DE 2012. Dispõe sobre o primeiro tratamento de paciente com neoplasia maligna comprovada. '.repeat(
    10
  );
const valLeiCerta = validarConteudoPdfPertenceAReferencia(textoLeiCerta, {
  refDoc: {
    textoOriginal:
      'BRASIL. Lei nº 12.732, de 22 de novembro de 2012. Dispõe sobre o primeiro tratamento.',
  },
});
assert.strictEqual(valLeiCerta.valido, true, 'PDF contendo Lei 12.732 deve ser aceito');

// 3. Reconciliador intra-documento: "95% confidence intervals" não pode virar percentual 95%
const sigsAbstract = extrairAssinaturasIntra(
  'The periods were compared using prevalence ratios (PR) with 95% confidence intervals. Among treated men, 59.3% started after 60 days.'
);
assert.strictEqual(
  sigsAbstract.some((s) => s.valor === 95),
  false,
  '95% confidence intervals não deve gerar assinatura 95%'
);
assert.strictEqual(
  sigsAbstract.some((s) => s.valor === 59.3),
  true
);

// 4. Guardião Simbólico: arredondamento (23,7% vs 23,68%), tabela sem % no texto completo, NegEx por sentença e meses em apud
const alertasArred = auditarPareamentoSimbolico({
  fraseManuscrito: 'Predomínio de cirurgia (23,7%) e hormonioterapia (21,0%) (GRIPPA, 2025).',
  blocoPdf: 'Surgery accounted for 23.68% and hormone therapy for 21.01% of initial treatments.',
  posicaoRelativaNoTexto: 0.5,
});
assert.strictEqual(
  alertasArred.length,
  0,
  'Arredondamento 23,7% vs 23,68% não deve gerar divergência'
);

const alertasTabelaFull = auditarPareamentoSimbolico({
  fraseManuscrito:
    'A sobrevida em cinco anos atingiu 75,6% entre homens de 70 a 79 anos (EVANGELISTA, 2022).',
  blocoPdf:
    'A probabilidade de sobrevida específica em cinco anos foi de 79,6% (IC95%: 77,2; 81,9).',
  textoCompletoFonte: 'Table 2. 70-79 years: 22.2 75.6 (70.3-80.1) 2.43 (1.5-3.9)*. Overall 79.6%.',
  posicaoRelativaNoTexto: 0.5,
});
assert.strictEqual(
  alertasTabelaFull.length,
  0,
  '75,6% presente em tabela do PDF completo não deve gerar divergência'
);

const alertasNegExSentenca = auditarPareamentoSimbolico({
  fraseManuscrito:
    'A queda de 36% nos diagnósticos em 2020 tem magnitude próxima da descrita na Itália (31%) (MANGONE, 2024).',
  blocoPdf:
    'In 2020, there was a decline in new diagnoses of prostate cancer (-31%). However, there was no impact on surgical treatment.',
  posicaoRelativaNoTexto: 0.5,
  multiplasCitacoesNaFrase: true,
});
assert.strictEqual(
  alertasNegExSentenca.length,
  0,
  'NegEx de sentença posterior não relacionada não deve contaminar sentença de -31%'
);

assert.strictEqual(
  verificarApudOcultoNaIntroducao(
    'Trends evaluated from (January 2018-December 2020) in Quest Diagnostics.',
    0.05
  ),
  false,
  'Nome de mês (January 2018) não deve disparar falso apud'
);

// 5. Citações de tabelas sem falso positivo de "Grupo Ano Esperado"
const citsTabela = extrairCitacoesDoCorpo(['Grupo Ano Esperado (2019) Observado (2020) Diferença']);
assert.strictEqual(
  citsTabela.citacoes.length,
  0,
  'Cabeçalho de tabela Grupo Ano Esperado (2019) não deve virar citação'
);

console.log(
  '✅ TODOS OS TESTES DE REGRESSÃO (VANCOUVER CAIXA ALTA, PDF GUARD, IC 95%, GUARDIÃO) PASSARAM!'
);
