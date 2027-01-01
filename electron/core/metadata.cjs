// Busca de metadados: DOI (Crossref/DataCite), ISBN (Google Books/Open Library)
// e busca por título (Crossref/OpenAlex/Semantic Scholar) com cache determinístico local.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { escreverArquivoAtomicoSync } = require('./atomicWrite.cjs');
const {
  extrairIdentificadoresRegionais,
  inferirColecaoScieloPorUrl,
  parsearArticleMetaSciElo,
  parsearMetaTagsHighwireHtml,
  parsearDoajBibjson,
} = require('../importers/scielo_bvs_parser.cjs');

function obterMailtoPolite(opcoes = {}) {
  return (
    opcoes.mailto ||
    process.env.OPENALEX_MAILTO ||
    process.env.BIBLIOGRAFIA_MAILTO ||
    process.env.NCBI_EMAIL ||
    'pesquisa@bibliografia.local'
  );
}

function obterConfigNcbi(opcoes = {}) {
  return {
    tool: opcoes.tool || process.env.NCBI_TOOL || 'Bibliografia',
    email: opcoes.email || process.env.NCBI_EMAIL || obterMailtoPolite(opcoes),
    apiKey: opcoes.apiKey || process.env.NCBI_API_KEY || process.env.PUBMED_API_KEY || '',
  };
}

function obterSemanticScholarKey(opcoes = {}) {
  return opcoes.apiKey || process.env.SEMANTIC_SCHOLAR_API_KEY || '';
}

function construirUserAgent(mailto = obterMailtoPolite()) {
  return `Bibliografia/1.2.1 (https://github.com/marcosandredaluz/Bibliography; mailto:${mailto})`;
}

const UA = construirUserAgent();

/**
 * Creates a sequential rate limiter enforcing a minimum interval between task starts.
 * Inspired by metapub / Biopython Bio.Entrez rate limits (3 req/s without key, 10 req/s with NCBI_API_KEY).
 */
function criarLimitadorTaxa(intervaloMs = 340) {
  let ultimoInicio = 0;
  let fila = Promise.resolve();
  return function executarComLimite(fn) {
    const tarefa = fila.then(async () => {
      const agora = Date.now();
      const espera = Math.max(0, ultimoInicio + intervaloMs - agora);
      if (espera > 0) {
        await new Promise((r) => setTimeout(r, espera));
      }
      ultimoInicio = Date.now();
      return fn();
    });
    fila = tarefa.catch(() => {});
    return tarefa;
  };
}

const limitadorNcbiSemChave = criarLimitadorTaxa(340);
const limitadorNcbiComChave = criarLimitadorTaxa(110);

function ehUrlNcbi(url) {
  return /^https:\/\/(?:eutils|pmc|api)\.ncbi\.nlm\.nih\.gov\//i.test(String(url || ''));
}

function enriquecerUrlNcbi(url, opcoes = {}) {
  const { tool, email, apiKey } = obterConfigNcbi(opcoes);
  try {
    const u = new URL(url);
    if (!u.searchParams.has('tool') && tool) u.searchParams.set('tool', tool);
    if (!u.searchParams.has('email') && email) u.searchParams.set('email', email);
    if (apiKey && !u.searchParams.has('api_key')) u.searchParams.set('api_key', apiKey);
    return { urlFinal: u.toString(), temChave: Boolean(apiKey) };
  } catch {
    return { urlFinal: url, temChave: Boolean(apiKey) };
  }
}

const CACHE_TTL_OK_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_TTL_404_MS = 24 * 60 * 60 * 1000;
const ARQ_CACHE_API = path.join(os.homedir(), '.bibliografia_api_cache.json');
let cacheDiscoCarregado = false;
const cacheApiMem = new Map();
let timerFlushCache = null;

function carregarCacheDisco() {
  if (cacheDiscoCarregado) return;
  cacheDiscoCarregado = true;
  try {
    if (!fs.existsSync(ARQ_CACHE_API)) return;
    const raw = JSON.parse(fs.readFileSync(ARQ_CACHE_API, 'utf8'));
    const agora = Date.now();
    for (const [k, v] of Object.entries(raw || {})) {
      if (v && typeof v.exp === 'number' && v.exp > agora) {
        cacheApiMem.set(k, v);
      }
    }
  } catch {
    /* cache corrompido ou inacessível é ignorado com segurança */
  }
}

function obterDoCache(chave) {
  carregarCacheDisco();
  const hit = cacheApiMem.get(chave);
  if (!hit) return undefined;
  if (hit.exp <= Date.now()) {
    cacheApiMem.delete(chave);
    return undefined;
  }
  return hit;
}

function salvarNoCache(chave, payload, ttlMs = CACHE_TTL_OK_MS) {
  carregarCacheDisco();
  if (cacheApiMem.size > 3000) {
    const primeiraChave = cacheApiMem.keys().next().value;
    if (primeiraChave) cacheApiMem.delete(primeiraChave);
  }
  cacheApiMem.set(chave, { ...payload, exp: Date.now() + ttlMs });
  if (timerFlushCache) clearTimeout(timerFlushCache);
  timerFlushCache = setTimeout(() => {
    try {
      const obj = {};
      for (const [k, v] of cacheApiMem.entries()) obj[k] = v;
      escreverArquivoAtomicoSync(ARQ_CACHE_API, JSON.stringify(obj), 'utf8');
    } catch {
      /* ignora falha de escrita em disco */
    }
  }, 400);
  if (timerFlushCache.unref) timerFlushCache.unref();
}

const CAMPOS_CSL = new Set([
  'type',
  'title',
  'title-short',
  'container-title',
  'container-title-short',
  'collection-title',
  'author',
  'editor',
  'translator',
  'issued',
  'accessed',
  'volume',
  'issue',
  'page',
  'number-of-pages',
  'publisher',
  'publisher-place',
  'edition',
  'DOI',
  'URL',
  'ISBN',
  'ISSN',
  'PMID',
  'PMCID',
  'abstract',
  'language',
  'genre',
  'number',
  'event-title',
  'event-place',
  'section',
  'medium',
  'note',
]);

