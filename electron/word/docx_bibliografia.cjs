'use strict';

/** Gera um .docx simples com a lista de referências já formatada pela norma (CSL). */

const JSZip = require('jszip');

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decodificar = (s) =>
  s.replace(/&(#x?[\da-f]+|\w+);/gi, (tudo, e) => {
    if (e[0] !== '#') return ENTIDADES[e.toLowerCase()] ?? tudo;
    const cod = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return cod > 0 && cod <= 0x10ffff ? String.fromCodePoint(cod) : '';
  });
const xml = (s) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

/** Converte o HTML de uma entrada (itálico, negrito, sobrescrito, versalete) em runs do Word. */
function htmlParaRuns(html) {
  const pilha = [];
  let runs = '';
  const partes = String(html || '')
    .replace(/<\/div>\s*<div class="csl-right-inline">/g, ' ')
    .split(/(<[^>]+>)/);
  for (const parte of partes) {
    const tag = parte.match(/^<(\/?)([a-z]+)([^>]*)>$/i);
    if (tag) {
      const [, fecha, nome, atributos] = tag;
      if (/^(br|div|a|p)$/i.test(nome)) continue;
      if (fecha) pilha.pop();
      else {
        const n = nome.toLowerCase();
        pilha.push(
          n === 'i' || n === 'em' || /font-style:\s*italic/.test(atributos)
            ? '<w:i/>'
            : n === 'b' || n === 'strong' || /font-weight:\s*bold/.test(atributos)
              ? '<w:b/>'
              : n === 'sup'
                ? '<w:vertAlign w:val="superscript"/>'
                : n === 'sub'
                  ? '<w:vertAlign w:val="subscript"/>'
                  : /small-caps/.test(atributos)
                    ? '<w:smallCaps/>'
                    : ''
        );
      }
      continue;
    }
    const texto = decodificar(parte.replace(/\s+/g, ' '));
    if (!texto || (!texto.trim() && !runs)) continue;
    runs += `<w:r><w:rPr>${[...new Set(pilha)].join('')}</w:rPr><w:t xml:space="preserve">${xml(texto)}</w:t></w:r>`;
  }
  return runs;
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const CABECALHO = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

async function gerarDocxBibliografia(entradas, titulo = 'REFERÊNCIAS') {
  const paragrafos = entradas
    .map(
      (e) =>
        `<w:p><w:pPr><w:spacing w:after="240" w:line="240" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>${htmlParaRuns(e)}</w:p>`
    )
    .join('');
  const documento = `${CABECALHO}<w:document ${NS}><w:body><w:p><w:pPr><w:spacing w:after="240"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>${xml(titulo)}</w:t></w:r></w:p>${paragrafos}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1701" w:right="1134" w:bottom="1134" w:left="1701" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const estilos = `${CABECALHO}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`;

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    `${CABECALHO}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`
  );
  zip.file(
    '_rels/.rels',
    `${CABECALHO}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  );
  zip.file(
    'word/_rels/document.xml.rels',
    `${CABECALHO}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
  );
  zip.file('word/document.xml', documento);
  zip.file('word/styles.xml', estilos);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

module.exports = { gerarDocxBibliografia, htmlParaRuns };
