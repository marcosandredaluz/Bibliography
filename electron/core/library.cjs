// Biblioteca em pasta sincronizada (OneDrive / Google Drive).
// Cada referência é um arquivo JSON separado, para que a sincronização na
// nuvem nunca corrompa a biblioteca inteira (problema clássico de colocar
// um banco SQLite único dentro do OneDrive).
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { gerarInsightsCompletos } = require('../utils/insights.cjs');
const { sincronizarLibraryBib } = require('../importers/bibtexSync.cjs');
const { escreverJsonAtomico, copiarArquivoAtomico } = require('./atomicWrite.cjs');
const { nomeSimples, nomePdfSeguro } = require('./acesso_arquivos.cjs');
const {
  sanitizarCitekey,
  gerarCitekeyBase,
  garantirCitekeyUnica,
  atribuirCitekeysBiblioteca,
} = require('./citekey.cjs');

const PASTAS = ['referencias', 'pdfs', 'grifos', 'documentos', 'estilos', 'lixeira'];

const LEIA_ME = `BIBLIOGRAFIA - pasta da biblioteca
===================================

Esta pasta é gerenciada pelo programa "Bibliografia". Ela pode ficar no
OneDrive ou no Google Drive: a sincronização é feita pela própria nuvem.

  referencias\\   um arquivo .json por referência (metadados, status, tags, notas)
  pdfs\\          PDFs dos artigos (mesmo nome da referência)
  grifos\\        grifos e anotações dos PDFs
  documentos\\    registro de quais referências cada documento do Word citou
  estilos\\       coloque aqui arquivos .csl extras (ex.: modelo ABNT da sua universidade)
  lixeira\\       referências excluídas (podem ser recuperadas movendo de volta)
  colecoes.json  lista de coleções/projetos

Os arquivos são texto comum e continuam legíveis mesmo sem o programa.
`;

/** Escrita "atômica" com novas tentativas (o OneDrive às vezes trava o arquivo por instantes). */
async function escreverJson(arquivo, dados) {
  return escreverJsonAtomico(arquivo, dados);
}

function slug(texto, max = 40) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

const PALAVRAS_VAZIAS = new Set(
  'a o as os um uma de da do das dos e em no na nos nas para por com sem sobre the of and in on for to an at from with'.split(
    ' '
  )
);

function gerarIdBase(csl) {
  const ano = csl?.issued?.['date-parts']?.[0]?.[0] || 'sd';
  const a = csl?.author?.[0] || csl?.editor?.[0];
  const autor = slug(a?.family || a?.literal || 'anonimo', 20) || 'anonimo';
  const palavras = slug(csl?.title || 'sem-titulo', 200)
    .split('-')
    .filter((p) => p && !PALAVRAS_VAZIAS.has(p))
    .slice(0, 3)
    .join('-');
  return `${ano}-${autor}-${palavras || 'sem-titulo'}`;
}

class Biblioteca {
  constructor(raiz, opcoes = {}) {
    this.raiz = raiz;
    this.padraoCitekey = opcoes.padraoCitekey || 'auth_year_title';
    this.refs = new Map();
    this.conflitos = [];
  }

  p(...partes) {
    return path.join(this.raiz, ...partes);
  }

  async iniciar() {
    for (const d of PASTAS) await fsp.mkdir(this.p(d), { recursive: true });
    if (!fs.existsSync(this.p('colecoes.json')))
      await escreverJson(this.p('colecoes.json'), { colecoes: [] });
    if (!fs.existsSync(this.p('LEIA-ME.txt')))
      await fsp.writeFile(this.p('LEIA-ME.txt'), LEIA_ME, 'utf8');
    await this.carregarTudo();
  }