function decodificarEntidadesHtml(s) {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function semTags(s) {
  return decodificarEntidadesHtml(
    String(s).replace(/<\/?(jats:)?[a-z][^>]*>/gi, (t) =>
      /^<\/?(i|b|sup|sub)>$/i.test(t) ? t : ' '
    )
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function limparCsl(bruto) {
  const csl = {};
  for (const [k, v] of Object.entries(bruto || {})) {
    if (!CAMPOS_CSL.has(k) || v == null || v === '') continue;
    let valor = Array.isArray(v) && !['author', 'editor', 'translator'].includes(k) ? v[0] : v;
    if (typeof valor === 'string')
      valor = k === 'abstract' ? semTags(valor).replace(/<\/?[a-z]+>/gi, '') : semTags(valor);
    if (valor == null || valor === '') continue;
    csl[k] = valor;
  }
  for (const k of ['author', 'editor', 'translator']) {
    if (Array.isArray(csl[k])) {
      csl[k] = csl[k]
        .map((n) => {
          const o = {};
          if (n.family) o.family = n.family;
          if (n.given) o.given = n.given;
          if (n.literal || n.name) o.literal = n.literal || n.name;
          if (n.suffix) o.suffix = n.suffix;
          if (n['non-dropping-particle']) o['non-dropping-particle'] = n['non-dropping-particle'];
          return o;
        })
        .filter((o) => Object.keys(o).length);
      if (!csl[k].length) delete csl[k];
    }
  }
  if (csl.type === 'journal-article') csl.type = 'article-journal';
  if (csl.type === 'book-chapter') csl.type = 'chapter';
  if (csl.type === 'proceedings-article') csl.type = 'paper-conference';
  for (const k of ['volume', 'issue', 'page', 'edition', 'number', 'number-of-pages']) {
    if (csl[k] != null) csl[k] = String(csl[k]);
  }
  return csl;
}

/** Anos em que a obra saiu (na internet e no volume impresso). */
function anosDePublicacao(bruto) {
  const anos = ['issued', 'published', 'published-print', 'published-online']
    .map((k) => String(bruto?.[k]?.['date-parts']?.[0]?.[0] || ''))
    .filter((a) => /^\d{4}$/.test(a));
  return [...new Set(anos)];
}

/** Só para conferência: fora de cópias e do que é gravado na biblioteca. */
function comAnos(csl, anos) {
  return Object.defineProperty(csl, '_anos', { value: anos || [], enumerable: false });
}

function normalizarDoi(texto) {
  const m = String(texto || '').match(/10\.\d{4,9}\/[^\s"'<>]+/i);
  return m ? m[0].replace(/[.,;:)\]}]+$/, '') : null;
}

async function buscarJson(url, headers = {}, retries = 3) {
  const ehNcbi = ehUrlNcbi(url);
  const ncbiInfo = ehNcbi ? enriquecerUrlNcbi(url) : { urlFinal: url, temChave: false };
  const urlAlvo = ncbiInfo.urlFinal;
  const cabecalhos = { 'User-Agent': construirUserAgent(), ...headers };

  if (/^https:\/\/api\.semanticscholar\.org\//i.test(urlAlvo)) {
    const s2Key = obterSemanticScholarKey();
    if (s2Key && !cabecalhos['x-api-key'] && !cabecalhos['X-API-Key']) {
      cabecalhos['x-api-key'] = s2Key;
    }
  }

  const executarFetch = async () => {
    for (let tentativa = 1; tentativa <= retries; tentativa++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      try {
        const res = await fetch(urlAlvo, {
          headers: cabecalhos,
          signal: ctrl.signal,
          redirect: 'follow',
        });
        if (res.status === 429 || (res.status >= 502 && res.status <= 504)) {
          if (tentativa === retries) {
            const err = new Error(`HTTP ${res.status}`);
            err.status = res.status;
            throw err;
          }
          const delay = 600 * Math.pow(2, tentativa - 1) + Math.random() * 200;
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
        if (!res.ok) {
          const err = new Error(`HTTP ${res.status}`);
          err.status = res.status;
          throw err;
        }
        return await res.json();
      } catch (e) {
        if (tentativa === retries) {
          if (e.name === 'AbortError') {
            const err = new Error('Tempo esgotado ao consultar o servidor.');
            err.status = 408;
            throw err;
          }
          throw e;
        }
        await new Promise((r) => setTimeout(r, 400 * tentativa));
      } finally {
        clearTimeout(t);
      }
    }
  };

  if (ehNcbi) {
    const limitador = ncbiInfo.temChave ? limitadorNcbiComChave : limitadorNcbiSemChave;
    return limitador(executarFetch);
  }
  return executarFetch();
}

// Versão da regra de retratação. Invalida caches gravados com a leitura antiga de `update-to`.
const REGRA_RETRATACAO_VERSAO = 2;

// Tipos de atualização Crossref (campo `type` de update-to / updated-by).
// Ref.: https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/
const TIPOS_DESPUBLICACAO = new Set(['retraction', 'partial_retraction', 'withdrawal', 'removal']);
const TIPOS_PREOCUPACAO = new Set(['expression_of_concern']);
const TIPOS_CORRECAO = new Set([
  'correction',
  'erratum',
  'corrigendum',
  'addendum',
  'clarification',
]);

function normalizarTipoAtualizacao(u = {}) {
  const bruto = String(u?.type || u?.label || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (TIPOS_DESPUBLICACAO.has(bruto) || TIPOS_PREOCUPACAO.has(bruto) || TIPOS_CORRECAO.has(bruto))
    return bruto;
  if (/partial_?retract/.test(bruto)) return 'partial_retraction';
  if (/retract/.test(bruto)) return 'retraction';
  if (/withdraw/.test(bruto)) return 'withdrawal';
  if (/concern/.test(bruto)) return 'expression_of_concern';
  if (/correct|errat|corrigend/.test(bruto)) return 'correction';
  return bruto || 'desconhecido';
}

function dataAtualizacao(u = {}) {
  const partes = u?.updated?.['date-parts']?.[0];
  if (!Array.isArray(partes) || !partes[0]) return null;
  const [a, m = 1, d = 1] = partes;
  return `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function mapearAtualizacoes(lista) {
  if (!Array.isArray(lista)) return [];
  return lista
    .filter((u) => u && typeof u === 'object')
    .map((u) => ({
      tipo: normalizarTipoAtualizacao(u),
      rotulo: u.label || u.type || null,
      origem: u.source || null,
      doiAviso: u.DOI ? String(u.DOI).trim() : null,
      data: dataAtualizacao(u),
      recordId: u['record-id'] != null ? String(u['record-id']) : null,
    }));
}

function rotuloOrigem(origem) {
  if (origem === 'retraction-watch') return 'Retraction Watch';
  if (origem === 'publisher') return 'editora';
  return origem || 'origem não informada';
}

/**
 * Interpreta os avisos de atualização de um registro Crossref.
 *
 * - `updated-by`: o PRÓPRIO registro foi atualizado (retratado, corrigido, etc.).
 * - `update-to`: o registro é um AVISO que atualiza outro DOI. Um aviso de
 *   retratação não é, ele mesmo, um artigo retratado.
 */
function extrairRetratacaoCrossref(bruto = {}) {
  const vazio = {
    retratado: false,
    motivo: null,
    fonte: null,
    atualizacoes: [],
    expressaoDePreocupacao: false,
    corrigido: false,
    ehAvisoDeRetratacao: false,
    doiArtigoRetratado: null,
  };
  if (!bruto || typeof bruto !== 'object') return vazio;

  const atualizacoes = mapearAtualizacoes(bruto['updated-by'] || bruto.updated_by);
  const avisosEmitidos = mapearAtualizacoes(bruto['update-to'] || bruto.update_to);
  const avisoRet = avisosEmitidos.find((u) => TIPOS_DESPUBLICACAO.has(u.tipo));

  const base = {
    ...vazio,
    atualizacoes,
    expressaoDePreocupacao: atualizacoes.some((u) => TIPOS_PREOCUPACAO.has(u.tipo)),
    corrigido: atualizacoes.some((u) => TIPOS_CORRECAO.has(u.tipo)),
    ehAvisoDeRetratacao: Boolean(avisoRet),
    doiArtigoRetratado: avisoRet?.doiAviso || null,
  };

  if (bruto['is-retracted'] === true || bruto.is_retracted === true) {
    return {
      ...base,
      retratado: true,
      fonte: 'Crossref (is-retracted)',
      motivo: 'Registro Crossref sinalizado com is-retracted = true.',
    };
  }

  const desp = atualizacoes.filter((u) => TIPOS_DESPUBLICACAO.has(u.tipo));
  if (desp.length) {
    const principal = desp.find((u) => u.origem === 'retraction-watch') || desp[0];
    const origens = [...new Set(desp.map((u) => rotuloOrigem(u.origem)))].join(' e ');
    return {
      ...base,
      retratado: true,
      fonte: `Crossref updated-by (${origens})`,
      motivo:
        `Aviso de ${principal.rotulo || principal.tipo}` +
        `${principal.data ? ` em ${principal.data}` : ''}` +
        `${principal.doiAviso ? ` (DOI do aviso: ${principal.doiAviso})` : ''}` +
        `${principal.recordId ? `; Retraction Watch record-id ${principal.recordId}` : ''}.`,
    };
  }

  const tit = Array.isArray(bruto.title) ? bruto.title[0] : bruto.title;
  if (tit && /^RETRACTED\b/i.test(String(tit).trim())) {
    return {
      ...base,
      retratado: true,
      fonte: 'Registro Oficial Crossref',
      motivo: `Artigo com marcação de retratação no título oficial: "${tit}".`,
    };
  }
  return base;
}

async function porDoi(entrada) {
  const doi = normalizarDoi(entrada);
  if (!doi) throw new Error('DOI inválido. Exemplo: 10.1038/nature12373');
  const chave = `doi:${doi.toLowerCase()}`;
  const emCache = obterDoCache(chave);
  const doCache = () =>
    comAnos(
      emCache.retratado ? { ...emCache.csl, _retratado: true } : { ...emCache.csl },
      emCache.anos
    );
  if (emCache) {
    if (emCache.notFound) {
      const err404 = new Error(`DOI não encontrado: ${doi}`);
      err404.status = 404;
      throw err404;
    }
    if (emCache.anos) return doCache();
  }
  try {
    const bruto = await buscarJson(`https://doi.org/${encodeURI(doi)}`, {
      Accept: 'application/vnd.citationstyles.csl+json',
    });
    const csl = limparCsl(bruto);
    csl.DOI = doi;
    const infoRet = extrairRetratacaoCrossref(bruto);
    const retratado = Boolean(infoRet.retratado);
    salvarNoCache(
      chave,
      { csl, retratado, regraRetratacao: REGRA_RETRATACAO_VERSAO, anos: anosDePublicacao(bruto) },
      CACHE_TTL_OK_MS
    );
    return comAnos(retratado ? { ...csl, _retratado: true } : csl, anosDePublicacao(bruto));
  } catch (e) {
    // Registro guardado antes de os anos serem anotados ainda serve sem internet
    if (emCache?.csl) return doCache();
    if (e.status === 404) {
      salvarNoCache(chave, { notFound: true }, CACHE_TTL_404_MS);
      const err404 = new Error(`DOI não encontrado: ${doi}`);
      err404.status = 404;
      throw err404;
    }
    throw new Error(`Não foi possível obter o DOI ${doi}: ${e.message}`);
  }
}

const SUFIXOS = /^(filho|filha|neto|neta|junior|júnior|jr\.?|sobrinho|segundo|terceiro)$/i;

/** PubMed ID -> CSL-JSON (serviço oficial de citações da NCBI). */
async function porPmid(entrada) {
  const pmid = String(entrada || '').match(/\d{1,9}/)?.[0];
  if (!pmid) throw new Error('PMID inválido.');
  const chave = `pmid:${pmid}`;
  const emCache = obterDoCache(chave);
  if (emCache?.csl) return { ...emCache.csl };

  let bruto;
  try {
    bruto = await buscarJson(
      `https://api.ncbi.nlm.nih.gov/lit/ctxp/v1/pubmed/?format=csl&id=${pmid}`
    );
  } catch (e) {
    throw new Error(`Não foi possível obter o PMID ${pmid}: ${e.message}`);
  }
  if (Array.isArray(bruto)) bruto = bruto[0];
  if (!bruto?.title) throw new Error(`PMID não encontrado: ${pmid}`);
  const csl = limparCsl(bruto);
  delete csl.accessed; // a NCBI preenche "acessado em" com a data de hoje; não faz sentido para artigos
  csl.PMID = pmid;
  if (bruto.PMCID) csl.PMCID = bruto.PMCID;
  if (csl.DOI) csl.DOI = normalizarDoi(csl.DOI) || csl.DOI;
  if (csl['container-title-short'] && !csl['container-title'])
    csl['container-title'] = csl['container-title-short'];
  salvarNoCache(chave, { csl }, CACHE_TTL_OK_MS);
  return csl;
}

/** NCBI escreve "Sobrenome Iniciais" ("Aminpour F"), o inverso de separarNome. */
function nomeNcbi(nome) {
  const m = String(nome || '')
    .trim()
    .match(/^(.+?)\s+([A-Z]{1,3})$/);
  return m ? { family: m[1], given: m[2] } : separarNome(nome);
}

/** Conserta registros já gravados com iniciais no lugar do sobrenome. */
function corrigirNomesInvertidos(autores) {
  return (autores || []).map((a) =>
    /^[A-Z]{1,3}$/.test(a.family || '') && /[a-zà-ÿ]{2}/.test(a.given || '')
      ? { ...a, family: a.given, given: a.family }
      : a
  );
}

/** PMCID (PubMed Central) -> CSL-JSON via NCBI E-utilities. */
async function porPmc(entrada) {
  const pmcid = String(entrada || '').replace(/[^0-9]/g, '');
  if (!pmcid) throw new Error('PMCID inválido.');
  const chave = `pmcid:${pmcid}`;
  const emCache = obterDoCache(chave);
  if (emCache?.csl) {
    return { ...emCache.csl, author: corrigirNomesInvertidos(emCache.csl.author) };
  }

  const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pmc&id=${pmcid}&retmode=json`;
  const dados = await buscarJson(url);
  const doc = dados.result?.[pmcid];
  if (!doc || !doc.title) throw new Error(`PMC${pmcid} não encontrado.`);

  const csl = {
    type: 'article-journal',
    title: semTags(doc.title),
    PMCID: `PMC${pmcid}`,
    'container-title': doc.source || doc.fulljournalname || '',
    volume: doc.volume || undefined,
    issue: doc.issue || undefined,
    page: doc.pages || undefined,
  };
  if (doc.authors?.length) {
    csl.author = doc.authors.map((a) => nomeNcbi(a.name)).filter(Boolean);
  }
  if (doc.pubdate) {
    const m = doc.pubdate.match(/(\d{4})/);
    if (m) csl.issued = { 'date-parts': [[Number(m[1])]] };
  }
  if (doc.articleids?.length) {
    const doiObj = doc.articleids.find((i) => i.idtype === 'doi');
    if (doiObj?.value) csl.DOI = normalizarDoi(doiObj.value);
    const pmidObj = doc.articleids.find((i) => i.idtype === 'pmid');
    if (pmidObj?.value) csl.PMID = pmidObj.value;
  }
  const limpo = limparCsl(csl);
  salvarNoCache(chave, { csl: limpo }, CACHE_TTL_OK_MS);
  return limpo;
}

/** "João da Silva Filho" -> { family: "Silva Filho", given: "João da" }; "Silva, João" também. */
function separarNome(nome) {
  const s = String(nome || '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!s) return null;
  if (s.includes(',')) {
    const [family, ...resto] = s.split(',');
    return { family: family.trim(), given: resto.join(',').trim() || undefined };
  }
  const partes = s.split(' ');
  if (partes.length === 1) return { family: partes[0] };
  let corte = partes.length - 1;
  if (SUFIXOS.test(partes[corte]) && corte > 1) corte--;
  return { family: partes.slice(corte).join(' '), given: partes.slice(0, corte).join(' ') };
}

function dataParaCsl(texto) {
  const m = String(texto || '').match(/(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
  if (!m) return undefined;
  return { 'date-parts': [[m[1], m[2], m[3]].filter(Boolean).map(Number)] };
}

async function porIsbn(entrada) {
  const isbn = String(entrada || '')
    .replace(/[^0-9Xx]/g, '')
    .toUpperCase();
  if (![10, 13].includes(isbn.length))
    throw new Error('ISBN inválido (precisa ter 10 ou 13 dígitos).');
  const csl = { type: 'book', ISBN: isbn };

  try {
    const g = await buscarJson(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`);
    const v = g.items?.[0]?.volumeInfo;
    if (v) {
      csl.title = v.subtitle ? `${v.title}: ${v.subtitle}` : v.title;
      if (v.authors?.length) csl.author = v.authors.map(separarNome).filter(Boolean);
      if (v.publisher) csl.publisher = v.publisher;
      if (v.publishedDate) csl.issued = dataParaCsl(v.publishedDate);
      if (v.pageCount) csl['number-of-pages'] = String(v.pageCount);
      if (v.language) csl.language = v.language;
      if (v.description) csl.abstract = semTags(v.description);
    }
  } catch {
    /* tenta a próxima fonte */
  }

  try {
    const o = await buscarJson(
      `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`
    );
    const b = o[`ISBN:${isbn}`];
    if (b) {
      csl.title ||= b.subtitle ? `${b.title}: ${b.subtitle}` : b.title;
      if (!csl.author && b.authors?.length)
        csl.author = b.authors.map((a) => separarNome(a.name)).filter(Boolean);
      csl.publisher ||= b.publishers?.[0]?.name;
      csl['publisher-place'] ||= b.publish_places?.[0]?.name
        ?.replace(/[[\]]/g, '')
        .replace(/,\s*(Brazil|Brasil)$/i, '');
      csl.issued ||= dataParaCsl(b.publish_date);
      csl['number-of-pages'] ||= b.number_of_pages ? String(b.number_of_pages) : undefined;
    }
  } catch {
    /* sem dados */
  }

  if (!csl.title) throw new Error(`Nenhum livro encontrado para o ISBN ${isbn}.`);
  return limparCsl(csl);
}

