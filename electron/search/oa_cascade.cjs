'use strict';

const { OaHttpClient, ehStatusTemporario } = require('./oa_http_client.cjs');
const {
  normalizarDoi,
  normalizarTexto,
  validarArquivoTextoCompleto,
} = require('./oa_validator.cjs');

const ORDEM_PADRAO_CASCATA = [
  'europe_pmc',
  'ncbi_pmc',
  'unpaywall',
  'openalex',
  'semantic_scholar',
  'doaj',
  'openaire_zenodo',
  'core',
  'scielo',
];

async function extrairPrimeiraPaginaPdfPadrao(buffer) {
  if (!Buffer.isBuffer(buffer)) return '';
  let parser = null;
  try {
    const { PDFParse } = require('pdf-parse');
    parser = new PDFParse({ data: new Uint8Array(buffer) });
    const parsed = await parser.getText({ partial: [1] });
    return String(parsed?.text || '').slice(0, 8000);
  } catch {
    // PDF ilegível pelo parser: segue sem texto
    return '';
  } finally {
    await parser?.destroy?.().catch(() => {});
  }
}

/** Só aceita obra com o mesmo título, um autor coincidente e ano compatível. */
function mesmaObra({ titulo, autores, anoObra }, { tituloRef, autorRef, anoRef }) {
  const alvo = normalizarTexto(tituloRef);
  const sobrenome = normalizarTexto(autorRef).split(' ').pop() || '';
  if (alvo.length < 20 || sobrenome.length < 2) return false;
  if (normalizarTexto(titulo) !== alvo) return false;
  if (!autores.some((n) => normalizarTexto(n).split(' ').includes(sobrenome))) return false;
  return !anoRef || !anoObra || Math.abs(Number(anoRef) - Number(anoObra)) <= 1;
}

async function resolverDoiPorTituloAutor(http, titulo = '', primeiroAutor = '', ano = '') {
  const t = String(titulo || '').trim();
  if (!t || !primeiroAutor) return '';
  const mailParam = http.email ? `&mailto=${encodeURIComponent(http.email)}` : '';
  const url = `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(`${t} ${primeiroAutor}`)}&rows=5${mailParam}`;
  const res = await http.request(url, { cacheKey: `cr_title_${t.slice(0, 60)}` });
  const item = (res.ok ? res.data?.message?.items || [] : []).find((i) =>
    mesmaObra(
      {
        titulo: i.title?.[0],
        autores: (i.author || []).map((x) => x.family || x.name || ''),
        anoObra: i.issued?.['date-parts']?.[0]?.[0],
      },
      { tituloRef: t, autorRef: primeiroAutor, anoRef: ano }
    )
  );
  return item?.DOI ? normalizarDoi(item.DOI) : '';
}

async function consultarCrossref(http, doi) {
  const mailParam = http.email ? `?mailto=${encodeURIComponent(http.email)}` : '';
  const url = `https://api.crossref.org/works/${encodeURIComponent(doi)}${mailParam}`;
  const res = await http.request(url, { cacheKey: `crossref_${doi}` });
  if (!res.ok || !res.data?.message) {
    return { ok: false, status: res.status, error: res.error || 'Sem metadados', message: null };
  }
  const msg = res.data.message;
  const retratado =
    (Array.isArray(msg['update-to']) &&
      msg['update-to'].some((u) => /retract/i.test(String(u.type || u.label || '')))) ||
    Boolean(msg.relation?.['is-retracted-by']?.length);
  return {
    ok: true,
    status: res.status,
    message: msg,
    retratado,
    licencas: msg.license || [],
    linksTdm: (msg.link || []).map((l) => ({
      url: l.URL,
      contentType: l['content-type'],
      intendedApplication: l['intended-application'],
    })),
  };
}

