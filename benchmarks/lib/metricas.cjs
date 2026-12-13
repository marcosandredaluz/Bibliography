/**
 * benchmarks/lib/metricas.cjs
 *
 * Metricas comuns aos benchmarks: precisao, revocacao, F1, matriz de confusao,
 * intervalo de Wilson, embaralhamento deterministico e SHA-256.
 * Sem dependencias externas.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');

function arredondar(x, casas = 4) {
  if (!Number.isFinite(x)) return 0;
  const f = 10 ** casas;
  return Math.round(x * f) / f;
}

function dividir(a, b) {
  return b > 0 ? a / b : 0;
}

/** Precisao, revocacao e F1 a partir de verdadeiros positivos, falsos positivos e falsos negativos. */
function prf(tp, fp, fn) {
  const precisao = dividir(tp, tp + fp);
  const revocacao = dividir(tp, tp + fn);
  const f1 = dividir(2 * precisao * revocacao, precisao + revocacao);
  return { precisao: arredondar(precisao), revocacao: arredondar(revocacao), f1: arredondar(f1) };
}

function matrizConfusao(classes, ouro, previsto) {
  const matriz = {};
  for (const a of classes) {
    matriz[a] = {};
    for (const b of classes) matriz[a][b] = 0;
  }
  for (let i = 0; i < ouro.length; i++) {
    if (matriz[ouro[i]] && previsto[i] in matriz[ouro[i]]) matriz[ouro[i]][previsto[i]] += 1;
  }
  return matriz;
}

/** Classificacao multiclasse: acuracia, P/R/F1 por classe, macro-F1 e matriz (linhas = ouro, colunas = previsto). */
function metricasClassificacao(classes, ouro, previsto) {
  const n = Math.min(ouro.length, previsto.length);
  const matriz = matrizConfusao(classes, ouro.slice(0, n), previsto.slice(0, n));
  let acertos = 0;
  for (let i = 0; i < n; i++) if (ouro[i] === previsto[i]) acertos++;
  const porClasse = {};
  for (const c of classes) {
    const tp = matriz[c][c];
    let fp = 0;
    let fn = 0;
    for (const o of classes) {
      if (o !== c) {
        fp += matriz[o][c];
        fn += matriz[c][o];
      }
    }
    porClasse[c] = { ...prf(tp, fp, fn), suporte: tp + fn };
  }
  const macroF1 = arredondar(
    classes.reduce((s, c) => s + porClasse[c].f1, 0) / (classes.length || 1)
  );
  return { n, acuracia: arredondar(dividir(acertos, n)), macroF1, porClasse, matriz };
}

/** Intervalo de confianca de Wilson para uma proporcao k/n (z = 1,96 para 95%). */
function intervaloWilson(k, n, z = 1.96) {
  if (!n) return [0, 0];
  const p = k / n;
  const den = 1 + (z * z) / n;
  const centro = (p + (z * z) / (2 * n)) / den;
  const margem = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [arredondar(Math.max(0, centro - margem)), arredondar(Math.min(1, centro + margem))];
}

/** Gerador pseudoaleatorio mulberry32, reprodutivel pela semente. */
function geradorDeterministico(semente) {
  let a = semente >>> 0;
  return function proximo() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates com semente; devolve copia e nao altera a entrada. */
function embaralharDeterministico(lista, semente) {
  const copia = [...lista];
  const rnd = geradorDeterministico(semente);
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

function sha256Texto(texto) {
  return crypto.createHash('sha256').update(texto).digest('hex');
}

function sha256Arquivo(caminho) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(caminho, 'r');
  try {
    const buf = Buffer.alloc(1 << 20);
    let lidos;
    while ((lidos = fs.readSync(fd, buf, 0, buf.length, null)) > 0)
      h.update(buf.subarray(0, lidos));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

/** Formata numero com virgula decimal (pt-BR) para os relatorios. */
function fmt(x, casas = 3) {
  return arredondar(Number(x) || 0, casas)
    .toFixed(casas)
    .replace('.', ',');
}

module.exports = {
  arredondar,
  prf,
  matrizConfusao,
  metricasClassificacao,
  intervaloWilson,
  geradorDeterministico,
  embaralharDeterministico,
  sha256Texto,
  sha256Arquivo,
  fmt,
};
