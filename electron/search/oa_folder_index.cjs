'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

let _atualizacaoEmAndamento = false;

function normalizarDoi(doi) {
  return String(doi || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '')
    .replace(/^doi:\s*/i, '');
}

function validarCabecalhoArquivo(caminhoArquivo, ext) {
  try {
    const fd = fs.openSync(caminhoArquivo, 'r');
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    fs.closeSync(fd);
    if (bytesRead < 5) return false;
    const head = buf.slice(0, bytesRead).toString('latin1').trimStart();
    if (ext === '.pdf') return head.startsWith('%PDF');
    if (ext === '.xml') return head.startsWith('<');
    return true;
  } catch {
    return false;
  }
}

function calcularHashArquivo(caminhoArquivo) {
  const buf = fs.readFileSync(caminhoArquivo);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function indexarPastaArtigos(
  pastaArtigos,
  { tamanhoMinimoBytes = 4096, calcularHash = true } = {}
) {
  const porDoi = new Map();
  const porArquivo = new Map();
  const porHash = new Map();
  const invalidos = [];

  if (!pastaArtigos || !fs.existsSync(pastaArtigos)) {
    return { pastaArtigos, totalArquivos: 0, porDoi, porArquivo, porHash, invalidos };
  }

  const entradas = fs.readdirSync(pastaArtigos, { withFileTypes: true });
  for (const entrada of entradas) {
    if (!entrada.isFile()) continue;
    const ext = path.extname(entrada.name).toLowerCase();
    if (!['.pdf', '.xml'].includes(ext)) continue;

    const caminho = path.join(pastaArtigos, entrada.name);
    const stat = fs.statSync(caminho);
    const cabecalhoValido =
      stat.size >= tamanhoMinimoBytes && validarCabecalhoArquivo(caminho, ext);

    if (!cabecalhoValido) {
      invalidos.push({
        arquivo: entrada.name,
        caminho,
        tamanhoBytes: stat.size,
        motivo: 'invalido_ou_vazio',
      });
      continue;
    }

    const sha256 = calcularHash ? calcularHashArquivo(caminho) : null;
    const doiMatch = entrada.name.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/);
    const doi = doiMatch ? normalizarDoi(doiMatch[0]) : null;

    const registro = {
      arquivo: entrada.name,
      caminho,
      ext,
      tamanhoBytes: stat.size,
      mtimeMs: stat.mtimeMs,
      sha256,
      doi,
      valido: true,
    };

    porArquivo.set(entrada.name, registro);
    if (sha256) porHash.set(sha256, registro);
    if (doi) porDoi.set(doi, registro);
  }

  return {
    pastaArtigos,
    totalArquivos: porArquivo.size,
    porDoi,
    porArquivo,
    porHash,
    invalidos,
  };
}

function verificarArquivoExistente(indice, { doi, nomeArquivo } = {}) {
  if (!indice) return { existe: false, motivo: 'indice_ausente', registro: null };
  const doiNorm = normalizarDoi(doi);
  if (doiNorm && indice.porDoi.has(doiNorm)) {
    return { existe: true, motivo: 'doi_na_pasta', registro: indice.porDoi.get(doiNorm) };
  }
  if (nomeArquivo && indice.porArquivo.has(nomeArquivo)) {
    return { existe: true, motivo: 'nome_na_pasta', registro: indice.porArquivo.get(nomeArquivo) };
  }
  return { existe: false, motivo: 'nao_encontrado', registro: null };
}

async function executarComTravaPasta(fn) {
  if (_atualizacaoEmAndamento) {
    return { bloqueado: true, motivo: 'Atualização da pasta já está em andamento.' };
  }
  _atualizacaoEmAndamento = true;
  try {
    return await fn();
  } finally {
    _atualizacaoEmAndamento = false;
  }
}

module.exports = {
  normalizarDoi,
  indexarPastaArtigos,
  verificarArquivoExistente,
  executarComTravaPasta,
};