async function clienteEuropePmc(http, doi) {
  const searchUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:%22${encodeURIComponent(doi)}%22&format=json&resultType=core`;
  const res = await http.request(searchUrl, { cacheKey: `epmc_${doi}` });
  if (!res.ok) return { fonte: 'europe_pmc', ok: false, status: res.status, erro: res.error };

  const hit = res.data?.resultList?.result?.[0];
  if (!hit) return { fonte: 'europe_pmc', ok: true, encontrado: false };

  const pmcid = hit.pmcid || '';
  if (pmcid && (hit.isOpenAccess === 'Y' || hit.hasTextMinedTerms === 'Y' || hit.fullTextIdList)) {
    const xmlUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/PMC/${encodeURIComponent(pmcid)}/fullTextXML`;
    const xmlRes = await http.request(xmlUrl, { responseType: 'text' });
    if (xmlRes.ok && typeof xmlRes.data === 'string' && xmlRes.data.includes('<article')) {
      return {
        fonte: 'europe_pmc',
        ok: true,
        encontrado: true,
        pmcid,
        url: xmlUrl,
        xmlText: xmlRes.data,
        versao: 'publishedVersion',
        licenca: hit.license || '',
      };
    }
  }
  return { fonte: 'europe_pmc', ok: true, encontrado: Boolean(pmcid), pmcid, url: '' };
}

async function clienteNcbiPmc(http, doi) {
  const tool = encodeURIComponent(http.appName || 'Bibliografia');
  const email = encodeURIComponent(http.email || 'contato@exemplo.org');
  const convUrl = `https://pmc.ncbi.nlm.nih.gov/tools/idconv/api/v1/articles/?ids=${encodeURIComponent(doi)}&format=json&tool=${tool}&email=${email}`;
  const res = await http.request(convUrl, { cacheKey: `ncbi_idconv_${doi}` });
  if (!res.ok) return { fonte: 'ncbi_pmc', ok: false, status: res.status, erro: res.error };

  const rec = res.data?.records?.[0];
  const pmcid = rec?.pmcid || '';
  if (!pmcid) return { fonte: 'ncbi_pmc', ok: true, encontrado: false };

  const xmlUrl = `https://www.ebi.ac.uk/europepmc/webservices/rest/PMC/${encodeURIComponent(pmcid)}/fullTextXML`;
  const xmlRes = await http.request(xmlUrl, { responseType: 'text' });
  if (xmlRes.ok && typeof xmlRes.data === 'string' && xmlRes.data.includes('<article')) {
    return {
      fonte: 'ncbi_pmc',
      ok: true,
      encontrado: true,
      pmcid,
      url: xmlUrl,
      xmlText: xmlRes.data,
      versao: 'publishedVersion',
      licenca: '',
    };
  }
  return { fonte: 'ncbi_pmc', ok: true, encontrado: true, pmcid, url: '' };
}

async function clienteUnpaywall(http, doi) {
  if (!http.email) {
    return {
      fonte: 'unpaywall',
      ok: false,
      erro: 'Email obrigatório para Unpaywall não configurado',
    };
  }
  const url = `https://api.unpaywall.org/v2/${encodeURIComponent(doi)}?email=${encodeURIComponent(http.email)}`;
  const res = await http.request(url, { cacheKey: `unpaywall_${doi}` });
  if (!res.ok) return { fonte: 'unpaywall', ok: false, status: res.status, erro: res.error };

  const best = res.data?.best_oa_location;
  const locs = Array.isArray(res.data?.oa_locations) ? res.data.oa_locations : [];
  const candidatos = [best, ...locs].filter((l) => l && (l.url_for_pdf || l.url));
  if (!candidatos.length)
    return { fonte: 'unpaywall', ok: true, encontrado: false, isOa: Boolean(res.data?.is_oa) };

  const escolhido = candidatos.find((c) => c.url_for_pdf) || candidatos[0];
  return {
    fonte: 'unpaywall',
    ok: true,
    encontrado: true,
    url: escolhido.url_for_pdf || escolhido.url,
    versao: escolhido.version || 'publishedVersion',
    licenca: escolhido.license || '',
  };
}

function respostaOpenAlex(w, via) {
  const best = w.best_oa_location || {};
  const oaUrl = best.pdf_url || w.open_access?.oa_url || best.landing_page_url || '';
  if (!oaUrl) {
    return {
      fonte: 'openalex',
      ok: true,
      encontrado: false,
      via,
      isOa: Boolean(w.open_access?.is_oa),
    };
  }
  return {
    fonte: 'openalex',
    ok: true,
    encontrado: true,
    via,
    url: oaUrl,
    versao: best.version || 'publishedVersion',
    licenca: best.license || '',
  };
}

