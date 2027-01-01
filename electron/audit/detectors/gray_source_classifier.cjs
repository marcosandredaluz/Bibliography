'use strict';

/**
 * electron/audit/gray_source_classifier.cjs
 *
 * Classificador estrutural de fontes bibliográficas para distinguir artigos de periódicos
 * (que esperam DOI/indexação em bases científicas) de literatura cinzenta / fontes cinzas
 * (livros, relatórios institucionais, páginas web, legislação).
 */

const TIPOS_CSL_MAP = {
  book: 'livro',
  chapter: 'livro',
  thesis: 'livro',
  report: 'relatorio_institucional',
  standard: 'relatorio_institucional',
  manuscript: 'relatorio_institucional',
  dataset: 'relatorio_institucional',
  webpage: 'pagina_web',
  'post-weblog': 'pagina_web',
  legislation: 'legislacao',
  bill: 'legislacao',
  statute: 'legislacao',
  regulation: 'legislacao',
  legal_case: 'legislacao',
  treaty: 'legislacao',
};

const RE_DOI = /\b10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/;
const RE_PMID_PMCID = /\b(?:PMID|PMCID)\s*:?\s*(?:PMC)?\d{5,}\b/i;
const RE_PERIODICO_ESTRUTURA =
  /(?:\b(?:19|20)\d\d\s*;\s*\d{1,4}\s*(?:\([^)]+\))?\s*:\s*[eE]?\d+|\bv\.\s*\d+.*(?:p\.|pp\.)\s*\d+(?:-\d+)?\b|\bvol\.\s*\d+,?\s*(?:no\.|n\.|issue)\s*\d+|\bISSN\s*:?\s*\d{4}-\d{3}[\dX]\b)/i;
const RE_PERIODICO_NOMES =
  /\b(?:Journal|Revista|Cadernos|Ci[eê]ncia|Epidemiologia|Arquivos|Annals|Proceedings|Lancet|NEJM|JAMA|BMJ|PLOS|BMC|Nature|Science|Scientia|Medicina|Health\s+Affairs)\b/i;

const RE_REPOSITORIO_CIENTIFICO_URL =
  /https?:\/\/(?:(?:pubmed|www|pmc)\.ncbi\.nlm\.nih\.gov|doi\.org|dx\.doi\.org|scielo\.|sciencedirect\.|springer\.|wiley\.|nature\.com|tandfonline\.com|jamanetwork\.com|bmj\.com|thelancet\.com|plos\.org|arxiv\.org|biorxiv\.org|medrxiv\.org)/i;

const RE_LEGISLACAO =
  /\b(?:lei\s+(?:federal|estadual|municipal|complementar|org[aâ]nica|n[º°o.]?\s*\d)|decreto(?:-lei)?\s+n?[º°o.]?|portaria(?:\s+de\s+consolida[cç][aã]o|\s+conjunta|\s+interministerial|\s+ms\/gm|\s+gm\/ms|\s+n[º°o.]?)?|resolu[cç][aã]o\s+(?:rdc|cns|cit|cib|cfm|cofen|conitec|ans|anvisa|n[º°o.]?)|instru[cç][aã]o\s+normativa|medida\s+provis[oó]ria|emenda\s+constitucional|constitui[cç][aã]o\s+(?:federal|da\s+rep[uú]blica)|di[aá]rio\s+oficial)\b/i;

const RE_RELATORIO_INSTITUCIONAL =
  /\b(?:framework|integrated\s+framework|internal\s+control|white\s*paper|technical\s+report|working\s+paper|policy\s+brief|executive\s+summary|annual\s+report|guidance|guidelines|relat[oó]rio\s+(?:t[eé]cnico|anual|de\s+gest[aã]o|institucional)|manual\s+t[eé]cnico|nota\s+t[eé]cnica|boletim\s+epidemiol[oó]gico|plano\s+(?:nacional|estadual|municipal)|protocolo\s+cl[ií]nico|cadernos?\s+de\s+aten[cç][aã]o|committee|commission|organization|organiza[cç][aã]o|ministry|minist[eé]rio|department|secretaria|consortium|foundation|funda[cç][aã]o|world\s+health|unesco|unicef|who\b|opas\b|paho\b|cdc\b|nih\b|abnt\b|iso\s+\d+)\b/i;

const RE_LIVRO =
  /(?:\bISBN(?:-1[03])?\s*:?\s*[\dXx-]{10,}|\b\d{2,4}\s*p\.(?:\s|$)|\b\d+[º°a.]?\s*ed\.?(?:\s|$)|\b(?:edition|edi[cç][aã]o)\b|\bIn:\s*[A-ZÀ-Ú]|\b(?:tese|disserta[cç][aã]o|monografia)\b|\b[A-ZÀ-Ú][A-Za-zÀ-ÿ\s.-]{2,35}(?:,\s*[A-Z]{2,3})?\s*:\s*[A-ZÀ-Ú][A-Za-zÀ-ÿ0-9&.\s-]{2,60},\s*\[?(?:19|20)\d\d[a-f]?\]?\.?(?:\s|$|\s+\d+\s*p\.))/i;