  async carregarTudo() {
    this.refs.clear();
    this.conflitos = [];
    const arquivos = (await fsp.readdir(this.p('referencias'))).filter((f) =>
      f.toLowerCase().endsWith('.json')
    );
    await Promise.all(
      arquivos.map(async (f) => {
        const id = f.slice(0, -5);
        try {
          const ref = JSON.parse(await fsp.readFile(this.p('referencias', f), 'utf8'));
          if (ref.id && ref.id !== id) {
            // Ex.: cópia de conflito criada pelo OneDrive ("x-NOTEBOOK.json")
            this.conflitos.push({ arquivo: f, motivo: `cópia de conflito de "${ref.id}"` });
          }
          ref.id = id;
          ref.csl = { ...(ref.csl || {}), id };
          if (ref.pdf && !nomePdfSeguro(ref.pdf)) {
            this.conflitos.push({ arquivo: f, motivo: `campo "pdf" inválido: ${ref.pdf}` });
            ref.pdf = null;
          }
          if (!ref.insights || !ref.pico?.p || !ref.notas) {
            const auto = await gerarInsightsCompletos(ref, { consultarOnline: false });
            ref.csl = { ...auto.csl, id };
            ref.nivelEvidencia = ref.nivelEvidencia || auto.nivelEvidencia;
            ref.pico = { ...(auto.pico || {}), ...(ref.pico || {}) };
            ref.notas = ref.notas || auto.notas;
            ref.insights = ref.insights || auto.insights;
          }
          this.refs.set(id, ref);
        } catch (e) {
          this.conflitos.push({ arquivo: f, motivo: `arquivo ilegível (${e.message})` });
        }
      })
    );
    const mapaCitekeys = atribuirCitekeysBiblioteca([...this.refs.values()], {
      padrao: this.padraoCitekey,
      preservarExistentes: true,
    });
    for (const [refId, ck] of mapaCitekeys.entries()) {
      const refObj = this.refs.get(refId);
      if (refObj && !refObj.citekey) refObj.citekey = ck;
    }
    sincronizarLibraryBib(this.raiz, [...this.refs.values()]).catch(() => {});
    return this.estado();
  }

  async estado() {
    return {
      raiz: this.raiz,
      refs: [...this.refs.values()],
      colecoes: await this.lerColecoes(),
      documentos: await this.listarDocumentos(),
      conflitos: this.conflitos,
    };
  }

  idUnico(base) {
    let id = base;
    for (let n = 2; this.refs.has(id) || fs.existsSync(this.p('referencias', `${id}.json`)); n++)
      id = `${base}-${n}`;
    return id;
  }

  porDoi(doi) {
    if (!doi) return null;
    const d = doi.toLowerCase();
    for (const r of this.refs.values()) if ((r.csl?.DOI || '').toLowerCase() === d) return r;
    return null;
  }

  async salvar(ref) {
    if (ref.pdf && !nomePdfSeguro(ref.pdf)) throw new Error('Nome de PDF inválido.');
    ref.modificadoEm = new Date().toISOString();
    await escreverJson(this.p('referencias', `${ref.id}.json`), ref);
    this.refs.set(ref.id, ref);
    sincronizarLibraryBib(this.raiz, [...this.refs.values()]).catch(() => {});
    return ref;
  }

  async criar(dados = {}) {
    const csl = { type: 'article-journal', title: '', ...(dados.csl || {}) };
    const id = this.idUnico(gerarIdBase(csl));
    const agora = new Date().toISOString();
    const ref = {
      status: 'a_ler',
      tags: [],
      colecoes: [],
      notas: '',
      pdf: null,
      favorito: false,
      metadadosIncompletos: false,
      adicionadoEm: agora,
      ...dados,
      id,
      csl: { ...csl, id },
    };
    try {
      const auto = await gerarInsightsCompletos(ref, {
        consultarOnline: !!(ref.csl?.DOI || ref.csl?.PMID || ref.csl?.ISSN),
      });
      ref.csl = { ...auto.csl, id };
      ref.nivelEvidencia = ref.nivelEvidencia || auto.nivelEvidencia;
      ref.pico = auto.pico;
      ref.notas = ref.notas || auto.notas;
      ref.insights = auto.insights;
      ref.retratado = ref.retratado || auto.retratado;
    } catch {
      /* fallback silencioso */
    }
    const usadasLower = new Set(
      [...this.refs.values()].map((r) => String(r.citekey || '').toLowerCase()).filter(Boolean)
    );
    if (ref.citekey && ref.citekeyFixa) {
      ref.citekey = sanitizarCitekey(ref.citekey);
    } else {
      const baseCk = ref.citekey
        ? sanitizarCitekey(ref.citekey)
        : gerarCitekeyBase(ref.csl, this.padraoCitekey);
      ref.citekey = garantirCitekeyUnica(baseCk, usadasLower);
    }
    return this.salvar(ref);
  }

