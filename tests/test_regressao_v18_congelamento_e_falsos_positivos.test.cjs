'use strict';

const assert = require('assert');
const { auditarPareamentoSimbolico } = require('./../electron/audit/engines/symbolic_guardian.cjs');
const {
  auditarFigurasETabelasDoManuscrito,
} = require('../electron/analysis/academic/figuras_tabelas_auditor.cjs');
const { gerarHtmlLaudoPericial } = require('../electron/utils/laudo_pericial_generator.cjs');
const {
  reconciliarIntraDocumento,
} = require('../electron/analysis/document/intra_doc_reconciler.cjs');
const {
  auditarEstilometriaDoManuscrito,
} = require('../electron/analysis/academic/estilometria_academica.cjs');
const semanticOnnx = require('../electron/search/semantic_onnx.cjs');

async function run() {
  console.log('--- TESTES DE REGRESSÃO: CONGELAMENTO ONNX & FALSOS POSITIVOS (TCC v18) ---');

  // 1. Guardião Simbólico: percentual por extenso em inglês ("Eighty per cent" == "80%")
  {
    const alertas = auditarPareamentoSimbolico({
      fraseManuscrito:
        'Em ressonâncias de ombro, Gassenmaier et al. (2017) verificaram que 80% dos laudos estruturados estavam completos, contra 45% dos laudos narrativos.',
      blocoPdf:
        'Eighty per cent of the SRs were fully complete without any missing key features whereas only 45% of the NRs were fully complete (p<0.001). The extraction of information was regarded to be easy in 92% of the SRs and 63% of the NRs.',
      textoCompletoFonte:
        'Eighty per cent of the SRs were fully complete without any missing key features whereas only 45% of the NRs were fully complete.',
    });
    assert.strictEqual(
      alertas.some((a) => a.codigo === 'DIVERGENCIA_NUMERICA_EXATA'),
      false,
      `Não deve acusar divergência numérica quando fonte escreve "Eighty per cent" (obtido: ${JSON.stringify(alertas)})`
    );
    console.log('✓ 1. Guardião Simbólico reconhece "Eighty per cent" == 80%.');
  }

  // 2. Quadros extensos (>22 células de tabela) não devem acusar ausência de fonte, nem duplicar no Laudo
  {
    const paragrafosQuadro = [
      {
        numParagrafo: 1,
        numLinha: 1,
        secao: '4.1 Matriz',
        texto: 'O Quadro 1 apresenta a matriz de intervenção.',
      },
      {
        numParagrafo: 2,
        numLinha: 2,
        secao: '4.1 Matriz',
        texto: 'Quadro 1: Matriz de intervenção',
      },
    ];
    for (let c = 0; c < 26; c++) {
      paragrafosQuadro.push({
        numParagrafo: 3 + c,
        numLinha: 3 + c,
        secao: '4.1 Matriz',
        ehCelulaTabela: true,
        texto: `Célula ${c + 1}`,
      });
    }
    paragrafosQuadro.push({
      numParagrafo: 29,
      numLinha: 29,
      secao: '4.1 Matriz',
      texto: 'Fonte: elaborado pelo autor (2026).',
    });

    const resFt = auditarFigurasETabelasDoManuscrito(paragrafosQuadro);
    assert.strictEqual(
      resFt.alertasFigurasTabelas.length,
      0,
      `Quadro com 26 células e Fonte após a tabela não deve gerar alertas (obtido: ${JSON.stringify(resFt.alertasFigurasTabelas)})`
    );

    // Quando há alerta legítimo de figura/tabela, não pode aparecer duplicado no HTML do laudo (FIG/TAB e NORMA)
    const alertaLegitimo = {
      tipo: 'ausencia_fonte_ilustracao',
      elementoTipo: 'quadro',
      numero: 4,
      numParagrafo: 10,
      numLinha: 20,
      secao: '4.2',
      fraseWord: 'Quadro 4: Exemplo sem fonte',
      mensagem: '❌ AUSÊNCIA DE FONTE EM QUADRO 4: falta fonte.',
    };
    const html = gerarHtmlLaudoPericial({
      totalCitacoesOcorrencias: 1,
      totalAutoresCitadosUnicos: 1,
      refsMapeadas: [],
      alertasFigurasTabelas: [alertaLegitimo],
      alertasPrecisao: [alertaLegitimo],
    });
    const ocorrenciasNoHtml = (html.match(/AUSÊNCIA DE FONTE EM QUADRO 4/g) || []).length;
    assert.strictEqual(
      ocorrenciasNoHtml,
      1,
      `Alerta de ilustração não pode aparecer duplicado como FIG/TAB e NORMA (ocorrencias=${ocorrenciasNoHtml})`
    );
    console.log(
      '✓ 2. Quadros extensos encontram Fonte após células e laudo não duplica FIG/TAB + NORMA.'
    );
  }

  // 3. Reconciliador Intra-Documento: BI-RADS hifenizado (sem RADS), Lista de Siglas (SMS) e TCC
  {
    const paragrafosSiglas = [
      {
        numParagrafo: 1,
        numLinha: 1,
        secao: 'AGRADECIMENTOS',
        texto: 'Ao meu coordenador na SMS pelo apoio.',
      },
      {
        numParagrafo: 2,
        numLinha: 2,
        secao: 'RESUMO',
        texto: 'O resumo do TCC deve contextualizar o projeto.',
      },
      {
        numParagrafo: 3,
        numLinha: 3,
        secao: 'LISTA DE SIGLAS',
        ehCelulaTabela: true,
        texto: 'SMS',
      },
      {
        numParagrafo: 4,
        numLinha: 4,
        secao: 'LISTA DE SIGLAS',
        ehCelulaTabela: true,
        texto: 'Secretaria Municipal da Saúde',
      },
      {
        numParagrafo: 5,
        numLinha: 5,
        secao: '1 INTRODUÇÃO',
        texto:
          'O laudo segue as categorias do Breast Imaging Reporting and Data System (BI-RADS), padronizando o BI-RADS.',
      },
    ];
    const resIntra = reconciliarIntraDocumento({ paragrafosCorpo: paragrafosSiglas });
    const siglas = resIntra.alertasSiglas.map((a) => a.sigla);
    assert.deepStrictEqual(
      siglas,
      [],
      `Não deve gerar falsos positivos para SMS, TCC ou RADS (obtido: ${JSON.stringify(siglas)})`
    );
    console.log(
      '✓ 3. Siglas hifenizadas (BI-RADS), Lista de Siglas (SMS) e TCC validadas sem falso positivo.'
    );
  }

  // 4. Estilometria: expressão técnica encadeada em definição não dispara redundância mecânica
  {
    const paragrafoDeCS =
      'Na terminologia da área, integração de sistemas designa os procedimentos de combinar módulos para que funcionem em conjunto, ' +
      'ao passo que interoperabilidade da informação em saúde designa o intercâmbio automático e contínuo de informação de saúde entre todos os sistemas de informação em saúde. ' +
      'Neste trabalho, o termo integração refere-se à conexão específica que não equivale à interoperabilidade entre todos os sistemas de informação em saúde.';
    const resEst = auditarEstilometriaDoManuscrito([
      { numParagrafo: 113, numLinha: 260, texto: paragrafoDeCS },
    ]);
    assert.strictEqual(
      resEst.alertasEstilometricos.some((a) => a.tipo === 'repeticao_trigramas_mecanica'),
      false,
      `Definição técnica DeCS não deve disparar repeticao_trigramas_mecanica (obtido: ${JSON.stringify(resEst.alertasEstilometricos)})`
    );
    console.log('✓ 4. Estilometria evita falso positivo em definições técnicas compostas.');
  }

  // 5. Worker ONNX: inferência real NLI não bloqueia o event loop (>200ms)
  {
    await semanticOnnx.prewarmNli();
    let maxLag = 0;
    let lastTick = Date.now();
    const hb = setInterval(() => {
      const now = Date.now();
      const lag = now - lastTick - 25;
      if (lag > maxLag) maxLag = lag;
      lastTick = now;
    }, 25);

    const resNli = await semanticOnnx.avaliarSustentacaoNliTop3(
      'The treatment significantly reduced patient mortality by half.',
      ['The clinical trial found no reduction in patient mortality compared with placebo.']
    );
    clearInterval(hb);
    assert.strictEqual(resNli.disponivel, true, 'Modelo NLI deve responder via worker');
    assert.strictEqual(
      resNli.contradicaoDetectada,
      true,
      'Deve detectar contradição real via worker'
    );
    assert(
      maxLag < 250,
      `Inferência ONNX no Worker não deve travar o event loop principal (maxLag=${maxLag}ms)`
    );
    console.log(
      `✓ 5. Worker ONNX executou inferência NLI com maxEventLoopLag=${maxLag}ms (< 250ms).`
    );
  }

  semanticOnnx.encerrarWorkerOnnx();
  console.log('\n🎉 TODOS OS TESTES DE REGRESSÃO PASSARAM COM 100% DE SUCESSO!');
}

run().catch((err) => {
  semanticOnnx.encerrarWorkerOnnx();
  console.error('FAILED:', err);
  process.exit(1);
});
