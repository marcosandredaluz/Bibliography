'use strict';

/**
 * Varre a pasta pdfs/ e reconhece cada artigo pelo conteúdo (DOI, título, autores), não pelo nome.
 * Arquivo de obra já cadastrada é religado ou apontado como cópia; só obra nova vira referência.
 * Nada é apagado aqui: as cópias só vão para a lixeira quando o usuário manda.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { normalizarDoi } = require('./metadata.cjs');
const { nomePdfSeguro } = require('./acesso_arquivos.cjs');
const { escreverJsonAtomico } = require('./atomicWrite.cjs');
const { lerInicioDoPdf } = require('./ler_pdf.cjs');

const VERSAO_CACHE = 1;
const RE_DOI = /\b10\.\d{4,9}\/[^\s"'<>]+/gi;

const chave = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const doiDe = (s) => (normalizarDoi(s) || '').toLowerCase();

async function hashArquivo(caminho) {
  const h = crypto.createHash('sha256');
  for await (const parte of fs.createReadStream(caminho)) h.update(parte);
  return h.digest('hex');
}

/** Lê metadados e primeira página; devolve campos vazios quando não consegue. */
async function lerDadosDoPdf(caminho) {
  const dados = { titulo: null, autor: null, dois: [], inicio: '' };
  try {
    const { info, texto: text } = await lerInicioDoPdf(await fs.promises.readFile(caminho));
    const tituloMeta = String(info.Title || '').trim();
    // Títulos gravados por editores ("Microsoft Word - x.doc", "untitled") não servem
    const metaServe =
      tituloMeta.length > 10 &&
      !/^(microsoft word|untitled|sem t[ií]tulo)|\.\w{2,4}$/i.test(tituloMeta);
    if (metaServe) dados.titulo = tituloMeta;
    dados.autor = String(info.Author || '').trim() || null;
    // Só a primeira página: nas seguintes o DOI costuma ser de obra citada
    const achados = `${info.Subject || ''} ${tituloMeta} ${text}`.match(RE_DOI) || [];
    dados.dois = [...new Set(achados.map((d) => doiDe(d.replace(/[.,;:)\]}]+$/, ''))))].filter(
      Boolean
    );
    dados.inicio = chave(text).slice(0, 6000);
  } catch {
    /* PDF ilegível ou protegido: fica só com o nome do arquivo */
  }
  return dados;
}

/** A obra do PDF é a desta referência? */
function mesmaObraDoPdf(dados, ref) {
  const doiRef = doiDe(ref.csl?.DOI);
  if (doiRef && dados.dois.includes(doiRef)) return true;
  // Um único DOI na primeira página, diferente do cadastrado: é outra obra (errata, comentário)
  if (doiRef && dados.dois.length === 1) return false;
  const titulo = chave(ref.csl?.title);
  if (titulo.length < 20) return false;
  const tituloMeta = chave(dados.titulo);
  if (!dados.inicio.slice(0, 4000).includes(titulo) && tituloMeta !== titulo) return false;
  const autores = (ref.csl?.author || [])
    .map((a) => chave(a.family || a.literal))
    .filter((a) => a.length >= 3);
  const onde = dados.inicio + chave(dados.autor);
  // Título longo e idêntico dispensa o autor quando ele é uma instituição ou não foi cadastrado
  return autores.some((a) => onde.includes(a)) || (titulo.length >= 40 && !autores.length);
}

