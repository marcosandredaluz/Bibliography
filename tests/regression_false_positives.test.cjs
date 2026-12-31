'use strict';

const assert = require('assert');
const { detectarAcrostico } = require('./../electron/audit/detectors/acrostic_detector.cjs');
const { classificarFonte } = require('./../electron/audit/detectors/gray_source_classifier.cjs');
const {
  reconciliarIntraDocumento,
} = require('../electron/analysis/document/intra_doc_reconciler.cjs');
const auditor = require('../electron/audit/auditores/auditor.cjs');

async function run() {
  console.log(
    '--- TESTES DE REGRESSÃO: FALSOS POSITIVOS (ACRÓSTICOS, NOMES PRÓPRIOS E FONTES CINZAS) ---'
  );

  // Caso 1: Título com acróstico PACHAMAMA -> JORNADA, PACIENTE, COM, MAMA não podem gerar alerta de sigla
  {
    const acr = detectarAcrostico(
      'Patient-centered breAst Cancer HeAlth Monitoring And care pathway MAnagement',
      'PACHAMAMA'
    );
    assert.strictEqual(acr.ehAcrostico, true, 'Deve reconhecer PACHAMAMA como acróstico');
    assert(acr.confianca >= 0.9, `Confiança esperada >= 0.9, obtido ${acr.confianca}`);

    const resIntra = reconciliarIntraDocumento({
      paragrafosCorpo: [
        {
          numParagrafo: 1,
          numLinha: 1,
          secao: 'CAPA',
          texto:
            'Projeto PACHAMAMA: Patient-centered breAst Cancer HeAlth Monitoring And care pathway MAnagement.',
        },
        {
          numParagrafo: 2,
          numLinha: 2,
          secao: 'TÍTULO',
          texto: 'PACHAMAMA: JORNADA do PACIENTE COM câncer de MAMA na atenção especializada.',
        },
      ],
    });
    const siglas = resIntra.alertasSiglas.map((a) => a.sigla);
    for (const s of ['PACHAMAMA', 'JORNADA', 'PACIENTE', 'COM', 'MAMA']) {
      assert.strictEqual(
        siglas.includes(s),
        false,
        `Sigla/palavra "${s}" não deve gerar alerta (obtido: ${JSON.stringify(siglas)})`
      );
    }
    console.log(
      '✓ 1. Acróstico PACHAMAMA e palavras destacadas (JORNADA, PACIENTE, COM, MAMA) sem falso positivo.'
    );
  }

  // Caso 2: Nome próprio "Global Burden of Disease" -> GBD não gera alerta de sigla indefinida
  {
    const acrGbd = detectarAcrostico('Global Burden of Disease', 'GBD');
    assert.strictEqual(
      acrGbd.ehAcrostico,
      true,
      'Global Burden of Disease deve validar GBD por acróstico'
    );

    const resIntra = reconciliarIntraDocumento({
      paragrafosCorpo: [
        {
          numParagrafo: 1,
          numLinha: 1,
          secao: '1 INTRODUÇÃO',
          texto:
            'Os dados do estudo Global Burden of Disease orientam a análise. Segundo o GBD, a incidência cresceu.',
        },
      ],
    });
    const siglas = resIntra.alertasSiglas.map((a) => a.sigla);
    assert.strictEqual(
      siglas.includes('GBD'),
      false,
      `GBD não deve gerar falso positivo (obtido: ${JSON.stringify(siglas)})`
    );
    console.log('✓ 2. Nome próprio "Global Burden of Disease" valida GBD sem falso positivo.');
  }

  // Caso 3: "National Library of Medicine" -> NATIONAL, LIBRARY, MEDICINE não geram alerta
  {
    const resIntra = reconciliarIntraDocumento({
      paragrafosCorpo: [
        {
          numParagrafo: 1,
          numLinha: 1,
          secao: '2 MÉTODOS',
          texto:
            'A busca seguiu os descritores da NATIONAL LIBRARY OF MEDICINE e os perfis do IHE para interoperabilidade.',
        },
      ],
    });
    const siglas = resIntra.alertasSiglas.map((a) => a.sigla);
    for (const s of ['NATIONAL', 'LIBRARY', 'MEDICINE', 'IHE']) {
      assert.strictEqual(
        siglas.includes(s),
        false,
        `"${s}" não deve gerar falso positivo (obtido: ${JSON.stringify(siglas)})`
      );
    }
    console.log('✓ 3. "NATIONAL LIBRARY OF MEDICINE" e "IHE" não geram falso positivo.');
  }

  // Caso 4: COSO (2017) -> framework institucional, classificado como fonte cinza (não erro de integridade)
  {
    const refCoso =
      'COMMITTEE OF SPONSORING ORGANIZATIONS OF THE TREADWAY COMMISSION (COSO). Enterprise Risk Management: Integrating with Strategy and Performance. Jersey City: AICPA, 2017.';
    const cls = classificarFonte(refCoso);
    assert.notStrictEqual(cls.tipo, 'artigo_periodico');
    assert.strictEqual(cls.temDOIEsperado, false);
    assert.strictEqual(cls.categoriaErro, 'fonte_cinza');

    const auditCoso = await auditor.auditarManuscrito({
      texto: `INTRODUÇÃO\nA governança segue o modelo institucional (COSO, 2017).\n\nREFERÊNCIAS\n${refCoso}`,
      biblioteca: { raiz: '', refs: new Map() },
      buscarEBaixar: false,
      somenteLeitura: true,
    });
    const mapped = auditCoso.refsMapeadas[0];
    assert.notStrictEqual(mapped.statusAutenticidade, 'suspeita_ia_fantasma');
    console.log(
      `✓ 4. COSO (2017) classificado como ${cls.tipo} / ${mapped.statusAutenticidade} (sem erro de integridade).`
    );
  }

  // Caso 5: NIELSEN (1994) -> página web, não artigo acadêmico com DOI esperado
  {
    const refNielsen =
      'NIELSEN, J. 10 Usability Heuristics for User Interface Design. Nielsen Norman Group, 1994. Disponível em: https://www.nngroup.com/articles/ten-usability-heuristics/. Acesso em: 10 out. 2026.';
    const cls = classificarFonte(refNielsen);
    assert.strictEqual(cls.tipo, 'pagina_web');
    assert.strictEqual(cls.temDOIEsperado, false);
    assert.strictEqual(cls.categoriaErro, 'fonte_cinza');

    const auditNielsen = await auditor.auditarManuscrito({
      texto: `INTRODUÇÃO\nAs heurísticas clássicas foram aplicadas (NIELSEN, 1994).\n\nREFERÊNCIAS\n${refNielsen}`,
      biblioteca: { raiz: '', refs: new Map() },
      buscarEBaixar: false,
      somenteLeitura: true,
    });
    const mapped = auditNielsen.refsMapeadas[0];
    assert.strictEqual(mapped.statusAutenticidade, 'fonte_cinza');
    console.log('✓ 5. NIELSEN (1994) classificado como pagina_web / fonte_cinza.');
  }

  // Caso 6: STARFIELD (2002) -> livro/publicação institucional UNESCO/MS, não erro de integridade
  {
    const refStarfield =
      'STARFIELD, B. Atenção primária: equilíbrio entre necessidades de saúde, serviços e tecnologia. Brasília: UNESCO, Ministério da Saúde, 2002. 726 p.';
    const cls = classificarFonte(refStarfield);
    assert.strictEqual(cls.tipo, 'livro');
    assert.strictEqual(cls.temDOIEsperado, false);
    assert.strictEqual(cls.categoriaErro, 'fonte_cinza');

    const auditStarfield = await auditor.auditarManuscrito({
      texto: `INTRODUÇÃO\nOs atributos da atenção primária seguem a formulação clássica (STARFIELD, 2002).\n\nREFERÊNCIAS\n${refStarfield}`,
      biblioteca: { raiz: '', refs: new Map() },
      buscarEBaixar: false,
      somenteLeitura: true,
    });
    const mapped = auditStarfield.refsMapeadas[0];
    assert.notStrictEqual(mapped.statusAutenticidade, 'suspeita_ia_fantasma');
    console.log(
      `✓ 6. STARFIELD (2002) classificado como ${cls.tipo} / ${mapped.statusAutenticidade} (sem erro de integridade).`
    );
  }

  console.log('\n🎉 TODOS OS 6 CASOS DE REGRESSÃO PASSARAM SEM FALSOS POSITIVOS!');
}

run().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
