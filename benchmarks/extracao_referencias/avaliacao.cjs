/**
 * benchmarks/extracao_referencias/avaliacao.cjs
 *
 * Alinhamento entre referencias do gabarito e referencias extraidas, e
 * contagem de acertos por campo (precisao, revocacao e F1), no estilo das
 * avaliacoes de extracao de metadados bibliograficos.
 *
 * Regras:
 * - Segmentacao: cada referencia extraida alinhada a uma do gabarito conta TP;
 *   extraida sem par conta FP; do gabarito sem par conta FN.
 * - Campo: extraida com valor no campo conta TP se estiver alinhada e o valor
 *   coincidir com o do gabarito; senao FP. Gabarito com valor no campo que nao
 *   virou TP conta FN. Campos que o extrator nao produz ficam fora.
 * - Titulo coincide quando a similaridade normalizada (Dice de bigramas) e de
 *   pelo menos 0,9; os demais campos exigem igualdade apos normalizacao.
 */
'use strict';

const metricas = require('../lib/metricas.cjs');

const CAMPOS = ['primeiroAutor', 'ano', 'titulo', 'periodico', 'volume', 'paginaInicial', 'doi'];
const LIMIAR_TITULO = 0.9;
const LIMIAR_ALINHAMENTO = 0.5;

function semAcento(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizarCampo(campo, valor) {
  if (valor === null || valor === undefined) return null;
  let s = String(valor).trim();
  if (!s) return null;
  switch (campo) {
    case 'doi': {
      s = s
        .toLowerCase()
        .replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//, '')
        .replace(/^doi:\s*/, '');
      s = s.replace(/[\s.,;:)\]]+$/, '');
      return s || null;
    }
    case 'ano': {
      const m = s.match(/(1[5-9]\d\d|20\d\d)/);
      return m ? m[1] : null;
    }
    case 'primeiroAutor':
      return (
        semAcento(s)
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '') || null
      );
    case 'volume':
    case 'paginaInicial':
      return s.toLowerCase().replace(/\s+/g, '') || null;
    default:
      return (
        semAcento(s)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ')
          .trim() || null
      );
  }
}

function bigramas(s) {
  const t = String(s || '').replace(/\s+/g, ' ');
  const mapa = new Map();
  for (let i = 0; i < t.length - 1; i++) {
    const b = t.slice(i, i + 2);
    mapa.set(b, (mapa.get(b) || 0) + 1);
  }
  return mapa;
}

function similaridadeTexto(a, b) {
  const na = normalizarCampo('titulo', a);
  const nb = normalizarCampo('titulo', b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const A = bigramas(na);
  const B = bigramas(nb);
  let inter = 0;
  let total = 0;
  for (const [k, v] of A) {
    inter += Math.min(v, B.get(k) || 0);
    total += v;
  }
  for (const v of B.values()) total += v;
  return total ? (2 * inter) / total : 0;
}

function camposCoincidem(campo, ouro, previsto) {
  if (campo === 'titulo') return similaridadeTexto(ouro, previsto) >= LIMIAR_TITULO;
  const a = normalizarCampo(campo, ouro);
  const b = normalizarCampo(campo, previsto);
  return a !== null && a === b;
}

function pontuarPar(o, p) {
  let s = 0.6 * similaridadeTexto(o.titulo, p.titulo);
  if (camposCoincidem('primeiroAutor', o.primeiroAutor, p.primeiroAutor)) s += 0.25;
  if (camposCoincidem('ano', o.ano, p.ano)) s += 0.15;
  const dO = normalizarCampo('doi', o.doi);
  if (dO && dO === normalizarCampo('doi', p.doi)) s = Math.max(s, 1);
  return s;
}

/** Alinhamento guloso por pontuacao decrescente; empates pela ordem original. */
function alinharReferencias(ouro, previsto, limiar = LIMIAR_ALINHAMENTO) {
  const candidatos = [];
  for (let i = 0; i < ouro.length; i++) {
    for (let j = 0; j < previsto.length; j++) {
      const s = pontuarPar(ouro[i], previsto[j]);
      if (s >= limiar) candidatos.push({ ouro: i, previsto: j, pontuacao: s });
    }
  }
  candidatos.sort(
    (a, b) => b.pontuacao - a.pontuacao || a.ouro - b.ouro || a.previsto - b.previsto
  );
  const usadosO = new Set();
  const usadosP = new Set();
  const pares = [];
  for (const c of candidatos) {
    if (usadosO.has(c.ouro) || usadosP.has(c.previsto)) continue;
    usadosO.add(c.ouro);
    usadosP.add(c.previsto);
    pares.push({
      ouro: c.ouro,
      previsto: c.previsto,
      pontuacao: Math.round(c.pontuacao * 1e4) / 1e4,
    });
  }
  pares.sort((a, b) => a.ouro - b.ouro);
  return pares;
}

function avaliarDocumento(ouro, previsto, opcoes = {}) {
  const campos = (opcoes.camposSuportados || CAMPOS).filter((c) => CAMPOS.includes(c));
  const pares = alinharReferencias(ouro, previsto);
  const parDoPrevisto = new Map(pares.map((p) => [p.previsto, p.ouro]));
  const contagens = {
    segmentacao: {
      tp: pares.length,
      fp: previsto.length - pares.length,
      fn: ouro.length - pares.length,
    },
    campos: {},
  };
  for (const campo of campos) {
    let tp = 0;
    let fp = 0;
    const ouroAcertado = new Set();
    previsto.forEach((p, j) => {
      if (normalizarCampo(campo, p[campo]) === null) return;
      const io = parDoPrevisto.get(j);
      if (io !== undefined && camposCoincidem(campo, ouro[io][campo], p[campo])) {
        tp++;
        ouroAcertado.add(io);
      } else fp++;
    });
    let fn = 0;
    ouro.forEach((o, i) => {
      if (normalizarCampo(campo, o[campo]) !== null && !ouroAcertado.has(i)) fn++;
    });
    contagens.campos[campo] = { tp, fp, fn };
  }
  return contagens;
}

function somarContagens(lista) {
  const total = { segmentacao: { tp: 0, fp: 0, fn: 0 }, campos: {} };
  for (const c of lista) {
    for (const k of ['tp', 'fp', 'fn']) total.segmentacao[k] += c.segmentacao[k];
    for (const [campo, v] of Object.entries(c.campos)) {
      if (!total.campos[campo]) total.campos[campo] = { tp: 0, fp: 0, fn: 0 };
      for (const k of ['tp', 'fp', 'fn']) total.campos[campo][k] += v[k];
    }
  }
  return total;
}

function metricasDeContagens(contagens) {
  const s = contagens.segmentacao;
  const campos = {};
  for (const campo of CAMPOS) {
    const v = contagens.campos[campo];
    if (v) campos[campo] = { ...metricas.prf(v.tp, v.fp, v.fn), ...v };
  }
  return { segmentacao: { ...metricas.prf(s.tp, s.fp, s.fn), ...s }, campos };
}

module.exports = {
  CAMPOS,
  LIMIAR_TITULO,
  LIMIAR_ALINHAMENTO,
  normalizarCampo,
  similaridadeTexto,
  camposCoincidem,
  alinharReferencias,
  avaliarDocumento,
  somarContagens,
  metricasDeContagens,
};
