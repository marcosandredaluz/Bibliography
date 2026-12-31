// Central de Buscadores: catálogo (editável), contagem automática via APIs abertas,
// resultados importáveis com paginação por cursor e histórico de buscas (para comparação e PRISMA).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { obterMailtoPolite, obterConfigNcbi, normalizarDoi } = require('../core/metadata.cjs');

function construirUa(mailto = obterMailtoPolite()) {
  return `Bibliografia/1.2.1 (https://github.com/marcosandredaluz/Bibliography; mailto:${mailto})`;
}

// login: 'livre' | 'parcial' | 'cadastro' | 'cafe' (CAPES/CAFe/instituição) | 'assinatura'
// {q} = termo de busca. Sem {q}, o link abre a página inicial do buscador.
const CATALOGO_PADRAO = [
  // Saúde – bases principais
  {
    id: 'pubmed',
    nome: 'PubMed / MEDLINE',
    categoria: 'Saúde – bases principais',
    login: 'livre',
    contagem: 'pubmed',
    url: 'https://pubmed.ncbi.nlm.nih.gov/?term={q}',
    descricao: 'Biomedicina e ciências da vida (NLM/EUA).',
  },
  {
    id: 'bvs',
    nome: 'BVS – Biblioteca Virtual em Saúde',
    categoria: 'Saúde – bases principais',
    login: 'livre',
    url: 'https://pesquisa.bvsalud.org/portal/?q={q}',
    descricao: 'Portal regional: LILACS, MEDLINE, BDENF, IBECS e outras.',
  },
  {
    id: 'lilacs',
    nome: 'LILACS',
    categoria: 'Saúde – bases principais',
    login: 'livre',
    url: 'https://pesquisa.bvsalud.org/portal/?q={q}&filter%5Bdb%5D%5B%5D=LILACS',
    descricao: 'Literatura latino-americana e do Caribe em saúde.',
  },
  {
    id: 'scielo',
    nome: 'SciELO',
    categoria: 'Saúde – bases principais',
    login: 'livre',
    url: 'https://search.scielo.org/?q={q}&lang=pt',
    descricao: 'Periódicos de acesso aberto da América Latina, Espanha e Portugal.',
  },
  {
    id: 'europepmc',
    nome: 'Europe PMC',
    categoria: 'Saúde – bases principais',
    login: 'livre',
    contagem: 'europepmc',
    url: 'https://europepmc.org/search?query={q}',
    descricao: 'PubMed + PMC + preprints + patentes; muito texto completo aberto.',
  },
  {
    id: 'embase',
    nome: 'Embase',
    categoria: 'Saúde – bases principais',
    login: 'cafe',
    url: 'https://www.embase.com/',
    descricao: 'Biomedicina e farmacologia (Elsevier). Acesso via CAPES/CAFe.',
  },
  {
    id: 'cinahl',
    nome: 'CINAHL (EBSCO)',
    categoria: 'Saúde – bases principais',
    login: 'cafe',
    url: 'https://search.ebscohost.com/',
    descricao: 'Enfermagem e profissões da saúde.',
  },
  {
    id: 'pedro',
    nome: 'PEDro',
    categoria: 'Saúde – bases principais',
    login: 'livre',
    url: 'https://search.pedro.org.au/',
    descricao: 'Evidências em fisioterapia.',
  },

  // Evidência
  {
    id: 'cochrane',
    nome: 'Cochrane Library',
    categoria: 'Evidência e revisões sistemáticas',
    login: 'parcial',
    url: 'https://www.cochranelibrary.com/search?searchBy=1&searchText={q}',
    descricao: 'Revisões sistemáticas e CENTRAL (ensaios controlados).',
  },
  {
    id: 'epistemonikos',
    nome: 'Epistemonikos',
    categoria: 'Evidência e revisões sistemáticas',
    login: 'livre',
    url: 'https://www.epistemonikos.org/pt/search?q={q}',
    descricao: 'Revisões sistemáticas e estudos primários relacionados.',
  },
  {
    id: 'trip',
    nome: 'TRIP Database',
    categoria: 'Evidência e revisões sistemáticas',
    login: 'parcial',
    url: 'https://www.tripdatabase.com/Searchresult?criteria={q}',
    descricao: 'Busca rápida de evidência clínica e diretrizes.',
  },
  {
    id: 'prospero',
    nome: 'PROSPERO',
    categoria: 'Evidência e revisões sistemáticas',
    login: 'livre',
    url: 'https://www.crd.york.ac.uk/prospero/',
    descricao: 'Registro de protocolos de revisões sistemáticas.',
  },

  // Ensaios clínicos
  {
    id: 'ctgov',
    nome: 'ClinicalTrials.gov',
    categoria: 'Ensaios clínicos',
    login: 'livre',
    contagem: 'ctgov',
    url: 'https://clinicaltrials.gov/search?term={q}',
    descricao: 'Registro de ensaios clínicos (EUA/mundo).',
  },
  {
    id: 'rebec',
    nome: 'ReBEC',
    categoria: 'Ensaios clínicos',
    login: 'livre',
    url: 'https://ensaiosclinicos.gov.br/',
    descricao: 'Registro Brasileiro de Ensaios Clínicos.',
  },
  {
    id: 'ictrp',
    nome: 'OMS – ICTRP',
    categoria: 'Ensaios clínicos',
    login: 'livre',
    url: 'https://trialsearch.who.int/',
    descricao: 'Plataforma internacional de registros de ensaios (OMS).',
  },

  // Multidisciplinares
  {
    id: 'capes',
    nome: 'Portal de Periódicos CAPES',
    categoria: 'Multidisciplinares',
    login: 'cafe',
    url: 'https://www.periodicos.capes.gov.br/index.php/acervo/buscador.html?q={q}',
    descricao: 'Acesso a Scopus, WoS, Embase etc. via login CAFe da instituição.',
  },
  {
    id: 'scopus',
    nome: 'Scopus',
    categoria: 'Multidisciplinares',
    login: 'cafe',
    url: 'https://www.scopus.com/results/results.uri?src=s&sot=b&sdt=b&s=TITLE-ABS-KEY({q})',
    descricao: 'Base multidisciplinar com métricas de citação (Elsevier).',
  },
  {
    id: 'wos',
    nome: 'Web of Science',
    categoria: 'Multidisciplinares',
    login: 'cafe',
    url: 'https://www.webofscience.com/wos/woscc/basic-search',
    descricao: 'Base multidisciplinar com índice de citações (Clarivate).',
  },
  {
    id: 'scholar',
    nome: 'Google Acadêmico',
    categoria: 'Multidisciplinares',
    login: 'livre',
    url: 'https://scholar.google.com/scholar?hl=pt-BR&q={q}',
    descricao: 'Amplo, inclui literatura cinzenta. Bom para complementar.',
  },
  {
    id: 'openalex',
    nome: 'OpenAlex',
    categoria: 'Multidisciplinares',
    login: 'livre',
    contagem: 'openalex',
    url: 'https://openalex.org/works?filter=default.search:{q}',
    descricao: 'Catálogo aberto com mais de 250 milhões de trabalhos.',
  },
  {
    id: 'semanticscholar',
    nome: 'Semantic Scholar',
    categoria: 'Multidisciplinares',
    login: 'livre',
    contagem: 'semanticscholar',
    url: 'https://www.semanticscholar.org/search?q={q}',
    descricao: 'Busca com IA, resumos TLDR e rede de citações.',
  },
  {
    id: 'lens',
    nome: 'Lens.org',
    categoria: 'Multidisciplinares',
    login: 'livre',
    url: 'https://www.lens.org/lens/search/scholar/list?q={q}',
    descricao: 'Literatura acadêmica e patentes.',
  },
  {
    id: 'crossref',
    nome: 'Crossref',
    categoria: 'Multidisciplinares',
    login: 'livre',
    contagem: 'crossref',
    url: 'https://search.crossref.org/search/works?q={q}&from_ui=yes',
    descricao: 'Registro oficial de DOIs.',
  },

  // Teses
  {
    id: 'bdtd',
    nome: 'BDTD (IBICT)',
    categoria: 'Teses e dissertações',
    login: 'livre',
    url: 'https://bdtd.ibict.br/vufind/Search/Results?lookfor={q}&type=AllFields',
    descricao: 'Biblioteca Digital Brasileira de Teses e Dissertações.',
  },
  {
    id: 'capesteses',
    nome: 'Catálogo de Teses CAPES',
    categoria: 'Teses e dissertações',
    login: 'livre',
    url: 'https://catalogodeteses.capes.gov.br/catalogo-teses/',
    descricao: 'Teses e dissertações defendidas no Brasil.',
  },

  // Descritores
  {
    id: 'decs',
    nome: 'DeCS/MeSH (BVS)',
    categoria: 'Descritores',
    login: 'livre',
    url: 'https://decs.bvsalud.org/',
    descricao: 'Descritores em Ciências da Saúde (português/inglês/espanhol).',
  },
  {
    id: 'mesh',
    nome: 'MeSH (NLM)',
    categoria: 'Descritores',
    login: 'livre',
    url: 'https://www.ncbi.nlm.nih.gov/mesh/?term={q}',
    descricao: 'Medical Subject Headings – vocabulário do PubMed.',
  },

  // Consulta clínica
  {
    id: 'uptodate',
    nome: 'UpToDate',
    categoria: 'Consulta clínica',
    login: 'assinatura',
    url: 'https://www.uptodate.com/contents/search?search={q}',
    descricao: 'Suporte à decisão clínica (assinatura).',
  },
  {
    id: 'dynamed',
    nome: 'DynaMed',
    categoria: 'Consulta clínica',
    login: 'assinatura',
    url: 'https://www.dynamed.com/',
    descricao: 'Suporte à decisão clínica (EBSCO).',
  },
];

