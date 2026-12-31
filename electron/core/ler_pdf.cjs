'use strict';

/**
 * Leitor de PDF único do processo principal. O pdf-parse traz outra versão do pdf.js, e as duas não
 * convivem no mesmo processo: a segunda a ser usada falha em todos os arquivos até reiniciar o app.
 */

let pdfjsPromise = null;

function carregarPdfjs() {
  pdfjsPromise ||= import('pdfjs-dist/legacy/build/pdf.mjs').catch(() => null);
  return pdfjsPromise;
}

/** Metadados e texto das primeiras páginas. Lança erro quando o arquivo não pode ser lido. */
async function lerInicioDoPdf(bytes, paginas = 1) {
  const pdfjs = await carregarPdfjs();
  if (!pdfjs) throw new Error('Leitor de PDF indisponível.');
  const tarefa = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const doc = await tarefa.promise;
    const { info = {} } = await doc.getMetadata().catch(() => ({}));
    const partes = [];
    for (let i = 1; i <= Math.min(paginas, doc.numPages); i++) {
      const { items = [] } = await (await doc.getPage(i)).getTextContent();
      partes.push(items.map((it) => String(it.str || '') + (it.hasEOL ? '\n' : ' ')).join(''));
    }
    return { info: info || {}, texto: partes.join('\n\n').replace(/[ \t]+/g, ' ') };
  } finally {
    await tarefa.destroy().catch(() => {});
  }
}

module.exports = { carregarPdfjs, lerInicioDoPdf };
