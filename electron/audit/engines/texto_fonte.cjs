'use strict';

/** Limpeza do texto extraído da fonte antes da busca por trechos. */

const RE_TITULO_REFS =
  /(?:^|\n)[ \t]*(?:\d{1,2}\.?[ \t]+)?(?:references|refer[eê]ncias(?:[ \t]+bibliogr[aá]ficas)?|bibliography|bibliografia|literature[ \t]+cited)[ \t]*:?[ \t]*(?=\r?\n)/gi;
// Texto sem quebras de linha: título em caixa alta/título seguido da primeira referência numerada
const RE_TITULO_REFS_CORRIDO =
  /\b(?:References|REFERENCES|Refer[eê]ncias|REFER[EÊ]NCIAS)\s+(?=\[1\]\s|1\.\s+[A-ZÀ-Ú])/g;
const RE_TITULO_APOS_REFS = /\n[ \t]*(?:appendix|ap[eê]ndice|anexo|supplementary)\b[^\n]{0,80}\n/i;

function pareceListaDeReferencias(trecho) {
  const amostra = trecho.slice(0, 2000);
  const sinais = amostra.match(/\b(?:19|20)\d\d\b|doi\.org|\bdoi:|Dispon[ií]vel em/gi) || [];
  return sinais.length >= 3;
}

function removerListaDeReferencias(texto) {
  const minimo = Math.floor(texto.length * 0.35);
  let corte = null;
  for (const re of [RE_TITULO_REFS, RE_TITULO_REFS_CORRIDO]) {
    for (const m of texto.matchAll(re)) {
      if (m.index >= minimo && pareceListaDeReferencias(texto.slice(m.index + m[0].length))) {
        corte = m.index;
      }
    }
    if (corte !== null) break;
  }
  if (corte === null) return texto;
  const cauda = texto.slice(corte);
  const apos = cauda.match(RE_TITULO_APOS_REFS);
  return texto.slice(0, corte) + (apos ? cauda.slice(apos.index) : '');
}

/** Remove linhas que se repetem em 3+ páginas (cabeçalho/rodapé corrido). */
function removerCabecalhosRepetidos(texto) {
  const linhas = texto.split('\n');
  const chave = (l) => l.trim().toLowerCase().replace(/\d+/g, '#');
  const elegivel = (l) => l.trim().length <= 120 && (l.match(/[A-Za-zÀ-ÿ]/g) || []).length >= 8;
  const contagem = new Map();
  for (const l of linhas) {
    if (elegivel(l)) contagem.set(chave(l), (contagem.get(chave(l)) || 0) + 1);
  }
  return linhas.filter((l) => !elegivel(l) || contagem.get(chave(l)) < 3).join('\n');
}

function limparTextoFonteParaBusca(texto) {
  const bruto = String(texto || '');
  if (!bruto) return '';
  return removerCabecalhosRepetidos(removerListaDeReferencias(bruto));
}

module.exports = {
  limparTextoFonteParaBusca,
  removerListaDeReferencias,
  removerCabecalhosRepetidos,
};