function reconstruirResumoInvertido(invertedIndex) {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const palavras = [];
  for (const [palavra, posicoes] of Object.entries(invertedIndex)) {
    if (!Array.isArray(posicoes)) continue;
    for (const pos of posicoes) {
      palavras[pos] = palavra;
    }
  }
  return palavras.filter(Boolean).join(' ');
}

function anexarParametrosNcbi(url, opcoes = {}) {
  if (!/^https:\/\/(?:eutils|pmc|api)\.ncbi\.nlm\.nih\.gov\//i.test(url)) return url;
  const { tool, email, apiKey } = obterConfigNcbi(opcoes);
  try {
    const u = new URL(url);
    if (tool && !u.searchParams.has('tool')) u.searchParams.set('tool', tool);
    if (email && !u.searchParams.has('email')) u.searchParams.set('email', email);
    if (apiKey && !u.searchParams.has('api_key')) u.searchParams.set('api_key', apiKey);
    return u.toString();
  } catch {
    return url;
  }
}

async function buscarJson(url, opcoes = {}, jaRepetiu = false) {
  const mailto = obterMailtoPolite(opcoes);
  const urlFinal = anexarParametrosNcbi(url, opcoes);
  const headers = {
    'User-Agent': construirUa(mailto),
    Accept: 'application/json',
    ...(opcoes.headers || {}),
  };

  if (/^https:\/\/api\.semanticscholar\.org\//i.test(urlFinal)) {
    const s2Key = opcoes.apiKey || process.env.SEMANTIC_SCHOLAR_API_KEY || '';
    if (s2Key && !headers['x-api-key'] && !headers['X-API-Key']) {
      headers['x-api-key'] = s2Key;
    }
  }

  if (typeof opcoes.fetcher === 'function') {
    return opcoes.fetcher(urlFinal, { headers });
  }

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(urlFinal, { headers, signal: ctrl.signal });
    if (res.status === 429) {
      const espera = Number(res.headers.get('retry-after')) || 2;
      if (!jaRepetiu && espera <= 5) {
        clearTimeout(t);
        await new Promise((r) => setTimeout(r, espera * 1000));
        return await buscarJson(url, opcoes, true);
      }
      throw new Error('Limite temporário de requisições da API atingido (HTTP 429).');
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('tempo esgotado');
    throw e;
  } finally {
    clearTimeout(t);
  }
}

const enc = encodeURIComponent;

// ---------- Contagem de resultados ----------
const CONTADORES = {
  pubmed: async (q, opcoes = {}) =>
    Number(
      (
        await buscarJson(
          `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=0&term=${enc(q)}`,
          opcoes
        )
      ).esearchresult?.count ?? NaN
    ),
  europepmc: async (q, opcoes = {}) =>
    (
      await buscarJson(
        `https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&pageSize=1&query=${enc(q)}`,
        opcoes
      )
    ).hitCount,
  openalex: async (q, opcoes = {}) => {
    const mailto = obterMailtoPolite(opcoes);
    const d = await buscarJson(
      `https://api.openalex.org/works?per-page=1&search=${enc(q)}&mailto=${enc(mailto)}`,
      opcoes
    );
    if (d?.meta?.count != null) return d.meta.count;
    if (d?.error)
      throw new Error(
        d.error === 'Rate limit exceeded' ? 'Limite temporário da API OpenAlex' : String(d.error)
      );
    throw new Error('resposta inesperada');
  },
  ctgov: async (q, opcoes = {}) =>
    (
      await buscarJson(
        `https://clinicaltrials.gov/api/v2/studies?countTotal=true&pageSize=1&query.term=${enc(q)}`,
        opcoes
      )
    ).totalCount,
  crossref: async (q, opcoes = {}) => {
    const mailto = obterMailtoPolite(opcoes);
    return (
      await buscarJson(
        `https://api.crossref.org/works?rows=0&query=${enc(q)}&mailto=${enc(mailto)}`,
        opcoes
      )
    ).message?.['total-results'];
  },
  semanticscholar: async (q, opcoes = {}) =>
    (
      await buscarJson(
        `https://api.semanticscholar.org/graph/v1/paper/search?query=${enc(q)}&limit=1&fields=paperId`,
        opcoes
      )
    ).total,
};

async function contar(contadorId, q, opcoes = {}) {
  const fn = CONTADORES[contadorId];
  if (!fn) throw new Error('Este buscador não tem contagem automática.');
  const n = await fn(q, opcoes);
  if (n == null || Number.isNaN(n)) throw new Error('resposta inesperada');
  return n;
}

// ---------- Resultados importáveis (com paginação) ----------
async function resultadosPubmed(q, n = 20, opcoes = {}) {
  const retstart = Math.max(0, parseInt(opcoes.cursor ?? opcoes.offset ?? 0, 10) || 0);
  const es = await buscarJson(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${n}&retstart=${retstart}&term=${enc(q)}`,
    opcoes
  );
  const ids = es.esearchresult?.idlist || [];
  const total = es.esearchresult?.count != null ? Number(es.esearchresult.count) : null;
  if (!ids.length) return { itens: [], nextCursor: null, total };

  const s =
    (
      await buscarJson(
        `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`,
        opcoes
      )
    ).result || {};

  const itens = ids.map((id) => {
    const r = s[id] || {};
    const doi = (r.articleids || []).find((a) => a.idtype === 'doi')?.value;
    return {
      pmid: id,
      doi: doi ? normalizarDoi(doi) || doi : null,
      titulo: r.title || '',
      autores:
        (r.authors || [])
          .slice(0, 4)
          .map((a) => a.name)
          .join(', ') + ((r.authors || []).length > 4 ? ' et al.' : ''),
      ano: (r.pubdate || '').slice(0, 4),
      fonte: r.fulljournalname || r.source || '',
      tipos: r.pubtype || [],
      url: `https://pubmed.ncbi.nlm.nih.gov/${id}/`,
    };
  });

  const proximo = retstart + itens.length;
  const nextCursor = total != null && proximo < total ? String(proximo) : null;
  return { itens, nextCursor, total };
}

