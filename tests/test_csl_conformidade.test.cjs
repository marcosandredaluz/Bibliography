/**
 * tests/test_csl_conformidade.test.cjs
 *
 * Phase 2 (TDD): CSL compliance tests (inspired by jgm/citeproc test suite, BSD-2-Clause)
 * and CSL styles/locales sync validation with mandatory CC-BY-SA-3.0 attribution preservation.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const citacoes = require('../electron/analysis/citations/citations.cjs');

const casos = [];
function caso(nome, fn) {
  casos.push({ nome, fn });
}

caso(
  '1. sync_csl.cjs valida XML CSL, exige atribuicao CC-BY-SA-3.0 e audita arquivos locais',
  async () => {
    const syncCsl = require('../scripts/sync_csl.cjs');
    assert.strictEqual(typeof syncCsl.validarXmlCsl, 'function');
    assert.strictEqual(typeof syncCsl.auditarCslLocal, 'function');
    assert.strictEqual(typeof syncCsl.sincronizarCsl, 'function');

    const recursosDir = path.join(__dirname, '..', 'resources');
    assert.ok(
      fs.existsSync(path.join(recursosDir, 'locales', 'locales-fr-FR.xml')),
      'locales-fr-FR.xml deve estar presente em resources/locales'
    );

    const audit = syncCsl.auditarCslLocal(recursosDir);
    assert.strictEqual(
      audit.erros.length,
      0,
      `Todos os CSL e locales locais devem ser validos e preservar atribuicao: ${JSON.stringify(audit.erros)}`
    );
    assert.ok(audit.totalEstilos >= 10);
    assert.ok(audit.totalLocales >= 5);

    // Rejeita estilo sem licenca/atribuicao CC-BY-SA
    const invalido = syncCsl.validarXmlCsl(
      '<style xmlns="http://purl.org/net/xbiblio/csl"><info><title>Sem Direitos</title></info></style>',
      'style'
    );
    assert.strictEqual(
      invalido.valido,
      false,
      'Deve rejeitar arquivo CSL sem tag <rights> de atribuicao'
    );

    // Teste de sincronizacao simulada com fetcher mockado preservando metadados
    const tmpDest = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-csl-sync-'));
    try {
      const sampleStyle = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" class="in-text">
  <info>
    <title>Test Style</title>
    <id>http://www.zotero.org/styles/test-style</id>
    <author><name>CSL Contributor</name></author>
    <rights license="http://creativecommons.org/licenses/by-sa/3.0/">This work is licensed under a Creative Commons Attribution-ShareAlike 3.0 License</rights>
  </info>
</style>`;
      const sampleLocale = `<?xml version="1.0" encoding="utf-8"?>
<locale xmlns="http://purl.org/net/xbiblio/csl" version="1.0" xml:lang="fr-FR">
  <info>
    <translator><name>Translator</name></translator>
    <rights license="http://creativecommons.org/licenses/by-sa/3.0/">This work is licensed under a Creative Commons Attribution-ShareAlike 3.0 License</rights>
  </info>
  <terms><term name="et-al">et al.</term></terms>
</locale>`;
      const res = await syncCsl.sincronizarCsl({
        estilos: ['test-style'],
        locales: ['fr-FR'],
        destDir: tmpDest,
        fetcher: async (url) => (url.endsWith('.csl') ? sampleStyle : sampleLocale),
      });
      assert.strictEqual(res.atualizados, 2);
      assert.ok(fs.existsSync(path.join(tmpDest, 'estilos', 'test-style.csl')));
      assert.ok(fs.existsSync(path.join(tmpDest, 'locales', 'locales-fr-FR.xml')));
      assert.ok(fs.existsSync(path.join(tmpDest, 'csl-manifest.json')));
    } finally {
      fs.rmSync(tmpDest, { recursive: true, force: true });
    }
  }
);

caso(
  '2. Conformidade CSL: ABNT autor-data, desambiguacao de ano (a/b), et al. e ABNT numerico',
  () => {
    const itens = [
      {
        id: 'silva-2024-a',
        type: 'article-journal',
        title: 'Primeiro estudo sobre atenção primária',
        author: [{ family: 'Silva', given: 'João' }],
        issued: { 'date-parts': [[2024]] },
        'container-title': 'Revista de Saúde Pública',
        volume: '58',
        page: '1-10',
        DOI: '10.11606/s1518-8787.2024058000001',
      },
      {
        id: 'silva-2024-b',
        type: 'article-journal',
        title: 'Segundo estudo sobre atenção primária',
        author: [{ family: 'Silva', given: 'João' }],
        issued: { 'date-parts': [[2024]] },
        'container-title': 'Cadernos de Saúde Pública',
        volume: '40',
        page: 'e00012324',
      },
      {
        id: 'souza-2023-etal',
        type: 'article-journal',
        title: 'Estudo multicêntrico em saúde digital',
        author: [
          { family: 'Souza', given: 'Maria' },
          { family: 'Costa', given: 'Pedro' },
          { family: 'Almeida', given: 'Lucas' },
          { family: 'Pereira', given: 'Carla' },
        ],
        issued: { 'date-parts': [[2023]] },
        'container-title': 'Ciência & Saúde Coletiva',
        volume: '28',
        issue: '4',
        page: '100-112',
      },
    ];

    const abnt = citacoes.formatar({
      itens,
      estiloId: 'associacao-brasileira-de-normas-tecnicas',
      idioma: 'pt-BR',
    });
    assert.ok(
      /SILVA,\s*2024a/i.test(abnt.citacaoTexto),
      `ABNT deve desambiguar ano com sufixo a: ${abnt.citacaoTexto}`
    );
    assert.ok(
      /2024b/i.test(abnt.citacaoTexto),
      `ABNT deve desambiguar ano com sufixo b: ${abnt.citacaoTexto}`
    );
    assert.ok(
      /SOUZA\s+et al\.,\s*2023/i.test(abnt.citacaoTexto),
      `ABNT com 4 autores deve usar et al.: ${abnt.citacaoTexto}`
    );
    assert.ok(abnt.entradas.length === 3);

    const abntNum = citacoes.formatar({
      itens,
      estiloId: 'associacao-brasileira-de-normas-tecnicas-numerico',
      idioma: 'pt-BR',
    });
    assert.ok(
      /1/.test(abntNum.citacaoTexto) && /3/.test(abntNum.citacaoTexto),
      `ABNT numerico deve enumerar chamadas: ${abntNum.citacaoTexto}`
    );
  }
);

caso(
  '3. Conformidade CSL: Vancouver e APA 7a edicao e suporte a pt-BR, en-US, es-ES e fr-FR',
  () => {
    const itens = [
      {
        id: 'item-1',
        type: 'article-journal',
        title: 'Clinical validation of digital health tools',
        author: [
          { family: 'Ferreira', given: 'Ana' },
          { family: 'Mendes', given: 'Bruno' },
        ],
        issued: { 'date-parts': [[2024]] },
        'container-title': 'The Lancet Digital Health',
        volume: '6',
        issue: '2',
        page: 'e120-e130',
        DOI: '10.1016/S2589-7500(24)00001-0',
      },
    ];

    const vanc = citacoes.formatar({ itens, estiloId: 'vancouver', idioma: 'en-US' });
    assert.strictEqual(
      vanc.citacaoTexto.trim(),
      '[1]',
      `Vancouver deve citar numericamente entre colchetes: ${vanc.citacaoTexto}`
    );
    assert.ok(
      vanc.bibliografiaTexto.includes('Ferreira A, Mendes B'),
      `Vancouver deve abreviar prenomes: ${vanc.bibliografiaTexto}`
    );

    const apa = citacoes.formatar({ itens, estiloId: 'apa', idioma: 'en-US' });
    assert.ok(
      /\(Ferreira & Mendes, 2024\)/.test(apa.citacaoTexto),
      `APA deve formatar (Autor & Autor, Ano): ${apa.citacaoTexto}`
    );

    for (const loc of ['pt-BR', 'en-US', 'es-ES', 'fr-FR']) {
      const res = citacoes.formatar({ itens, estiloId: 'apa', idioma: loc });
      assert.ok(res.bibliografiaTexto.length > 20, `Locale ${loc} deve formatar sem erros`);
    }
    const apaFr = citacoes.formatar({
      itens: [
        {
          id: 'web-fr',
          type: 'webpage',
          title: 'Sante publique',
          author: itens[0].author,
          URL: 'https://example.org',
          accessed: { 'date-parts': [[2024, 5, 1]] },
        },
      ],
      estiloId: 'apa',
      idioma: 'fr-FR',
    });
    assert.ok(
      /Consulté.*mai/i.test(apaFr.bibliografiaTexto),
      `Locale fr-FR deve aplicar termos franceses: ${apaFr.bibliografiaTexto}`
    );
  }
);

(async () => {
  console.log('--- FASE 2 (TDD): CONFORMIDADE CSL E SINCRONIZACAO ---');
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
  console.log(`${casos.length - falhas}/${casos.length} casos aprovados`);
  process.exit(falhas ? 1 : 0);
})();
