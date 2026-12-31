'use strict';

/**
 * Localiza e baixa o original de uma referência de qualquer tipo (artigo, livro, tese, norma, relatório).
 * Junta os endereços de várias bases, tenta um por um, entra na página quando o endereço não é o PDF
 * e só aceita o arquivo que confere com a obra. Quando não consegue, diz por quê e onde abrir.
 */

const fs = require('fs');
const { lerCorpoLimitado, urlWeb } = require('../core/acesso_arquivos.cjs');
const { normalizarDoi } = require('../core/metadata.cjs');
const { atoDe } = require('../audit/engines/mesma_obra.cjs');

const UA = 'Mozilla/5.0 (compatible; Bibliografia/1.2)';
const TEMPO_API_MS = 12000;
const TEMPO_ARQUIVO_MS = 25000;
const TEMPO_TOTAL_MS = 75000;
const MAX_TENTATIVAS = 10;
const ACERVO_PMC = 'https://pmc-oa-opendata.s3.amazonaws.com/';

const MOTIVOS = {
  sem_endereco: 'Nenhuma versão gratuita encontrada nas bases consultadas',
  bloqueado: 'O site recusou o download automático; baixe pelo navegador e salve na pasta',
  pagina_sem_pdf: 'O endereço abre uma página sem PDF para baixar',
  outra_obra: 'O arquivo encontrado não corresponde à obra citada',
  link_quebrado: 'O endereço da referência não existe mais',
  rede: 'O site não respondeu; tente de novo mais tarde',
  base_fora: 'Uma das bases de busca não respondeu; tente de novo mais tarde',
};

const RE_VERIFICACAO =
  /client challenge|just a moment|captcha|perfdrive|cf-challenge|verify(?:ing)? (?:that )?you are (?:a )?human|access denied/i;

const normalizar = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const palavras = (s) => [...new Set(normalizar(s).split(' '))].filter((p) => p.length >= 4);

/** Endereço público: o texto do documento não pode apontar o app para a rede interna. */
function enderecoPublico(url) {
  if (!urlWeb(url)) return false;
  const h = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return !(
    h === 'localhost' ||
    /\.(?:local|localhost|internal|lan)$/.test(h) ||
    h.includes(':') ||
    /^(?:0|10|127)\.|^192\.168\.|^169\.254\.|^172\.(?:1[6-9]|2\d|3[01])\./.test(h) ||
    !h.includes('.')
  );
}

/** Segue redirecionamentos um a um, conferindo cada destino. */
async function pedir(url, { accept, tempo, busca = fetch } = {}) {
  let atual = url;
  for (let salto = 0; salto < 8; salto++) {
    if (!enderecoPublico(atual))
      throw Object.assign(new Error('Endereço recusado'), { status: -1 });
    const res = await busca(atual, {
      headers: { 'User-Agent': UA, Accept: accept || '*/*' },
      redirect: 'manual',
      signal: AbortSignal.timeout(tempo || TEMPO_API_MS),
    });
    const destino = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!destino) return { res, url: atual };
    await res.body?.cancel?.().catch(() => {});
    atual = new URL(destino, atual).href;
  }
  throw new Error('Redirecionamentos demais');
}

/** null = a base respondeu que não tem; a falha da base é anotada para não virar "não existe". */
async function lerJson(url, busca, aoFalhar = null) {
  try {
    const { res } = await pedir(url, { accept: 'application/json', busca });
    if (res.ok) return await res.json();
    if (res.status !== 404 && res.status !== 422) aoFalhar?.();
    await res.body?.cancel?.().catch(() => {});
  } catch {
    aoFalhar?.();
  }
  return null;
}