async function resultadosEuropePmc(q, n = 20, opcoes = {}) {
  const cursorMark = opcoes.cursor || '*';
  const d = await buscarJson(
    `https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=lite&pageSize=${n}&cursorMark=${enc(cursorMark)}&query=${enc(q)}`,
    opcoes
  );
  const itens = (d.resultList?.result || []).map((r) => ({
    pmid: r.pmid,
    doi: r.doi ? normalizarDoi(r.doi) || r.doi : null,
    titulo: r.title || '',
    autores: r.authorString || '',
    ano: r.pubYear || '',
    fonte: r.journalTitle || r.bookOrReportDetails?.publisher || '',
    acessoAberto: r.isOpenAccess === 'Y',
    url: r.pmid
      ? `https://europepmc.org/article/MED/${r.pmid}`
      : r.doi
        ? `https://doi.org/${r.doi}`
        : null,
  }));
  const nextCursor =
    d.nextCursorMark && d.nextCursorMark !== cursorMark && itens.length > 0
      ? d.nextCursorMark
      : null;
  return { itens, nextCursor, total: d.hitCount ?? null };
}

async function resultadosOpenAlex(q, n = 20, opcoes = {}) {
  const mailto = obterMailtoPolite(opcoes);
  const cursor = opcoes.cursor || '*';
  const campos = [
    'id',
    'doi',
    'ids',
    'display_name',
    'title',
    'authorships',
    'publication_year',
    'primary_location',
    'cited_by_count',
    'open_access',
    'abstract_inverted_index',
    'is_retracted',
  ].join(',');
  const url =
    `https://api.openalex.org/works?per-page=${n}` +
    `&cursor=${enc(cursor)}` +
    `&search=${enc(q)}` +
    `&select=${campos}` +
    `&mailto=${enc(mailto)}`;
  const d = await buscarJson(url, opcoes);
  const itens = (d.results || []).map((r) => ({
    doi: r.doi ? r.doi.replace(/^https?:\/\/doi\.org\//i, '') : null,
    pmid: r.ids?.pmid ? String(r.ids.pmid).replace(/\D/g, '') : null,
    titulo: r.display_name || r.title || '',
    autores:
      (r.authorships || [])
        .slice(0, 4)
        .map((a) => a.author?.display_name)
        .filter(Boolean)
        .join(', ') + ((r.authorships || []).length > 4 ? ' et al.' : ''),
    ano: r.publication_year || '',
    fonte: r.primary_location?.source?.display_name || '',
    citacoes: r.cited_by_count,
    acessoAberto: !!r.open_access?.is_oa,
    retratado: !!r.is_retracted,
    resumo: reconstruirResumoInvertido(r.abstract_inverted_index),
    url: r.doi || r.id,
  }));
  return {
    itens,
    nextCursor: d.meta?.next_cursor || null,
    total: d.meta?.count ?? null,
  };
}

async function resultadosCrossref(q, n = 20, opcoes = {}) {
  const mailto = obterMailtoPolite(opcoes);
  const cursor = opcoes.cursor || '*';
  const select =
    'DOI,title,author,issued,container-title,type,publisher,is-referenced-by-count,URL';
  const url =
    `https://api.crossref.org/works?rows=${n}` +
    `&query=${enc(q)}` +
    `&cursor=${enc(cursor)}` +
    `&select=${select}` +
    `&mailto=${enc(mailto)}`;
  const d = await buscarJson(url, opcoes);
  const msg = d?.message || {};
  const itens = (msg.items || []).map((it) => ({
    doi: it.DOI ? normalizarDoi(it.DOI) || it.DOI : null,
    titulo: (Array.isArray(it.title) ? it.title[0] : it.title) || '',
    autores:
      (it.author || [])
        .slice(0, 4)
        .map((a) => [a.family, a.given].filter(Boolean).join(', ') || a.name)
        .filter(Boolean)
        .join('; ') + ((it.author || []).length > 4 ? ' et al.' : ''),
    ano: it.issued?.['date-parts']?.[0]?.[0] || '',
    fonte:
      (Array.isArray(it['container-title']) ? it['container-title'][0] : it['container-title']) ||
      it.publisher ||
      '',
    citacoes: it['is-referenced-by-count'],
    tipo: it.type || 'article-journal',
    url: it.URL || (it.DOI ? `https://doi.org/${it.DOI}` : null),
  }));
  return {
    itens,
    nextCursor: msg['next-cursor'] && itens.length > 0 ? msg['next-cursor'] : null,
    total: msg['total-results'] ?? null,
  };
}

async function resultadosCtgov(q, n = 20, opcoes = {}) {
  const pageToken = opcoes.cursor ? `&pageToken=${enc(opcoes.cursor)}` : '';
  const url = `https://clinicaltrials.gov/api/v2/studies?countTotal=true&pageSize=${n}&query.term=${enc(q)}${pageToken}`;
  const d = await buscarJson(url, opcoes);
  const itens = (d?.studies || []).map((st) => {
    const p = st.protocolSection || {};
    const idMod = p.identificationModule || {};
    const statusMod = p.statusModule || {};
    const sponsorMod = p.sponsorCollaboratorsModule || {};
    const condMod = p.conditionsModule || {};
    const nctId = idMod.nctId || '';
    const dataStr =
      statusMod.startDateStruct?.date || statusMod.studyFirstPostDateStruct?.date || '';
    const mAno = String(dataStr).match(/\b(19\d\d|20\d\d)\b/);
    return {
      nctId,
      titulo: idMod.briefTitle || idMod.officialTitle || nctId || '(Estudo clínico)',
      autores: sponsorMod.leadSponsor?.name || '',
      ano: mAno ? mAno[1] : '',
      fonte: 'ClinicalTrials.gov',
      statusEnsaio: statusMod.overallStatus || '',
      condicoes: Array.isArray(condMod.conditions) ? condMod.conditions : [],
      tipo: 'trial',
      url: nctId ? `https://clinicaltrials.gov/study/${nctId}` : null,
    };
  });
  return {
    itens,
    nextCursor: d?.nextPageToken || null,
    total: d?.totalCount ?? null,
  };
}

async function resultadosSemanticScholar(q, n = 20, opcoes = {}) {
  const offset = Math.max(0, parseInt(opcoes.cursor ?? opcoes.offset ?? 0, 10) || 0);
  const fields =
    'title,year,authors,venue,externalIds,citationCount,isOpenAccess,openAccessPdf,tldr,url,isRetracted';
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${enc(q)}&limit=${n}&offset=${offset}&fields=${fields}`;
  const d = await buscarJson(url, opcoes);
  const itens = (d?.data || []).map((r) => {
    const doi = r.externalIds?.DOI ? normalizarDoi(r.externalIds.DOI) || r.externalIds.DOI : null;
    const pmid = r.externalIds?.PubMed ? String(r.externalIds.PubMed).replace(/\D/g, '') : null;
    return {
      s2Id: r.paperId || null,
      doi,
      pmid,
      titulo: r.title || '',
      autores:
        (r.authors || [])
          .slice(0, 4)
          .map((a) => a.name)
          .filter(Boolean)
          .join(', ') + ((r.authors || []).length > 4 ? ' et al.' : ''),
      ano: r.year || '',
      fonte: r.venue || 'Semantic Scholar',
      citacoes: r.citationCount,
      tldr: r.tldr?.text || '',
      acessoAberto: Boolean(r.isOpenAccess),
      pdfUrl: r.openAccessPdf?.url || null,
      retratado: Boolean(r.isRetracted),
      url: r.url || (doi ? `https://doi.org/${doi}` : null),
    };
  });
  return {
    itens,
    nextCursor: d?.next != null ? String(d.next) : null,
    total: d?.total ?? null,
  };
}