  async atualizar(id, patch) {
    const atual = this.refs.get(id);
    if (!atual) throw new Error('Referência não encontrada');
    const ref = { ...atual, ...patch, id };
    ref.csl = { ...(patch.csl ? patch.csl : atual.csl), id };
    if (patch.citekey !== undefined) {
      ref.citekey = sanitizarCitekey(patch.citekey);
    } else if (!ref.citekey) {
      const usadasLower = new Set(
        [...this.refs.values()]
          .filter((r) => r.id !== id)
          .map((r) => String(r.citekey || '').toLowerCase())
          .filter(Boolean)
      );
      ref.citekey = garantirCitekeyUnica(
        gerarCitekeyBase(ref.csl, this.padraoCitekey),
        usadasLower
      );
    }
    if (patch.status === 'consultada' && atual.status !== 'consultada' && !atual.lidoEm)
      ref.lidoEm = new Date().toISOString();
    // Se acabou de receber textoExtraido do PDF ou novo abstract/DOI, atualiza PICO e Notas automaticamente
    if (
      (patch.textoExtraido && !atual.textoExtraido) ||
      (patch.csl && (!ref.pico?.p || !ref.notas || !ref.insights))
    ) {
      try {
        const auto = await gerarInsightsCompletos(ref, { consultarOnline: false });
        ref.csl = { ...auto.csl, id };
        ref.nivelEvidencia = ref.nivelEvidencia || auto.nivelEvidencia;
        ref.pico = auto.pico;
        ref.notas = auto.notas;
        ref.insights = auto.insights;
      } catch {
        /* ignora */
      }
    }
    return this.salvar(ref);
  }

  async definirCitekey(id, novaCitekey, { fixa = true } = {}) {
    const atual = this.refs.get(id);
    if (!atual) throw new Error('Referência não encontrada');
    const limpa = sanitizarCitekey(novaCitekey);
    return this.atualizar(id, { citekey: limpa, citekeyFixa: Boolean(fixa) });
  }

  async regenerarCitekeys({ padrao = this.padraoCitekey, apenasNaoFixas = true } = {}) {
    const mapa = atribuirCitekeysBiblioteca([...this.refs.values()], {
      padrao,
      preservarExistentes: false,
    });
    let atualizadas = 0;
    for (const [refId, ck] of mapa.entries()) {
      const atual = this.refs.get(refId);
      if (!atual) continue;
      if (apenasNaoFixas && atual.citekeyFixa) continue;
      if (atual.citekey !== ck) {
        await this.atualizar(refId, { citekey: ck });
        atualizadas++;
      }
    }
    return { atualizadas, total: this.refs.size };
  }

  async enriquecerInsights(id, { consultarOnline = true, forcarReescrita = false } = {}) {
    const atual = this.refs.get(id);
    if (!atual) throw new Error('Referência não encontrada');
    const baseRef = forcarReescrita ? { ...atual, pico: {}, notas: '' } : atual;
    const auto = await gerarInsightsCompletos(baseRef, { consultarOnline });
    return this.atualizar(id, {
      csl: { ...auto.csl, id },
      nivelEvidencia: auto.nivelEvidencia,
      pico: auto.pico,
      notas: auto.notas,
      insights: auto.insights,
      retratado: auto.retratado,
    });
  }