async function clienteOpenAlex(
  http,
  doi,
  { pmid = '', titulo = '', issn = '', ano = '', autor = '' } = {}
) {
  const mail = http.email ? `mailto=${encodeURIComponent(http.email)}` : '';
  const base = 'https://api.openalex.org/works';
  let porDoi = null;
  if (doi) {
    const res = await http.request(
      `${base}/https://doi.org/${encodeURIComponent(doi)}${mail ? `?${mail}` : ''}`,
      { cacheKey: `openalex_${doi}` }
    );
    porDoi = res.ok
      ? respostaOpenAlex(res.data || {}, 'doi')
      : { fonte: 'openalex', ok: false, status: res.status, erro: res.error };
    if (porDoi.encontrado) return porDoi;
  }

  // Reserva quando o DOI falha ou não traz texto aberto: PMID, depois título (+ ISSN)
  const idPmid = String(pmid || '').replace(/\D/g, '');
  if (idPmid) {
    const res = await http.request(`${base}/pmid:${idPmid}${mail ? `?${mail}` : ''}`, {
      cacheKey: `openalex_pmid_${idPmid}`,
    });
    const r = res.ok ? respostaOpenAlex(res.data || {}, 'pmid') : null;
    if (r?.encontrado) return r;
  }

  const alvo = normalizarTexto(titulo);
  if (alvo.length >= 20) {
    const filtros = [`title.search:${alvo}`];
    const idIssn = String(issn || '').match(/\d{4}-\d{3}[\dXx]/)?.[0];
    if (idIssn) filtros.push(`primary_location.source.issn:${idIssn}`);
    const res = await http.request(
      `${base}?filter=${encodeURIComponent(filtros.join(','))}&per-page=5${mail ? `&${mail}` : ''}`,
      { cacheKey: `openalex_tit_${alvo.slice(0, 80)}_${idIssn || ''}` }
    );
    // Só aceita o mesmo título (e ano compatível): evita anexar outro artigo
    const igual = (res.ok ? res.data?.results || [] : []).find((w) =>
      mesmaObra(
        {
          titulo: w.title || w.display_name,
          autores: (w.authorships || []).map((x) => x.author?.display_name || ''),
          anoObra: w.publication_year,
        },
        { tituloRef: titulo, autorRef: autor, anoRef: ano }
      )
    );
    if (igual) {
      const r = respostaOpenAlex(igual, 'titulo');
      if (r.encontrado) return r;
    }
  }

  return porDoi || { fonte: 'openalex', ok: true, encontrado: false };
}

async function clienteSemanticScholar(http, doi, { apiKey = '' } = {}) {
  const url = `https://api.semanticscholar.org/graph/v1/paper/DOI:${encodeURIComponent(doi)}?fields=title,externalIds,openAccessPdf`;
  const headers = apiKey ? { 'x-api-key': apiKey } : {};
  const res = await http.request(url, { headers, cacheKey: `s2_${doi}` });
  if (!res.ok) return { fonte: 'semantic_scholar', ok: false, status: res.status, erro: res.error };

  const pdfUrl = res.data?.openAccessPdf?.url || '';
  if (!pdfUrl) return { fonte: 'semantic_scholar', ok: true, encontrado: false };

  return {
    fonte: 'semantic_scholar',
    ok: true,
    encontrado: true,
    url: pdfUrl,
    versao: 'publishedVersion',
    licenca: res.data?.openAccessPdf?.license || '',
  };
}

async function clienteCore(http, doi, { apiKey = '' } = {}) {
  if (!apiKey) {
    return { fonte: 'core', ok: false, erro: 'Chave da API CORE não configurada' };
  }
  const url = `https://api.core.ac.uk/v3/search/works?q=${encodeURIComponent(`doi:"${doi}"`)}&limit=1`;
  const res = await http.request(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cacheKey: `core_${doi}`,
  });
  if (!res.ok) return { fonte: 'core', ok: false, status: res.status, erro: res.error };

  const work = res.data?.results?.[0];
  const dlUrl = work?.downloadUrl || work?.sourceFulltextUrls?.[0] || '';
  if (!dlUrl) return { fonte: 'core', ok: true, encontrado: false };

  return {
    fonte: 'core',
    ok: true,
    encontrado: true,
    url: dlUrl,
    versao: 'acceptedVersion',
    licenca: '',
  };
}

