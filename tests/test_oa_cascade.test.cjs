'use strict';

const assert = require('assert');
const { OaHttpClient } = require('../electron/search/oa_http_client.cjs');
const {
  validarArquivoTextoCompleto,
  normalizarDoi,
} = require('../electron/search/oa_validator.cjs');
const { buscarTextoCompletoAberto } = require('../electron/search/oa_cascade.cjs');

async function runTests() {
  console.log('=== Testes de Aceitação: Módulo de Busca de Texto Completo em Acesso Aberto ===');

  // 1. Normalização de DOI
  assert.strictEqual(
    normalizarDoi('https://doi.org/10.1001/JAMANetworkOpen.2023.3572'),
    '10.1001/jamanetworkopen.2023.3572'
  );
  assert.strictEqual(normalizarDoi('doi:10.2196/jmir.8775'), '10.2196/jmir.8775');
  console.log('✓ 1. Normalização de DOI validada');

  // 2. Simulação de HTTP 429 com Retry-After e recuperação sem marcar como fechado
  let tentativas = 0;
  const mockFetch429 = async (url) => {
    if (url.includes('crossref.org')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          message: {
            title: ['Telemonitoring for Hypertension'],
            author: [{ family: 'Steitz' }],
          },
        }),
      };
    }
    if (url.includes('ebi.ac.uk/europepmc') && url.includes('search')) {
      tentativas++;
      if (tentativas === 1) {
        return {
          ok: false,
          status: 429,
          headers: { get: (h) => (h.toLowerCase() === 'retry-after' ? '0' : null) },
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          resultList: {
            result: [{ pmcid: 'PMC9999999', isOpenAccess: 'Y' }],
          },
        }),
      };
    }
    if (url.includes('fullTextXML')) {
      return {
        ok: true,
        status: 200,
        url,
        headers: { get: () => 'application/xml' },
        text: async () =>
          `<article><front><article-meta><article-id pub-id-type="doi">10.1001/jamanetworkopen.2023.3572</article-id><title-group><article-title>Telemonitoring for Hypertension</article-title></title-group><contrib-group><contrib><name><surname>Steitz</surname></name></contrib></contrib-group></article-meta></front><body><p>${'Texto completo validado. '.repeat(120)}</p></body></article>`,
      };
    }
    return { ok: false, status: 404, headers: { get: () => null } };
  };

  const res429 = await buscarTextoCompletoAberto('10.1001/jamanetworkopen.2023.3572', {
    email: 'teste@exemplo.org',
    fetchImpl: mockFetch429,
  });
  assert.strictEqual(tentativas, 2, 'Deve tentar novamente após 429');
  assert.strictEqual(res429.status, 'aberto_validado');
  assert.strictEqual(res429.nivelConferencia, 'texto completo da versão publicada');
  console.log('✓ 2. Simulação HTTP 429 com Retry-After e recuperação validada');

  // 3. Validação de preprint vs artigo publicado (Tomazelli 2023 / SciELOPreprints)
  const valPreprint = validarArquivoTextoCompleto({
    buffer: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5000, 'a')]),
    primeiraPaginaTexto:
      'SciELO Preprints - Este documento é um preprint. 10.1590/S2237-96222023000200009 Tomazelli',
    doi: '10.1590/S2237-96222023000200009',
    crossrefMeta: { title: ['Avaliação'], author: [{ family: 'Tomazelli' }] },
    referenciaEhPublicado: true,
  });
  assert.strictEqual(valPreprint.valido, true);
  assert.strictEqual(valPreprint.testes.versao, 'preprint');
  assert.strictEqual(valPreprint.testes.versaoDiferenteDaCitada, true);
  console.log('✓ 3. Detecção de preprint vs versão publicada validada');

  // 4. Rejeição de página HTML de login/cookies salva como .pdf
  const valLogin = validarArquivoTextoCompleto({
    buffer: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5000, 'a')]),
    primeiraPaginaTexto: 'Please enable cookies and sign in via Shibboleth institutional login.',
    doi: '10.1148/radiol.2531090138',
  });
  assert.strictEqual(valLogin.valido, false);
  console.log('✓ 4. Rejeição de página de login/cookies validada');

  // 5. Teste ao vivo dos 7 DOIs de aceitação (com rede real)
  const doisAceitacao = [
    '10.1001/jamanetworkopen.2023.3572',
    '10.2196/jmir.8775',
    '10.1007/s10488-010-0319-7',
    '10.1093/jamia/ocac007',
    '10.1590/S2237-96222023000200009',
    '10.1590/SciELOPreprints.15452',
    '10.1148/radiol.2531090138',
  ];
  for (const doi of doisAceitacao) {
    const r = await buscarTextoCompletoAberto(doi, { email: 'pesquisa@ufma.br' });
    console.log(
      `  - ${doi}: status=${r.status}, fonte=${r.fonte || '-'}, nivel=${r.nivelConferencia}`
    );
    assert(r.status && r.nivelConferencia, `Resultado válido esperado para ${doi}`);
  }
  console.log('✓ 5. Testes de aceitação dos 7 DOIs executados');
}

runTests().catch((err) => {
  console.error('FALHA:', err);
  process.exit(1);
});