  async mover(origem, destinoDir) {
    let destino = path.join(destinoDir, path.basename(origem));
    if (fs.existsSync(destino)) {
      const ext = path.extname(destino);
      destino = destino.slice(0, -ext.length) + `-${Date.now()}${ext}`;
    }
    await fsp.rename(origem, destino);
  }

  /** Exclui movendo para a pasta "lixeira" (recuperável). */
  async excluir(id) {
    const ref = this.refs.get(id);
    if (!ref) return;
    const lixeira = this.p('lixeira');
    const json = this.p('referencias', `${id}.json`);
    if (fs.existsSync(json)) await this.mover(json, lixeira);
    if (ref.pdf && fs.existsSync(this.p('pdfs', ref.pdf)))
      await this.mover(this.p('pdfs', ref.pdf), lixeira);
    const grifos = this.p('grifos', `${id}.json`);
    if (fs.existsSync(grifos)) await this.mover(grifos, lixeira);
    this.refs.delete(id);
  }

  /** Copia um PDF para a pasta "pdfs" com o mesmo nome da referência. */
  async anexarPdf(id, origem) {
    const ref = this.refs.get(id);
    if (!ref) throw new Error('Referência não encontrada');
    let nome = `${id}.pdf`;
    for (let n = 2; fs.existsSync(this.p('pdfs', nome)) && nome !== ref.pdf; n++)
      nome = `${id}-${n}.pdf`;
    const destino = this.p('pdfs', nome);
    if (path.resolve(origem).toLowerCase() !== path.resolve(destino).toLowerCase()) {
      await copiarArquivoAtomico(origem, destino);
    }
    if (ref.pdf && ref.pdf !== nome && fs.existsSync(this.p('pdfs', ref.pdf))) {
      await this.mover(this.p('pdfs', ref.pdf), this.p('lixeira'));
    }
    return this.atualizar(id, { pdf: nome });
  }

  caminhoPdf(id) {
    const ref = this.refs.get(id);
    return ref?.pdf ? this.p('pdfs', ref.pdf) : null;
  }

  async lerColecoes() {
    try {
      return JSON.parse(await fsp.readFile(this.p('colecoes.json'), 'utf8')).colecoes || [];
    } catch {
      return [];
    }
  }

  async salvarColecoes(colecoes) {
    await escreverJson(this.p('colecoes.json'), { colecoes });
    return colecoes;
  }

  // ---------- Grifos e anotações dos PDFs (Fase 2) ----------
  async lerGrifos(id) {
    if (!nomeSimples(id)) return [];
    try {
      const dados = JSON.parse(await fsp.readFile(this.p('grifos', `${id}.json`), 'utf8'));
      return dados.grifos || [];
    } catch {
      return [];
    }
  }

  async salvarGrifos(id, grifos) {
    if (!nomeSimples(id)) throw new Error('Identificador de referência inválido.');
    await escreverJson(this.p('grifos', `${id}.json`), {
      id,
      atualizadoEm: new Date().toISOString(),
      grifos: grifos || [],
    });
    return grifos;
  }

  // ---------- Sincronização com Documentos do Word (Fase 3) ----------
  async listarDocumentos() {
    const dir = this.p('documentos');
    await fsp.mkdir(dir, { recursive: true });
    const arqs = (await fsp.readdir(dir)).filter((f) => f.endsWith('.json'));
    const lista = [];
    for (const f of arqs) {
      try {
        lista.push(JSON.parse(await fsp.readFile(path.join(dir, f), 'utf8')));
      } catch {
        /* ignora */
      }
    }
    return lista.sort((a, b) =>
      String(b.sincronizadoEm || '').localeCompare(String(a.sincronizadoEm || ''))
    );
  }