const RESULTADOS = {
  pubmed: resultadosPubmed,
  europepmc: resultadosEuropePmc,
  openalex: resultadosOpenAlex,
  crossref: resultadosCrossref,
  ctgov: resultadosCtgov,
  semanticscholar: resultadosSemanticScholar,
};

async function resultadosPaginados(fonte, q, opcoes = {}) {
  const fn = RESULTADOS[fonte];
  if (!fn) throw new Error('Fonte sem listagem de resultados.');
  const limite = opcoes.limit || 20;
  const res = await fn(q, limite, opcoes);
  return {
    fonte,
    itens: res.itens || [],
    nextCursor: res.nextCursor || null,
    total: res.total ?? null,
  };
}

async function resultados(fonte, q, opcoes = {}) {
  const res = await resultadosPaginados(fonte, q, opcoes);
  return res.itens;
}

// ---------- Catálogo personalizado e histórico (na pasta da biblioteca) ----------
async function lerCatalogo(raiz) {
  let personal = { buscadores: [], ocultos: [], favoritos: null };
  try {
    personal = {
      ...personal,
      ...JSON.parse(await fsp.readFile(path.join(raiz, 'buscadores.json'), 'utf8')),
    };
  } catch {
    /* ainda não personalizado */
  }
  const favoritos = personal.favoritos || [
    'pubmed',
    'bvs',
    'scielo',
    'cochrane',
    'europepmc',
    'scholar',
    'capes',
  ];
  const porId = new Map(CATALOGO_PADRAO.map((b) => [b.id, { ...b, padrao: true }]));
  for (const b of personal.buscadores || [])
    porId.set(b.id, { ...(porId.get(b.id) || {}), ...b, personalizado: true });
  return [...porId.values()].map((b) => ({
    ...b,
    oculto: (personal.ocultos || []).includes(b.id),
    favorito: favoritos.includes(b.id),
  }));
}

