// Análise de PDFs no navegador (pdf.js): extrai DOI, título e texto inicial.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const RE_DOI = /\b(10\.\d{4,9}\/[^\s"'<>]+)/i;

function limparDoi(d) {
  return d.replace(/[.,;:)\]}]+$/, '');
}

const TITULO_RUIM =
  /^(microsoft word|untitled|sem t[ií]tulo|document|\s*$)|\.(docx?|pdf|tex|indd)$/i;

export async function analisarPdf(bytes) {
  const dados = bytes instanceof Uint8Array ? new Uint8Array(bytes) : new Uint8Array(bytes || []);
  const tarefa = pdfjs.getDocument({ data: dados, isEvalSupported: false });
  const docPdf = await tarefa.promise;
  try {
    let meta = null;
    try {
      meta = await docPdf.getMetadata();
    } catch {
      /* sem metadados */
    }

    let texto = '';
    const paginas = Math.min(docPdf.numPages, 3);
    for (let i = 1; i <= paginas; i++) {
      const pagina = await docPdf.getPage(i);
      const conteudo = await pagina.getTextContent();
      texto += conteudo.items.map((it) => it.str + (it.hasEOL ? '\n' : ' ')).join('') + '\n';
    }

    const info = meta?.info || {};
    const fontes = [
      info.Subject,
      info.Keywords,
      meta?.metadata?.get?.('dc:identifier'),
      meta?.metadata?.get?.('prism:doi'),
      texto,
    ];
    let doi = null;
    for (const f of fontes) {
      const matchDoi = String(f || '')
        .replace(/doi\.org\//gi, ' ')
        .match(RE_DOI);
      if (matchDoi) {
        doi = limparDoi(matchDoi[1]);
        break;
      }
    }

    const titulo = info.Title && !TITULO_RUIM.test(info.Title.trim()) ? info.Title.trim() : null;
    return {
      doi,
      titulo,
      autor: info.Author || null,
      paginas: docPdf.numPages,
      texto: texto.slice(0, 4000),
    };
  } finally {
    try {
      if (typeof docPdf?.destroy === 'function') await docPdf.destroy();
      else if (typeof tarefa?.destroy === 'function') await tarefa.destroy();
    } catch {
      /* ignora erro de cleanup */
    }
  }
}