function normalizarTextoBuscaMeta(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function candidatoCompativelComConsulta(cand, consulta, opcoes = {}) {
  if (!cand || (!cand.doi && !cand.pmid)) return false;
  const anoAlvo = parseInt(String(opcoes.ano || '').replace(/\D/g, ''), 10);
  const anoCand = parseInt(String(cand.ano || '').replace(/\D/g, ''), 10);
  if (anoAlvo && anoCand && Math.abs(anoAlvo - anoCand) > 1) return false;

  const autorAlvo = normalizarTextoBuscaMeta(opcoes.autor || '');
  if (autorAlvo.length >= 3) {
    const autCand = normalizarTextoBuscaMeta(cand.autores || '');
    const tokensAutor = autorAlvo.split(' ').filter((t) => t.length >= 3);
    const autorBate = tokensAutor.some((t) => autCand.includes(t));
    if (!autorBate) return false;
  }

  const titCand = normalizarTextoBuscaMeta(cand.titulo || '').replace(/\s+/g, '');
  const titRef = normalizarTextoBuscaMeta(consulta || '').replace(/\s+/g, '');
  if (titCand.length < 10 || titRef.length < 10) return false;
  if (titCand.includes(titRef.slice(0, 16)) || titRef.includes(titCand.slice(0, 16))) return true;

  const palavrasRef = normalizarTextoBuscaMeta(consulta || '')
    .split(' ')
    .filter((w) => w.length >= 4);
  const palavrasCand = new Set(
    normalizarTextoBuscaMeta(cand.titulo || '')
      .split(' ')
      .filter((w) => w.length >= 4)
  );
  if (palavrasRef.length >= 3 && palavrasCand.size >= 3) {
    const comuns = palavrasRef.filter((w) => palavrasCand.has(w)).length;
    if (comuns / Math.min(palavrasRef.length, palavrasCand.size) >= 0.5) return true;
  }
  return false;
}

async function buscarTitulo(consulta, opcoes = {}) {
  const q = String(consulta || '').trim();
  if (q.length < 3) throw new Error('Digite pelo menos 3 caracteres.');
  const autorOpt = String(opcoes?.autor || '').trim();
  const anoOpt = String(opcoes?.ano || '')
    .replace(/\D/g, '')
    .slice(0, 4);
  const chave = `titulo:${q.toLowerCase().replace(/\s+/g, ' ').slice(0, 160)}|a:${autorOpt.toLowerCase().slice(0, 40)}|y:${anoOpt}`;
  const emCache = obterDoCache(chave);
  if (emCache && Array.isArray(emCache.itens)) {
    return emCache.itens.map((x) => ({ ...x }));
  }

  const itens = [];
  const vistos = new Set();
  const adicionarItem = (it) => {
    if (!it) return;
    const doiNorm = it.doi ? normalizarDoi(it.doi)?.toLowerCase() : '';
    const pmidNorm = it.pmid ? String(it.pmid).replace(/\D/g, '') : '';
    const titNorm = normalizarTextoBuscaMeta(it.titulo || '').slice(0, 80);
    const chaveDedup = doiNorm
      ? `doi:${doiNorm}`
      : pmidNorm
        ? `pmid:${pmidNorm}`
        : `tit:${titNorm}:${it.ano || ''}`;
    if (vistos.has(chaveDedup)) return;
    vistos.add(chaveDedup);
    itens.push(it);
  };

  let crossrefOk = false;
  let openAlexOk = false;
  let pubmedOk = false;

  // 1. Crossref: quando há autor, prioriza query.title + query.author (evita ruído de query.bibliographic)
  if (autorOpt.length >= 2) {
    try {
      const qTit = q.slice(0, 220);
      const urlTa =
        `https://api.crossref.org/works?rows=8&query.title=${encodeURIComponent(qTit)}` +
        `&query.author=${encodeURIComponent(autorOpt)}` +
        '&select=DOI,title,author,issued,container-title,type,publisher';
      const dadosTa = await buscarJson(urlTa);
      crossrefOk = true;
      for (const it of dadosTa.message?.items || []) {
        adicionarItem({
          doi: it.DOI,
          titulo: semTags(it.title?.[0] || '(sem título)'),
          autores:
            (it.author || [])
              .map((a) => a.family || a.name)
              .filter(Boolean)
              .slice(0, 4)
              .join(', ') + ((it.author || []).length > 4 ? ' et al.' : ''),
          ano: it.issued?.['date-parts']?.[0]?.[0] || '',
          fonte: semTags(it['container-title']?.[0] || it.publisher || ''),
          tipo: it.type,
          retratado: extrairRetratacaoCrossref(it).retratado,
        });
      }
    } catch {
      /* ignora falha ao carregar metadados Crossref */
    }
  }

  const temMatchForte = () =>
    itens.some((it) => candidatoCompativelComConsulta(it, q, { autor: autorOpt, ano: anoOpt }));

  if (!temMatchForte()) {
    try {
      const url =
        `https://api.crossref.org/works?rows=10&query.bibliographic=${encodeURIComponent(q)}` +
        '&select=DOI,title,author,issued,container-title,type,publisher';
      const dados = await buscarJson(url);
      crossrefOk = true;
      for (const it of dados.message?.items || []) {
        adicionarItem({
          doi: it.DOI,
          titulo: semTags(it.title?.[0] || '(sem título)'),
          autores:
            (it.author || [])
              .map((a) => a.family || a.name)
              .filter(Boolean)
              .slice(0, 4)
              .join(', ') + ((it.author || []).length > 4 ? ' et al.' : ''),
          ano: it.issued?.['date-parts']?.[0]?.[0] || '',
          fonte: semTags(it['container-title']?.[0] || it.publisher || ''),
          tipo: it.type,
          retratado: extrairRetratacaoCrossref(it).retratado,
        });
      }
    } catch {
      /* ignora falha ao carregar metadados Crossref */
    }
  }

  // 2. OpenAlex: executa sempre que ainda não houver candidato compatível (não apenas quando itens.length === 0)
  if (!temMatchForte()) {
    try {
      const qLimpa = q.split(/[:–—]/)[0].trim().slice(0, 120);
      const anoNum = parseInt(anoOpt, 10);
      const filtroAno =
        anoNum >= 1900 && anoNum <= 2100
          ? `&filter=publication_year:${anoNum - 1}-${anoNum + 1}`
          : '';
      const urlOa = `https://api.openalex.org/works?per-page=8&search=${encodeURIComponent(qLimpa)}${filtroAno}`;
      let dadosOa = await buscarJson(urlOa);
      openAlexOk = true;
      if ((!dadosOa.results || dadosOa.results.length === 0) && filtroAno) {
        dadosOa = await buscarJson(
          `https://api.openalex.org/works?per-page=8&search=${encodeURIComponent(qLimpa)}`
        );
      }
      for (const r of dadosOa.results || []) {
        adicionarItem({
          doi: r.doi ? r.doi.replace(/^https?:\/\/doi\.org\//i, '') : null,
          pmid: r.ids?.pmid ? String(r.ids.pmid).replace(/\D/g, '') : null,
          titulo: r.display_name || r.title || '(sem título)',
          autores:
            (r.authorships || [])
              .slice(0, 4)
              .map((a) => a.author?.display_name)
              .filter(Boolean)
              .join(', ') + ((r.authorships || []).length > 4 ? ' et al.' : ''),
          ano: r.publication_year || '',
          fonte: r.primary_location?.source?.display_name || '',
          tipo: r.type || 'article',
          retratado: Boolean(r.is_retracted),
        });
      }
    } catch {
      /* ignora falha ao carregar metadados Crossref */
    }
  }

  // 3. PubMed E-utilities (esearch + esummary) quando ainda não houver candidato compatível
  if (!temMatchForte()) {
    try {
      const qLimpa = q.split(/[:–—]/)[0].trim().slice(0, 120);
      const autorToken =
        normalizarTextoBuscaMeta(autorOpt)
          .split(' ')
          .filter((t) => t.length >= 3)
          .pop() || '';
      const termoPm = autorToken
        ? `${qLimpa}[Title] AND ${autorToken}[Author]`
        : `${qLimpa}[Title]`;
      const urlPm = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=5&term=${encodeURIComponent(termoPm)}`;
      const dadosPm = await buscarJson(urlPm, {}, 2);
      pubmedOk = true;
      const ids = dadosPm.esearchresult?.idlist || [];
      if (ids.length > 0) {
        const urlSum = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`;
        const sum = await buscarJson(urlSum, {}, 2);
        for (const id of ids) {
          const doc = sum.result?.[id];
          if (!doc || !doc.title) continue;
          const doiObj = (doc.articleids || []).find((x) => x.idtype === 'doi');
          const mAno = String(doc.pubdate || '').match(/\b(19\d\d|20\d\d)\b/);
          adicionarItem({
            doi: doiObj?.value ? normalizarDoi(doiObj.value) : null,
            pmid: String(id),
            titulo: semTags(doc.title),
            autores:
              (doc.authors || [])
                .slice(0, 4)
                .map((a) => a.name)
                .filter(Boolean)
                .join(', ') + ((doc.authors || []).length > 4 ? ' et al.' : ''),
            ano: mAno ? Number(mAno[1]) : '',
            fonte: doc.source || doc.fulljournalname || 'PubMed',
            tipo: 'article-journal',
            retratado: false,
          });
        }
      }
    } catch {
      /* ignora falha na busca PubMed */
    }
  }

  // 4. Fallback complementar no Semantic Scholar
  if (!temMatchForte()) {
    try {
      const qLimpa = q.split(/[:–—]/)[0].trim().slice(0, 100);
      const urlS2 = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(qLimpa)}&limit=5&fields=title,year,authors,externalIds,isRetracted`;
      const dadosS2 = await buscarJson(urlS2, {}, 1);
      for (const r of dadosS2.data || []) {
        adicionarItem({
          doi: r.externalIds?.DOI ? normalizarDoi(r.externalIds.DOI) : null,
          pmid: r.externalIds?.PubMed ? String(r.externalIds.PubMed) : null,
          titulo: r.title || '(sem título)',
          autores:
            (r.authors || [])
              .slice(0, 4)
              .map((a) => a.name)
              .filter(Boolean)
              .join(', ') + ((r.authors || []).length > 4 ? ' et al.' : ''),
          ano: r.year || '',
          fonte: 'Semantic Scholar',
          tipo: 'article',
          isRetracted: Boolean(r.isRetracted),
        });
      }
    } catch {
      /* ignora falha ao carregar metadados Crossref */
    }
  }

  // 5. Fallback regional (SciELO ArticleMeta / HTML Highwire / DOAJ) para periódicos latino-americanos e acesso aberto sem DOI no Crossref
  if (!temMatchForte()) {
    const textoContexto = String(opcoes?.textoOriginal || opcoes?.url || '');
    const idReg = extrairIdentificadoresRegionais(textoContexto);
    if (idReg.pidScielo) {
      try {
        const cslSci = await porScieloPid(
          idReg.pidScielo,
          inferirColecaoScieloPorUrl(idReg.urlSciElo || '')
        );
        if (cslSci?.title) {
          adicionarItem({
            doi: cslSci.DOI || null,
            scieloPid: cslSci.scieloPid || idReg.pidScielo,
            titulo: cslSci.title,
            autores: (cslSci.author || [])
              .slice(0, 4)
              .map((a) => a.family || a.literal)
              .filter(Boolean)
              .join(', '),
            ano: cslSci.issued?.['date-parts']?.[0]?.[0] || '',
            fonte: cslSci['container-title'] || 'SciELO',
            tipo: 'article-journal',
            url: cslSci.URL || idReg.urlSciElo || null,
            abstract: cslSci.abstract || undefined,
            retratado: false,
            origemRegional: 'SciELO',
          });
        }
      } catch {
        /* ignora falha na busca SciELO por PID */
      }
    } else if (idReg.urlSciElo) {
      try {
        const cslUrl = await porUrlRegional(idReg.urlSciElo);
        if (cslUrl?.title) {
          adicionarItem({
            doi: cslUrl.DOI || null,
            titulo: cslUrl.title,
            autores: (cslUrl.author || [])
              .slice(0, 4)
              .map((a) => a.family || a.literal)
              .filter(Boolean)
              .join(', '),
            ano: cslUrl.issued?.['date-parts']?.[0]?.[0] || '',
            fonte: cslUrl['container-title'] || 'SciELO',
            tipo: 'article-journal',
            url: cslUrl.URL || idReg.urlSciElo,
            pdfUrl: cslUrl.pdfUrl || undefined,
            abstract: cslUrl.abstract || undefined,
            retratado: false,
            origemRegional: 'SciELO',
          });
        }
      } catch {
        /* ignora falha na busca SciELO por URL */
      }
    }
  }

  if (!temMatchForte()) {
    try {
      const qDoaj = q.split(/[:–—]/)[0].trim().slice(0, 120);
      const urlDoaj = `https://doaj.org/api/search/articles/${encodeURIComponent(qDoaj)}?pageSize=5`;
      const dadosDoaj = await buscarJson(urlDoaj, {}, 1);
      for (const r of dadosDoaj?.results || []) {
        const itemDoaj = parsearDoajBibjson(r);
        if (itemDoaj) adicionarItem(itemDoaj);
      }
    } catch {
      /* ignora falha na busca DOAJ */
    }
  }

  // Ordena colocando candidatos compatíveis com autor/ano/título no topo
  itens.sort((a, b) => {
    const ca = candidatoCompativelComConsulta(a, q, { autor: autorOpt, ano: anoOpt }) ? 1 : 0;
    const cb = candidatoCompativelComConsulta(b, q, { autor: autorOpt, ano: anoOpt }) ? 1 : 0;
    return cb - ca;
  });

  if (itens.length === 0 && !crossrefOk && !openAlexOk && !pubmedOk) {
    // Todas as APIs primárias falharam por timeout/rede/429: nunca confundir com "alucinação" nem gravar em cache
    itens.erroRede = true;
  } else {
    salvarNoCache(chave, { itens }, itens.length > 0 ? CACHE_TTL_OK_MS : CACHE_TTL_404_MS);
  }

  return itens;
}

