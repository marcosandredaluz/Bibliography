/**
 * tests/test_fase2_metadados_citekeys_csl.test.cjs
 *
 * Phase 2 (TDD): tests written before implementation covering:
 * 1. Stable configurable citekeys inspired by Better BibTeX (electron/citekey.cjs).
 * 2. Integration of citekeys in library.cjs, bibtexSync.cjs, and citationsApiRoute.cjs (preserving ref.id).
 * 3. Federated searchers: Crossref, ClinicalTrials.gov, Semantic Scholar, and OpenAlex cursor/mailto/select.
 * 4. Unified NCBI ID resolver (PMID <-> DOI <-> PMCID) and rate limiter (3 req/s vs 10 req/s with NCBI_API_KEY).
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Biblioteca } = require('../electron/core/library.cjs');
const {
  cslParaBibtexEntry,
  sincronizarLibraryBib,
} = require('../electron/importers/bibtexSync.cjs');
const {
  resolverChavesPandoc,
  construirBibliografiaPandoc,
} = require('../electron/api/citationsApiRoute.cjs');
const searchers = require('../electron/search/searchers.cjs');
const metadata = require('../electron/core/metadata.cjs');

const casos = [];
function caso(nome, fn) {
  casos.push({ nome, fn });
}

caso(
  '1. citekey.cjs gera chaves estaveis estilo Better BibTeX e desambigua colisoes preservando chaves fixas',
  async () => {
    const citekey = require('../electron/core/citekey.cjs');
    assert.strictEqual(typeof citekey.gerarCitekeyBase, 'function');
    assert.strictEqual(typeof citekey.atribuirCitekeysBiblioteca, 'function');

    const csl1 = {
      type: 'article-journal',
      title: 'Rastreamento organizado do câncer de colo do útero na atenção primária',
      author: [{ family: 'Silva', given: 'João Pedro' }],
      issued: { 'date-parts': [[2024]] },
    };
    assert.strictEqual(citekey.gerarCitekeyBase(csl1, 'auth_year_title'), 'silva2024rastreamento');
    assert.strictEqual(citekey.gerarCitekeyBase(csl1, 'auth_year'), 'silva2024');
    assert.strictEqual(
      citekey.gerarCitekeyBase(csl1, 'auth_sep_year_title'),
      'silva_2024_rastreamento'
    );
    assert.strictEqual(
      citekey.gerarCitekeyBase(csl1, '[auth:lower]_[year]_[shorttitle1]'),
      'silva_2024_rastreamento'
    );

    const cslCorp = {
      type: 'report',
      title: 'Diretrizes nacionais para atenção oncológica',
      author: [{ literal: 'Ministério da Saúde' }],
      issued: { 'date-parts': [[2025]] },
    };
    const keyCorp = citekey.gerarCitekeyBase(cslCorp, 'auth_year_title');
    assert.ok(
      /^[a-z0-9_:-]+$/.test(keyCorp),
      `Citekey corporativa deve conter apenas caracteres seguros: ${keyCorp}`
    );
    assert.ok(keyCorp.includes('2025') && keyCorp.includes('diretrizes'), `Obtido: ${keyCorp}`);

    const refs = [
      { id: '2024-silva-rastreamento', csl: csl1 },
      {
        id: '2024-silva-rastreamento-2',
        csl: {
          ...csl1,
          title: 'Rastreamento oportunístico vs organizado',
        },
      },
      {
        id: '2024-silva-rastreamento-3',
        citekey: 'silva2024rastreamentob',
        citekeyFixa: true,
        csl: {
          ...csl1,
          title: 'Rastreamento em áreas rurais',
        },
      },
    ];
    const mapa = citekey.atribuirCitekeysBiblioteca(refs);
    assert.strictEqual(mapa.get('2024-silva-rastreamento'), 'silva2024rastreamento');
    assert.strictEqual(
      mapa.get('2024-silva-rastreamento-3'),
      'silva2024rastreamentob',
      'Citekey fixa deve ser preservada'
    );
    assert.strictEqual(
      mapa.get('2024-silva-rastreamento-2'),
      'silva2024rastreamentoa',
      'Colisao deve receber sufixo deterministico'
    );
  }
);

caso(
  '2. Biblioteca, library.bib e API Pandoc/Quarto integram citekeys mantendo compatibilidade com ref.id',
  async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-fase2-citekey-'));
    try {
      const bib = new Biblioteca(tmpDir);
      await bib.iniciar();

      const r1 = await bib.criar({
        csl: {
          type: 'article-journal',
          title: 'Interoperabilidade em saúde digital',
          author: [{ family: 'Oliveira', given: 'Ana' }],
          issued: { 'date-parts': [[2024]] },
          DOI: '10.1000/interop.2024.1',
        },
        status: 'citada',
      });
      const r2 = await bib.criar({
        csl: {
          type: 'article-journal',
          title: 'Interoperabilidade clínica no SUS',
          author: [{ family: 'Oliveira', given: 'Ana' }],
          issued: { 'date-parts': [[2024]] },
          DOI: '10.1000/interop.2024.2',
        },
        status: 'citada',
      });

      assert.ok(r1.id.startsWith('2024-oliveira-'), `ref.id legado preservado: ${r1.id}`);
      assert.strictEqual(r1.citekey, 'oliveira2024interoperabilidade');
      assert.strictEqual(r2.citekey, 'oliveira2024interoperabilidadea');

      await bib.definirCitekey(r2.id, 'oliveira_sus_2024', { fixa: true });
      assert.strictEqual(bib.refs.get(r2.id).citekey, 'oliveira_sus_2024');
      assert.strictEqual(bib.refs.get(r2.id).citekeyFixa, true);

      await sincronizarLibraryBib(tmpDir, [...bib.refs.values()]);
      const bibText = fs.readFileSync(path.join(tmpDir, 'library.bib'), 'utf8');
      assert.ok(
        bibText.includes('@article{oliveira2024interoperabilidade,'),
        'library.bib deve usar citekey na entrada'
      );
      assert.ok(
        bibText.includes('@article{oliveira_sus_2024,'),
        'library.bib deve respeitar citekey fixa'
      );

      // Resolucao Pandoc deve aceitar tanto ref.id quanto ref.citekey
      const resPorCitekey = resolverChavesPandoc({
        keys: ['oliveira_sus_2024', r1.id],
        bib,
      });
      assert.strictEqual(resPorCitekey.statusCode, 200);
      assert.strictEqual(resPorCitekey.body.resolved.oliveira_sus_2024.id, r2.id);
      assert.strictEqual(
        resPorCitekey.body.resolved.oliveira_sus_2024.citekey,
        'oliveira_sus_2024'
      );
      assert.strictEqual(resPorCitekey.body.resolved[r1.id].id, r1.id);

      const bibOut = construirBibliografiaPandoc({
        keys: ['oliveira_sus_2024'],
        bib,
      });
      assert.strictEqual(bibOut.statusCode, 200);
      assert.ok(bibOut.body.bibtex.includes('@article{oliveira_sus_2024,'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
);

caso(
  '3. Buscadores suportam OpenAlex cursor/mailto/select, Crossref, ClinicalTrials.gov e Semantic Scholar',
  async () => {
    assert.strictEqual(
      typeof searchers.resultadosPaginados,
      'function',
      'searchers deve exportar resultadosPaginados'
    );

    const chamadas = [];
    const mockFetcher = async (url, init = {}) => {
      chamadas.push({ url, headers: init.headers || {} });
      if (url.includes('api.openalex.org/works')) {
        return {
          meta: { count: 42, next_cursor: 'cursor_oa_2' },
          results: [
            {
              id: 'https://openalex.org/W123',
              doi: 'https://doi.org/10.1000/oa.1',
              ids: { pmid: 'https://pubmed.ncbi.nlm.nih.gov/99887766' },
              display_name: 'OpenAlex Trial',
              authorships: [{ author: { display_name: 'Maria Silva' } }],
              publication_year: 2024,
              primary_location: { source: { display_name: 'Lancet Digital Health' } },
              cited_by_count: 19,
              open_access: { is_oa: true },
              abstract_inverted_index: { Telemedicine: [0], improves: [1], screening: [2] },
            },
          ],
        };
      }
      if (url.includes('api.crossref.org/works')) {
        return {
          message: {
            'total-results': 15,
            'next-cursor': 'cursor_cr_2',
            items: [
              {
                DOI: '10.1000/cr.1',
                title: ['Crossref Sample Paper'],
                author: [{ family: 'Costa', given: 'Pedro' }],
                issued: { 'date-parts': [[2023]] },
                'container-title': ['BMJ Open'],
                'is-referenced-by-count': 7,
                type: 'journal-article',
                URL: 'https://doi.org/10.1000/cr.1',
              },
            ],
          },
        };
      }
      if (url.includes('clinicaltrials.gov/api/v2/studies')) {
        return {
          totalCount: 9,
          nextPageToken: 'ct_token_2',
          studies: [
            {
              protocolSection: {
                identificationModule: {
                  nctId: 'NCT05551234',
                  briefTitle: 'Digital Mammography Navigation Trial',
                },
                statusModule: {
                  overallStatus: 'RECRUITING',
                  startDateStruct: { date: '2024-03-10' },
                },
                sponsorCollaboratorsModule: {
                  leadSponsor: { name: 'Instituto Nacional de Cancer' },
                },
                conditionsModule: {
                  conditions: ['Breast Neoplasms'],
                },
              },
            },
          ],
        };
      }
      if (url.includes('api.semanticscholar.org/graph/v1/paper/search')) {
        return {
          total: 120,
          offset: 0,
          next: 20,
          data: [
            {
              paperId: 's2_abc123',
              title: 'Semantic Scholar Paper',
              year: 2025,
              venue: 'JAMIA',
              citationCount: 31,
              isOpenAccess: true,
              openAccessPdf: { url: 'https://example.org/paper.pdf' },
              authors: [{ name: 'Ana Souza' }],
              externalIds: { DOI: '10.1000/s2.1', PubMed: '40123456' },
              tldr: { model: 'tldr@v2.0.0', text: 'AI triage cuts diagnostic delay by 30%.' },
              isRetracted: false,
              url: 'https://www.semanticscholar.org/paper/s2_abc123',
            },
          ],
        };
      }
      throw new Error(`URL inesperada no mock: ${url}`);
    };

    // OpenAlex com mailto, cursor e select
    const oa = await searchers.resultadosPaginados('openalex', 'telemedicine', {
      mailto: 'equipe@usp.br',
      cursor: '*',
      fetcher: mockFetcher,
    });
    assert.strictEqual(oa.itens.length, 1);
    assert.strictEqual(oa.nextCursor, 'cursor_oa_2');
    assert.strictEqual(oa.total, 42);
    assert.strictEqual(oa.itens[0].resumo, 'Telemedicine improves screening');
    assert.ok(chamadas[0].url.includes('mailto=equipe%40usp.br'));
    assert.ok(chamadas[0].url.includes('cursor=*'));
    assert.ok(chamadas[0].url.includes('select='));

    // Crossref com cursor e polite User-Agent
    const cr = await searchers.resultadosPaginados('crossref', 'screening', {
      mailto: 'equipe@usp.br',
      cursor: '*',
      fetcher: mockFetcher,
    });
    assert.strictEqual(cr.itens.length, 1);
    assert.strictEqual(cr.itens[0].doi, '10.1000/cr.1');
    assert.strictEqual(cr.itens[0].citacoes, 7);
    assert.strictEqual(cr.nextCursor, 'cursor_cr_2');

    // ClinicalTrials.gov v2
    const ct = await searchers.resultadosPaginados('ctgov', 'mammography', {
      fetcher: mockFetcher,
    });
    assert.strictEqual(ct.itens.length, 1);
    assert.strictEqual(ct.itens[0].nctId, 'NCT05551234');
    assert.strictEqual(ct.itens[0].statusEnsaio, 'RECRUITING');
    assert.strictEqual(ct.itens[0].ano, '2024');
    assert.strictEqual(ct.nextCursor, 'ct_token_2');

    // Semantic Scholar contagem + resultados com API key opcional e TLDR
    const totalS2 = await searchers.contar('semanticscholar', 'triage', {
      apiKey: 'secret-s2-key',
      fetcher: mockFetcher,
    });
    assert.strictEqual(totalS2, 120);
    const s2 = await searchers.resultadosPaginados('semanticscholar', 'triage', {
      apiKey: 'secret-s2-key',
      fetcher: mockFetcher,
    });
    assert.strictEqual(s2.itens.length, 1);
    assert.strictEqual(s2.itens[0].tldr, 'AI triage cuts diagnostic delay by 30%.');
    assert.strictEqual(s2.itens[0].pmid, '40123456');
    assert.strictEqual(s2.nextCursor, '20');
    const ultimaChamadaS2 = chamadas[chamadas.length - 1];
    assert.strictEqual(ultimaChamadaS2.headers['x-api-key'], 'secret-s2-key');

    // Compatibilidade retroativa: resultados() continua retornando Array
    const arrCr = await searchers.resultados('crossref', 'screening', { fetcher: mockFetcher });
    assert.ok(Array.isArray(arrCr) && arrCr.length === 1);
  }
);

caso(
  '4. metadata.cjs resolve PMID <-> DOI <-> PMCID via NCBI ID Converter + E-utilities e respeita limite de taxa',
  async () => {
    assert.strictEqual(typeof metadata.resolverIdentificadoresNcbi, 'function');
    assert.strictEqual(typeof metadata.criarLimitadorTaxa, 'function');

    const urlsChamadas = [];
    const mockFetcher = async (url) => {
      urlsChamadas.push(url);
      if (url.includes('pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/')) {
        if (url.includes('27102758') || url.includes('PMC7611378')) {
          return {
            status: 'ok',
            records: [
              {
                doi: '10.1136/archdischild-2015-309789',
                pmcid: 'PMC7611378',
                pmid: 27102758,
                'requested-id': 'PMC7611378',
              },
            ],
          };
        }
        // Simula artigo sem PMC (fallback para E-utilities)
        return {
          status: 'ok',
          records: [{ doi: '10.1000/sem.pmc', status: 'error', errmsg: 'invalid article id' }],
        };
      }
      if (url.includes('eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi')) {
        return { esearchresult: { idlist: ['33445566'] } };
      }
      if (url.includes('eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi')) {
        return {
          result: {
            33445566: {
              title: 'Non-PMC Article',
              articleids: [
                { idtype: 'pmid', value: '33445566' },
                { idtype: 'doi', value: '10.1000/sem.pmc' },
              ],
            },
          },
        };
      }
      throw new Error(`URL inesperada: ${url}`);
    };

    const resPmc = await metadata.resolverIdentificadoresNcbi({
      pmcid: 'PMC7611378',
      tool: 'Bibliografia',
      email: 'equipe@usp.br',
      apiKey: 'ncbi-key-123',
      usarCache: false,
      fetcher: mockFetcher,
    });
    assert.strictEqual(resPmc.doi, '10.1136/archdischild-2015-309789');
    assert.strictEqual(resPmc.pmid, '27102758');
    assert.strictEqual(resPmc.pmcid, 'PMC7611378');
    assert.ok(urlsChamadas[0].includes('tool=Bibliografia'));
    assert.ok(urlsChamadas[0].includes('email=equipe%40usp.br'));
    assert.ok(urlsChamadas[0].includes('api_key=ncbi-key-123'));

    // Fallback para E-utilities quando artigo nao esta no PMC
    const resFallback = await metadata.resolverIdentificadoresNcbi({
      doi: '10.1000/sem.pmc',
      usarCache: false,
      fetcher: mockFetcher,
    });
    assert.strictEqual(resFallback.pmid, '33445566');
    assert.strictEqual(resFallback.doi, '10.1000/sem.pmc');

    // Limitador de taxa: 3 chamadas com intervalo minimo de 40ms devem levar >= 70ms
    const limiter = metadata.criarLimitadorTaxa(40);
    const t0 = Date.now();
    await Promise.all([limiter(() => 1), limiter(() => 2), limiter(() => 3)]);
    const dt = Date.now() - t0;
    assert.ok(dt >= 70, `Limitador de taxa deve espacar chamadas sequencialmente (levou ${dt}ms)`);
  }
);

(async () => {
  console.log('--- FASE 2 (TDD): METADADOS, BUSCADORES, CITEKEYS E CSL ---');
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
