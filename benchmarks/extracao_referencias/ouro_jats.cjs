/**
 * benchmarks/extracao_referencias/ouro_jats.cjs
 *
 * Gabarito por campo a partir do JATS da eLife (CC BY 4.0) de tests/bancada.
 * So entram as referencias que aparecem no PDF (lista `referencias` do
 * gabarito da bancada) e, em cada uma, so os campos visiveis no texto
 * renderizado. Assim nenhum extrator e penalizado por nao achar, por exemplo,
 * um DOI que o PDF nao mostra.
 */
'use strict';

const xml = require('../lib/xml.cjs');
const { normalizarCampo } = require('./avaliacao.cjs');

function lerReferenciasJats(fonteXml) {
  const raiz = xml.parseXml(fonteXml);
  const lista = xml.primeiro(raiz, 'ref-list');
  if (!lista) return [];
  const saida = [];
  for (const ref of xml.todos(lista, 'ref')) {
    const cit = xml.primeiro(ref, 'element-citation') || xml.primeiro(ref, 'mixed-citation') || ref;
    const tipo = cit.atributos['publication-type'] || null;
    const grupoAutor =
      xml
        .filhos(cit, 'person-group')
        .find((g) => (g.atributos['person-group-type'] || 'author') === 'author') ||
      xml.primeiro(cit, 'person-group');
    let primeiroAutor = null;
    if (grupoAutor) {
      const primeiroItem = xml
        .filhos(grupoAutor)
        .find((f) => f.nome === 'name' || f.nome === 'collab');
      if (primeiroItem) {
        primeiroAutor =
          primeiroItem.nome === 'name'
            ? xml.texto(xml.primeiro(primeiroItem, 'surname'))
            : xml.texto(primeiroItem);
      }
    }
    const anoBruto = xml.texto(xml.primeiro(cit, 'year'));
    const ano = (anoBruto.match(/\d{4}/) || [null])[0];
    const tituloArtigo =
      xml.texto(xml.primeiro(cit, 'article-title')) ||
      xml.texto(xml.primeiro(cit, 'chapter-title'));
    const fonte = xml.texto(xml.primeiro(cit, 'source'));
    const ehPeriodico = tipo === 'journal';
    const doiNo = xml.primeiro(cit, 'pub-id', { 'pub-id-type': 'doi' });
    saida.push({
      id: ref.atributos.id || null,
      tipo,
      primeiroAutor: primeiroAutor || null,
      ano,
      titulo: tituloArtigo || fonte || null,
      periodico: ehPeriodico ? fonte || null : null,
      volume: xml.texto(xml.primeiro(cit, 'volume')) || null,
      paginaInicial:
        xml.texto(xml.primeiro(cit, 'fpage')) ||
        xml.texto(xml.primeiro(cit, 'elocation-id')) ||
        null,
      doi: doiNo ? xml.texto(doiNo) || null : null,
    });
  }
  return saida;
}

function visivel(campo, valor, textoNormalizado, textoDoiNormalizado) {
  if (!valor) return false;
  if (campo === 'doi') return textoDoiNormalizado.includes(normalizarCampo('doi', valor));
  if (campo === 'ano')
    return new RegExp(`(^|\\D)${String(valor)}(?!\\d)`).test(textoDoiNormalizado);
  // compara palavras inteiras no texto normalizado (que ja vem com espacos nas pontas)
  const v = normalizarCampo('titulo', valor);
  return Boolean(v) && textoNormalizado.includes(` ${v} `);
}

/** Gabarito com as referencias renderizadas, na ordem do PDF, e so os campos visiveis. */
function montarOuro(fonteXml, gabarito) {
  const porId = new Map(lerReferenciasJats(fonteXml).map((r) => [r.id, r]));
  const saida = [];
  for (const item of gabarito?.referencias || []) {
    const r = porId.get(item.item);
    if (!r) continue;
    const texto = String(item.texto || '');
    const tn = ` ${normalizarCampo('titulo', texto) || ''} `;
    const td = texto.toLowerCase();
    const ouro = { id: r.id, tipo: r.tipo, indice: item.indice, textoRenderizado: texto };
    for (const campo of [
      'primeiroAutor',
      'ano',
      'titulo',
      'periodico',
      'volume',
      'paginaInicial',
      'doi',
    ]) {
      ouro[campo] = visivel(campo, r[campo], tn, td) ? r[campo] : null;
    }
    saida.push(ouro);
  }
  return saida;
}

module.exports = { lerReferenciasJats, montarOuro };
