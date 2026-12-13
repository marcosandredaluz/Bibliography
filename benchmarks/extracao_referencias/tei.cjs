/**
 * benchmarks/extracao_referencias/tei.cjs
 *
 * Leitura das referencias em TEI devolvidas pelo GROBID (biblStruct) para o
 * mesmo esquema do gabarito. Implementacao propria; o GROBID e usado apenas
 * como servico externo (Apache-2.0).
 */
'use strict';

const xml = require('../lib/xml.cjs');

function primeiroAutorDe(no) {
  if (!no) return null;
  const autor = xml.filhos(no, 'author')[0];
  if (!autor) return null;
  const sobrenome = xml.primeiro(autor, 'surname');
  if (sobrenome) return xml.texto(sobrenome) || null;
  const org = xml.primeiro(autor, 'orgName');
  return org ? xml.texto(org) || null : xml.texto(autor) || null;
}

function lerReferenciasTei(fonteXml) {
  const raiz = xml.parseXml(fonteXml);
  if (!raiz) return [];
  const saida = [];
  for (const b of xml.todos(raiz, 'biblStruct')) {
    const analytic = xml.primeiro(b, 'analytic');
    const monogr = xml.primeiro(b, 'monogr');
    const tituloA = analytic
      ? xml.filhos(analytic, 'title').find((t) => (t.atributos.level || 'a') === 'a')
      : null;
    const titulosM = monogr ? xml.filhos(monogr, 'title') : [];
    const tituloJ = titulosM.find((t) => t.atributos.level === 'j');
    const tituloM =
      titulosM.find((t) => t.atributos.level === 'm') ||
      titulosM.find((t) => t.atributos.level !== 'j');
    const imprint = monogr ? xml.primeiro(monogr, 'imprint') : null;
    const data = imprint ? xml.primeiro(imprint, 'date') : null;
    const anoBruto = data ? data.atributos.when || xml.texto(data) : '';
    const escopo = (unidade) =>
      imprint ? xml.filhos(imprint, 'biblScope').find((s) => s.atributos.unit === unidade) : null;
    const pag = escopo('page');
    const idnoDoi = xml
      .todos(b, 'idno')
      .find((i) => String(i.atributos.type || '').toUpperCase() === 'DOI');
    const bruto = xml.todos(b, 'note').find((n) => n.atributos.type === 'raw_reference');
    saida.push({
      id: b.atributos['xml:id'] || b.atributos.id || null,
      primeiroAutor: primeiroAutorDe(analytic) || primeiroAutorDe(monogr),
      ano: (String(anoBruto).match(/\d{4}/) || [null])[0],
      titulo: (tituloA && xml.texto(tituloA)) || (tituloM && xml.texto(tituloM)) || null,
      periodico: tituloJ ? xml.texto(tituloJ) || null : null,
      volume: escopo('volume') ? xml.texto(escopo('volume')) || null : null,
      paginaInicial: pag ? pag.atributos.from || xml.texto(pag) || null : null,
      doi: idnoDoi ? xml.texto(idnoDoi) || null : null,
      textoOriginal: bruto ? xml.texto(bruto) : undefined,
    });
  }
  return saida;
}

module.exports = { lerReferenciasTei };