/**
 * Consulta a API do Semantic Scholar (Graph API) por DOI, PMID ou S2 PaperId.
 * Extrai metadados completos em CSL-JSON e flag de retratação.
 */
async function porSemanticScholar(entrada) {
  const limpo = String(entrada || '').trim();
  let idS2 = limpo;
  if (/^10\.\d{4,9}\//.test(limpo)) {
    idS2 = `DOI:${limpo}`;
  } else if (/^\d{5,9}$/.test(limpo)) {
    idS2 = `PMID:${limpo}`;
  }
  const url = `https://api.semanticscholar.org/graph/v1/paper/${encodeURIComponent(idS2)}?fields=title,authors,year,journal,externalIds,isRetracted,citationCount,abstract,publicationDate,isOpenAccess`;
  const dados = await buscarJson(url, {}, 2);
  if (!dados || !dados.title) {
    throw new Error(`Obra não encontrada no Semantic Scholar: ${entrada}`);
  }

  const csl = {
    type: 'article-journal',
    title: semTags(dados.title),
    DOI: dados.externalIds?.DOI ? normalizarDoi(dados.externalIds.DOI) : undefined,
    PMID: dados.externalIds?.PubMed ? String(dados.externalIds.PubMed) : undefined,
    'container-title': dados.journal?.name || undefined,
    volume: dados.journal?.volume || undefined,
    page: dados.journal?.pages || undefined,
    abstract: dados.abstract ? semTags(dados.abstract) : undefined,
  };
  if (dados.year) {
    csl.issued = { 'date-parts': [[Number(dados.year)]] };
  }
  if (dados.authors?.length) {
    csl.author = dados.authors.map((a) => separarNome(a.name)).filter(Boolean);
  }

  return {
    csl: limparCsl(csl),
    isRetracted: Boolean(dados.isRetracted),
    citationCount: dados.citationCount || 0,
    externalIds: dados.externalIds || {},
  };
}