async function salvarCatalogo(raiz, { buscadores }) {
  // Guarda só o que difere do padrão (novos ou editados) + ocultos e favoritos.
  const padrao = new Map(CATALOGO_PADRAO.map((b) => [b.id, b]));
  const campos = ['nome', 'categoria', 'login', 'url', 'descricao', 'contagem'];
  const diffs = buscadores
    .filter((b) => {
      const p = padrao.get(b.id);
      return !p || campos.some((c) => (b[c] || '') !== (p[c] || ''));
    })
    .map((b) =>
      Object.fromEntries(['id', ...campos].filter((c) => b[c] != null).map((c) => [c, b[c]]))
    );
  const dados = {
    buscadores: diffs,
    ocultos: buscadores.filter((b) => b.oculto).map((b) => b.id),
    favoritos: buscadores.filter((b) => b.favorito).map((b) => b.id),
  };
  await fsp.writeFile(path.join(raiz, 'buscadores.json'), JSON.stringify(dados, null, 2), 'utf8');
  return lerCatalogo(raiz);
}

function dirBuscas(raiz) {
  return path.join(raiz, 'buscas');
}

async function listarBuscas(raiz) {
  const dir = dirBuscas(raiz);
  await fsp.mkdir(dir, { recursive: true });
  const arquivos = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json'));
  const itens = [];
  for (const f of arquivos) {
    try {
      itens.push({
        ...JSON.parse(await fsp.readFile(path.join(dir, f), 'utf8')),
        id: f.slice(0, -5),
      });
    } catch {
      /* ignora arquivo ilegível */
    }
  }
  return itens.sort((a, b) => String(b.data).localeCompare(String(a.data)));
}

async function salvarBusca(raiz, busca) {
  const dir = dirBuscas(raiz);
  await fsp.mkdir(dir, { recursive: true });
  const agora = new Date();
  const id =
    busca.id ||
    `${agora.toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${String(busca.consulta || 'busca')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 40)
      .replace(/^-|-$/g, '')}`;
  const dados = {
    ...busca,
    id,
    data: busca.data || agora.toISOString(),
    modificadoEm: agora.toISOString(),
  };
  await fsp.writeFile(path.join(dir, `${id}.json`), JSON.stringify(dados, null, 2), 'utf8');
  return dados;
}

async function excluirBusca(raiz, id) {
  const arq = path.join(dirBuscas(raiz), `${path.basename(id)}.json`);
  if (fs.existsSync(arq)) {
    await fsp.mkdir(path.join(raiz, 'lixeira'), { recursive: true });
    await fsp.rename(arq, path.join(raiz, 'lixeira', `busca-${path.basename(id)}.json`));
  }
  return true;
}

module.exports = {
  CATALOGO_PADRAO,
  contar,
  resultados,
  resultadosPaginados,
  reconstruirResumoInvertido,
  lerCatalogo,
  salvarCatalogo,
  listarBuscas,
  salvarBusca,
  excluirBusca,
};