const RE_PAGINA_WEB =
  /(?:https?:\/\/\S+|www\.\S+|\b(?:Dispon[ií]vel\s+em|Available\s+(?:at|from)|Retrieved\s+from|Acesso\s+em|Accessed(?:\s+on)?)\s*:?\s*|\[\s*Internet\s*\])/i;

/**
 * Classifica uma referência bibliográfica em artigo de periódico vs. categoria de fonte cinza.
 *
 * @param {string | Object} referencia - Texto da referência ou objeto com `{ textoOriginal, doi, metadadoCslEmbutido }`
 * @param {Object} [opcoes]
 * @returns {{ tipo: 'artigo_periodico' | 'livro' | 'relatorio_institucional' | 'pagina_web' | 'legislacao' | 'desconhecido', temDOIEsperado: boolean, categoriaErro: 'integridade' | 'fonte_cinza' | 'nenhum' }}
 */
function classificarFonte(referencia, opcoes = {}) {
  const texto =
    typeof referencia === 'string'
      ? referencia.trim()
      : String(referencia?.textoOriginal || referencia?.texto || '').trim();
  const doi =
    opcoes?.doi ||
    (typeof referencia === 'object' ? referencia?.doi : null) ||
    texto.match(RE_DOI)?.[0] ||
    null;
  const csl =
    opcoes?.metadadoCslEmbutido ||
    (typeof referencia === 'object' ? referencia?.metadadoCslEmbutido : null);

  if (!texto && !csl) {
    return { tipo: 'desconhecido', temDOIEsperado: false, categoriaErro: 'nenhum' };
  }

  // 1. Metadado CSL explícito sem DOI de artigo
  if (!doi && csl?.type && TIPOS_CSL_MAP[csl.type]) {
    return {
      tipo: TIPOS_CSL_MAP[csl.type],
      temDOIEsperado: false,
      categoriaErro: 'fonte_cinza',
    };
  }

  // Trabalho apresentado em evento: raramente está nas bases, e não achar não indica invenção
  if (
    !doi &&
    /\b(?:(?:presented|apresentad[oa]) (?:at|em|no|na)\b|abstract\s?(?:book|band)|book of abstracts|caderno de resumos|anais (?:do|da|dos|das|eletr[oô]nicos)\b|poster (?:presented|session))/i.test(
      texto
    )
  ) {
    return { tipo: 'trabalho_em_evento', temDOIEsperado: false, categoriaErro: 'fonte_cinza' };
  }

  // 2. Artigo científico inequívoco (DOI, PMID/PMCID, ou estrutura formal de periódico sem indício de livro/legislação)
  const temEstruturaPeriodico = RE_PERIODICO_ESTRUTURA.test(texto) || RE_PMID_PMCID.test(texto);
  if (doi || temEstruturaPeriodico) {
    return {
      tipo: 'artigo_periodico',
      temDOIEsperado: true,
      categoriaErro: 'integridade',
    };
  }

  // 3. Legislação e atos normativos
  if (RE_LEGISLACAO.test(texto)) {
    return {
      tipo: 'legislacao',
      temDOIEsperado: false,
      categoriaErro: 'fonte_cinza',
    };
  }

  // 4. Livros, capítulos, teses e monografias (ex.: "Cidade: Editora, Ano." ou "350 p." ou "2. ed.")
  if (RE_LIVRO.test(texto)) {
    return {
      tipo: 'livro',
      temDOIEsperado: false,
      categoriaErro: 'fonte_cinza',
    };
  }

  // 5. Relatórios institucionais, frameworks, manuais e documentos corporativos sem periódico
  const inicioCorporativo =
    /^[A-ZÀ-Ú0-9][A-ZÀ-Ú0-9\s.-]{2,40}[.,]\s+(?:[A-Z]|[12]\d{3})/.test(texto) &&
    !/^[A-ZÀ-Ú-]+,\s+[A-Z]\.(?:\s*[A-Z]\.)*/.test(texto);
  if (
    RE_RELATORIO_INSTITUCIONAL.test(texto) ||
    (inicioCorporativo && !RE_PERIODICO_NOMES.test(texto))
  ) {
    return {
      tipo: 'relatorio_institucional',
      temDOIEsperado: false,
      categoriaErro: 'fonte_cinza',
    };
  }

  // 6. Páginas web (URL / "Disponível em" / "Acesso em") fora de repositórios científicos indexados
  if (
    RE_PAGINA_WEB.test(texto) &&
    !RE_REPOSITORIO_CIENTIFICO_URL.test(texto) &&
    !RE_PERIODICO_NOMES.test(texto)
  ) {
    return {
      tipo: 'pagina_web',
      temDOIEsperado: false,
      categoriaErro: 'fonte_cinza',
    };
  }

  // 7. Nome de periódico explícito mesmo sem volume/DOI completo
  if (RE_PERIODICO_NOMES.test(texto)) {
    return {
      tipo: 'artigo_periodico',
      temDOIEsperado: true,
      categoriaErro: 'integridade',
    };
  }

  return {
    tipo: 'desconhecido',
    temDOIEsperado: true,
    categoriaErro: 'integridade',
  };
}

module.exports = {
  classificarFonte,
};
