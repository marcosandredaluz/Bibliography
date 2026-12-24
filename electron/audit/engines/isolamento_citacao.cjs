'use strict';

/**
 * Isola, numa frase com várias citações, o trecho que pertence a uma delas.
 * Na dúvida devolve a frase inteira (comportamento anterior).
 */

const ANO = '(?:19|20)\\d\\d[a-f]?';
const RE_MARCADOR = new RegExp(
  `\\([^()]*\\b${ANO}\\b[^()]*\\)|\\[\\s*\\d{1,3}(?:\\s*[,;–—-]\\s*\\d{1,3})*\\s*\\]`,
  'g'
);
const RE_SO_ANOS = new RegExp(
  `^\\(\\s*${ANO}(?:\\s*,\\s*${ANO})*(?:\\s*,\\s*(?:p|pp|p[aá]g)\\.?\\s*\\d+(?:-\\d+)?)?\\s*\\)$`,
  'i'
);
const RE_AUTOR_ANTES =
  /[A-ZÀ-Ú][\wÀ-ÿ'.-]*(?:(?:\s+(?:de|da|do|dos|das|van|von|del|e|&|and)\s+|\s*,\s*|\s+)[A-ZÀ-Ú][\wÀ-ÿ'.-]*)*(?:\s+et\s+al\.?)?\s*$/;
const RE_CONECTOR =
  /(?:;|,?\s+(?:enquanto(?:\s+que)?|ao\s+passo\s+que|já\s+que|mas|porém|contudo|whereas|while)\s|,\s+e\s|\s+e\s+(?=[A-ZÀ-Ú]))/g;

const semAcento = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

function listarMarcadores(frase) {
  const marcadores = [];
  for (const m of frase.matchAll(RE_MARCADOR)) {
    const ini = m.index;
    const narrativo = RE_SO_ANOS.test(m[0]);
    let inicioAutor = ini;
    if (narrativo) {
      const autor = frase.slice(0, ini).match(RE_AUTOR_ANTES);
      if (autor) inicioAutor = autor.index;
    }
    marcadores.push({ texto: m[0], ini, fim: ini + m[0].length, narrativo, inicioAutor });
  }
  return marcadores;
}

function numerosDoColchete(texto) {
  const numeros = new Set();
  for (const parte of texto.replace(/[[\]\s]/g, '').split(/[,;]/)) {
    const [a, b] = parte.split(/[–—-]/).map(Number);
    for (let n = a; n <= (b || a) && n - a < 200; n++) numeros.add(n);
  }
  return numeros;
}

function marcadorPertence(frase, marcador, cit) {
  if (marcador.texto.startsWith('[')) {
    return Boolean(cit.numeroRef) && numerosDoColchete(marcador.texto).has(Number(cit.numeroRef));
  }
  const ano = cit.anoBase || cit.ano;
  if (ano && !marcador.texto.includes(ano)) return false;
  const alvo = semAcento(frase.slice(marcador.inicioAutor, marcador.fim));
  return (cit.aliases || []).some((a) => a && a.length >= 3 && alvo.includes(semAcento(a)));
}

/** Posição onde termina o trecho do marcador `a` e começa o do marcador `b`. */
function fronteira(frase, a, b) {
  if (b.narrativo) {
    return b.inicioAutor;
  }
  if (!a.narrativo) return a.fim;
  const entre = frase.slice(a.fim, b.ini);
  let ultimo = null;
  for (const m of entre.matchAll(RE_CONECTOR)) ultimo = m;
  return ultimo ? a.fim + ultimo.index : null;
}

function isolarTrechoDaCitacao(frase, cit = {}) {
  const f = String(frase || '');
  const marcadores = listarMarcadores(f);
  if (marcadores.length < 2) return f;
  const i = marcadores.findIndex((m) => marcadorPertence(f, m, cit));
  if (i < 0) return f;

  const inicio = i === 0 ? 0 : fronteira(f, marcadores[i - 1], marcadores[i]);
  const fim =
    i === marcadores.length - 1 ? f.length : fronteira(f, marcadores[i], marcadores[i + 1]);
  if (inicio === null || fim === null) return f;

  const trecho = f
    .slice(inicio, fim)
    .replace(/^[\s,;:.]*(?:(?:e|mas|enquanto(?:\s+que)?|ao\s+passo\s+que)\s+)?/i, '')
    .replace(/(?:[\s,;:]+(?:e|mas|enquanto(?:\s+que)?|ao\s+passo\s+que))?[\s,;:]*$/i, '')
    .trim();

  const palavras = trecho.replace(RE_MARCADOR, '').match(/[A-Za-zÀ-ÿ]{4,}/g) || [];
  return palavras.length >= 4 ? trecho : f;
}

module.exports = { isolarTrechoDaCitacao };
