/**
 * electron/scielo_bvs_parser.cjs
 *
 * Conector e Normalizador Nativo para Literatura Regional de Saúde da América Latina (SciELO, BVS, LILACS).
 * Inspirado nas arquiteturas modulares do Paperlib e CSL-JSON.
 *
 * Funcionalidade:
 * 1. Identificação determinística de identificadores regionais (PIDs SciELO, códigos LILACS e BVS/BIREME);
 * 2. Decomposição estruturada de PIDs SciELO (padrão de 23 caracteres que codifica ISSN, Ano, Fascículo e Ordem);
 * 3. Conversão direta para o esquema canônico CSL-JSON sem dependência de BeautifulSoup ou Python;
 * 4. Validação de formato para periódicos da base SciELO Brasil / Saúde Coletiva.
 */

'use strict';

/**
 * Regex para PID clássico SciELO de 23 caracteres:
 * Ex: S0104-11692020000100015 -> S + ISSN (0104-1169) + Ano (2020) + Fascículo (0001) + Artigo (00015)
 */
const REGEX_PID_SCIELO = /\bS(\d{4}-\d{3}[0-9xX])(\d{4})(\d{4})(\d{5})\b/i;

/**
 * Regex para URLs da plataforma SciELO (antiga e nova)
 */
const REGEX_URL_SCIELO =
  /https?:\/\/(?:www\.)?scielo\.(?:br|org|cl|org\.co|org\.mx|sa\.cr)\/(?:j\/[a-zA-Z0-9-]+\/a\/[a-zA-Z0-9]+|scielo\.php\?[^ \t\r\n>]+)/i;

/**
 * Regex para identificadores e URLs da BVS / LILACS (BIREME / OPAS / OMS)
 */
const REGEX_LILACS_BVS = /\b(?:LILACS|BVS|BIREME|ID:\s*lil[-_]?\d+|lil-\d+)\b/i;
const REGEX_URL_BVS =
  /https?:\/\/pesquisa\.bvsalud\.org\/portal\/resource\/[a-zA-Z0-9_-]+\/(?:lil-[0-9]+|[a-zA-Z0-9]+)/i;

/**
 * Decodifica um PID SciELO canônico extraindo ISSN, ano de publicação e fascículo
 */
function decodificarPidScielo(pid = '') {
  const m = String(pid).match(REGEX_PID_SCIELO);
  if (!m) return null;

  const issn = m[1];
  const ano = parseInt(m[2], 10);
  const numFasciculo = parseInt(m[3], 10);
  const numArtigo = parseInt(m[4], 10);

  return {
    pidCanonica: `S${issn}${m[2]}${m[3]}${m[4]}`,
    issn,
    ano,
    fasciculo: numFasciculo > 0 ? numFasciculo : null,
    ordemArtigo: numArtigo,
    fonte: 'SciELO',
  };
}

/**
 * Analisa uma referência ou URL e extrai identificadores regionais de saúde
 */
function extrairIdentificadoresRegionais(texto = '') {
  const achados = {
    temSciElo: false,
    temLilacsBvs: false,
    pidScielo: null,
    urlSciElo: null,
    urlBvs: null,
    dadosPid: null,
  };

  if (!texto || typeof texto !== 'string') return achados;

  // 1. SciELO PID
  const mPid = texto.match(REGEX_PID_SCIELO);
  if (mPid) {
    achados.temSciElo = true;
    achados.pidScielo = mPid[0];
    achados.dadosPid = decodificarPidScielo(mPid[0]);
  }

  // 2. SciELO URL
  const mUrlSciElo = texto.match(REGEX_URL_SCIELO);
  if (mUrlSciElo) {
    achados.temSciElo = true;
    achados.urlSciElo = mUrlSciElo[0];
    if (!achados.pidScielo) {
      const mPidNaUrl = mUrlSciElo[0].match(/pid=([S0-9xX-]+)/i);
      if (mPidNaUrl) {
        achados.pidScielo = mPidNaUrl[1];
        achados.dadosPid = decodificarPidScielo(mPidNaUrl[1]);
      }
    }
  }

  // 3. LILACS / BVS
  if (REGEX_LILACS_BVS.test(texto) || REGEX_URL_BVS.test(texto)) {
    achados.temLilacsBvs = true;
    const mUrlBvs = texto.match(REGEX_URL_BVS);
    if (mUrlBvs) achados.urlBvs = mUrlBvs[0];
  }

  return achados;
}

/**
 * Normaliza uma referência regional transformando-a em formato compatível com CSL-JSON
 */
function normalizarRegistroRegional(ref = {}) {
  const texto = ref.textoOriginal || ref.raw || '';
  const idRegionais = extrairIdentificadoresRegionais(texto);

  if (!idRegionais.temSciElo && !idRegionais.temLilacsBvs) {
    return null;
  }

  const csl = {
    type: 'article-journal',
    title: ref.tituloBuscado || ref.titulo || '',
    issued: { 'date-parts': [[idRegionais.dadosPid?.ano || ref.ano || null]] },
    ISSN: idRegionais.dadosPid?.issn || null,
    issue: idRegionais.dadosPid?.fasciculo || null,
    URL: idRegionais.urlSciElo || idRegionais.urlBvs || ref.url || null,
    source: idRegionais.temSciElo ? 'SciELO Brasil / Regional' : 'BVS / LILACS',
    scieloPid: idRegionais.pidScielo || null,
  };

  return csl;
}

