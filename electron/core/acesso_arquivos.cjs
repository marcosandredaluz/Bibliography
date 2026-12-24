'use strict';

/** Travas para nomes e caminhos que chegam da interface ou de JSONs sincronizados. */

const fs = require('fs');
const path = require('path');

/** Nome simples, sem pasta: não permite sair da biblioteca. */
const nomeSimples = (nome) =>
  typeof nome === 'string' && nome !== '' && !/[\\/:\0]/.test(nome) && !/^\.+$/.test(nome);

const nomePdfSeguro = (nome) => nomeSimples(nome) && /\.pdf$/i.test(nome);

const SUBPASTAS = new Set(['estilos', 'pdfs', 'referencias', 'grifos', 'lixeira']);

/** Só aceita arquivos que são mesmo PDF (extensão e cabeçalho). */
async function exigirPdf(caminho) {
  if (typeof caminho !== 'string' || path.extname(caminho).toLowerCase() !== '.pdf') {
    throw new Error('Apenas arquivos PDF são aceitos.');
  }
  const arquivo = await fs.promises.open(caminho, 'r');
  try {
    const inicio = Buffer.alloc(1024);
    const { bytesRead } = await arquivo.read(inicio, 0, 1024, 0);
    if (!inicio.subarray(0, bytesRead).includes('%PDF-')) {
      throw new Error('O arquivo não é um PDF válido.');
    }
  } finally {
    await arquivo.close();
  }
  return caminho;
}

module.exports = { nomeSimples, nomePdfSeguro, SUBPASTAS, exigirPdf };