/**
 * Triagem Forense Ativa de Retratações (Inspirado no RefChecker):
 * Cruza OpenAlex (Retraction Watch) + PubMed ('Retracted Publication') + Crossref + Semantic Scholar.
 */
async function verificarRetratacaoArtigo({ doi, pmid, titulo } = {}) {
  const resultado = {
    retratado: false,
    motivo: null,
    fonte: null,
    atualizacoes: [],
    expressaoDePreocupacao: false,
    corrigido: false,
  };

  const doiNorm = doi ? normalizarDoi(doi) : null;
  const pmidNorm = pmid ? String(pmid).replace(/\D/g, '') : null;

  const chaveRet = doiNorm
    ? `retract_v${REGRA_RETRATACAO_VERSAO}:${doiNorm.toLowerCase()}`
    : pmidNorm
      ? `retract_v${REGRA_RETRATACAO_VERSAO}_pmid:${pmidNorm}`
      : null;
  if (chaveRet) {
    const cachedRet = obterDoCache(chaveRet);
    if (cachedRet && typeof cachedRet.retratado === 'boolean') {
      return {
        retratado: cachedRet.retratado,
        motivo: cachedRet.motivo || null,
        fonte: cachedRet.fonte || null,
        atualizacoes: cachedRet.atualizacoes || [],
        expressaoDePreocupacao: Boolean(cachedRet.expressaoDePreocupacao),
        corrigido: Boolean(cachedRet.corrigido),
      };
    }
  }
  if (doiNorm) {
    const cachedDoi = obterDoCache(`doi:${doiNorm.toLowerCase()}`);
    if (cachedDoi?.retratado && cachedDoi.regraRetratacao === REGRA_RETRATACAO_VERSAO) {
      return {
        retratado: true,
        fonte: 'Crossref Cache',
        motivo: 'Registro em cache sinalizado como retratado (is-retracted / updated-by).',
      };
    }
  }

  // 1. Verificação via OpenAlex (Catálogo Retraction Watch de mais de 250M de trabalhos)
  if (doiNorm || pmidNorm) {
    try {
      const idBusca = doiNorm ? `https://doi.org/${encodeURI(doiNorm)}` : `pmid:${pmidNorm}`;
      const urlOa = `https://api.openalex.org/works/${idBusca}?select=id,title,is_retracted`;
      const dadosOa = await buscarJson(urlOa, {}, 2);
      if (dadosOa?.is_retracted) {
        resultado.retratado = true;
        resultado.fonte = 'OpenAlex / Retraction Watch';
        resultado.motivo = dadosOa.title?.startsWith('RETRACTED')
          ? dadosOa.title
          : 'Artigo formalmente retratado/despublicado pela revista científica conforme indexação do Retraction Watch.';
        if (chaveRet) salvarNoCache(chaveRet, resultado, CACHE_TTL_OK_MS);
        return resultado;
      }
    } catch {
      /* ignora falha na busca Retraction Watch */
    }
  }

  // 2. Verificação via Crossref REST (updated-by / is-retracted)
  if (doiNorm) {
    try {
      const urlCr = `https://api.crossref.org/works/${encodeURIComponent(doiNorm)}`;
      const dadosCr = await buscarJson(urlCr, {}, 2);
      const infoCr = extrairRetratacaoCrossref(dadosCr?.message || {});
      // Expressões de preocupação e correções não são retratação, mas seguem como evidência.
      resultado.atualizacoes = infoCr.atualizacoes || [];
      resultado.expressaoDePreocupacao = Boolean(infoCr.expressaoDePreocupacao);
      resultado.corrigido = Boolean(infoCr.corrigido);
      if (infoCr.retratado) {
        const final = {
          ...resultado,
          retratado: true,
          motivo: infoCr.motivo,
          fonte: infoCr.fonte,
        };
        if (chaveRet) salvarNoCache(chaveRet, final, CACHE_TTL_OK_MS);
        return final;
      }
    } catch {
      /* ignora falha na busca Crossref */
    }
  }

  // 3. Verificação via PubMed (PubType: 'Retracted Publication')
  if (pmidNorm) {
    try {
      const urlPm = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${pmidNorm}`;
      const dadosPm = await buscarJson(urlPm, {}, 2);
      const pubtypes = dadosPm?.result?.[pmidNorm]?.pubtype || [];
      if (pubtypes.some((pt) => /retracted\s+publication/i.test(pt))) {
        resultado.retratado = true;
        resultado.fonte = 'PubMed / National Library of Medicine';
        resultado.motivo =
          'Artigo classificado formalmente pelo PubMed/NLM como "Retracted Publication".';
        if (chaveRet) salvarNoCache(chaveRet, resultado, CACHE_TTL_OK_MS);
        return resultado;
      }
    } catch {
      /* ignora falha na busca PubMed */
    }
  }

  // 4. Verificação no título oficial de Crossref/CSL
  if (titulo && /^RETRACTED\b/i.test(titulo.trim())) {
    resultado.retratado = true;
    resultado.fonte = 'Registro Oficial Crossref';
    resultado.motivo = `Artigo com marcação de retratação no título oficial: "${titulo}".`;
    if (chaveRet) salvarNoCache(chaveRet, resultado, CACHE_TTL_OK_MS);
    return resultado;
  }

  // 5. Verificação complementar no Semantic Scholar (com tolerância a 429)
  if (doiNorm) {
    try {
      const urlS2 = `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doiNorm)}?fields=isRetracted,title`;
      const dadosS2 = await buscarJson(urlS2, {}, 1);
      if (dadosS2?.isRetracted) {
        resultado.retratado = true;
        resultado.fonte = 'Semantic Scholar';
        resultado.motivo = 'Artigo identificado como retratado no índice do Semantic Scholar.';
        if (chaveRet) salvarNoCache(chaveRet, resultado, CACHE_TTL_OK_MS);
        return resultado;
      }
    } catch {
      /* ignora falha na busca Semantic Scholar */
    }
  }

  if (chaveRet) salvarNoCache(chaveRet, resultado, CACHE_TTL_OK_MS);
  return resultado;
}

/**
 * Consulta a API oficial SciELO ArticleMeta por PID de 23 caracteres (ex.: S2237-96222022000100305).
 */
async function porScieloPid(pid, colecao = 'scl') {
  const pidLimpo = String(pid || '').trim();
  if (!pidLimpo) return null;
  const chave = `scielo_pid:${colecao}:${pidLimpo.toUpperCase()}`;
  const emCache = obterDoCache(chave);
  if (emCache && emCache.csl) return { ...emCache.csl };

  const colecoes = [colecao, 'scl', 'spa', 'col', 'chl', 'mex', 'arg'].filter(
    (v, i, a) => v && a.indexOf(v) === i
  );
  for (const col of colecoes.slice(0, 3)) {
    try {
      const url = `https://articlemeta.scielo.org/api/v1/article/?collection=${encodeURIComponent(col)}&code=${encodeURIComponent(pidLimpo)}`;
      const dados = await buscarJson(url, {}, 1);
      const csl = parsearArticleMetaSciElo(dados, pidLimpo);
      if (csl?.title) {
        const limpo = limparCsl(csl);
        if (csl.scieloPid) limpo.scieloPid = csl.scieloPid;
        if (csl.source) limpo.source = csl.source;
        salvarNoCache(chave, { csl: limpo }, CACHE_TTL_OK_MS);
        return limpo;
      }
    } catch {
      /* ignora falha na busca por URL regional */
    }
  }
  return null;
}

