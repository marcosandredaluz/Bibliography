'use strict';

/** Reencontra na biblioteca uma obra sem DOI: por PMCID ou título integral + ano. */

const chave = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const semNumero = (s) => String(s || '').replace(/^\s*(?:\[\d{1,3}\]|\d{1,3}\.)\s*/, '');

const INSTITUCIONAL =
  /^(brasil|ministerio|instituto|secretaria|governo|agencia|organiza|world|american|healthlevel|curitiba|parana)/;
const urlDe = (s) =>
  (String(s || '').match(/https?:\/\/[^\s)>]+/i)?.[0] || '').replace(/[.,;/]+$/, '').toLowerCase();
const atoDe = (s) =>
  String(s || '')
    .match(
      /\b(?:lei|decreto|portaria(?:\s+gm\/ms|\s+ms)?|nota\s+t[eé]cnica|resolu[cç][aã]o)\s*(?:n[º°.]{0,2}\s*)?(\d+(?:\.\d{3})*)/i
    )?.[1]
    ?.replace(/\D/g, '') || '';

/**
 * Autor institucional ("BRASIL", "INCA") se repete em obras diferentes do mesmo ano:
 * só é a mesma obra se URL ou título confirmarem e o número do ato não divergir.
 */
function institucionalCompativel(r, refDoc) {
  const autor = chave(r.csl?.author?.[0]?.family || r.csl?.author?.[0]?.literal);
  if (!INSTITUCIONAL.test(chave(refDoc.chaveAutor)) && !INSTITUCIONAL.test(autor)) return true;
  const atoA = atoDe(refDoc.textoOriginal);
  const atoB = atoDe(r.csl?.note) || atoDe(r.csl?.title);
  if (atoA && atoB && atoA !== atoB) return false;
  const urlA = urlDe(refDoc.textoOriginal);
  const urlB = urlDe(r.csl?.URL) || urlDe(r.csl?.note);
  if (urlA && urlB) return urlA === urlB;
  const a = chave(refDoc.tituloBuscado);
  const b = chave(r.csl?.title);
  return Math.min(a.length, b.length) >= 10 && (a.includes(b) || b.includes(a));
}

/** Arquivo achado no computador, para obra sem DOI/PMID: exige o título ou o número do ato. */
function arquivoConfirmaObra(textoPdf, refDoc) {
  if (refDoc.doi || refDoc.pmid) return true;
  const inicio = String(textoPdf || '').slice(0, 8000);
  const ato = atoDe(refDoc.textoOriginal);
  if (ato)
    return new RegExp(`(?<!\\d)${ato}(?!\\d)`).test(inicio.replace(/(\d)\.(\d{3})/g, '$1$2'));
  const titulo = chave(refDoc.tituloBuscado);
  return titulo.length >= 20 && chave(inicio).includes(titulo);
}

function encontrarMesmaObra(refs, refDoc) {
  const pmcid = String(refDoc.pmcid || '').replace(/\D/g, '');
  const titulo = chave(refDoc.tituloBuscado);
  const entrada = chave(semNumero(refDoc.textoOriginal));
  const candidatas = [...refs].filter((r) => {
    // Criada desta mesma referência numa auditoria anterior, ainda que o título tenha saído errado
    if (entrada.length >= 30 && chave(semNumero(r.csl?.note)) === entrada) return true;
    if (!institucionalCompativel(r, refDoc)) return false;
    if (pmcid && String(r.csl?.PMCID || '').replace(/\D/g, '') === pmcid) return true;
    const ano = String(r.csl?.issued?.['date-parts']?.[0]?.[0] || '');
    return titulo.length >= 25 && ano === refDoc.anoBase && chave(r.csl?.title) === titulo;
  });
  // Entre cópias já existentes, fica a que tem PDF; depois a mais antiga
  candidatas.sort(
    (a, b) =>
      Boolean(b.pdf) - Boolean(a.pdf) ||
      String(a.adicionadoEm || '').localeCompare(String(b.adicionadoEm || ''))
  );
  return candidatas[0] || null;
}

module.exports = {
  chave,
  semNumero,
  encontrarMesmaObra,
  institucionalCompativel,
  arquivoConfirmaObra,
  atoDe,
};