  /**
   * Registra quais referências estão citadas em um documento do Word e atualiza
   * automaticamente o status "citada" vs "consultada" na biblioteca inteira.
   */
  async sincronizarDocumentoWord({ docId, id, titulo, nome, estilo, citadasIds, idsCitados }) {
    const idLimpo = slug(docId || id || titulo || nome || 'documento-word', 50) || 'documento-word';
    const listaEntrada = citadasIds || idsCitados || [];
    const idsValidos = [...new Set(listaEntrada.filter((x) => this.refs.has(x)))];
    const doc = {
      id: idLimpo,
      titulo: titulo || nome || idLimpo,
      estilo: estilo || 'associacao-brasileira-de-normas-tecnicas',
      citadasIds: idsValidos,
      idsCitados: idsValidos,
      sincronizadoEm: new Date().toISOString(),
    };
    await escreverJson(this.p('documentos', `${idLimpo}.json`), doc);

    // Calcula o conjunto de todas as referências citadas em qualquer documento sincronizado
    const todosDocs = await this.listarDocumentos();
    const todasCitadas = new Set(todosDocs.flatMap((d) => d.citadasIds || []));

    for (const r of this.refs.values()) {
      if (todasCitadas.has(r.id) && r.status !== 'citada') {
        await this.atualizar(r.id, { status: 'citada' });
      }
    }
    return doc;
  }

  // ---------- Mesclar duplicatas (Fase 2/4) ----------
  async mesclar(idPrincipal, idsDuplicados) {
    const principal = this.refs.get(idPrincipal);
    if (!principal) throw new Error('Referência principal não encontrada.');
    const tags = new Set(principal.tags || []);
    const colecoes = new Set(principal.colecoes || []);
    let notas = principal.notas || '';
    let pdf = principal.pdf;
    let csl = { ...principal.csl };
    const prioridadeStatus = { citada: 4, consultada: 3, a_ler: 2, descartada: 1 };
    let melhorStatus = principal.status;
    // PRISMA 2020: registros removidos antes da triagem precisam ser contados.
    let duplicatasMescladas = Number(principal.duplicatasMescladas) || 0;
    // Decisões "não são duplicatas" das cópias passam para o registro mantido
    const naoDuplicatas = new Set(principal.naoDuplicatas || []);

    for (const dupId of idsDuplicados) {
      if (dupId === idPrincipal) continue;
      const dup = this.refs.get(dupId);
      if (!dup) continue;
      for (const t of dup.tags || []) tags.add(t);
      for (const c of dup.colecoes || []) colecoes.add(c);
      if (dup.notas && !notas.includes(dup.notas)) {
        notas = [notas, dup.notas].filter(Boolean).join('\n\n---\n\n');
      }
      if ((prioridadeStatus[dup.status] || 0) > (prioridadeStatus[melhorStatus] || 0)) {
        melhorStatus = dup.status;
      }
      for (const [k, v] of Object.entries(dup.csl || {})) {
        if (k !== 'id' && (csl[k] == null || csl[k] === '')) csl[k] = v;
      }
      if (!pdf && dup.pdf && fs.existsSync(this.p('pdfs', dup.pdf))) {
        await this.anexarPdf(idPrincipal, this.p('pdfs', dup.pdf));
        pdf = this.refs.get(idPrincipal).pdf;
      }
      duplicatasMescladas += 1 + (Number(dup.duplicatasMescladas) || 0);
      for (const nd of dup.naoDuplicatas || []) naoDuplicatas.add(nd);
      await this.excluir(dupId);
    }

    return this.atualizar(idPrincipal, {
      csl,
      tags: [...tags],
      colecoes: [...colecoes],
      notas,
      status: melhorStatus,
      duplicatasMescladas,
      naoDuplicatas: [...naoDuplicatas]
        .filter((x) => x !== idPrincipal && !idsDuplicados.includes(x))
        .sort(),
    });
  }