/** Acervo aberto do PMC, publicado para acesso por programas: devolve o PDF da versão mais nova. */
async function pdfDoAcervoPmc(pmcid, busca, aoFalhar = null) {
  const id = `PMC${String(pmcid).replace(/\D/g, '')}`;
  try {
    const { res } = await pedir(`${ACERVO_PMC}?list-type=2&prefix=${id}.&max-keys=200`, { busca });
    if (!res.ok) {
      aoFalhar?.();
      return null;
    }
    const xml = await res.text();
    const chaves = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)]
      .map((m) => m[1].match(new RegExp(`^${id}\\.(\\d+)/${id}\\.\\1\\.pdf$`)))
      .filter(Boolean)
      .sort((a, b) => Number(b[1]) - Number(a[1]));
    return chaves.length ? ACERVO_PMC + chaves[0][0] : null;
  } catch {
    aoFalhar?.();
    return null;
  }
}

/** Corrige endereço colado de documento: hífen especial, espaço no meio, pontuação no fim. */
function limparUrl(url) {
  return String(url || '')
    .replace(/[\u2010\u2011\u2012\u2013]/g, '-')
    .replace(/[\u200b\u00ad]/g, '')
    .replace(/[.,;:>\])}'"”]+$/, (fim, pos, s) =>
      fim.startsWith(')') && s.slice(0, pos).includes('(') ? ')' : ''
    );
}

