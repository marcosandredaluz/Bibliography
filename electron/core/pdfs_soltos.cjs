'use strict';

/** Cadastra os PDFs que estão em pdfs/ e ainda não pertencem a nenhuma referência. */

const fs = require('fs');
const path = require('path');

/** Lê título, autor e DOI do PDF; devolve {} quando não consegue. */
async function lerDadosDoPdf(caminho) {
  let parser = null;
  try {
    const { PDFParse } = require('pdf-parse');
    parser = new PDFParse({ data: new Uint8Array(await fs.promises.readFile(caminho)) });
    const { info = {} } = await parser.getInfo();
    const { text = '' } = await parser.getText({ first: 2 });
    const tituloMeta = String(info.Title || '').trim();
    // Títulos gravados por editores ("Microsoft Word - x.doc", "untitled") não servem
    const metaServe =
      tituloMeta.length > 10 &&
      !/^(microsoft word|untitled|sem t[ií]tulo)|\.\w{2,4}$/i.test(tituloMeta);
    const doi = text.match(/\b10\.\d{4,9}\/[^\s"'<>]+/i)?.[0].replace(/[.,;:)\]}]+$/, '');
    return {
      titulo: metaServe ? tituloMeta : null,
      autor: String(info.Author || '').trim() || null,
      doi: doi || null,
    };
  } catch {
    return {};
  } finally {
    await parser?.destroy?.().catch(() => {});
  }
}

/**
 * @param b biblioteca que estava aberta quando a detecção começou
 * @param continua devolve false quando o usuário trocou de projeto no meio do caminho
 */
async function cadastrarPdfsSoltos(b, continua = () => true) {
  const pasta = b.p('pdfs');
  const nomes = (await fs.promises.readdir(pasta).catch(() => [])).filter((f) =>
    f.toLowerCase().endsWith('.pdf')
  );
  const emUso = new Set();
  for (const r of b.refs.values()) {
    emUso.add(`${r.id}.pdf`.toLowerCase());
    if (r.pdf) emUso.add(r.pdf.toLowerCase());
  }

  let criados = 0;
  for (const nome of nomes) {
    if (emUso.has(nome.toLowerCase())) continue;
    const dados = await lerDadosDoPdf(path.join(pasta, nome));
    if (!continua()) break;

    // Mesmo artigo já cadastrado e sem arquivo: religa em vez de duplicar
    const existente = b.porDoi(dados.doi);
    if (existente) {
      if (!existente.pdf) await b.atualizar(existente.id, { pdf: nome });
      continue;
    }

    const id = b.idUnico(path.basename(nome, path.extname(nome)));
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
        title: dados.titulo || path.basename(nome, path.extname(nome)).replace(/[_-]+/g, ' '),
        author: dados.autor ? [{ literal: dados.autor }] : [],
        ...(dados.doi ? { DOI: dados.doi } : {}),
      },
    };
    try {
      await b.salvar(ref);
      criados++;
    } catch {
      /* nome de arquivo inseguro: ignora este PDF */
    }
  }
  return { detectados: nomes.length, criados, totalPDFs: nomes.length };
}

module.exports = { cadastrarPdfsSoltos };