  /**
   * JabRef Feature: Padroniza o nome de todos os arquivos PDF no disco no padrão acadêmico:
   * [Sobrenome]_[Ano]_[TituloLimpo].pdf
   */
  async padronizarNomesPdfs() {
    let renomeados = 0;
    const erros = [];

    for (const [id, ref] of this.refs.entries()) {
      if (!ref.pdf) continue;
      const caminhoAtual = this.p('pdfs', ref.pdf);
      if (!fs.existsSync(caminhoAtual)) continue;

      const autor = ref.csl?.author?.[0]?.family || ref.csl?.author?.[0]?.literal || 'Artigo';
      const ano = ref.csl?.issued?.['date-parts']?.[0]?.[0] || 'ND';
      const titulo = String(ref.csl?.title || 'Documento')
        .replace(/[^a-zA-Z0-9\s]/g, '')
        .trim()
        .split(/\s+/)
        .slice(0, 5)
        .join('_');

      const autorLimpo = autor.replace(/[^a-zA-Z0-9]/g, '');
      let baseNome = `${autorLimpo}_${ano}_${titulo}`;
      if (baseNome.length < 8) baseNome = `${autorLimpo}_${ano}_${id}`;
      let novoNome = `${baseNome}.pdf`;

      if (ref.pdf === novoNome) continue;

      let destino = this.p('pdfs', novoNome);
      let contador = 2;
      while (fs.existsSync(destino) && novoNome !== ref.pdf) {
        novoNome = `${baseNome}_${contador}.pdf`;
        destino = this.p('pdfs', novoNome);
        contador++;
      }

      try {
        await fsp.rename(caminhoAtual, destino);
        await this.atualizar(id, { pdf: novoNome });
        renomeados++;
      } catch (err) {
        erros.push({ id, pdf: ref.pdf, erro: err.message });
      }
    }

    return { total: this.refs.size, renomeados, erros };
  }