/**
 * Resolve metadados Highwire/OJS/SciELO diretamente de uma URL regional (ex.: scielo.br/j/.../a/... ou periódicos OJS).
 */
async function porUrlRegional(url) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return null;
  const chave = `url_reg:${u.slice(0, 220)}`;
  const emCache = obterDoCache(chave);
  if (emCache && emCache.csl) return { ...emCache.csl };

  const idReg = extrairIdentificadoresRegionais(u);
  if (idReg.pidScielo) {
    const cslPid = await porScieloPid(idReg.pidScielo, inferirColecaoScieloPorUrl(u));
    if (cslPid?.title) {
      salvarNoCache(chave, { csl: cslPid }, CACHE_TTL_OK_MS);
      return cslPid;
    }
  }

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(u, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Bibliografia/1.2.1',
        Accept: 'text/html,application/xhtml+xml,*/*',
      },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!res.ok) return null;
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('html') && !ct.includes('xml')) return null;
    const html = await res.text();
    const csl = parsearMetaTagsHighwireHtml(html, u);
    if (csl?.title) {
      const limpo = limparCsl(csl);
      if (csl.pdfUrl) limpo.pdfUrl = csl.pdfUrl;
      if (csl.source) limpo.source = csl.source;
      salvarNoCache(chave, { csl: limpo }, CACHE_TTL_OK_MS);
      return limpo;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
  return null;
}