async function clienteDoaj(http, doi) {
  const url = `https://doaj.org/api/search/articles/${encodeURIComponent(`doi:"${doi}"`)}`;
  const res = await http.request(url, { cacheKey: `doaj_${doi}` });
  if (!res.ok) return { fonte: 'doaj', ok: false, status: res.status, erro: res.error };

  const hit = res.data?.results?.[0];
  const links = hit?.bibjson?.link || [];
  const fulltext = links.find((l) => l.type === 'fulltext' && l.url);
  if (!fulltext?.url) return { fonte: 'doaj', ok: true, encontrado: false };

  return {
    fonte: 'doaj',
    ok: true,
    encontrado: true,
    url: fulltext.url,
    versao: 'publishedVersion',
    licenca: hit?.bibjson?.journal?.license?.[0]?.type || 'OA',
  };
}

async function clienteOpenAireZenodo(http, doi) {
  const url = `https://zenodo.org/api/records?q=${encodeURIComponent(`doi:"${doi}"`)}&size=1`;
  const res = await http.request(url, { cacheKey: `zenodo_${doi}` });
  if (!res.ok) return { fonte: 'openaire_zenodo', ok: false, status: res.status, erro: res.error };

  const rec = res.data?.hits?.hits?.[0];
  const pdfFile = (rec?.files || []).find((f) =>
    String(f.key || '')
      .toLowerCase()
      .endsWith('.pdf')
  );
  const dlUrl = pdfFile?.links?.self || '';
  if (!dlUrl) return { fonte: 'openaire_zenodo', ok: true, encontrado: false };

  return {
    fonte: 'openaire_zenodo',
    ok: true,
    encontrado: true,
    url: dlUrl,
    versao: 'acceptedVersion',
    licenca: rec?.metadata?.license?.id || '',
  };
}

