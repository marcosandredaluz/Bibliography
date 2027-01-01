'use strict';

/** Corrige, com o registro oficial ou a referência lida, o que uma leitura anterior gravou errado. */

const { chave, semNumero } = require('./mesma_obra.cjs');

/** Título gravado que não é o oficial, nem o da referência, nem um deles sem o subtítulo. */
function tituloErrado(gravado, oficial, textoReferencia) {
  const g = chave(gravado);
  const o = chave(oficial);
  if (o.length < 12 || g === o) return false;
  if (!g) return true;
  const ref = chave(textoReferencia);
  for (const inteiro of [o, ref]) {
    const pos = inteiro.indexOf(g);
    if (pos < 0) continue;
    // Cortado no meio da frase é leitura incompleta; terminar onde começa o subtítulo é escolha
    const original = String(inteiro === o ? oficial : textoReferencia);
    const fim = posicaoNoOriginal(original, pos + g.length);
    return !/^\s*(?:[:.;?!–—(["”]|-\s|$)/.test(original.slice(fim));
  }
  return !g.includes(o);
}

/** Índice, no texto com acentos e espaços, depois de `n` caracteres da forma reduzida. */
function posicaoNoOriginal(texto, n) {
  let lidos = 0;
  for (let i = 0; i < texto.length; i++) {
    lidos += chave(texto[i]).length;
    if (lidos >= n) return i + 1;
  }
  return texto.length;
}

/** Dados da obra com DOI conferido: o título oficial entra no lugar do errado e completa o que falta. */
function comDadosOficiais(atual, oficial, { textoOriginal = '', anoBase = '' } = {}) {
  if (!atual || !oficial?.title || !tituloErrado(atual.title, oficial.title, textoOriginal))
    return atual;
  const anos = oficial._anos || [];
  const novo = { ...oficial };
  for (const [k, v] of Object.entries(atual)) if (v != null && v !== '') novo[k] = v;
  novo.title = oficial.title;
  if ((oficial.author || []).length > (atual.author || []).length) novo.author = oficial.author;
  if (oficial.type) novo.type = oficial.type;
  if (!atual.issued && anos.includes(anoBase)) novo.issued = { 'date-parts': [[Number(anoBase)]] };
  return novo;
}

function palavrasEmComum(a, b) {
  const palavras = (s) =>
    new Set(
      (
        String(s)
          .toLowerCase()
          .match(/[\p{L}\d]{3,}/gu) || []
      ).map((p) => chave(p))
    );
  const pa = palavras(a);
  const pb = [...palavras(b)];
  const menor = Math.min(pa.size, pb.length);
  return menor > 0 && pb.filter((p) => pa.has(p)).length >= menor * 0.6;
}

const RE_ACENTO_SOLTO = /(?:^|\s|\p{L})\s[\u00C0-\u024F]\s\p{Ll}/u;

/** Obra sem registro oficial, criada a partir da referência: acompanha a leitura atual dela. */
function comTituloDaReferencia(atual, { textoOriginal = '', tituloBuscado = '' } = {}) {
  if (!atual?.note || atual.DOI || atual.PMID || tituloBuscado.length < 5) return atual;
  const titulo = String(atual.title || '');
  if (chave(semNumero(atual.note)) !== chave(semNumero(textoOriginal))) {
    // Referência guardada com pedaços de outra: só troca o título que não existe na atual
    const semEndereco = textoOriginal.replace(/https?:\/\/\S+/gi, ' | ').split('|');
    if (
      semEndereco.some((t) => chave(t).includes(chave(titulo))) ||
      !palavrasEmComum(titulo, tituloBuscado)
    )
      return atual;
  }
  const acento = RE_ACENTO_SOLTO.test(titulo) || RE_ACENTO_SOLTO.test(atual.note);
  if (titulo === tituloBuscado && !acento) return atual;
  // Título que a pessoa escreveu não está na referência: fica
  if (titulo && !chave(atual.note).includes(chave(titulo))) return atual;
  return { ...atual, title: tituloBuscado, note: textoOriginal };
}

module.exports = { tituloErrado, comDadosOficiais, comTituloDaReferencia };
