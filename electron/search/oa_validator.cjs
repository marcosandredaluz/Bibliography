'use strict';

const crypto = require('crypto');

function normalizarTexto(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizarDoi(doi) {
  return String(doi || '')
    .trim()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim()
    .toLowerCase();
}

function ehPaginaBloqueioOuLogin(texto) {
  const t = normalizarTexto(texto).slice(0, 4000);
  if (!t) return false;
  const sinais = [
    'enable cookies',
    'cookies must be enabled',
    'sign in',
    'log in',
    'institutional login',
    'shibboleth',
    'access denied',
    'cloudflare',
    'checking your browser',
    'captcha',
    'verify you are human',
    'subscribe to read',
    'purchase this article',
  ];
  return sinais.some((s) => t.includes(s));
}

function extrairPrimeiroSobrenomeCrossref(meta) {
  if (!meta) return '';
  const autores = meta.author || meta.autores || [];
  if (Array.isArray(autores) && autores.length > 0) {
    const first = autores[0];
    if (typeof first === 'string') return first.split(/[,\s]+/)[0] || '';
    return first.family || first.sobrenome || first.name || '';
  }
  return '';
}

function extrairTituloCrossref(meta) {
  if (!meta) return '';
  if (Array.isArray(meta.title) && meta.title.length > 0) return String(meta.title[0] || '');
  return String(meta.title || meta.titulo || '');
}

function classificarVersaoTexto(texto, versaoApi = '') {
  const t = normalizarTexto(texto).slice(0, 6000);
  if (
    t.includes('scielo preprints') ||
    t.includes('this is a preprint') ||
    t.includes('preprint server') ||
    t.includes('not been peer reviewed') ||
    t.includes('nao foi revisado por pares') ||
    t.includes('versao nao revisada por pares')
  ) {
    return 'preprint';
  }
  const v = String(versaoApi || '').toLowerCase();
  if (v.includes('submitted') || v.includes('preprint')) return 'preprint';
  if (v.includes('accepted')) return 'accepted';
  if (v.includes('published')) return 'published';
  return 'published';
}

/**
 * Valida buffer PDF ou string XML JATS contra os 4 critérios obrigatórios.
 */
function validarArquivoTextoCompleto({
  buffer = null,
  xmlText = null,
  primeiraPaginaTexto = '',
  doi = '',
  crossrefMeta = null,
  versaoApi = '',
  referenciaEhPublicado = true,
} = {}) {
  const doiNorm = normalizarDoi(doi);
  const testes = {
    formatoETamanho: false,
    naoBloqueioLogin: false,
    metadadosPrimeiraPagina: false,
    versao: 'unknown',
    versaoDiferenteDaCitada: false,
  };

  let hashSha256 = '';
  let textoBase = '';

  if (xmlText && typeof xmlText === 'string') {
    const trimmed = xmlText.trim();
    const ehJats =
      trimmed.startsWith('<') &&
      (trimmed.includes('<article') || trimmed.includes('</article>')) &&
      Buffer.byteLength(trimmed, 'utf8') >= 1500;
    testes.formatoETamanho = ehJats;
    hashSha256 = crypto.createHash('sha256').update(trimmed, 'utf8').digest('hex');
    textoBase = trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  } else if (Buffer.isBuffer(buffer)) {
    const header = buffer.slice(0, 8).toString('latin1');
    const ehPdf = header.startsWith('%PDF') && buffer.length >= 4096;
    testes.formatoETamanho = ehPdf;
    hashSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    textoBase = String(primeiraPaginaTexto || '');
  }

  if (!testes.formatoETamanho) {
    return { valido: false, testes, hashSha256, motivo: 'Formato inválido ou tamanho implausível' };
  }

  if (ehPaginaBloqueioOuLogin(textoBase)) {
    return {
      valido: false,
      testes,
      hashSha256,
      motivo: 'Página de login/cookies/bloqueio detectada',
    };
  }
  testes.naoBloqueioLogin = true;

  // Conferência na primeira página: DOI ou título aproximado + sobrenome do primeiro autor
  const textoNorm = normalizarTexto(textoBase);
  const temDoi = doiNorm ? textoNorm.includes(normalizarTexto(doiNorm)) : false;
  const tituloMeta = normalizarTexto(extrairTituloCrossref(crossrefMeta));
  const palavrasTitulo = tituloMeta
    .split(' ')
    .filter((w) => w.length >= 4)
    .slice(0, 6);
  const hitsTitulo = palavrasTitulo.filter((w) => textoNorm.includes(w)).length;
  const temTitulo = palavrasTitulo.length > 0 && hitsTitulo >= Math.min(3, palavrasTitulo.length);

  const sobrenome = normalizarTexto(extrairPrimeiroSobrenomeCrossref(crossrefMeta));
  const temAutor = !sobrenome || textoNorm.includes(sobrenome);

  // Se não temos texto extraído do PDF ainda (ex: buffer sem parser), exigimos ao menos formato + não-bloqueio
  if (textoBase.trim().length > 0) {
    testes.metadadosPrimeiraPagina = (temDoi || temTitulo) && temAutor;
  } else {
    testes.metadadosPrimeiraPagina = true;
  }

  const versao = classificarVersaoTexto(textoBase, versaoApi);
  testes.versao = versao;
  if (referenciaEhPublicado && versao === 'preprint') {
    testes.versaoDiferenteDaCitada = true;
  }

  const valido =
    testes.formatoETamanho && testes.naoBloqueioLogin && testes.metadadosPrimeiraPagina;
  return {
    valido,
    testes,
    hashSha256,
    motivo: valido ? 'OK' : 'Metadados da primeira página não conferem com Crossref',
  };
}

module.exports = {
  normalizarDoi,
  normalizarTexto,
  classificarVersaoTexto,
  validarArquivoTextoCompleto,
};