async function clienteScielo(http, doi) {
  if (!doi.startsWith('10.1590/')) {
    return { fonte: 'scielo', ok: true, encontrado: false, motivo: 'DOI não é 10.1590' };
  }
  const ehPreprint = doi.toLowerCase().includes('scielopreprints');
  const landingUrl = `https://doi.org/${doi}`;
  const res = await http.request(landingUrl, { responseType: 'text', cacheKey: `scielo_${doi}` });
  if (!res.ok) return { fonte: 'scielo', ok: false, status: res.status, erro: res.error };

  const html = String(res.data || '');
  const mPdf = html.match(/href=["']([^"']*(?:\?format=pdf|\/pdf\/|\.pdf)[^"']*)["']/i);
  let pdfUrl = mPdf ? mPdf[1] : '';
  if (pdfUrl && pdfUrl.startsWith('/')) {
    try {
      const u = new URL(res.url || landingUrl);
      pdfUrl = `${u.origin}${pdfUrl}`;
    } catch {
      // mantém relativo
    }
  }
  if (!pdfUrl) return { fonte: 'scielo', ok: true, encontrado: false };

  return {
    fonte: 'scielo',
    ok: true,
    encontrado: true,
    url: pdfUrl,
    versao: ehPreprint ? 'preprint' : 'publishedVersion',
    revisaoPorPares: !ehPreprint,
    licenca: 'CC-BY',
  };
}

/**
 * Executa a cascata completa de busca de texto completo em acesso aberto para um DOI.
 */
async function buscarTextoCompletoAberto(
  doiBruto,
  {
    email = '',
    coreApiKey = '',
    semanticScholarApiKey = '',
    ordemFontes = ORDEM_PADRAO_CASCATA,
    fontesAtivas = null,
    cacheDir = null,
    extrairTextoPdf = extrairPrimeiraPaginaPdfPadrao,
    titulo = '',
    primeiroAutor = '',
    pmid = '',
    issn = '',
    ano = '',
    referenciaEhPublicado = true,
    fetchImpl = null,
    httpClient = null,
  } = {}
) {
  // Um cliente compartilhado preserva o controle de taxa entre várias referências
  const http = httpClient || new OaHttpClient({ email, cacheDir, fetchImpl });
  let doi = normalizarDoi(doiBruto);
  if (!doi && titulo) {
    doi = await resolverDoiPorTituloAutor(http, titulo, primeiroAutor, ano);
  }
  if (!doi) {
    return {
      doi: '',
      status: 'nao_localizado',
      nivelConferencia: 'não localizado',
      cascata: [],
    };
  }
  const crossref = await consultarCrossref(http, doi);
  const crossrefMeta = crossref.message || null;
  // Sem Crossref, confere o PDF com os metadados da própria referência
  const metaConferencia =
    crossrefMeta ||
    (titulo ? { title: [titulo], author: primeiroAutor ? [{ family: primeiroAutor }] : [] } : null);

  const registroCascata = [];
  const ordem =
    Array.isArray(ordemFontes) && ordemFontes.length ? ordemFontes : ORDEM_PADRAO_CASCATA;

  const mapaClientes = {
    europe_pmc: () => clienteEuropePmc(http, doi),
    ncbi_pmc: () => clienteNcbiPmc(http, doi),
    unpaywall: () => clienteUnpaywall(http, doi),
    openalex: () => clienteOpenAlex(http, doi, { pmid, titulo, issn, ano, autor: primeiroAutor }),
    semantic_scholar: () => clienteSemanticScholar(http, doi, { apiKey: semanticScholarApiKey }),
    doaj: () => clienteDoaj(http, doi),
    openaire_zenodo: () => clienteOpenAireZenodo(http, doi),
    core: () => clienteCore(http, doi, { apiKey: coreApiKey }),
    scielo: () => clienteScielo(http, doi),
  };

  let houveErroTransitorio = !crossref.ok && ehStatusTemporario(crossref.status);

  for (const nomeFonte of ordem) {
    if (fontesAtivas && fontesAtivas[nomeFonte] === false) continue;
    const fn = mapaClientes[nomeFonte];
    if (!fn) continue;

    const resp = await fn();
    registroCascata.push(resp);
    const opcionalSemChave = nomeFonte === 'semantic_scholar' && !semanticScholarApiKey;
    if (!resp.ok && !opcionalSemChave && ehStatusTemporario(resp.status)) {
      houveErroTransitorio = true;
    }
    if (!resp.ok || !resp.encontrado) continue;

    // Caso 1: XML JATS já retornado (Europe PMC / NCBI PMC)
    if (resp.xmlText) {
      const val = validarArquivoTextoCompleto({
        xmlText: resp.xmlText,
        doi,
        crossrefMeta: metaConferencia,
        versaoApi: resp.versao,
        referenciaEhPublicado,
      });
      if (val.valido) {
        return {
          doi,
          status: 'aberto_validado',
          fonte: nomeFonte,
          url: resp.url,
          versao: val.testes.versao,
          licenca: resp.licenca || '',
          baixadoEm: new Date().toISOString(),
          hashSha256: val.hashSha256,
          validacao: val.testes,
          nivelConferencia: val.testes.versaoDiferenteDaCitada
            ? 'texto completo de outra versão'
            : 'texto completo da versão publicada',
          xmlText: resp.xmlText,
          crossrefMeta,
          cascata: registroCascata,
        };
      }
      continue;
    }

    // Caso 2: URL de PDF retornada -> baixar e validar
    if (resp.url) {
      const dl = await http.request(resp.url, {
        responseType: 'buffer',
        cacheKey: `dl_${resp.url}`,
      });
      if (!dl.ok || !Buffer.isBuffer(dl.data)) {
        if (ehStatusTemporario(dl.status)) houveErroTransitorio = true;
        continue;
      }
      const primeiraPaginaTexto =
        typeof extrairTextoPdf === 'function' ? await extrairTextoPdf(dl.data) : '';
      const val = validarArquivoTextoCompleto({
        buffer: dl.data,
        primeiraPaginaTexto,
        doi,
        crossrefMeta: metaConferencia,
        versaoApi: resp.versao,
        referenciaEhPublicado,
      });
      if (val.valido) {
        return {
          doi,
          status: 'aberto_validado',
          fonte: nomeFonte,
          url: resp.url,
          versao: val.testes.versao,
          licenca: resp.licenca || '',
          revisaoPorPares: resp.revisaoPorPares !== false && val.testes.versao !== 'preprint',
          baixadoEm: new Date().toISOString(),
          hashSha256: val.hashSha256,
          validacao: val.testes,
          nivelConferencia:
            val.testes.versaoDiferenteDaCitada || val.testes.versao !== 'published'
              ? 'texto completo de outra versão'
              : 'texto completo da versão publicada',
          pdfBuffer: dl.data,
          crossrefMeta,
          cascata: registroCascata,
        };
      }
    }
  }

  return {
    doi,
    status: houveErroTransitorio ? 'erro_temporario_rede' : 'fechado',
    nivelConferencia: crossrefMeta ? 'só metadados' : 'não localizado',
    crossrefMeta,
    cascata: registroCascata,
  };
}

module.exports = {
  ORDEM_PADRAO_CASCATA,
  consultarCrossref,
  buscarTextoCompletoAberto,
};