/**
 * Unified PMID <-> DOI <-> PMCID resolver via NCBI PMC ID Converter API
 * with E-utilities fallback and rate limiting (inspired by metapub / Biopython Entrez).
 */
async function resolverIdentificadoresNcbi({
  doi = null,
  pmid = null,
  pmcid = null,
  tool,
  email,
  apiKey,
  usarCache = true,
  fetcher = null,
} = {}) {
  const doiNorm = doi ? normalizarDoi(doi) : null;
  const pmidNorm = pmid ? String(pmid).replace(/\D/g, '') : null;
  const pmcidNum = pmcid ? String(pmcid).replace(/\D/g, '') : null;
  const pmcidNorm = pmcidNum ? `PMC${pmcidNum}` : null;

  const idConsulta = pmcidNorm || pmidNorm || doiNorm;
  if (!idConsulta) {
    throw new Error('Informe ao menos um identificador (DOI, PMID ou PMCID).');
  }

  const chave = `idconv:${pmcidNorm ? `pmc:${pmcidNorm}` : pmidNorm ? `pmid:${pmidNorm}` : `doi:${doiNorm.toLowerCase()}`}`;
  if (usarCache) {
    const emCache = obterDoCache(chave);
    if (emCache && (emCache.doi || emCache.pmid || emCache.pmcid)) {
      return {
        doi: emCache.doi || null,
        pmid: emCache.pmid || null,
        pmcid: emCache.pmcid || null,
        fonte: emCache.fonte || 'cache',
        cached: true,
      };
    }
  }

  const ncbiCfg = obterConfigNcbi({ tool, email, apiKey });
  const chamarJson = fetcher
    ? (u) => fetcher(u, { headers: { 'User-Agent': construirUserAgent(ncbiCfg.email) } })
    : (u) => buscarJson(u, {}, 2);

  let doiRes = doiNorm || null;
  let pmidRes = pmidNorm || null;
  let pmcidRes = pmcidNorm || null;
  let fonte = 'nao_encontrado';

  // 1. Primary lookup: NCBI PMC ID Converter API
  try {
    const params = new URLSearchParams({
      ids: idConsulta,
      format: 'json',
      tool: ncbiCfg.tool,
      email: ncbiCfg.email,
    });
    if (ncbiCfg.apiKey) params.set('api_key', ncbiCfg.apiKey);
    const urlIdConv = `https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/?${params.toString()}`;
    const dadosConv = await chamarJson(urlIdConv);
    const rec = (dadosConv?.records || []).find((r) => r && r.status !== 'error');
    if (rec) {
      if (rec.doi) doiRes = normalizarDoi(rec.doi) || rec.doi;
      if (rec.pmid != null) pmidRes = String(rec.pmid).replace(/\D/g, '') || pmidRes;
      if (rec.pmcid) {
        const num = String(rec.pmcid).replace(/\D/g, '');
        if (num) pmcidRes = `PMC${num}`;
      }
      fonte = 'ncbi_id_converter';
    }
  } catch {
    /* fallback to E-utilities below */
  }

  // 2. Fallback to E-utilities (for PubMed-only articles without PMCID)
  const construirParamsEutils = (extra) => {
    const p = new URLSearchParams({
      retmode: 'json',
      tool: ncbiCfg.tool,
      email: ncbiCfg.email,
      ...extra,
    });
    if (ncbiCfg.apiKey) p.set('api_key', ncbiCfg.apiKey);
    return p.toString();
  };

  if (doiRes && !pmidRes) {
    try {
      const qSearch = construirParamsEutils({ db: 'pubmed', retmax: '2', term: `${doiRes}[DOI]` });
      const resSearch = await chamarJson(
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?${qSearch}`
      );
      const encontrado = resSearch?.esearchresult?.idlist?.[0];
      if (encontrado) {
        pmidRes = String(encontrado).replace(/\D/g, '');
        fonte = fonte === 'ncbi_id_converter' ? fonte : 'ncbi_eutilities';
      }
    } catch {
      /* ignore */
    }
  }

  if (pmidRes && (!doiRes || !pmcidRes)) {
    try {
      const qSum = construirParamsEutils({ db: 'pubmed', id: pmidRes });
      const resSum = await chamarJson(
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?${qSum}`
      );
      const doc = resSum?.result?.[pmidRes];
      if (doc?.articleids?.length) {
        const dObj = doc.articleids.find((a) => a.idtype === 'doi');
        const pObj = doc.articleids.find((a) => a.idtype === 'pmc' || a.idtype === 'pmcid');
        if (!doiRes && dObj?.value) doiRes = normalizarDoi(dObj.value) || dObj.value;
        if (!pmcidRes && pObj?.value) {
          const num = String(pObj.value).replace(/\D/g, '');
          if (num) pmcidRes = `PMC${num}`;
        }
        fonte = fonte === 'ncbi_id_converter' ? fonte : 'ncbi_eutilities';
      }
    } catch {
      /* ignore */
    }
  }

  if (pmcidRes && (!doiRes || !pmidRes)) {
    try {
      const numPmc = pmcidRes.replace(/\D/g, '');
      const qSum = construirParamsEutils({ db: 'pmc', id: numPmc });
      const resSum = await chamarJson(
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?${qSum}`
      );
      const doc = resSum?.result?.[numPmc];
      if (doc?.articleids?.length) {
        const dObj = doc.articleids.find((a) => a.idtype === 'doi');
        const mObj = doc.articleids.find((a) => a.idtype === 'pmid');
        if (!doiRes && dObj?.value) doiRes = normalizarDoi(dObj.value) || dObj.value;
        if (!pmidRes && mObj?.value) pmidRes = String(mObj.value).replace(/\D/g, '');
        fonte = fonte === 'ncbi_id_converter' ? fonte : 'ncbi_eutilities';
      }
    } catch {
      /* ignore */
    }
  }

  const out = { doi: doiRes, pmid: pmidRes, pmcid: pmcidRes, fonte, cached: false };
  if (usarCache && (doiRes || pmidRes || pmcidRes)) {
    salvarNoCache(chave, out, CACHE_TTL_OK_MS);
  }
  return out;
}

module.exports = {
  nomeNcbi,
  corrigirNomesInvertidos,
  porDoi,
  porPmid,
  porPmc,
  porSemanticScholar,
  porIsbn,
  porScieloPid,
  porUrlRegional,
  buscarTitulo,
  verificarRetratacaoArtigo,
  extrairRetratacaoCrossref,
  resolverIdentificadoresNcbi,
  criarLimitadorTaxa,
  obterMailtoPolite,
  obterConfigNcbi,
  normalizarDoi,
  separarNome,
  limparCsl,
};