function inferirColecaoScieloPorUrl(url = '') {
  const u = String(url || '').toLowerCase();
  if (u.includes('scielo.br')) return 'scl';
  if (u.includes('scielo.org.co')) return 'col';
  if (u.includes('scielo.cl')) return 'chl';
  if (u.includes('scielo.org.mx')) return 'mex';
  if (u.includes('scielo.sa.cr')) return 'cri';
  if (u.includes('scielo.org.ar')) return 'arg';
  if (u.includes('scielo.org.pe')) return 'per';
  if (u.includes('scielo.org.uy')) return 'ury';
  if (u.includes('scielo.org.za')) return 'sza';
  if (u.includes('scielo.pt') || u.includes('scielo.mec.pt')) return 'prt';
  if (u.includes('scielo.isciii.es')) return 'esp';
  return 'scl';
}

function decodificarEntidadesBasicas(str = '') {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return '';
      }
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converte resposta JSON da API SciELO ArticleMeta (/api/v1/article/) para CSL-JSON canônico.
 */
function parsearArticleMetaSciElo(dados, pidFallback = null) {
  if (!dados || typeof dados !== 'object' || !dados.article) return null;
  const art = dados.article;

  const titulos = Array.isArray(art.v12) ? art.v12 : [];
  const titPt = titulos.find((t) => /^pt/i.test(t?.l || ''))?._;
  const titEn = titulos.find((t) => /^en/i.test(t?.l || ''))?._;
  const titulo = decodificarEntidadesBasicas(titPt || titEn || titulos[0]?._ || dados.title || '');
  if (!titulo) return null;

  const autores = (Array.isArray(art.v10) ? art.v10 : [])
    .map((a) => {
      const family = decodificarEntidadesBasicas(a?.s || '');
      const given = decodificarEntidadesBasicas(a?.n || '');
      if (family || given) return { family, given };
      if (a?._) return { literal: decodificarEntidadesBasicas(a._) };
      return null;
    })
    .filter(Boolean);

  const resumos = Array.isArray(art.v83) ? art.v83 : [];
  const resumoPt =
    resumos.find((r) => /^pt/i.test(r?.l || ''))?.a ||
    resumos.find((r) => /^pt/i.test(r?.l || ''))?._;
  const resumoEn =
    resumos.find((r) => /^en/i.test(r?.l || ''))?.a ||
    resumos.find((r) => /^en/i.test(r?.l || ''))?._;
  const abstract = decodificarEntidadesBasicas(
    resumoPt || resumoEn || resumos[0]?.a || resumos[0]?._ || ''
  );

  const doiBruto = art.v237?.[0]?._ || dados.doi || null;
  const doi = doiBruto
    ? String(doiBruto)
        .replace(/^https?:\/\/doi\.org\//i, '')
        .trim()
    : null;
  const anoStr = String(dados.publication_year || art.v65?.[0]?._ || '').slice(0, 4);
  const ano = /^\d{4}$/.test(anoStr) ? Number(anoStr) : null;
  const pid = dados.code || pidFallback || null;
  const issn = art.v35?.[0]?._ || (pid ? decodificarPidScielo(pid)?.issn : null) || null;

  return {
    type: 'article-journal',
    title: titulo,
    author: autores.length ? autores : undefined,
    'container-title': decodificarEntidadesBasicas(art.v30?.[0]?._ || '') || undefined,
    volume: art.v31?.[0]?._ ? String(art.v31[0]._).trim() : undefined,
    issue: art.v32?.[0]?._ ? String(art.v32[0]._).trim() : undefined,
    issued: ano ? { 'date-parts': [[ano]] } : undefined,
    DOI: doi || undefined,
    ISSN: issn || undefined,
    abstract: abstract || undefined,
    scieloPid: pid || undefined,
    URL: pid
      ? `https://www.scielo.br/scielo.php?script=sci_arttext&pid=${encodeURIComponent(pid)}`
      : undefined,
    source: 'SciELO ArticleMeta',
  };
}

/**
 * Extrai metadados Highwire Press / Google Scholar (<meta name="citation_*" content="...">)
 * presentes em páginas SciELO, OJS, LILACS e repositórios institucionais.
 */
function parsearMetaTagsHighwireHtml(html = '', urlOrigem = '') {
  const bruto = String(html || '');
  if (!bruto || bruto.length < 80) return null;

  const metas = new Map();
  const reMeta =
    /<meta\s+[^>]*?(?:name|property)\s*=\s*["']([^"']+)["'][^>]*?content\s*=\s*["']([^"']*)["'][^>]*>/gi;
  const reMetaInv =
    /<meta\s+[^>]*?content\s*=\s*["']([^"']*)["'][^>]*?(?:name|property)\s*=\s*["']([^"']+)["'][^>]*>/gi;

  let m;
  while ((m = reMeta.exec(bruto)) !== null) {
    const k = m[1].toLowerCase().trim();
    const v = decodificarEntidadesBasicas(m[2]);
    if (!v) continue;
    if (!metas.has(k)) metas.set(k, []);
    metas.get(k).push(v);
  }
  while ((m = reMetaInv.exec(bruto)) !== null) {
    const v = decodificarEntidadesBasicas(m[1]);
    const k = m[2].toLowerCase().trim();
    if (!v) continue;
    if (!metas.has(k)) metas.set(k, []);
    if (!metas.get(k).includes(v)) metas.get(k).push(v);
  }

  const titulo = metas.get('citation_title')?.[0] || metas.get('dc.title')?.[0] || '';
  if (!titulo || titulo.length < 6) return null;

  const autores = (metas.get('citation_author') || metas.get('dc.creator') || []).map((nome) => {
    if (nome.includes(',')) {
      const [fam, ...rest] = nome.split(',');
      return { family: fam.trim(), given: rest.join(',').trim() };
    }
    const partes = nome.trim().split(/\s+/);
    if (partes.length >= 2) {
      return { family: partes[partes.length - 1], given: partes.slice(0, -1).join(' ') };
    }
    return { literal: nome.trim() };
  });

  const dataStr =
    metas.get('citation_publication_date')?.[0] ||
    metas.get('citation_date')?.[0] ||
    metas.get('dc.date')?.[0] ||
    '';
  const mAno = dataStr.match(/\b(19\d\d|20\d\d)\b/);
  const doiBruto = metas.get('citation_doi')?.[0] || metas.get('dc.identifier.doi')?.[0] || '';
  const doi = doiBruto ? doiBruto.replace(/^https?:\/\/doi\.org\//i, '').trim() : undefined;
  const firstPage = metas.get('citation_firstpage')?.[0];
  const lastPage = metas.get('citation_lastpage')?.[0];
  const page = firstPage && lastPage ? `${firstPage}-${lastPage}` : firstPage || undefined;

  return {
    type: 'article-journal',
    title: titulo,
    author: autores.length ? autores : undefined,
    'container-title':
      metas.get('citation_journal_title')?.[0] ||
      metas.get('citation_journal_abbrev')?.[0] ||
      undefined,
    volume: metas.get('citation_volume')?.[0] || undefined,
    issue: metas.get('citation_issue')?.[0] || undefined,
    page,
    issued: mAno ? { 'date-parts': [[Number(mAno[1])]] } : undefined,
    DOI: doi || undefined,
    ISSN: metas.get('citation_issn')?.[0] || undefined,
    abstract: metas.get('citation_abstract')?.[0] || metas.get('dc.description')?.[0] || undefined,
    pdfUrl: metas.get('citation_pdf_url')?.[0] || undefined,
    URL: urlOrigem || undefined,
    source: /scielo/i.test(urlOrigem) ? 'SciELO HTML Meta' : 'Highwire/OJS Meta',
  };
}

/**
 * Converte um item da API pública do DOAJ (/api/search/articles/) para candidato de busca por título.
 */
function parsearDoajBibjson(item) {
  const bj = item?.bibjson;
  if (!bj || !bj.title) return null;
  const ids = Array.isArray(bj.identifier) ? bj.identifier : [];
  const doiObj = ids.find((x) => String(x?.type || '').toLowerCase() === 'doi' && x?.id);
  const issnObj = ids.find((x) => /issn/i.test(String(x?.type || '')) && x?.id);
  const links = Array.isArray(bj.link) ? bj.link : [];
  const fulltextLink = links.find((l) => l?.url)?.url || null;
  const autoresArr = (Array.isArray(bj.author) ? bj.author : [])
    .map((a) => a?.name)
    .filter(Boolean);
  const anoNum = parseInt(String(bj.year || '').replace(/\D/g, ''), 10);

  return {
    doi: doiObj
      ? String(doiObj.id)
          .replace(/^https?:\/\/doi\.org\//i, '')
          .trim()
      : null,
    titulo: decodificarEntidadesBasicas(bj.title),
    autores: autoresArr.slice(0, 4).join(', ') + (autoresArr.length > 4 ? ' et al.' : ''),
    ano: anoNum >= 1900 && anoNum <= 2100 ? anoNum : '',
    fonte: decodificarEntidadesBasicas(bj.journal?.title || 'DOAJ'),
    tipo: 'article-journal',
    issn: issnObj?.id || bj.journal?.issns?.[0] || null,
    url: fulltextLink,
    abstract: bj.abstract ? decodificarEntidadesBasicas(bj.abstract) : undefined,
    retratado: false,
    origemRegional: 'DOAJ',
  };
}

module.exports = {
  REGEX_PID_SCIELO,
  REGEX_URL_SCIELO,
  REGEX_LILACS_BVS,
  decodificarPidScielo,
  extrairIdentificadoresRegionais,
  normalizarRegistroRegional,
  inferirColecaoScieloPorUrl,
  parsearArticleMetaSciElo,
  parsearMetaTagsHighwireHtml,
  parsearDoajBibjson,
};
