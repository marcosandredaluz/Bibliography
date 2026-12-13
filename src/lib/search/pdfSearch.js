import * as pdfjs from 'pdfjs-dist';

export async function extrairTextoPdf(caminhoOuBytes) {
  try {
    const doc = await pdfjs.getDocument(caminhoOuBytes).promise;
    const paginasTexto = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const pagina = await doc.getPage(p);
      const conteudo = await pagina.getTextContent();
      const strings = conteudo.items.map((item) => item.str);
      paginasTexto.push({
        pagina: p,
        texto: strings.join(' '),
      });
    }
    return paginasTexto;
  } catch (e) {
    return [];
  }
}

export function buscarTermoNoTextoPdf(paginasTexto, termo) {
  if (!termo || !termo.trim()) return [];
  const termoLimpo = termo.toLowerCase().trim();
  const ocorrencias = [];
  for (const { pagina, texto } of paginasTexto) {
    const idx = texto.toLowerCase().indexOf(termoLimpo);
    if (idx !== -1) {
      const inicio = Math.max(0, idx - 40);
      const fim = Math.min(texto.length, idx + termoLimpo.length + 40);
      ocorrencias.push({
        pagina,
        trecho: '...' + texto.slice(inicio, fim).replace(/\s+/g, ' ') + '...',
      });
    }
  }
  return ocorrencias;
}