function urlsDoTexto(texto) {
  return [
    ...new Set((String(texto || '').match(/https?:\/\/[^\s<>"“”]+/gi) || []).map(limparUrl)),
  ].filter((u) => enderecoPublico(u) && !/^https?:\/\/(?:dx\.)?doi\.org\//i.test(u));
}

/** O registro da base é a mesma obra? Exige título quase igual e autor ou ano compatível. */
function mesmaObra(ref, { titulo, autores, ano }) {
  const a = palavras(ref.titulo);
  const b = palavras(titulo);
  if (a.length < 2 || !b.length) return false;
  const comuns = a.filter((p) => b.includes(p)).length;
  // Subtítulo pode faltar de um dos lados, mas o título curto não pode ser só um pedaço do outro
  const cobertura = comuns / Math.min(a.length, b.length);
  if (cobertura < 0.85 || comuns / Math.max(a.length, b.length) < 0.45) return false;
  const sobrenomes = palavras(ref.autor).concat(normalizar(ref.autor).split(' ')).filter(Boolean);
  const autorTexto = ` ${normalizar(autores)} `;
  const autorBate = sobrenomes.some((s) => s.length >= 2 && autorTexto.includes(` ${s} `));
  const anoBate = ano && ref.ano && Math.abs(Number(ano) - Number(ref.ano)) <= 1;
  return a.length >= 4 ? autorBate || (!autores && anoBate) : autorBate && anoBate;
}

const urlsOpenAlex = (w) =>
  [w?.best_oa_location, w?.primary_location, ...(w?.locations || [])]
    .filter((l) => l && (l.is_oa || l.pdf_url))
    .flatMap((l) => [l.pdf_url, l.landing_page_url])
    .concat(w?.open_access?.oa_url);

/** Lista ordenada de endereços possíveis, sem repetição. */
async function* candidatos(ref, busca, aoFalhar) {
  for (const u of ref.urls) yield { url: u, origem: 'endereço da referência' };

  const doi = normalizarDoi(ref.doi);
  if (doi) {
    const d = encodeURI(doi);
    const [oa, up, ep] = await Promise.all([
      lerJson(`https://api.openalex.org/works/https://doi.org/${d}`, busca, aoFalhar),
      lerJson(
        `https://api.unpaywall.org/v2/${d}?email=pesquisa@bibliografia.local`,
        busca,
        aoFalhar
      ),
      lerJson(
        `https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=1&query=${encodeURIComponent(`DOI:"${doi}"`)}`,
        busca,
        aoFalhar
      ),
    ]);
    const daEpmc = ep?.resultList?.result?.[0];
    const pmcid = daEpmc?.pmcid;
    const listas = [
      [up?.best_oa_location, ...(up?.oa_locations || [])].flatMap((l) => [l?.url_for_pdf, l?.url]),
      urlsOpenAlex(oa),
      (daEpmc?.fullTextUrlList?.fullTextUrl || [])
        .filter((f) => /pdf/i.test(f.documentStyle) && /free|open/i.test(f.availability))
        .map((f) => f.url),
    ];
    const doPmc =
      (pmcid || ref.pmcid) && (await pdfDoAcervoPmc(pmcid || ref.pmcid, busca, aoFalhar));
    if (doPmc) yield { url: doPmc, origem: 'PubMed Central' };
    const nomes = ['Unpaywall', 'OpenAlex', 'Europe PMC'];
    // Todos os PDFs diretos antes de qualquer página
    for (const direto of [true, false]) {
      for (let k = 0; k < listas.length; k++) {
        for (const u of listas[k]) {
          if (u && pareceUrlPdf(u) === direto) yield { url: u, origem: nomes[k] };
        }
      }
    }
    if (oa?.open_access?.is_oa || up?.is_oa || /^10\.(?:1590|11606|5935)\//.test(doi)) {
      yield { url: `https://doi.org/${d}`, origem: 'página do DOI' };
    }
    return;
  }
  const doPmc = ref.pmcid && (await pdfDoAcervoPmc(ref.pmcid, busca, aoFalhar));
  if (doPmc) yield { url: doPmc, origem: 'PubMed Central' };

  // Sem DOI (livro, tese, relatório, norma): procura pelo título e confere a obra
  if (palavras(ref.titulo).length < 2) return;
  const titulo = String(ref.titulo)
    .replace(/[|,:;()[\]"“”]/g, ' ')
    .slice(0, 180);
  const [oa, bdtd] = await Promise.all([
    lerJson(
      `https://api.openalex.org/works?per-page=8&filter=title.search:${encodeURIComponent(titulo)}`,
      busca,
      aoFalhar
    ),
    /\b(?:tese|disserta|monografia|trabalho de conclus|thesis|mestrado|doutorado)/i.test(ref.texto)
      ? lerJson(
          `https://bdtd.ibict.br/vufind/api/v1/search?type=Title&limit=5&lookfor=${encodeURIComponent(titulo)}`,
          busca,
          aoFalhar
        )
      : null,
  ]);
  for (const r of bdtd?.records || []) {
    const autores = Object.keys(r.authors?.primary || {}).join(' ');
    if (!mesmaObra(ref, { titulo: r.title, autores })) continue;
    for (const u of r.urls || []) yield { url: u.url, origem: 'BDTD' };
  }
  for (const w of oa?.results || []) {
    const autores = (w.authorships || []).map((a) => a.author?.display_name).join(' ');
    if (!mesmaObra(ref, { titulo: w.display_name, autores, ano: w.publication_year })) continue;
    for (const u of urlsOpenAlex(w)) if (u) yield { url: u, origem: 'OpenAlex' };
  }
}

function pareceUrlPdf(u) {
  return /\.pdf(?:$|[?#])|format=pdf|blobtype=pdf|sci_pdf|\/pdf(?:\/|$|\?)|\/bitstream/i.test(u);
}

/** Links de PDF dentro da página: etiqueta acadêmica primeiro, depois links que terminam em PDF. */
function pdfsDaPagina(html, base) {
  const achados = [];
  const decodificar = (s) => s.replace(/&amp;/g, '&').replace(/&#x?0*(?:38|26);/gi, '&');
  const incluir = (u) => {
    try {
      const abs = new URL(decodificar(u.trim()), base).href;
      if (enderecoPublico(abs) && !achados.includes(abs)) achados.push(abs);
    } catch {
      /* link malformado */
    }
  };
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    if (!/(?:citation|eprints\.document|bepress_citation)[._](?:pdf_)?url/i.test(tag)) continue;
    const c = tag.match(/content\s*=\s*["']([^"']+)["']/i)?.[1];
    if (c && (/pdf_url/i.test(tag) || pareceUrlPdf(c))) incluir(c);
  }
  const links = [...html.matchAll(/<a\b([^>]*)>([\s\S]{0,300}?)<\/a>/gi)].map((m) => ({
    href: m[1].match(/href\s*=\s*["']([^"']+)["']/i)?.[1] || '',
    texto: normalizar(m[2].replace(/<[^>]+>/g, ' ')),
  }));
  // OJS: "article/view/123/456" é o leitor; "download" entrega o arquivo
  for (const l of links) {
    if (/\/article\/(?:view|download)\/\d+\/\d+/.test(l.href) && /pdf/.test(l.texto)) {
      incluir(l.href.replace('/article/view/', '/article/download/'));
    }
  }
  const diretos = links.filter((l) => l.href && pareceUrlPdf(l.href) && !/^mailto|^#/.test(l.href));
  // Página com dezenas de PDFs é índice, não a obra
  if (diretos.length <= 12) diretos.forEach((l) => incluir(l.href));
  for (const l of links) {
    if (/^(?:download |baixar |ver |texto completo )?(?:em )?pdf(?: |$)/.test(l.texto))
      incluir(l.href);
  }
  return achados.slice(0, 5);
}

/** O texto do arquivo é da obra? Devolve true, false ou null (sem texto para conferir). */
function confereObra(textoPdf, ref) {
  const inicio = normalizar(String(textoPdf || '').slice(0, 15000));
  if (inicio.length < 200) return null;
  const doi = normalizarDoi(ref.doi);
  if (doi && inicio.includes(normalizar(doi))) return true;
  const ato = atoDe(ref.texto || ref.titulo);
  if (ato.length >= 2) {
    const semMilhar = String(textoPdf)
      .slice(0, 15000)
      .replace(/(\d)\.(\d{3})/g, '$1$2');
    return new RegExp(`(?<!\\d)${ato}(?!\\d)`).test(semMilhar);
  }
  const presentes = new Set(inicio.split(' '));
  const autor = normalizar(ref.autor)
    .split(' ')
    .filter((p) => p.length >= 3);
  const autorPresente = autor.some((p) => presentes.has(p));
  const melhor = Math.max(
    0,
    ...[ref.titulo, ref.tituloOficial].filter(Boolean).map((t) => {
      const p = palavras(t);
      if (p.length >= 2) return p.filter((x) => presentes.has(x)).length / p.length;
      // Título de uma palavra só ("Hypertension"): tem de ser o assunto do texto, não uma menção
      return p.length && autorPresente && inicio.split(p[0]).length > 5 ? 1 : 0;
    })
  );
  return melhor >= 0.8 || (melhor >= 0.6 && autorPresente);
}

/** Página de catálogo de livro, tese ou artigo não é a obra; página de lei ou de site oficial é. */
function paginaEhODocumento(ref) {
  if (normalizarDoi(ref.doi) || ref.pmcid) return false;
  if (atoDe(ref.texto).length >= 2) return true;
  return !/\b(?:tese|disserta[cç]|monografia|thesis)|\b\d+\s*(?:p|f|pp)\.|\b(?:v|vol|n)\.\s*\d|\bISBN\b|\/handle\//i.test(
    ref.texto
  );
}

/**
 * @param {object} dados doi, pmcid, titulo, tituloOficial, autor, ano, textoOriginal, url
 * @param {object} opcoes destino (arquivo temporário), extrairTexto(caminho), signal e
 *   salvarPagina(url, destino) => texto da página, para leis e páginas oficiais que não têm PDF
 * @returns {{ok:boolean, caminho?:string, url?:string, origem?:string, conferido?:boolean, texto?:string,
 *   motivo?:string, mensagem?:string, abrirEm?:string|null}}
 */
async function localizarOriginal(
  dados,
  { destino, extrairTexto, salvarPagina = null, signal = null, busca = fetch }
) {
  const ref = {
    ...dados,
    texto: dados.textoOriginal || '',
    urls: [...new Set([...urlsDoTexto(dados.url), ...urlsDoTexto(dados.textoOriginal)])],
  };
  const fim = Date.now() + TEMPO_TOTAL_MS;
  const vistos = new Set();
  const falhas = [];
  let abrirEm = null;
  let paginaDaReferencia = null;
  let baseFalhou = false;

  const tentar = async ({ url, origem }, dentroDePagina = false) => {
    if (vistos.has(url) || !enderecoPublico(url)) return null;
    if (vistos.size >= MAX_TENTATIVAS || Date.now() > fim || signal?.aborted) return null;
    vistos.add(url);
    let resposta;
    try {
      resposta = await pedir(url, {
        accept: 'application/pdf,text/html;q=0.9,*/*;q=0.8',
        tempo: TEMPO_ARQUIVO_MS,
        busca,
      });
      const { res } = resposta;
      if (!res.ok) {
        falhas.push(
          [401, 403, 429].includes(res.status)
            ? 'bloqueado'
            : res.status === 404 || res.status === 410
              ? 'link_quebrado'
              : 'rede'
        );
        if (falhas.at(-1) === 'bloqueado') abrirEm ||= url;
        await res.body?.cancel?.().catch(() => {});
        return null;
      }
      const corpo = await lerCorpoLimitado(res);
      if (corpo.subarray(0, 1024).includes('%PDF-')) {
        await fs.promises.writeFile(destino, corpo);
        const texto = await extrairTexto(destino);
        const confere = confereObra(texto, ref);
        // Arquivo sem texto achado dentro de uma página: não há como saber se é a obra
        if (confere === false || (confere === null && dentroDePagina)) {
          falhas.push('outra_obra');
          await fs.promises.rm(destino, { force: true });
          return null;
        }
        return {
          ok: true,
          caminho: destino,
          url: resposta.url,
          origem,
          conferido: confere === true,
          texto,
        };
      }
      abrirEm ||= resposta.url;
      if (dentroDePagina) return null;
      if (ref.urls.includes(url)) paginaDaReferencia ||= resposta.url;
      const html = corpo.subarray(0, 3 * 1024 * 1024).toString('utf8');
      // Página de verificação antirrobô: não se contorna, o usuário abre no navegador
      if (RE_VERIFICACAO.test(html.slice(0, 20000)) || RE_VERIFICACAO.test(resposta.url)) {
        falhas.push('bloqueado');
        return null;
      }
      const internos = pdfsDaPagina(html, resposta.url);
      for (const u of internos) {
        const r = await tentar({ url: u, origem }, true);
        if (r) return r;
      }
      falhas.push('pagina_sem_pdf');
    } catch {
      falhas.push('rede');
    }
    return null;
  };

  for await (const c of candidatos(ref, busca, () => (baseFalhou = true))) {
    const achado = await tentar(c);
    if (achado) return achado;
    if (signal?.aborted || Date.now() > fim) break;
  }

  // Lei, portaria ou página oficial: a própria página é o documento
  if (salvarPagina && paginaDaReferencia && !signal?.aborted && paginaEhODocumento(ref)) {
    try {
      const texto = await salvarPagina(paginaDaReferencia, destino);
      if (confereObra(texto, ref) === true) {
        return {
          ok: true,
          caminho: destino,
          url: paginaDaReferencia,
          origem: 'página salva em PDF',
          conferido: true,
          texto,
        };
      }
      await fs.promises.rm(destino, { force: true });
    } catch {
      await fs.promises.rm(destino, { force: true }).catch(() => {});
    }
  }

  const motivo =
    ['bloqueado', 'pagina_sem_pdf', 'outra_obra', 'rede', 'link_quebrado'].find((m) =>
      falhas.includes(m)
    ) || (baseFalhou ? 'base_fora' : 'sem_endereco');
  const doi = normalizarDoi(ref.doi);
  return {
    ok: false,
    motivo,
    mensagem: MOTIVOS[motivo],
    abrirEm: abrirEm || (doi ? `https://doi.org/${encodeURI(doi)}` : ref.urls[0] || null),
  };
}

module.exports = {
  localizarOriginal,
  pdfsDaPagina,
  confereObra,
  pdfDoAcervoPmc,
  paginaEhODocumento,
  mesmaObra,
  urlsDoTexto,
  enderecoPublico,
  MOTIVOS,
};
