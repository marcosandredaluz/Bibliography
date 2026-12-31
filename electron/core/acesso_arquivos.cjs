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

/** Endereço http(s) bem formado; barra file:, javascript: e afins. */
function urlWeb(url) {
  try {
    return /^https?:$/.test(new URL(String(url)).protocol);
  } catch {
    return false;
  }
}

const MAX_PDF_BYTES = 200 * 1024 * 1024;

/** Lê o corpo da resposta sem passar do limite, para não esgotar a memória. */
async function lerCorpoLimitado(res, maximo = MAX_PDF_BYTES) {
  const erro = () => new Error(`O arquivo passa do limite de ${Math.round(maximo / 1048576)} MB.`);
  if (Number(res.headers?.get?.('content-length')) > maximo) throw erro();
  if (!res.body?.[Symbol.asyncIterator]) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maximo) throw erro();
    return buf;
  }
  const partes = [];
  let total = 0;
  for await (const parte of res.body) {
    total += parte.length;
    if (total > maximo) throw erro();
    partes.push(parte);
  }
  return Buffer.concat(partes);
}

module.exports = {
  nomeSimples,
  nomePdfSeguro,
  SUBPASTAS,
  exigirPdf,
  urlWeb,
  lerCorpoLimitado,
  MAX_PDF_BYTES,
};