  /**
   * JabRef Feature: Verificador de Integridade Bibliográfica do Catálogo.
   * Audita se as referências possuem dados essenciais para ABNT / Vancouver:
   * Autor, Ano, Título, Periódico, DOI e integridade do arquivo PDF no disco.
   */
  verificarIntegridade() {
    const problemas = [];
    let conformes = 0;

    for (const [id, ref] of this.refs.entries()) {
      const csl = ref.csl || {};
      const pendencias = [];

      const temAutor =
        Array.isArray(csl.author) &&
        csl.author.length > 0 &&
        (csl.author[0].family || csl.author[0].literal);
      if (!temAutor) pendencias.push('Falta Autor (elemento essencial ABNT)');

      const ano = csl.issued?.['date-parts']?.[0]?.[0];
      if (!ano) pendencias.push('Falta Ano de publicação');

      const tit = String(csl.title || '').trim();
      if (!tit || tit.length < 4) pendencias.push('Título incompleto ou ausente');

      const temFonte = csl['container-title'] || csl.publisher;
      if (!temFonte && csl.type === 'article-journal') pendencias.push('Falta Periódico (Revista)');

      if (csl.DOI && !/^10\.\d{4,9}\//.test(csl.DOI)) pendencias.push('DOI com formato irregular');

      if (ref.pdf && !fs.existsSync(this.p('pdfs', ref.pdf))) {
        pendencias.push(`Arquivo PDF não localizado no disco (${ref.pdf})`);
      }

      if (pendencias.length > 0) {
        problemas.push({
          id,
          titulo: csl.title || 'Sem título',
          autor: csl.author?.[0]?.family || csl.author?.[0]?.literal || 'Sem autor',
          ano: ano || 'S/D',
          pdf: ref.pdf,
          pendencias,
        });
      } else {
        conformes++;
      }
    }

    return {
      total: this.refs.size,
      conformes,
      inconformidades: problemas.length,
      problemas,
    };
  }
}

/**
 * Inicia um watcher na pasta 'referencias' para detectar mudanças em arquivos .json.
 * Usa fs.watch nativo com debounce para lidar com OneDrive (arquivos travados temporariamente).
 * Retorna uma função de limpeza para parar o watcher.
 */
function iniciarWatcher(biblioteca, onMudanca) {
  const path = require('path');
  const fs = require('fs');
  const pastaReferencias = biblioteca.p('referencias');

  // Debounce para evitar recargas excessivas durante sync do OneDrive
  let timerDebounce = null;
  const DEBOUNCE_MS = 500;

  // Função para tentar ler arquivo com retry/backoff (OneDrive pode travar)
  async function lerComRetry(caminho, tentativas = 3, atrasoInicial = 100) {
    for (let i = 0; i < tentativas; i++) {
      try {
        return await fs.promises.readFile(caminho, 'utf8');
      } catch (e) {
        if (i === tentativas - 1) throw e;
        // Backoff exponencial: 100ms, 200ms, 400ms...
        await new Promise((r) => setTimeout(r, atrasoInicial * Math.pow(2, i)));
      }
    }
  }

  // Verifica se é arquivo .json válido (ignora arquivos temporários, conflitos do OneDrive)
  function ehArquivoJsonValido(nome) {
    return (
      nome.toLowerCase().endsWith('.json') &&
      !nome.includes('~') &&
      !nome.endsWith('.tmp') &&
      !nome.match(/^\..*\.json$/) // ignora .arquivo.json (hidden)
    );
  }

  let watcher = null;
  let jaIniciado = false;

  function processarMudanca(tipo, nomeArquivo) {
    if (!ehArquivoJsonValido(nomeArquivo)) return;

    // Debounce: agrupa múltiplos eventos rápidos
    if (timerDebounce) clearTimeout(timerDebounce);
    timerDebounce = setTimeout(async () => {
      try {
        // Tenta ler o arquivo para confirmar que está acessível
        const caminho = path.join(pastaReferencias, nomeArquivo);
        if (fs.existsSync(caminho)) {
          await lerComRetry(caminho);
        }
        // Notifica a mudança
        if (onMudanca) onMudanca({ tipo, arquivo: nomeArquivo });
      } catch (e) {
        // Arquivo ainda travado ou ilegível - ignora silenciosamente
        // O próximo evento de change tentará novamente
      }
    }, DEBOUNCE_MS);
  }

  function iniciar() {
    if (jaIniciado) return () => {};
    jaIniciado = true;

    // Garante que a pasta existe
    if (!fs.existsSync(pastaReferencias)) {
      fs.mkdirSync(pastaReferencias, { recursive: true });
    }

    watcher = fs.watch(pastaReferencias, { recursive: false }, (tipo, nomeArquivo) => {
      // tipo pode ser 'rename' (criado/removido/renomeado) ou 'change' (modificado)
      if (nomeArquivo) {
        processarMudanca(tipo, nomeArquivo);
      }
    });

    watcher.on('error', (err) => {
      console.error('[Biblioteca Watcher] Erro no watcher:', err.message);
    });

    console.log('[Biblioteca Watcher] Iniciado em:', pastaReferencias);

    // Retorna função de cleanup
    return () => {
      if (watcher) {
        watcher.close();
        watcher = null;
      }
      if (timerDebounce) {
        clearTimeout(timerDebounce);
        timerDebounce = null;
      }
      jaIniciado = false;
      console.log('[Biblioteca Watcher] Parado');
    };
  }

  // Expõe método na instância da biblioteca
  biblioteca.iniciarWatcher = iniciar;
  biblioteca.pararWatcher = () => {
    if (watcher) {
      watcher.close();
      watcher = null;
    }
    if (timerDebounce) {
      clearTimeout(timerDebounce);
      timerDebounce = null;
    }
    jaIniciado = false;
  };

  return iniciar;
}

module.exports = { Biblioteca, iniciarWatcher };
