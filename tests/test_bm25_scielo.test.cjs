/**
 * Testes Unitários: Okapi BM25 e SciELO PID / BVS Parser
 */
const assert = require('assert');
const { MotorOkapiBM25, calcularSimilaridadeBM25 } = require('../electron/search/bm25_scorer.cjs');
const {
  decodificarPidScielo,
  extrairIdentificadoresRegionais,
  normalizarRegistroRegional,
  inferirColecaoScieloPorUrl,
  parsearArticleMetaSciElo,
  parsearMetaTagsHighwireHtml,
  parsearDoajBibjson,
} = require('../electron/importers/scielo_bvs_parser.cjs');

console.log('--- TESTANDO OKAPI BM25 DETERMINÍSTICO ---');

// 1. BM25: consulta relevante vs documento irrelevante
const consulta = 'efeitos colaterais do itraconazol no tratamento de esporotricose felina';
const docRelevante =
  'O itraconazol e a terapia de primeira linha para esporotricose felina apresentando efeitos colaterais hepaticos em doses elevadas.';
const docIrrelevante =
  'Modelagem estatistica de series temporais na economia monetaria e inflacao de precos.';

const scoreRelevante = calcularSimilaridadeBM25(consulta, docRelevante);
const scoreIrrelevante = calcularSimilaridadeBM25(consulta, docIrrelevante);

console.log(
  `Score Relevante: ${scoreRelevante.scoreBM25} (status: ${scoreRelevante.status}, termos comuns: ${scoreRelevante.totalTermosComuns})`
);
console.log(
  `Score Irrelevante: ${scoreIrrelevante.scoreBM25} (status: ${scoreIrrelevante.status}, termos comuns: ${scoreIrrelevante.totalTermosComuns})`
);

assert(
  scoreRelevante.scoreBM25 > scoreIrrelevante.scoreBM25,
  'BM25 deve pontuar mais alto no doc relevante'
);
assert(
  scoreRelevante.totalTermosComuns >= 2,
  'Doc relevante deve ter pelo menos 2 termos em comum'
);
assert.strictEqual(
  scoreIrrelevante.scoreBM25,
  0,
  'Documento totalmente irrelevante deve ter score 0'
);
assert.strictEqual(
  scoreIrrelevante.status,
  'desvio_tematico',
  'Documento irrelevante deve ser classificado como desvio temático'
);
console.log('✓ 1. Okapi BM25 determinístico validado com sucesso.');

console.log('\n--- TESTANDO SCIELO PID DECODER E BVS PARSER ---');

// 2. SciELO PID de 23 caracteres: S0103-84782020000300105
const pid = 'S0103-84782020000300105';
const decodificado = decodificarPidScielo(pid);
assert(decodificado !== null, 'PID deve ser decodificado');
assert.strictEqual(decodificado.issn, '0103-8478', 'ISSN extraído do PID incorreto');
assert.strictEqual(decodificado.ano, 2020, 'Ano extraído do PID incorreto');
assert.strictEqual(decodificado.fasciculo, 3, 'Fascículo extraído do PID incorreto');
assert.strictEqual(decodificado.ordemArtigo, 105, 'Ordem do artigo incorreta');
console.log('✓ 2. SciELO PID decoder (23 caracteres) validado com sucesso.');

// 3. Extração e normalização de referências regionais
const textoRefSciElo =
  'SILVA, J. A. et al. Esporotricose zoonótica. Ciência Rural, 2020. Disponível em: https://www.scielo.br/j/cr/a/S0103-84782020000300105/';
const idReg = extrairIdentificadoresRegionais(textoRefSciElo);
assert.strictEqual(idReg.temSciElo, true, 'Deve identificar SciELO');
assert.strictEqual(idReg.pidScielo, 'S0103-84782020000300105', 'Deve extrair o PID da URL');

const norm = normalizarRegistroRegional({
  textoOriginal: textoRefSciElo,
  tituloBuscado: 'Esporotricose zoonótica',
});
assert(norm !== null, 'Deve normalizar o registro regional');
assert.strictEqual(norm.ISSN, '0103-8478', 'ISSN normalizado');
assert.strictEqual(norm.issued['date-parts'][0][0], 2020, 'Ano normalizado');
assert.strictEqual(norm.source, 'SciELO Brasil / Regional', 'Fonte identificada corretamente');
console.log('✓ 3. Normalizador SciELO/BVS para CSL-JSON validado com sucesso.');

// 4. Parsers ArticleMeta, Highwire HTML e DOAJ BibJSON
assert.strictEqual(inferirColecaoScieloPorUrl('https://www.scielo.br/j/rbepid/a/123'), 'scl');
assert.strictEqual(inferirColecaoScieloPorUrl('https://www.scielo.cl/scielo.php?pid=S0034'), 'chl');

const cslAm = parsearArticleMetaSciElo({
  code: 'S2237-96222022000100305',
  publication_year: '2022',
  article: {
    v12: [{ l: 'pt', _: 'Série temporal da produção odontológica no SUS' }],
    v10: [{ n: 'Georgia Costa de Araújo', s: 'Souza' }],
    v30: [{ _: 'Epidemiol. Serv. Saúde' }],
    v31: [{ _: '31' }],
    v32: [{ _: '1' }],
    v237: [{ _: '10.1590/s1679-49742022000100007' }],
    v83: [{ l: 'pt', _: 'Resumo Objetivo: Analisar procedimentos.' }],
  },
});
assert(cslAm && cslAm.DOI === '10.1590/s1679-49742022000100007');
assert.strictEqual(cslAm.author[0].family, 'Souza');
assert.strictEqual(cslAm.issued['date-parts'][0][0], 2022);

const cslHw = parsearMetaTagsHighwireHtml(
  '<meta name="citation_title" content="Estudo Regional OJS"><meta name="citation_author" content="Silva, Maria"><meta name="citation_publication_date" content="2023/05/10"><meta name="citation_pdf_url" content="https://revistas.ufpr.br/artigo.pdf">',
  'https://revistas.ufpr.br/artigo'
);
assert(cslHw && cslHw.title === 'Estudo Regional OJS');
assert.strictEqual(cslHw.author[0].family, 'Silva');
assert.strictEqual(cslHw.pdfUrl, 'https://revistas.ufpr.br/artigo.pdf');

const itemDoaj = parsearDoajBibjson({
  bibjson: {
    title: 'Acesso aberto regional em saúde',
    year: '2024',
    author: [{ name: 'Costa, Ana' }],
    journal: { title: 'Revista Saúde Regional', issns: ['1234-5678'] },
    identifier: [{ type: 'doi', id: '10.9999/doaj.1' }],
    link: [{ url: 'https://doaj.org/article/1' }],
  },
});
assert(itemDoaj && itemDoaj.doi === '10.9999/doaj.1' && itemDoaj.origemRegional === 'DOAJ');
console.log('✓ 4. Parsers SciELO ArticleMeta, Highwire/OJS HTML e DOAJ validados com sucesso.');

console.log('\n================================================================');
console.log('🎉 TODOS OS TESTES BM25 E SCIELO/BVS PASSARAM COM 100% DE SUCESSO!');
console.log('================================================================');