/** Guarda a leitura dos PDFs por nome, tamanho e data, para a varredura seguinte ser rápida. */
function abrirCache(b) {
  const arquivo = b.p('.cache_pdfs.json');
  let itens = {};
  try {
    const lido = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    if (lido.versao === VERSAO_CACHE) itens = lido.itens || {};
  } catch {
    /* primeira varredura */
  }
  let mudou = false;
  const usados = new Set();
  const entrada = async (nome) => {
    usados.add(nome);
    const st = await fs.promises.stat(b.p('pdfs', nome));
    const marca = `${st.size}:${Math.round(st.mtimeMs)}`;
    if (itens[nome]?.marca !== marca) {
      itens[nome] = { marca, tamanho: st.size };
      mudou = true;
    }
    return itens[nome];
  };
  return {
    entrada,
    async dados(nome) {
      const e = await entrada(nome);
      if (!e.dados) {
        e.dados = await lerDadosDoPdf(b.p('pdfs', nome));
        mudou = true;
      }
      return e.dados;
    },
    async hash(nome) {
      const e = await entrada(nome);
      if (!e.hash) {
        e.hash = await hashArquivo(b.p('pdfs', nome));
        mudou = true;
      }
      return e.hash;
    },
    async gravar() {
      if (!mudou) return;
      const vivos = Object.fromEntries(
        Object.entries(itens).filter(([n]) => usados.has(n) || fs.existsSync(b.p('pdfs', n)))
      );
      await escreverJsonAtomico(arquivo, { versao: VERSAO_CACHE, itens: vivos }).catch(() => {});
    },
  };
}

/** Nomes de PDF em uso por alguma referência e presentes no disco. */
function arquivosLigados(b) {
  const ligados = new Map();
  for (const r of b.refs.values()) {
    if (r.pdf && nomePdfSeguro(r.pdf) && fs.existsSync(b.p('pdfs', r.pdf))) {
      ligados.set(r.pdf.toLowerCase(), r);
    }
  }
  return ligados;
}

const varreduras = new WeakMap();

/**
 * @param b biblioteca que estava aberta quando a varredura começou
 * @param continua devolve false quando o usuário trocou de projeto no meio do caminho
 */
function cadastrarPdfsSoltos(b, continua = () => true) {
  // Duas varreduras ao mesmo tempo cadastrariam o mesmo arquivo duas vezes
  if (!varreduras.has(b)) {
    varreduras.set(
      b,
      varrer(b, continua).finally(() => varreduras.delete(b))
    );
  }
  return varreduras.get(b);
}

async function varrer(b, continua) {
  const resumo = { detectados: 0, totalPDFs: 0, criados: 0, religados: 0, copias: [] };
  const nomes = (await fs.promises.readdir(b.p('pdfs')).catch(() => []))
    .filter((f) => nomePdfSeguro(f) && !f.startsWith('.'))
    .sort();
  resumo.detectados = nomes.length;
  resumo.totalPDFs = nomes.length;
  const ligados = arquivosLigados(b);
  const soltos = nomes.filter((n) => !ligados.has(n.toLowerCase()));
  if (!soltos.length) return resumo;

  const cache = abrirCache(b);
  const temArquivo = (ref) => Boolean(ref.pdf) && ligados.has(ref.pdf.toLowerCase());

  /** Referência que já tem este mesmo arquivo, ou o mesmo texto salvo de novo. */
  const donaDaCopia = async (nome, dados) => {
    const { tamanho } = await cache.entrada(nome);
    for (const ref of ligados.values()) {
      if ((await cache.entrada(ref.pdf)).tamanho !== tamanho) continue;
      if ((await cache.hash(ref.pdf)) === (await cache.hash(nome))) return { ref, identica: true };
    }
    if (dados.inicio.length < 300) return null;
    for (const ref of ligados.values()) {
      if (!continua()) return null;
      if ((await cache.dados(ref.pdf)).inicio === dados.inicio) return { ref, identica: false };
    }
    return null;
  };

  for (const nome of soltos) {
    if (!continua()) break;
    try {
      const dados = await cache.dados(nome);
      const iguais = [...b.refs.values()].filter((r) => mesmaObraDoPdf(dados, r));
      const semArquivo =
        iguais.find((r) => !temArquivo(r)) ||
        // PDF sem texto (digitalizado): o nome gravado pelo próprio app ainda identifica
        [b.refs.get(path.basename(nome, path.extname(nome)))].find(
          (r) => r && !temArquivo(r) && !dados.inicio
        );
      const copia = await donaDaCopia(nome, dados);
      if (!continua()) break;
      if (copia || (iguais.length && !semArquivo)) {
        const dona = copia?.ref || iguais[0];
        resumo.copias.push({
          arquivo: nome,
          mantido: dona.pdf,
          titulo: String(dona.csl?.title || ''),
          identica: Boolean(copia?.identica),
        });
        continue;
      }
      if (semArquivo) {
        ligados.set(nome.toLowerCase(), await b.atualizar(semArquivo.id, { pdf: nome }));
        resumo.religados++;
        continue;
      }

      const base = path.basename(nome, path.extname(nome));
      const id = b.idUnico(base);
      const ref = {
        status: 'a_ler',
        tags: [],
        colecoes: [],
        notas: '',
        pdf: nome,
        favorito: false,
        metadadosIncompletos: true,
        adicionadoEm: new Date().toISOString(),
        id,
        csl: {
          id,
          type: 'article-journal',
          title: dados.titulo || base.replace(/[_-]+/g, ' '),
          author: dados.autor ? [{ literal: dados.autor }] : [],
          ...(dados.dois.length === 1 ? { DOI: dados.dois[0] } : {}),
        },
      };
      await b.salvar(ref);
      ligados.set(nome.toLowerCase(), b.refs.get(id) || ref);
      resumo.criados++;
    } catch {
      /* arquivo inacessível (só na nuvem, em uso) ou nome inseguro: fica para a próxima */
    }
  }
  await cache.gravar();
  return resumo;
}

