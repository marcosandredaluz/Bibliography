/**
 * tests/test_fase1_estabilizacao_auditoria.test.cjs
 *
 * Fase 1 (TDD): testes escritos antes da implementacao para:
 * 1. pythonBridge / pdf_snapshot: modoRapido evita spawn repetido de python -c quando servidor FastAPI esta offline.
 * 2. auditor.cjs: extracao paralela de PDFs locais na Etapa 2A sem re-extracao redundante na Etapa 2B.
 * 3. semantic_onnx.cjs / worker: suporte a nliBatch e opcoes de topN no Bi-Encoder sem alterar vereditos.
 * 4. intra_doc_reconciler.cjs: siglas compostas hifenizadas (ex.: SISCAN-API, HL7-FHIR) e definicao por aposto.
 * 5. auditor.cjs: pareamento ABNT de entrada pelo titulo com reticencias (ex.: Descritores..., 2026) sem conflito D-E.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const bridge = require('../electron/core/pythonBridge.cjs');
const { extrairTextoPdfNoNode } = require('./../electron/audit/engines/pdf_snapshot.cjs');
const {
  reconciliarIntraDocumento,
} = require('../electron/analysis/document/intra_doc_reconciler.cjs');
const auditor = require('../electron/audit/auditores/auditor.cjs');
const semanticOnnx = require('../electron/search/semantic_onnx.cjs');

const PDF_BANCADA = path.join(
  __dirname,
  'bancada',
  'corpus',
  'reais',
  'reais',
  'elife-00003_limpo.pdf'
);

const casos = [];
function caso(nome, fn) {
  casos.push({ nome, fn });
}

caso(
  '1. pythonBridge com apenasServidorAtivo=true retorna null rapido sem spawn quando servidor esta offline',
  async () => {
    if (!fs.existsSync(PDF_BANCADA)) return;
    const t0 = Date.now();
    const res = await bridge.extrairLayoutPdfComBackend(PDF_BANCADA, { apenasServidorAtivo: true });
    const dt = Date.now() - t0;
    assert.strictEqual(
      res,
      null,
      'Com servidor FastAPI offline e apenasServidorAtivo=true, deve retornar null'
    );
    assert.ok(dt < 1500, `Nao deve disparar subprocesso python lento (levou ${dt}ms)`);

    const t1 = Date.now();
    const txt = await extrairTextoPdfNoNode(PDF_BANCADA, { maxChars: 50000, modoRapido: true });
    const dtPdf = Date.now() - t1;
    assert.ok(
      txt.includes('Augusto LA, Decottignies P'),
      'modoRapido deve extrair texto completo via pdfjs'
    );
    assert.ok(dtPdf < 3000, `Extracao via pdfjs em modoRapido deve ser rapida (levou ${dtPdf}ms)`);
  }
);

caso(
  '2. intra_doc_reconciler reconhece siglas compostas hifenizadas com partes ja definidas e aposto explicativo',
  () => {
    const paragrafos = [
      {
        numParagrafo: 1,
        numLinha: 1,
        secao: 'LISTA DE SIGLAS',
        ehCelulaTabela: true,
        texto: 'SISCAN',
      },
      {
        numParagrafo: 2,
        numLinha: 2,
        secao: 'LISTA DE SIGLAS',
        ehCelulaTabela: true,
        texto: 'Sistema de Informação do Câncer',
      },
      {
        numParagrafo: 3,
        numLinha: 3,
        secao: '1 INTRODUÇÃO',
        texto:
          'Para essa integração, o Ministério da Saúde disponibilizou o SISCAN-API, interface de programação que permite trocar dados com o HL7-FHIR.',
      },
      {
        numParagrafo: 4,
        numLinha: 4,
        secao: '1 INTRODUÇÃO',
        texto:
          'Também foi adotado o módulo XYZ-MOD, ferramenta local de validação, enquanto a sigla QWER sem definição deve continuar sendo alertada.',
      },
    ];

    const res = reconciliarIntraDocumento({ paragrafosCorpo: paragrafos });
    const siglas = res.alertasSiglas.map((a) => a.sigla);
    assert.strictEqual(
      siglas.includes('SISCAN-API'),
      false,
      `SISCAN-API nao deve gerar falso positivo (obtido: ${JSON.stringify(siglas)})`
    );
    assert.strictEqual(
      siglas.includes('HL7-FHIR'),
      false,
      `HL7-FHIR nao deve gerar falso positivo (obtido: ${JSON.stringify(siglas)})`
    );
    assert.strictEqual(
      siglas.includes('XYZ-MOD'),
      false,
      `XYZ-MOD definido por aposto nao deve gerar falso positivo (obtido: ${JSON.stringify(siglas)})`
    );
    assert.strictEqual(
      siglas.includes('QWER'),
      true,
      `Sigla realmente indefinida QWER deve continuar sendo alertada (obtido: ${JSON.stringify(siglas)})`
    );
  }
);

caso(
  '3. auditor pareia entrada pelo titulo ABNT com reticencias (Descritores..., 2026) sem conflito D-E',
  async () => {
    const texto = [
      '1 INTRODUÇÃO',
      '',
      'Na terminologia da área, interoperabilidade designa o intercâmbio automático entre sistemas (Descritores..., 2026).',
      'Outro estudo sobre políticas públicas também foi consultado (Diretrizes nacionais..., 2025).',
      '',
      'REFERÊNCIAS',
      '',
      'DESCRITORES em Ciências da Saúde: DeCS. São Paulo: BIREME/OPAS/OMS, 2026. Disponível em: https://decs.bvsalud.org/. Acesso em: 28 nov. 2026.',
      'DIRETRIZES nacionais para rastreamento organizado. Brasília: Ministério da Saúde, 2025.',
    ].join('\n');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-fase1-de-'));
    try {
      const { Biblioteca } = require('../electron/core/library.cjs');
      const bib = new Biblioteca(tmpDir);
      await bib.iniciar();

      const res = await auditor.auditarManuscrito({
        texto,
        biblioteca: bib,
        buscarEBaixar: false,
        somenteLeitura: true,
      });

      assert.strictEqual(
        res.citacoesSemReferencia.length,
        0,
        `Nao deve haver citacoes orfas: ${JSON.stringify(res.citacoesSemReferencia)}`
      );
      assert.strictEqual(
        res.errosParsingConflito.length,
        0,
        `Nao deve haver conflito D-E: ${JSON.stringify(res.errosParsingConflito)}`
      );
      const naoCitadas = res.refsMapeadas.filter((r) => !r.citadaNoTexto);
      assert.strictEqual(
        naoCitadas.length,
        0,
        `Todas as referencias devem constar como citadas: ${JSON.stringify(naoCitadas.map((r) => r.textoOriginal))}`
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
);

caso('3b. sobrenome comum em outro ano nao esconde a citacao sem referencia', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-fase1-ano-'));
  try {
    const { Biblioteca } = require('../electron/core/library.cjs');
    const bib = new Biblioteca(tmpDir);
    await bib.iniciar();
    const res = await auditor.auditarManuscrito({
      texto: [
        '1 INTRODUÇÃO',
        '',
        'A mamografia reduz a mortalidade (SILVA, 2020).',
        '',
        'REFERÊNCIAS',
        '',
        'OLIVEIRA, Cleise; SILVA, Elaine. Referência e contrarreferência. Revista de Saúde, v. 1, 2021.',
      ].join('\n'),
      biblioteca: bib,
      buscarEBaixar: false,
      somenteLeitura: true,
    });
    assert.deepStrictEqual(
      res.citacoesSemReferencia.map((c) => `${c.autor} ${c.ano}`),
      ['SILVA 2020']
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

caso(
  '4. auditor extrai PDFs locais em paralelo na Etapa 2A sem re-extracao redundante e emite progresso na consolidacao',
  async () => {
    if (!fs.existsSync(PDF_BANCADA)) return;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-fase1-pdf-'));
    try {
      const { Biblioteca } = require('../electron/core/library.cjs');
      const bib = new Biblioteca(tmpDir);
      await bib.iniciar();

      const ref = await bib.criar({
        csl: {
          type: 'article-journal',
          title: 'A conserved fungal pathway regulates stress response',
          author: [{ family: 'Augusto', given: 'L. A.' }],
          issued: { 'date-parts': [[2012]] },
          DOI: '10.7554/eLife.00003',
        },
        status: 'citada',
      });
      await bib.anexarPdf(ref.id, PDF_BANCADA);
      // Garante que textoExtraido comeca vazio para exercitar extracao em ciclo unico
      assert.ok(!bib.refs.get(ref.id).textoExtraido);

      const eventos = [];
      const texto = [
        '1 INTRODUÇÃO',
        '',
        'Estudos prévios descreveram a via conservada de resposta ao estresse celular (Augusto, 2012).',
        '',
        'REFERÊNCIAS',
        '',
        'AUGUSTO, L. A. A conserved fungal pathway regulates stress response. eLife, 2012. DOI: 10.7554/eLife.00003.',
      ].join('\n');

      const t0 = Date.now();
      const res = await auditor.auditarManuscrito({
        texto,
        biblioteca: bib,
        buscarEBaixar: false,
        somenteLeitura: false,
        onProgresso: (ev) => eventos.push({ ...ev, t: Date.now() - t0 }),
      });

      const evEtapa3 = eventos.find((e) => e.fase === 'etapa3');
      assert.ok(evEtapa3, 'Deve emitir eventos de progresso na consolidacao (etapa3)');
      assert.ok(
        evEtapa3.t < 2500,
        `Consolidacao com PDF local em modoRapido deve ser rapida (etapa3 em ${evEtapa3.t}ms)`
      );
      const refAtualizada = bib.refs.get(ref.id);
      assert.ok(
        refAtualizada.textoExtraido && refAtualizada.textoExtraido.length > 1000,
        'Deve persistir textoExtraido quando somenteLeitura=false'
      );
      assert.strictEqual(res.refsMapeadas.length, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
);

caso(
  '5. semantic_onnx suporta avaliarParesNliBatch no worker e opcoes de topN no Bi-Encoder preservando vereditos',
  async () => {
    assert.strictEqual(
      typeof semanticOnnx.avaliarParesNliBatch,
      'function',
      'semantic_onnx deve exportar avaliarParesNliBatch'
    );
    const blocos = [
      'Structured reporting improves completeness of radiology reports. Adherence to BI-RADS increased significantly.',
      'Manual transcription between systems increases error rates in primary care clinics.',
    ];
    const hipotese = 'Structured reporting improves completeness of radiology reports.';

    const batchProbs = await semanticOnnx.avaliarParesNliBatch(
      blocos.map((b) => `${b} [SEP] ${hipotese}`)
    );
    assert.ok(
      Array.isArray(batchProbs) && batchProbs.length === 2,
      'avaliarParesNliBatch deve retornar um item por par'
    );

    const resNli = await semanticOnnx.avaliarSustentacaoNliTop3(hipotese, blocos);
    if (resNli.disponivel) {
      assert.strictEqual(
        resNli.veredito,
        'entailment',
        `Esperado entailment, obtido ${resNli.veredito}`
      );
      assert.ok(resNli.avaliacoes.length === 2);
    }

    const sim = await semanticOnnx.calcularSimilaridadeSemanticaOnnx(
      hipotese,
      blocos.join(' '),
      8000,
      { topN: 6, maxBlocosRefino: 2 }
    );
    if (sim !== null) {
      assert.ok(sim >= 0.4, `Similaridade esperada >= 0.4, obtida ${sim}`);
    }
  }
);

(async () => {
  console.log('--- FASE 1 (TDD): ESTABILIZACAO DE DESEMPENHO E PRECISAO ---');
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
  try {
    await Promise.resolve(semanticOnnx.encerrarWorkerOnnx());
  } catch {
    /* ignorado propositalmente */
  }
  console.log(`${casos.length - falhas}/${casos.length} casos aprovados`);
  process.exit(falhas ? 1 : 0);
})();
