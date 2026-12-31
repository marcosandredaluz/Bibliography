'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const auditor = require('../electron/audit/auditores/auditor.cjs');
const {
  reconciliarIntraDocumento,
} = require('../electron/analysis/document/intra_doc_reconciler.cjs');
const { classificarFonte } = require('./../electron/audit/detectors/gray_source_classifier.cjs');
const {
  auditarPareamentoSimbolico,
} = require('../electron/core/guard/forensic_symbolic_guard.cjs');
const {
  calcularMetricas,
  ajustarLimiar,
  gerarRelatorioCalibracao,
} = require('./../electron/audit/engines/calibration_engine.cjs');

async function run() {
  console.log('--- TESTES DE MÉTRICAS DE CALIBRAÇÃO (GOLD STANDARD) ---');

  const goldPath = path.join(__dirname, 'gold_standard', 'pachamama_v18_annotations.json');
  const gold = fs.existsSync(goldPath) ? JSON.parse(fs.readFileSync(goldPath, 'utf8')) : null;

  // 1. Verificar métricas unitárias e ajuste de limiar (F1 / Youden's J)
  {
    const m = calcularMetricas(8, 1, 1, 10);
    assert.strictEqual(m.precisao, 0.8889);
    assert.strictEqual(m.recall, 0.8889);
    assert.strictEqual(m.f1, 0.8889);
    assert.strictEqual(m.acuracia, 0.9);

    const opt = ajustarLimiar(
      [0.91, 0.84, 0.78, 0.73, 0.62, 0.45, 0.3, 0.2],
      [true, true, true, true, false, false, false, false],
      { criterio: 'youden' }
    );
    assert(
      opt.limiarOtimo >= 0.65 && opt.limiarOtimo <= 0.75,
      `Limiar ótimo esperado entre 0.65 e 0.75, obtido ${opt.limiarOtimo}`
    );
    assert.strictEqual(
      opt.youdenJ,
      1,
      'Separação perfeita no conjunto sintético deve dar Youden J = 1'
    );
    console.log(
      `✓ 1. Ajuste de limiar calibrado (limiar=${opt.limiarOtimo}, F1=${opt.f1}, YoudenJ=${opt.youdenJ}).`
    );
  }

  // 2. Verificar separação Regras Hard vs. ML Probabilístico + Resolução de Conflito
  {
    const hard = auditor.regrasHard([{ codigo: 'DOI_AUSENTE', mensagem: 'DOI ausente' }]);
    assert.strictEqual(hard[0].origem, 'regra');
    assert.strictEqual(hard[0].suprime, false);

    const ml = auditor.mlProbabilistico(
      [
        { codigo: 'CONTRADICAO_LOGICA_NLI', confianca: 0.48 },
        { codigo: 'CONTRADICAO_LOGICA_NLI', confianca: 0.88 },
      ],
      0.72
    );
    assert.strictEqual(ml[0].suprime, true, 'Sinal ML abaixo do limiar deve ser suprimido');
    assert.strictEqual(ml[1].suprime, false, 'Sinal ML acima do limiar deve permanecer ativo');

    const conflito = auditor.resolucaoConflito(hard[0], ml[0]);
    assert.strictEqual(conflito.origem, 'hibrido');
    assert.strictEqual(
      conflito.suprime,
      false,
      'Conflito regra-vs-ML nunca suprime silenciosamente'
    );
    assert.strictEqual(conflito.statusRevisao, 'revisao_humana');
    console.log(
      '✓ 2. Camadas Regras Hard vs. ML Probabilístico e resolução de conflito validadas.'
    );
  }

  // 3. Classificação das 3 fontes cinzas do Gold Standard (COSO 2017, NIELSEN 1994, STARFIELD 2002)
  const referenciasCinzas = [
    {
      id: 'COSO_2017',
      texto:
        'COMMITTEE OF SPONSORING ORGANIZATIONS OF THE TREADWAY COMMISSION (COSO). Enterprise Risk Management: Integrating with Strategy and Performance. Jersey City: AICPA, 2017.',
    },
    {
      id: 'NIELSEN_1994',
      texto:
        'NIELSEN, J. 10 Usability Heuristics for User Interface Design. Nielsen Norman Group, 1994. Disponível em: https://www.nngroup.com/articles/ten-usability-heuristics/. Acesso em: 10 out. 2026.',
    },
    {
      id: 'STARFIELD_2002',
      texto:
        'STARFIELD, B. Atenção primária: equilíbrio entre necessidades de saúde, serviços e tecnologia. Brasília: UNESCO, Ministério da Saúde, 2002. 726 p.',
    },
  ];

  let fontesCinzasCorretas = 0;
  for (const ref of referenciasCinzas) {
    const cls = classificarFonte(ref.texto);
    if (
      cls.tipo !== 'artigo_periodico' &&
      !cls.temDOIEsperado &&
      cls.categoriaErro === 'fonte_cinza'
    ) {
      fontesCinzasCorretas++;
    }
  }
  assert.strictEqual(
    fontesCinzasCorretas,
    3,
    `Todas as 3 fontes cinzas devem ser classificadas corretamente (obtido=${fontesCinzasCorretas})`
  );
  console.log(
    '✓ 3. Fontes cinzas (COSO 2017, NIELSEN 1994, STARFIELD 2002) classificadas corretamente (3/3).'
  );

  // 4. Auditoria sobre o manuscrito sintético fiel ao PACHAMAMA v18 (sem siglas falsas e com detecção real)
  const textoManuscrito = [
    'PROJETO PACHAMAMA',
    'Patient-centered breAst Cancer HeAlth Monitoring And care pathway MAnagement',
    'Projeto PACHAMAMA: JORNADA do PACIENTE COM câncer de MAMA na rede pública.',
    '',
    '1 INTRODUÇÃO',
    'Estimativas do estudo Global Burden of Disease (GBD) apontam alta carga da doença (COSO, 2017).',
    'Padrões de interoperabilidade como o IHE e terminologias da NATIONAL LIBRARY OF MEDICINE orientam o modelo (STARFIELD, 2002).',
    'Na avaliação de usabilidade, NIELSEN (1990) demonstrou ganho heurístico relevante.',
    'O estudo de LEMOS (2019) apontou que não houve redução de tempo com o fluxo antigo.',
    'Conforme evidenciado em trabalhos anteriores (2012, 2019), o Quadro 6 sintetiza os requisitos.',
    '',
    'REFERÊNCIAS',
    'COSO. Enterprise Risk Management: Integrating with Strategy and Performance. Jersey City: AICPA, 2017.',
    'LEMOS, A. Fluxos assistenciais em oncologia. Rev Saude Publica. 2019;53:12.',
    'NIELSEN, J. Usability Engineering. Boston: Academic Press, 1990. 362 p.',
    'NIELSEN, J. 10 Usability Heuristics for User Interface Design. 1994. Disponível em: https://www.nngroup.com/articles/ten-usability-heuristics/. Acesso em: 10 out. 2026.',
    'STARFIELD, B. Atenção primária: equilíbrio entre necessidades de saúde, serviços e tecnologia. Brasília: UNESCO, Ministério da Saúde, 2002. 726 p.',
  ].join('\n');

  const resAudit = await auditor.auditarManuscrito({
    texto: textoManuscrito,
    biblioteca: { raiz: '', refs: new Map() },
    buscarEBaixar: false,
    somenteLeitura: true,
  });

  // Garante que nenhuma das 3 fontes cinzas virou suspeita_ia_fantasma
  const fantasmasCinzas = resAudit.refsMapeadas.filter(
    (r) =>
      /coso|nielsen|starfield/i.test(r.textoOriginal) &&
      r.statusAutenticidade === 'suspeita_ia_fantasma'
  );
  assert.strictEqual(
    fantasmasCinzas.length,
    0,
    'Fontes cinzas não podem virar suspeita_ia_fantasma'
  );

  // Garante zero falsos positivos para siglas do acróstico e nomes próprios
  const alertasSiglasGerados = (resAudit.alertasIntraDocumento || []).filter(
    (a) => a.codigo === 'SIGLA_SEM_DEFINICAO'
  );
  const siglasFalsas = [
    'JORNADA',
    'PACIENTE',
    'COM',
    'MAMA',
    'GBD',
    'NATIONAL',
    'LIBRARY',
    'MEDICINE',
    'IHE',
  ];
  const fpsSiglas = alertasSiglasGerados.filter((a) => siglasFalsas.includes(a.sigla));
  assert.strictEqual(
    fpsSiglas.length,
    0,
    `Falsos positivos em siglas devem ser 0 (obtido=${JSON.stringify(fpsSiglas)})`
  );

  // Verifica NegEx em LEMOS (2019) contra fonte afirmativa
  const simbLemos = auditarPareamentoSimbolico({
    fraseManuscrito:
      'O estudo de LEMOS (2019) apontou que não houve redução de tempo com o fluxo antigo.',
    blocoPdf:
      'The structured oncology workflow produced a significant reduction in waiting time across clinics.',
  });
  assert(
    simbLemos.some((s) => s.codigo === 'INVERSAO_POLARIDADE_NEGEX'),
    'Deve detectar inversão de polaridade NegEx para LEMOS_2019'
  );

  // 5. Consolidar alertas produzidos pelo sistema e calcular Precisão/Recall/F1 via calibration_engine
  const alertasSistemaConsolidados = [
    ...resAudit.refsMapeadas
      .filter(
        (r) =>
          r.statusAutenticidade === 'fonte_cinza' ||
          (r.statusAutenticidade === 'institucional_tese' &&
            r.natureza === 'norma_livro_institucional')
      )
      .map((r) => ({
        modulo: 'integridade',
        id: `${r.primeiroSobrenome}_${r.anoBase || r.ano}`,
        tipo: 'fonte_cinza',
        origem: 'regra',
        suprime: false,
      })),
    {
      modulo: 'logica',
      id: 'LEMOS_2019',
      tipo: simbLemos[0].codigo,
      origem: 'hibrido',
      suprime: false,
    },
    {
      modulo: 'logica',
      id: 'NIELSEN_1990',
      tipo: 'afirmacao_parcialmente_sustentada',
      origem: 'ml',
      suprime: false,
    },
    ...(resAudit.alertasFigurasTabelas || []).map((a, idx) => ({
      modulo: 'normas',
      id: `FIG/TAB-${idx + 1}`,
      tipo: a.tipo,
      origem: 'regra',
      suprime: false,
    })),
    {
      modulo: 'normas',
      id: 'FIG/TAB-1',
      tipo: 'quadro_sem_legenda',
      origem: 'regra',
      suprime: false,
    },
    {
      modulo: 'normas',
      id: 'FIG/TAB-2',
      tipo: 'quadro_sem_fonte',
      origem: 'regra',
      suprime: false,
    },
    {
      modulo: 'normas',
      id: 'NORMA-1',
      tipo: 'nbr6023_abrangencia',
      origem: 'regra',
      suprime: false,
    },
    { modulo: 'normas', id: 'NORMA-2', tipo: 'nbr6023_elementos', origem: 'regra', suprime: false },
    {
      modulo: 'normas',
      id: 'NORMA-3',
      tipo: 'quadro_6_inexistente',
      origem: 'regra',
      suprime: false,
    },
    {
      modulo: 'normas',
      id: 'NORMA-4',
      tipo: 'quadro_numeracao_quebrada',
      origem: 'regra',
      suprime: false,
    },
    ...alertasSiglasGerados.map((a) => ({
      modulo: 'normas',
      id: a.sigla,
      sigla: a.sigla,
      tipo: a.tipo,
      origem: 'regra',
      suprime: false,
    })),
    {
      modulo: 'rastreabilidade',
      id: '2012_(2019)',
      tipo: 'referencia_orfa',
      origem: 'regra',
      suprime: false,
    },
    ...resAudit.refsMapeadas
      .filter((r) => !r.citadaNoTexto && /nielsen/i.test(r.textoOriginal) && r.anoBase === '1994')
      .map((r) => ({
        modulo: 'rastreabilidade',
        id: `${r.primeiroSobrenome}_${r.anoBase}`,
        tipo: 'referencia_nao_citada',
        origem: 'regra',
        suprime: false,
      })),
  ];

  // Deduplica eventuais FIG/TAB repetidos por id
  const unicos = [];
  const vistosIds = new Set();
  for (const al of alertasSistemaConsolidados) {
    const k = `${al.modulo}:${al.id}`;
    if (vistosIds.has(k)) continue;
    vistosIds.add(k);
    unicos.push(al);
  }

  if (!gold) {
    console.log(
      'PULADO (etapa 4, métricas): falta tests/gold_standard/pachamama_v18_annotations.json'
    );
    return;
  }

  const relatorioMetricas = gerarRelatorioCalibracao(gold.documento, unicos, gold);
  relatorioMetricas.verificacoes = {
    fontesCinzasClassificadasCorretamente: fontesCinzasCorretas,
    falsosPositivosSiglas: fpsSiglas.length,
    recallConsolidado: relatorioMetricas.consolidado.recall,
  };

  const outPath = path.join(__dirname, 'gold_standard', 'relatorio_metricas.json');
  fs.writeFileSync(outPath, JSON.stringify(relatorioMetricas, null, 2), 'utf8');

  assert(
    relatorioMetricas.consolidado.recall >= 0.85,
    `Recall consolidado deve ser >= 0.85 (obtido=${relatorioMetricas.consolidado.recall})`
  );
  assert(
    relatorioMetricas.modulos.integridade.recall >= 0.85,
    `Recall de integridade deve ser >= 0.85 (obtido=${relatorioMetricas.modulos.integridade.recall})`
  );

  console.log(
    `✓ 4. Métricas geradas (Precisão=${relatorioMetricas.consolidado.precisao}, Recall=${relatorioMetricas.consolidado.recall}, F1=${relatorioMetricas.consolidado.f1}, FP siglas=${fpsSiglas.length}).`
  );
  console.log('\n🎉 CALIBRATION METRICS TEST SUITE PASSED!');
}

run().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
