/**
 * benchmarks/extracao_referencias/pipeline_atual.cjs
 *
 * Extrator "atual": o mesmo caminho que o aplicativo usa para um manuscrito em
 * PDF (electron/auditor.cjs, auditarManuscrito):
 *   extrairTextoPdfNoNode -> dividirCorpoEReferencias -> analisarLinhasReferencias
 * O auditor nao separa periodico, volume nem paginas; esses campos ficam fora.
 */
'use strict';

const path = require('path');

const RAIZ = path.join(__dirname, '..', '..');
const CAMPOS_SUPORTADOS = ['primeiroAutor', 'ano', 'titulo', 'doi'];

let auditor = null;
function obterAuditor() {
  if (!auditor) auditor = require(path.join(RAIZ, 'electron', 'audit', 'auditores', 'auditor.cjs'));
  return auditor;
}

function limparDoi(doi) {
  if (!doi) return null;
  return (
    String(doi)
      .trim()
      .replace(/[\s.,;:)\]]+$/, '') || null
  );
}

function converterEntrada(e) {
  return {
    primeiroAutor: e.primeiroSobrenome || null,
    ano: e.ano != null ? (String(e.ano).match(/\d{4}/) || [null])[0] : null,
    titulo: e.tituloBuscado || null,
    doi: limparDoi(e.doi),
    textoOriginal: e.textoOriginal,
  };
}

function extrairDoTexto(texto) {
  const a = obterAuditor();
  const { linhasReferencias } = a.dividirCorpoEReferencias(String(texto || ''));
  // sem mapa CSL de .docx: o PDF nao traz campos de gerenciador bibliografico
  return a.analisarLinhasReferencias(linhasReferencias, null).map(converterEntrada);
}

// Mesmo caminho de reserva que extrairTextoPdfNoNode usa quando o backend Python
// nao devolve texto: pdfjs-dist, item a item, com quebra em hasEOL.
async function extrairTextoComPdfjs(caminho, maxChars = 150000) {
  const fs = require('fs');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(fs.readFileSync(caminho)),
    isEvalSupported: false,
    verbosity: 0,
  }).promise;
  try {
    const partes = [];
    let acumulado = 0;
    for (let i = 1; i <= doc.numPages && acumulado < maxChars; i++) {
      const txt = await (await doc.getPage(i)).getTextContent();
      const pagStr = (txt.items || [])
        .map((it) => String(it.str || '') + (it.hasEOL ? '\n' : ' '))
        .join('')
        .replace(/[ \t]+/g, ' ')
        .trim();
      if (pagStr) {
        partes.push(pagStr);
        acumulado += pagStr.length + 2;
      }
    }
    return partes.join('\n\n').slice(0, maxChars);
  } finally {
    try {
      await doc.destroy();
    } catch {
      /* ignorado propositalmente */
    }
  }
}

/**
 * Extrai o texto pelo caminho do aplicativo. Se ele vier vazio (por exemplo,
 * quando o backend Python falha com spawn EPERM e a funcao do aplicativo
 * devolve '' sem tentar o pdfjs), usa a mesma reserva com pdfjs e registra
 * qual extrator de texto foi usado.
 */
async function extrairDoPdf(caminho) {
  const { extrairTextoPdfNoNode } = require(
    path.join(RAIZ, 'electron', 'audit', 'pdf_snapshot.cjs')
  );
  let texto = await extrairTextoPdfNoNode(caminho);
  let extratorTexto = 'aplicativo';
  if (!String(texto || '').trim()) {
    texto = await extrairTextoComPdfjs(caminho);
    extratorTexto = 'pdfjs_reserva';
  }
  return { texto, extratorTexto, referencias: extrairDoTexto(texto) };
}

module.exports = { CAMPOS_SUPORTADOS, extrairDoTexto, extrairDoPdf, extrairTextoComPdfjs };