/** Move para a lixeira da biblioteca as cópias confirmadas; nunca um arquivo em uso. */
async function moverCopiasParaLixeira(b, nomes) {
  const ligados = arquivosLigados(b);
  let movidos = 0;
  for (const nome of new Set(Array.isArray(nomes) ? nomes : [])) {
    if (!nomePdfSeguro(nome) || ligados.has(nome.toLowerCase())) continue;
    const caminho = b.p('pdfs', nome);
    if (!fs.existsSync(caminho)) continue;
    await b.mover(caminho, b.p('lixeira'));
    movidos++;
  }
  return { movidos };
}

/** Arquivo de conteúdo idêntico que já está na pasta, com qualquer nome. */
async function acharCopiaIdentica(pasta, origem, aceita = () => true) {
  const { size } = await fs.promises.stat(origem);
  const alvo = path.resolve(origem).toLowerCase();
  let hash = null;
  for (const nome of await fs.promises.readdir(pasta).catch(() => [])) {
    if (!nomePdfSeguro(nome) || nome.startsWith('.') || !aceita(nome)) continue;
    const caminho = path.join(pasta, nome);
    if (path.resolve(caminho).toLowerCase() === alvo) continue;
    const st = await fs.promises.stat(caminho).catch(() => null);
    if (!st?.isFile() || st.size !== size) continue;
    hash ||= await hashArquivo(origem);
    if ((await hashArquivo(caminho).catch(() => '')) === hash) return nome;
  }
  return null;
}

/** Copia o PDF para outra pasta, a não ser que ele já esteja lá com outro nome. */
async function copiarSemDuplicar(origem, pasta, nome) {
  const destino = path.join(pasta, nome);
  if (path.resolve(origem).toLowerCase() === path.resolve(destino).toLowerCase()) return nome;
  if (fs.existsSync(destino)) return nome;
  const jaExiste = await acharCopiaIdentica(pasta, origem);
  if (jaExiste) return jaExiste;
  await fs.promises.copyFile(origem, destino);
  return nome;
}

module.exports = {
  cadastrarPdfsSoltos,
  moverCopiasParaLixeira,
  acharCopiaIdentica,
  copiarSemDuplicar,
  mesmaObraDoPdf,
};
