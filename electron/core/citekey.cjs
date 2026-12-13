/**
 * electron/citekey.cjs
 *
 * Stable, deterministic citation key generator inspired by Better BibTeX
 * (retorquere/zotero-better-bibtex, MIT License). Clean-room JavaScript
 * implementation preserving existing ref.id compatibility.
 */
'use strict';

const STOPWORDS_TITULO = new Set([
  'a',
  'o',
  'as',
  'os',
  'um',
  'uma',
  'uns',
  'umas',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'para',
  'por',
  'com',
  'sem',
  'sobre',
  'entre',
  'ao',
  'aos',
  'the',
  'an',
  'of',
  'and',
  'in',
  'on',
  'for',
  'to',
  'at',
  'from',
  'with',
  'by',
  'into',
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'del',
  'y',
  'en',
  'con',
  'le',
  'les',
  'des',
  'du',
  'et',
  'dans',
  'pour',
  'sur',
]);

function removerAcentos(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function sanitizarCitekey(chave) {
  const limpa = removerAcentos(chave)
    .replace(/\s+/g, '')
    .replace(/[^a-zA-Z0-9_:-]+/g, '')
    .replace(/^[-_:]+|[-_:]+$/g, '');
  return limpa || 'ref';
}

function extrairPrimeiroAutor(csl = {}) {
  const autor = csl?.author?.[0] || csl?.editor?.[0] || csl?.translator?.[0];
  if (!autor) return 'anon';
  const bruto = autor.family || autor.literal || autor.name || '';
  const palavras = removerAcentos(bruto)
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!palavras.length) return 'anon';
  return palavras[0];
}

function extrairAno(csl = {}) {
  const ano = csl?.issued?.['date-parts']?.[0]?.[0];
  if (ano != null && String(ano).trim()) {
    const m = String(ano).match(/\d{4}/);
    if (m) return m[0];
  }
  return 'sd';
}

function extrairTituloCurto(csl = {}, maxPalavras = 1) {
  const palavras = removerAcentos(csl?.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!palavras.length) return 'semtitulo';
  const significativas = palavras.filter((p) => !STOPWORDS_TITULO.has(p));
  const escolhidas = (significativas.length ? significativas : palavras).slice(
    0,
    Math.max(1, maxPalavras)
  );
  return escolhidas.join('');
}

/**
 * Generates a base citation key from CSL-JSON metadata according to a pattern.
 * Supported presets:
 * - 'auth_year_title' (default): e.g. silva2024rastreamento
 * - 'auth_year': e.g. silva2024
 * - 'auth_sep_year_title': e.g. silva_2024_rastreamento
 * - Template strings with tokens like [auth:lower], [auth], [year], [shorttitle1], {auth}, {year}, {shorttitle}
 */
function gerarCitekeyBase(csl = {}, padrao = 'auth_year_title') {
  const auth = extrairPrimeiroAutor(csl);
  const year = extrairAno(csl);
  const short1 = extrairTituloCurto(csl, 1);
  const short2 = extrairTituloCurto(csl, 2);

  if (!padrao || padrao === 'auth_year_title') {
    return sanitizarCitekey(`${auth}${year}${short1}`);
  }
  if (padrao === 'auth_year') {
    return sanitizarCitekey(`${auth}${year}`);
  }
  if (padrao === 'auth_sep_year_title') {
    return sanitizarCitekey(`${auth}_${year}_${short1}`);
  }

  let out = String(padrao)
    .replace(/\[auth(?::lower)?\]|\{auth\}/gi, auth)
    .replace(/\[year\]|\{year\}/gi, year)
    .replace(/\[shorttitle(\d+)?\]|\{shorttitle\}/gi, (_m, n) => {
      const k = n ? Math.max(1, parseInt(n, 10)) : 1;
      return k >= 2 ? short2 : short1;
    });

  return sanitizarCitekey(out);
}

/**
 * Converts a 0-based collision index into a Better BibTeX alphabetic suffix:
 * 0 -> 'a', 1 -> 'b', ..., 25 -> 'z', 26 -> 'aa', ...
 */
function sufixoDesambiguacao(indice) {
  let n = Number(indice);
  if (!Number.isFinite(n) || n < 0) n = 0;
  let res = '';
  do {
    res = String.fromCharCode(97 + (n % 26)) + res;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return res;
}

/**
 * Generates a unique citekey given a set of already used citekeys (case-insensitive).
 */
function garantirCitekeyUnica(base, usadasLower) {
  const limpa = sanitizarCitekey(base);
  if (!usadasLower.has(limpa.toLowerCase())) {
    usadasLower.add(limpa.toLowerCase());
    return limpa;
  }
  for (let i = 0; i < 10000; i++) {
    const candidata = `${limpa}${sufixoDesambiguacao(i)}`;
    if (!usadasLower.has(candidata.toLowerCase())) {
      usadasLower.add(candidata.toLowerCase());
      return candidata;
    }
  }
  const fallback = `${limpa}_${Date.now().toString(36)}`;
  usadasLower.add(fallback.toLowerCase());
  return fallback;
}

/**
 * Deterministically assigns unique citekeys to all references in a library.
 * Pinned keys (citekeyFixa === true) are always preserved first.
 * Returns Map<ref.id, citekey>.
 */
function atribuirCitekeysBiblioteca(refs = [], opcoes = {}) {
  const padrao = opcoes.padrao || 'auth_year_title';
  const preservarExistentes = opcoes.preservarExistentes !== false;
  const lista = [...(refs || [])].filter((r) => r && r.id);
  const usadasLower = new Set();
  const resultado = new Map();

  // First pass: reserve pinned citekeys
  for (const ref of lista) {
    if (ref.citekeyFixa && ref.citekey) {
      const fixa = sanitizarCitekey(ref.citekey);
      resultado.set(ref.id, fixa);
      usadasLower.add(fixa.toLowerCase());
    }
  }

  // Second pass: reserve existing unpinned citekeys if preserving and non-colliding
  if (preservarExistentes) {
    for (const ref of lista) {
      if (resultado.has(ref.id) || !ref.citekey) continue;
      const existente = sanitizarCitekey(ref.citekey);
      if (!usadasLower.has(existente.toLowerCase())) {
        resultado.set(ref.id, existente);
        usadasLower.add(existente.toLowerCase());
      }
    }
  }

  // Third pass: generate and disambiguate remaining citekeys deterministically
  const pendentes = lista
    .filter((r) => !resultado.has(r.id))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));
  for (const ref of pendentes) {
    const base = gerarCitekeyBase(ref.csl || {}, padrao);
    const unica = garantirCitekeyUnica(base, usadasLower);
    resultado.set(ref.id, unica);
  }

  return resultado;
}

module.exports = {
  sanitizarCitekey,
  gerarCitekeyBase,
  sufixoDesambiguacao,
  garantirCitekeyUnica,
  atribuirCitekeysBiblioteca,
};
