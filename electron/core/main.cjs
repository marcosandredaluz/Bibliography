// Processo principal do Electron: janela, protocolo app:// e IPC.
const fsBoot = require('fs');
const pathBoot = require('path');
function logBoot(msg) {
  try {
    fsBoot.appendFileSync(
      pathBoot.join(__dirname, '..', 'boot.log'),
      `[${new Date().toISOString()}] ${msg}\n`
    );
  } catch {
    /* ignora falha de gravação do boot.log */
  }
}
logBoot('Iniciando main.cjs | argv=' + JSON.stringify(process.argv));
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  clipboard,
  protocol,
  net,
  Menu,
  screen,
  globalShortcut,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const config = require('./config.cjs');
const { Biblioteca, iniciarWatcher } = require('./library.cjs');
const metadados = require('./metadata.cjs');
const citacoes = require('../analysis/citations/citations.cjs');
const buscadores = require('../search/searchers.cjs');
const zotero = require('../importers/zotero_translation_connector.cjs');
const cofre = require('./vault.cjs');
const importadores = require('../importers/importers.cjs');
const oaBiblioteca = require('../search/oa_library_update.cjs');
const auditor = require('../audit/auditores/auditor.cjs');
const semanticOnnx = require('../search/semantic_onnx.cjs');
const pythonBridge = require('./pythonBridge.cjs');
const { lerManuscritoPdf, VERSAO_LEITOR_PDF } = require('./texto_pdf.cjs');
const { injetarComentariosNoDocx } = require('../word/docx_comentarios_injector.cjs');
const { gerarHtmlLaudoPericial } = require('../utils/laudo_pericial_generator.cjs');
const {
  executarCirurgiaDocx,
  injetarComentariosCirurgicosDocx,
} = require('../word/docx_surgical_editor.cjs');
const robAssessor = require('../audit/auditores/rob_assessor.cjs');
const {
  carregarDecisoesEditoriais,
  salvarDecisaoEditorial,
  removerDecisaoEditorial,
} = require('../audit/engines/decision_memory.cjs');
const {
  PERFIS_EDITORIAIS,
  executarPreflightEditorial,
} = require('../analysis/document/editorial_preflight.cjs');
const { gerarPacoteSubmissaoZip } = require('./submission_packager.cjs');
const { escreverArquivoAtomico, escreverJsonAtomico } = require('./atomicWrite.cjs');
const updater = require('./updater.cjs');
const { recurso } = require('./caminhos.cjs');
const { SUBPASTAS, exigirPdf, urlWeb } = require('./acesso_arquivos.cjs');
const {
  cadastrarPdfsSoltos,
  moverCopiasParaLixeira,
  copiarSemDuplicar,
} = require('./pdfs_soltos.cjs');
const { localizarOriginal } = require('../search/localizar_original.cjs');
const { salvarPaginaEmPdf } = require('./pagina_pdf.cjs');
const { extrairTextoPdfNoNode } = require('../audit/engines/pdf_snapshot.cjs');
const { gerarDocxBibliografia } = require('../word/docx_bibliografia.cjs');
const {
  iniciarServidorWord,
  encerrarServidorWord,
  PORTA,
  telemetriaWord,
  resolverSeletorPendente,
  gerarCodigoCampoBibliografia,
  parsearCodigoCampoBibliografia,
} = require('../word/wordServer.cjs');
const wordCom = require('../word/word_com.cjs');
const {
  extrairReferenciasDeDocx,
  importarReferenciasExtraidas,
} = require('../word/word_ref_extractor.cjs');
const {
  diagnosticarExtensaoWord,
  instalarDotmEmStartup,
  removerDotmDoStartup,
  compilarDotmViaWordCom,
} = require('../word/word_dotm_builder.cjs');
const os = require('os');

const DEV = process.argv.includes('--dev');
const DIST = path.join(__dirname, '..', '..', 'dist');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let janela = null;
let watcherCleanup = null;
let fechamentoAutorizadoComAuditoria = false;
let auditoriaAtivaAbortController = null;
let cfg = config.carregar();
let biblioteca = null;

async function abrirBiblioteca(caminho, nomeCustomizado) {
  const b = new Biblioteca(caminho);
  await b.iniciar();
  watcherCleanup?.();
  biblioteca = b;

  // Inicia o watcher automaticamente ao abrir a biblioteca
  watcherCleanup = iniciarWatcher(b, (info) => {
    if (janela && !janela.isDestroyed()) janela.webContents.send('biblioteca:atualizada', info);
  });

  cfg = config.carregar();
  cfg.libraryPath = caminho;
  const lista = config.registrarProjetoRecente(caminho, nomeCustomizado);
  cfg.projetosRecentes = lista;
  config.salvar(cfg);
  if (janela && !janela.isDestroyed()) {
    const nome = nomeCustomizado || path.basename(caminho) || 'Biblioteca';
    janela.setTitle(`Bibliografia — 📁 [${nome}] — ${caminho}`);
  }
  return b.estado();
}

function exigirBiblioteca() {
  if (!biblioteca) throw new Error('Nenhuma pasta de biblioteca configurada.');
  return biblioteca;
}

/** Procura o original de uma referência da biblioteca e baixa para um arquivo temporário. */
async function baixarOriginalDaRef(ref, extra = {}) {
  const csl = ref?.csl || {};
  const destino = path.join(
    os.tmpdir(),
    `bib-oa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`
  );
  return localizarOriginal(
    {
      doi: csl.DOI,
      pmcid: csl.PMCID,
      titulo: csl.title,
      autor: csl.author?.[0]?.family || csl.author?.[0]?.literal || '',
      ano: csl.issued?.['date-parts']?.[0]?.[0],
      url: csl.URL,
      textoOriginal: csl.note,
      ...extra,
    },
    {
      destino,
      salvarPagina: salvarPaginaEmPdf,
      extrairTexto: (caminho) =>
        extrairTextoPdfNoNode(caminho, { maxChars: 20000, modoRapido: true }),
    }
  );
}

function criarJanela() {
  const tituloInicial = cfg?.libraryPath
    ? `Bibliografia — 📁 [${path.basename(cfg.libraryPath)}] — ${cfg.libraryPath}`
    : 'Bibliografia';

  // Configuração e restauração de geometria da janela (suporte multi-monitores e auto-maximização)
  const estadoJanela = cfg?.janela || { maximizada: true, width: 1400, height: 860 };

  let x = estadoJanela.x;
  let y = estadoJanela.y;
  if (x !== undefined && y !== undefined) {
    try {
      const displays = screen.getAllDisplays();
      const visivel = displays.some((d) => {
        const b = d.bounds;
        return x >= b.x - 40 && x < b.x + b.width && y >= b.y - 40 && y < b.y + b.height;
      });
      if (!visivel) {
        x = undefined;
        y = undefined;
      }
    } catch {
      /* ignora falha ao calcular posição */
    }
  }

  janela = new BrowserWindow({
    width: estadoJanela.width || 1400,
    height: estadoJanela.height || 860,
    x,
    y,
    minWidth: 1000,
    minHeight: 600,
    title: tituloInicial,
    backgroundColor: '#f6f7f9',
    autoHideMenuBar: true,
    show: false, // Inicia invisível para aplicar maximize antes de exibir na tela (evita flash de redimensionamento)
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Garante que o aplicativo nasça ocupando toda a tela no monitor onde foi aberto
  if (estadoJanela.maximizada !== false) {
    janela.maximize();
  }

  const salvarEstadoJanela = () => {
    try {
      if (!janela || janela.isDestroyed()) return;
      const maximizada = janela.isMaximized();
      const bounds = maximizada ? estadoJanela.bounds || {} : janela.getBounds();
      cfg.janela = {
        maximizada,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        bounds,
      };
      config.salvar(cfg);
    } catch {
      /* ignora falha ao salvar configuração */
    }
  };

  janela.on('resize', () => {
    if (!janela.isMaximized()) {
      estadoJanela.bounds = janela.getBounds();
    }
  });
  janela.on('move', () => {
    if (!janela.isMaximized()) {
      estadoJanela.bounds = janela.getBounds();
    }
  });
  janela.on('close', (e) => {
    if (auditoriaAtivaAbortController && !fechamentoAutorizadoComAuditoria) {
      const escolha = dialog.showMessageBoxSync(janela, {
        type: 'warning',
        buttons: ['Continuar auditoria', 'Encerrar e fechar'],
        defaultId: 0,
        cancelId: 0,
        title: 'Auditoria em andamento',
        message: '⚠️ ATENÇÃO: Auditoria em andamento!',
        detail:
          'Uma verificação de manuscrito está em execução neste projeto.\n' +
          'Se você fechar o aplicativo agora, a auditoria atual será interrompida.\n\n' +
          'Deseja realmente fechar?',
      });
      if (escolha === 0) {
        e.preventDefault();
        return;
      }
      fechamentoAutorizadoComAuditoria = true;
      try {
        auditoriaAtivaAbortController.abort();
      } catch {
        /* ignora falha ao abortar auditoria */
      }
      auditoriaAtivaAbortController = null;
    }
    salvarEstadoJanela();
  });

  // Nunca navegar para um PDF solto na janela; links externos abrem no navegador.
  janela.webContents.on('will-navigate', (e, url) => {
    const interna =
      url.startsWith('app://bibliografia/') || (DEV && url.startsWith('http://localhost:5173/'));
    if (!interna) {
      e.preventDefault();
      if (/^https?:/.test(url)) shell.openExternal(url);
    }
  });
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  janela.webContents.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') janela.webContents.toggleDevTools();
  });

  janela.webContents.on('console-message', (_e, level, message, line, sourceId) => {
    if (level >= 2) logBoot(`CONSOLE [${level}] ${message} (${sourceId}:${line})`);
  });
  janela.webContents.on('did-fail-load', (_e, code, desc, url) => {
    logBoot(`DID-FAIL-LOAD: ${code} ${desc} (${url})`);
  });
  janela.webContents.on('did-finish-load', () => {
    logBoot('DID-FINISH-LOAD concluído');
  });

  janela.once('ready-to-show', () => {
    logBoot('READY-TO-SHOW disparado');
    if (estadoJanela.maximizada !== false) {
      janela.maximize();
    }
    janela.show();
    janela.focus();
  });

  if (DEV) janela.loadURL('http://localhost:5173');
  else janela.loadURL('app://bibliografia/index.html');
}

// ---------- IPC ----------
const h = (canal, fn) =>
  ipcMain.handle(canal, async (_e, ...args) => {
    try {
      return { ok: true, dados: await fn(...args) };
    } catch (e) {
      console.error(`[${canal}]`, e);
      return { ok: false, erro: e.message || String(e) };
    }
  });

function registrarIpc() {
  h('config:obter', async () => ({
    libraryPath: cfg.libraryPath,
    estilo: cfg.estilo,
    idioma: cfg.idioma,
    tema: cfg.tema || 'claro',
    proxy: cfg.proxy || '',
    sugestoes: config.sugestoesDePasta(),
    versao: app.getVersion(),
  }));
  h('config:definir', async (patch) => {
    if (patch?.proxy && !urlWeb(patch.proxy)) {
      throw new Error('O proxy deve ser um endereço http(s).');
    }
    cfg = {
      ...cfg,
      ...patch,
      libraryPath: cfg.libraryPath,
      localApiToken: cfg.localApiToken,
    };
    config.salvar(cfg);
    return cfg;
  });
  h('config:definirBiblioteca', async (caminho) => abrirBiblioteca(caminho));
  h('config:projetosRecentes', async () => config.obterProjetosRecentes());
  h('config:alternarProjeto', async (caminho, nome) => abrirBiblioteca(caminho, nome));
  h('config:criarNovoProjeto', async (nomeProjeto, pastaBase) => {
    if (!nomeProjeto) throw new Error('Nome do projeto é obrigatório.');
    // Nunca usar process.cwd() (pode ser a Área de Trabalho no Electron).
    // Ordem de preferência: pastaBase informada pelo usuário > cfg.libraryPath > pasta home do usuário.
    const home = os.homedir();
    const raiz = pastaBase || (cfg.libraryPath ? path.dirname(cfg.libraryPath) : home);
    const destino = path.join(raiz, nomeProjeto.replace(/[\\/:*?"<>|]/g, '-').trim());
    await fs.promises.mkdir(destino, { recursive: true });
    return abrirBiblioteca(destino, nomeProjeto);
  });
  h('config:removerProjetoRecente', async (caminho) => config.removerProjetoRecente(caminho));
  h('config:tokenLocal', async () => {
    const tok = config.obterTokenApiLocal();
    cfg.localApiToken = tok;
    const candidatosClipper = [
      path.join(process.resourcesPath || '', 'web-clipper'),
      recurso('web-clipper'),
    ];
    const caminhoWebClipper =
      candidatosClipper.find((p) => p && fs.existsSync(p)) || recurso('web-clipper');
    return {
      token: tok,
      endpointClip: `http://127.0.0.1:${PORTA}/api/v1/clip`,
      caminhoWebClipper,
    };
  });

  h('bib:robSugerir', async ({ refId, tool = 'ROB2' }) => {
    const b = exigirBiblioteca();
    const ref = b.refs.get(refId);
    if (!ref) throw new Error('Referência não encontrada.');
    const sug = robAssessor.criarSugestaoAvaliacaoRob(ref, tool);
    await robAssessor.registrarAuditTrailRob(b.raiz, {
      ref_id: refId,
      reviewer_id: 'system_suggestion',
      action: 'create_suggestion',
      previous_value: null,
      new_value: JSON.stringify({
        tool: sug.tool,
        suggested_overall: sug.suggested_overall,
        status: sug.status,
      }),
      evidence_sha256_refs: sug.domains.flatMap((d) =>
        (d.evidence_anchors || []).map((a) => a.excerpt_sha256)
      ),
    });
    await b.atualizar(refId, { robAssessment: sug });
    return sug;
  });

  h('bib:robConfirmar', async ({ refId, reviewerId, domainJudgments, overallJudgment = null }) =>
    robAssessor.confirmarAvaliacaoRobHumana({
      bib: exigirBiblioteca(),
      refId,
      reviewerId,
      domainJudgments,
      overallJudgment,
    })
  );

  h('bib:robHistorico', async () => robAssessor.lerAuditTrailRob(exigirBiblioteca().raiz));

  h('dialogo:escolherPasta', async () => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Escolha a pasta da biblioteca (de preferência dentro do OneDrive)',
      properties: ['openDirectory', 'createDirectory'],
    });
    return r.canceled ? null : r.filePaths[0];
  });
  h('dialogo:escolherPdfs', async () => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Escolha os PDFs',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    return r.canceled ? [] : r.filePaths;
  });
  h('dialogo:escolherPastaComPdfs', async () => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Escolha uma pasta que já tenha seus arquivos PDF para importar tudo',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return [];
    const dirRaiz = r.filePaths[0];
    const encontrados = [];
    async function varrer(dir) {
      let itens = [];
      try {
        itens = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const it of itens) {
        const completo = path.join(dir, it.name);
        // Evita reimportar a própria pasta da biblioteca
        if (
          biblioteca &&
          path
            .resolve(completo)
            .toLowerCase()
            .startsWith(path.resolve(biblioteca.raiz).toLowerCase())
        ) {
          continue;
        }
        if (it.isDirectory()) await varrer(completo);
        else if (it.isFile() && it.name.toLowerCase().endsWith('.pdf')) encontrados.push(completo);
      }
    }
    await varrer(dirRaiz);
    return encontrados;
  });

  // A memória já está em dia; só relê o disco quando algo mudou por fora (OneDrive)
  h('bib:estado', async () => (biblioteca ? biblioteca.estadoAtual() : null));
  h('bib:criar', async (dados) => exigirBiblioteca().criar(dados));
  h('bib:atualizar', async (id, patch) => exigirBiblioteca().atualizar(id, patch));
  h('bib:excluir', async (ids) => {
    for (const id of ids) await exigirBiblioteca().excluir(id);
    return true;
  });
  h('bib:porDoi', async (doi) => exigirBiblioteca().porDoi(doi));

  // Situação dos artigos na pasta (somente disco, sem rede)
  // Versão lida do package.json (fonte única)
  ipcMain.on('versao:app', (e) => {
    e.returnValue = app.getVersion();
  });

  h('artigos:status', async () => oaBiblioteca.inventariar(exigirBiblioteca()));
  h('artigos:atualizarTodos', async () => {
    const b = exigirBiblioteca();
    if (auditoriaAtivaAbortController) {
      return { bloqueado: true, motivo: 'Há uma auditoria em andamento.' };
    }
    const resumo = await oaBiblioteca.atualizarArtigos(b, {
      email: process.env.OPENALEX_MAILTO || process.env.NCBI_EMAIL || '',
      localizar: baixarOriginalDaRef,
    });
    if (janela && !janela.isDestroyed()) janela.webContents.send('bib:atualizado');
    return resumo;
  });
  h('bib:anexarPdf', async (id, origem) =>
    exigirBiblioteca().anexarPdf(id, await exigirPdf(origem))
  );
  h('bib:lerArquivo', async (caminho) => fs.promises.readFile(await exigirPdf(caminho)));
  h('bib:abrirPdf', async (id) => {
    const p = exigirBiblioteca().caminhoPdf(id);
    if (!p) throw new Error('Esta referência não tem PDF.');
    const erro = await shell.openPath(p);
    if (erro) throw new Error(erro);
    return true;
  });
  h('bib:mostrarPdf', async (id) => {
    const p = exigirBiblioteca().caminhoPdf(id);
    if (p) shell.showItemInFolder(p);
    return true;
  });
  h('bib:abrirPasta', async (sub) => {
    const b = exigirBiblioteca();
    if (sub && !SUBPASTAS.has(sub)) throw new Error('Pasta não permitida.');
    const erro = await shell.openPath(sub ? b.p(sub) : b.raiz);
    if (erro) throw new Error(erro);
    return true;
  });
  h('bib:salvarColecoes', async (colecoes) => exigirBiblioteca().salvarColecoes(colecoes));
  h('bib:lerPdfBytes', async (id) => {
    const p = exigirBiblioteca().caminhoPdf(id);
    if (!p || !fs.existsSync(p)) throw new Error('PDF não encontrado para esta referência.');
    return fs.promises.readFile(p);
  });
  h('bib:lerGrifos', async (id) => exigirBiblioteca().lerGrifos(id));
  h('bib:salvarGrifos', async (id, grifos) => exigirBiblioteca().salvarGrifos(id, grifos));
  h('bib:mesclar', async (idPrincipal, idsDuplicados) =>
    exigirBiblioteca().mesclar(idPrincipal, idsDuplicados)
  );
  h('bib:sincronizarWord', async (dados) => exigirBiblioteca().sincronizarDocumentoWord(dados));
  h('bib:padronizarNomesPdfs', async () => exigirBiblioteca().padronizarNomesPdfs());
  h('bib:verificarIntegridade', async () => exigirBiblioteca().verificarIntegridade());
  h('bib:definirCitekey', async ({ id, citekey, fixa = true }) =>
    exigirBiblioteca().definirCitekey(id, citekey, { fixa })
  );
  h('bib:regenerarCitekeys', async (opts) => exigirBiblioteca().regenerarCitekeys(opts || {}));

  // Cadastra PDFs soltos na pasta pdfs/ que ainda não pertencem a nenhuma referência
  h('bib:detectarNovosPDFs', async () => {
    const b = exigirBiblioteca();
    return cadastrarPdfsSoltos(b, () => biblioteca === b);
  });
  h('bib:moverCopiasParaLixeira', async (nomes) =>
    moverCopiasParaLixeira(exigirBiblioteca(), nomes)
  );

  // Fase 2 & 4: RIS/BibTeX, Unpaywall PDF aberto, Retratação e Rede de Citações
  h('imp:escolherEImportar', async (statusInicial = 'a_ler') => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Importar arquivo RIS (.ris / .nbib) ou BibTeX (.bib)',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Bibliografia (RIS, NBIB, BibTeX)', extensions: ['ris', 'nbib', 'bib', 'txt'] },
      ],
    });
    if (r.canceled || !r.filePaths.length) return { importadas: 0, repetidas: 0, cancelado: true };
    const b = exigirBiblioteca();
    let importadas = 0;
    let repetidas = 0;
    for (const arq of r.filePaths) {
      const texto = await fs.promises.readFile(arq, 'utf8');
      const itens = importadores.importarTextoBibliografia(texto, arq);
      for (const it of itens) {
        if (it.csl?.DOI && b.porDoi(it.csl.DOI)) {
          repetidas++;
          continue;
        }
        await b.criar({ csl: it.csl, tags: it.tags || [], status: statusInicial });
        importadas++;
      }
    }
    return { importadas, repetidas };
  });

  h('imp:exportarArquivo', async ({ ids, formato, estilo, idioma }) => {
    const b = exigirBiblioteca();
    const lista = (ids?.length ? ids.map((id) => b.refs.get(id)) : [...b.refs.values()]).filter(
      Boolean
    );
    if (!lista.length) throw new Error('Nenhuma referência para exportar.');
    const nomes = { bib: 'BibTeX', ris: 'RIS', docx: 'Documento Word' };
    if (!nomes[formato]) throw new Error(`Formato não suportado: ${formato}`);
    const ext = formato;
    const r = await dialog.showSaveDialog(janela, {
      title: `Exportar ${lista.length} referências (.${ext})`,
      defaultPath: `bibliografia-exportada.${ext}`,
      filters: [{ name: nomes[formato], extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    if (formato === 'docx') {
      const f = citacoes.formatar({
        itens: lista.map((ref) => ref.csl).filter(Boolean),
        estiloId: estilo || cfg.estilo,
        idioma: idioma || cfg.idioma,
        raizBiblioteca: b.raiz,
      });
      await escreverArquivoAtomico(r.filePath, await gerarDocxBibliografia(f.entradas));
      return r.filePath;
    }
    const conteudo =
      formato === 'bib' ? importadores.exportarBibtex(lista) : importadores.exportarRis(lista);
    await escreverArquivoAtomico(r.filePath, conteudo, 'utf8');
    return r.filePath;
  });

  h('meta:buscarPdfAberto', async (id) => {
    const b = exigirBiblioteca();
    const ref = b.refs.get(id);
    if (!ref) throw new Error('Referência não encontrada.');
    const achado = await baixarOriginalDaRef(ref);
    if (!achado.ok) {
      if (!achado.abrirEm) throw new Error(`${achado.mensagem}.`);
      await shell.openExternal(achado.abrirEm);
      return { baixado: false, ref: b.refs.get(id), url: achado.abrirEm };
    }
    try {
      return { baixado: true, ref: await b.anexarPdf(id, achado.caminho), url: achado.url };
    } finally {
      await fs.promises.rm(achado.caminho, { force: true });
    }
  });

  h('meta:redeCitacoes', async (alvo) => {
    const b = exigirBiblioteca();
    let doi = null;
    let pmid = null;
    let openAlexId = null;
    let refId = null;

    if (typeof alvo === 'string') {
      const ref = b.refs.get(alvo);
      if (ref) {
        refId = ref.id;
        doi = ref.csl?.DOI;
        pmid = ref.csl?.PMID;
      } else if (alvo.startsWith('10.') || alvo.includes('doi.org')) {
        doi = alvo;
      } else if (alvo.startsWith('W') || alvo.includes('openalex.org')) {
        openAlexId = alvo;
      } else {
        pmid = alvo;
      }
    } else if (alvo && typeof alvo === 'object') {
      doi = alvo.doi || alvo.csl?.DOI;
      pmid = alvo.pmid || alvo.csl?.PMID;
      openAlexId = alvo.openAlexId || alvo.idOpenAlex || alvo.id;
      if (alvo.refId) refId = alvo.refId;
    }

    const rede = await importadores.redeDeCitacoes({ doi, pmid, openAlexId });
    if (refId && rede.retratado) {
      const ref = b.refs.get(refId);
      if (ref && !ref.retratado) await b.atualizar(refId, { retratado: true });
    }
    return rede;
  });

  h('meta:gerarInsights', async ({ id, consultarOnline = true, forcarReescrita = true }) => {
    const b = exigirBiblioteca();
    return b.enriquecerInsights(id, { consultarOnline, forcarReescrita });
  });

  h('meta:gerarInsightsLote', async ({ ids, consultarOnline = true } = {}) => {
    const b = exigirBiblioteca();
    const alvos = ids?.length ? ids : [...b.refs.keys()];
    let atualizados = 0;
    for (const id of alvos) {
      try {
        await b.enriquecerInsights(id, { consultarOnline, forcarReescrita: true });
        atualizados++;
      } catch {
        /* continua */
      }
    }
    return { atualizados, total: alvos.length };
  });

  // Fase 3: Integração Nativa com o Microsoft Word (Office.js + VBA .dotm + Ref-Extractor + COM Direto + Atalho Zotero)
  const DIR_RECURSOS_VBA = recurso('word-vba-integration');

  const MARCADOR_LISTA = 'BIBLIOGRAFIA_REFERENCIAS_FINAL';

  const opcoesCitacao = (b, { estilo, idioma } = {}) => ({
    estiloId: estilo || cfg.estilo,
    idioma: idioma || cfg.idioma,
    raizBiblioteca: b.raiz,
  });

  const marcarCitadas = async (b, ids) => {
    for (const id of ids) {
      if (b.refs.get(id) && b.refs.get(id).status !== 'citada') {
        await b.atualizar(id, { status: 'citada' });
      }
    }
  };

  const avisarBibliotecaMudou = () => {
    if (janela && !janela.isDestroyed()) janela.webContents.send('bib:atualizado');
  };

  /** Refaz as citações do documento no mesmo conjunto; devolve só as que mudaram de texto. */
  const refazerCitacoes = (b, campos, opcoes) => {
    const validos = campos
      .map((c) => ({ ...c, ...parsearCodigoCampoBibliografia(c.codigo) }))
      .map((c) => ({ ...c, ids: c.ids.filter((id) => b.refs.has(id)) }))
      .filter((c) => c.ids.length);
    const noTexto = [...new Set(validos.flatMap((c) => c.ids))];
    const outras = [...b.refs.values()]
      .filter((r) => r.status === 'citada' && !noTexto.includes(r.id))
      .map((r) => r.id);
    const f = citacoes.formatar({
      itens: [...noTexto, ...outras].map((id) => b.refs.get(id).csl),
      grupos: validos.map((c) => c.ids),
      ...opcoesCitacao(b, opcoes),
    });
    const atualizacoes = validos
      .map((c, i) => ({
        idx: c.idx,
        codigo: c.codigo,
        antes: c.texto,
        texto: citacoes.comPagina(f.porGrupo[i].citacaoTexto, c.pagina),
      }))
      .filter((a) => a.texto && a.texto !== a.antes);
    return {
      atualizacoes,
      noTexto,
      totalCampos: validos.length,
      totalObras: noTexto.length + outras.length,
      lista: f.bibliografiaTexto,
    };
  };

  /** Formata, copia, marca como citada e escreve no cursor do Word aberto. */
  const citarNoWord = async ({ ids = [], pagina = '', comCampoNativo = true, ...opcoes }) => {
    const b = exigirBiblioteca();
    const validos = ids.filter((id) => b.refs.get(id)?.csl);
    if (!validos.length) return null;
    const f = citacoes.formatar({
      itens: validos.map((id) => b.refs.get(id).csl),
      ...opcoesCitacao(b, opcoes),
    });
    let citacaoTexto = citacoes.comPagina(f.citacaoTexto, pagina);
    const codigo = gerarCodigoCampoBibliografia(validos, pagina.trim().replace(/^p\.?\s*/i, ''));
    await marcarCitadas(b, validos);
    const r = await wordCom.inserirCitacao({
      texto: citacaoTexto,
      codigo,
      comoCampo: comCampoNativo,
    });
    if (!r.erro && comCampoNativo) {
      // A obra nova pode mudar o número ou a letra (2020a) das citações já escritas
      const { atualizacoes } = refazerCitacoes(b, r.campos, opcoes);
      if (atualizacoes.length) await wordCom.atualizar({ caminho: r.caminho, atualizacoes });
      citacaoTexto =
        atualizacoes.find((a) => a.codigo === `ADDIN ${codigo}`)?.texto || citacaoTexto;
    }
    clipboard.writeText(citacaoTexto);
    avisarBibliotecaMudou();
    return {
      ok: true,
      injetadoDireto: !r.erro,
      documentoAtivoNome: r.documento || '',
      citacaoTexto,
      comCampoNativo,
    };
  };

  /** Refaz citações e lista de referências do documento aberto; `criarLista` insere a lista. */
  const atualizarDocumentoWord = async ({ criarLista = false, ...opcoes } = {}) => {
    const b = exigirBiblioteca();
    const lido = await wordCom.lerCampos();
    if (lido.erro) return lido;
    const novo = refazerCitacoes(b, lido.campos, opcoes);
    const feito = await wordCom.atualizar({
      caminho: lido.caminho,
      atualizacoes: novo.atualizacoes,
      marcador: MARCADOR_LISTA,
      titulo: criarLista ? 'REFERÊNCIAS' : '',
      lista: novo.lista,
    });
    if (feito.erro) return feito;
    await marcarCitadas(b, novo.noTexto);
    avisarBibliotecaMudou();
    return { ...novo, documento: feito.documento };
  };

  h('word:info', async () => {
    const extInfo = diagnosticarExtensaoWord(DIR_RECURSOS_VBA);
    return {
      porta: PORTA,
      urlPainel: `http://127.0.0.1:${PORTA}/word-addin/index.html`,
      caminhoManifesto: recurso('word-addin', 'manifest.xml'),
      caminhoPastaVba: DIR_RECURSOS_VBA,
      caminhoModuloBas: extInfo.caminhoBas,
      pastaStartupWord: extInfo.pastaStartup,
      extensaoDotm: extInfo,
      atalhoGlobal: 'Ctrl+Shift+B',
      atalhoAtivo: globalShortcut.isRegistered('CommandOrControl+Shift+B'),
      telemetria: telemetriaWord,
    };
  });
  h('word:statusExtensao', async () => diagnosticarExtensaoWord(DIR_RECURSOS_VBA));
  h('word:compilarEInstalarDotm', async () => {
    const diag = diagnosticarExtensaoWord(DIR_RECURSOS_VBA);
    if (diag.temDotmCompiladoNoApp) {
      const resInst = await instalarDotmEmStartup(diag.caminhoDotmNoApp);
      return {
        ok: true,
        origem: 'precompilado',
        ...resInst,
        diag: diagnosticarExtensaoWord(DIR_RECURSOS_VBA),
      };
    }
    const resComp = await compilarDotmViaWordCom({
      caminhoBas: diag.caminhoBas,
      caminhoCustomUi: diag.caminhoCustomUi,
      caminhoSaidaDotm: diag.caminhoDotmNoApp,
    });
    if (!resComp.ok) {
      return { ...resComp, diag: diagnosticarExtensaoWord(DIR_RECURSOS_VBA) };
    }
    const resInst = await instalarDotmEmStartup(diag.caminhoDotmNoApp);
    return {
      ok: true,
      origem: 'compilado',
      ...resInst,
      diag: diagnosticarExtensaoWord(DIR_RECURSOS_VBA),
    };
  });
  h('word:escolherEInstalarDotm', async () => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Selecionar template compilado (.dotm) para instalar no Microsoft Word',
      defaultPath: DIR_RECURSOS_VBA,
      properties: ['openFile'],
      filters: [{ name: 'Modelo Word com Macro (.dotm)', extensions: ['dotm'] }],
    });
    if (r.canceled || !r.filePaths.length) return null;
    const resInst = await instalarDotmEmStartup(r.filePaths[0]);
    return { ok: true, ...resInst, diag: diagnosticarExtensaoWord(DIR_RECURSOS_VBA) };
  });
  h('word:removerExtensaoWord', async () => {
    const res = await removerDotmDoStartup();
    return { ok: true, ...res, diag: diagnosticarExtensaoWord(DIR_RECURSOS_VBA) };
  });
  h('word:alternarAtalhoGlobal', async (ativo) => {
    const registrado = registrarAtalhoWordGlobal(!!ativo);
    cfg.atalhoWordAtivo = !!ativo;
    config.salvar(cfg);
    return { atalhoAtivo: registrado, atalhoGlobal: 'Ctrl+Shift+B' };
  });
  h('word:abrirSeletorRapido', async () => {
    acionarAtalhoSeletorWord('app');
    return true;
  });
  h('word:mostrarManifesto', async () => {
    const p = recurso('word-addin', 'manifest.xml');
    shell.showItemInFolder(p);
    return p;
  });
  h('word:abrirPastaVba', async () => {
    await shell.openPath(DIR_RECURSOS_VBA);
    return DIR_RECURSOS_VBA;
  });
  h('word:modoTopo', async (ativo) => {
    if (janela) janela.setAlwaysOnTop(!!ativo);
    return !!ativo;
  });

  h('word:extrairReferenciasDocx', async (caminhoFornecido) => {
    let caminho = caminhoFornecido;
    if (!caminho) {
      const r = await dialog.showOpenDialog(janela, {
        title: 'Selecionar arquivo do Microsoft Word (.docx) para extrair citações e campos',
        properties: ['openFile'],
        filters: [{ name: 'Documento Word (.docx)', extensions: ['docx'] }],
      });
      if (r.canceled || !r.filePaths.length) return null;
      caminho = r.filePaths[0];
    }
    const resultado = await extrairReferenciasDeDocx(caminho, biblioteca);
    return { ...resultado, nomeArquivo: path.basename(caminho) };
  });

  h('word:importarExtraidas', async ({ itens = [], marcarComoCitada = true }) => {
    const total = await importarReferenciasExtraidas(exigirBiblioteca(), itens, marcarComoCitada);
    if (janela && !janela.isDestroyed()) {
      janela.webContents.send('bib:atualizado');
    }
    return total;
  });

  h('word:inserirCitacaoWordAtivo', async ({ docId, tituloDoc, ...pedido }) => {
    const r = await citarNoWord(pedido);
    if (!r) throw new Error('Selecione ao menos uma referência válida.');
    if (docId) {
      await exigirBiblioteca().sincronizarDocumentoWord({
        docId,
        titulo: tituloDoc || docId,
        estilo: pedido.estilo || cfg.estilo,
        citadasIds: pedido.ids,
      });
    }
    return r;
  });

  h('word:responderSeletorCitacao', async ({ origem = 'app', cancelado = false, ...pedido }) => {
    const { ids = [], pagina = '', estilo } = pedido;
    if (origem === 'word_ribbon') {
      resolverSeletorPendente(
        cancelado ? { cancelado: true } : { cancelado: false, ids, pagina, estilo }
      );
      return { ok: true, enviadoParaRibbon: true };
    }
    return (!cancelado && (await citarNoWord(pedido))) || { ok: true, cancelado: true };
  });

  h('word:atualizarCamposWordAtivo', async (opcoes = {}) => {
    const r = await atualizarDocumentoWord(opcoes);
    if (r.erro) throw new Error(wordCom.mensagemWord(r.erro));
    return {
      ok: true,
      documentoAtivoNome: r.documento,
      totalCamposAtualizados: r.totalCampos,
      totalReferencias: r.totalObras,
    };
  });

  h('word:inserirBibliografiaWordAtivo', async ({ escopo = 'citadas', estilo, idioma }) => {
    const b = exigirBiblioteca();
    const citadas = escopo === 'citadas';
    const obras = [...b.refs.values()].filter(
      (r) => r.csl && r.status === (citadas ? 'citada' : 'consultada')
    );
    if (!obras.length) {
      throw new Error(
        citadas
          ? 'Nenhuma obra está marcada como Citada ainda.'
          : 'Nenhuma obra está marcada apenas como Consultada.'
      );
    }
    let lista = citacoes.formatar({
      itens: obras.map((r) => r.csl),
      ...opcoesCitacao(b, { estilo, idioma }),
    }).bibliografiaTexto;
    const r = citadas
      ? await atualizarDocumentoWord({ estilo, idioma, criarLista: true })
      : await wordCom.inserirLista({
          marcador: 'BIBLIOGRAFIA_CONSULTADA_FINAL',
          titulo: 'BIBLIOGRAFIA CONSULTADA',
          lista,
        });
    if (citadas && !r.erro) lista = r.lista; // na ordem em que as obras aparecem no documento
    clipboard.writeText(lista.replace(/\n/g, '\r\n\r\n'));
    return {
      ok: true,
      total: r.totalObras || obras.length,
      injetadoDireto: !r.erro,
      documentoAtivoNome: r.documento || '',
    };
  });

  // Auditoria Reversa de Manuscrito (.docx, .pdf, .txt)
  const lerManuscrito = async (caminho) => {
    const ext = path.extname(caminho).toLowerCase();
    if (ext === '.docx') {
      return {
        nome: path.basename(caminho),
        caminho,
        tipo: 'docx',
        texto: auditor.extrairTextoDocx(caminho),
      };
    }
    if (ext === '.pdf') {
      const texto = await lerManuscritoPdf(await fs.promises.readFile(caminho));
      if (texto.trim().length < 200) {
        throw new Error(
          'Este PDF não tem texto para ler (parece digitalizado). Use a versão .docx.'
        );
      }
      return {
        nome: path.basename(caminho),
        caminho,
        tipo: 'pdf',
        texto,
        leitorPdf: VERSAO_LEITOR_PDF,
      };
    }
    return {
      nome: path.basename(caminho),
      caminho,
      tipo: 'txt',
      texto: await fs.promises.readFile(caminho, 'utf8'),
    };
  };

  h('audit:escolherArquivo', async () => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Escolha o seu arquivo (.docx do Word, .pdf ou .txt) com citações e referências',
      properties: ['openFile'],
      filters: [
        { name: 'Manuscrito (Word .docx, PDF, TXT)', extensions: ['docx', 'pdf', 'txt', 'md'] },
      ],
    });
    if (r.canceled || !r.filePaths.length) return null;
    return lerManuscrito(r.filePaths[0]);
  });

  // Texto de PDF guardado no projeto por um leitor anterior: lê o arquivo de novo
  h('audit:relerPdf', async (caminho, leitorPdf) => {
    if (leitorPdf === VERSAO_LEITOR_PDF || !/\.pdf$/i.test(String(caminho || ''))) return null;
    if (!fs.existsSync(caminho)) return { ausente: true };
    return lerManuscrito(caminho);
  });

  h('audit:cancelar', async () => {
    if (auditoriaAtivaAbortController) {
      auditoriaAtivaAbortController.abort();
      auditoriaAtivaAbortController = null;
    }
    return { ok: true };
  });

  h(
    'audit:executar',
    async ({
      texto,
      buscarEBaixar = true,
      pastaDestino = null,
      modulo = 'todos',
      somenteLeitura = false,
      caminhoDocx = null,
    }) => {
      const b = exigirBiblioteca();
      if (auditoriaAtivaAbortController) auditoriaAtivaAbortController.abort();
      fechamentoAutorizadoComAuditoria = false;
      auditoriaAtivaAbortController = new AbortController();
      const signalAtual = auditoriaAtivaAbortController.signal;
      const caminhoDocxValido =
        typeof caminhoDocx === 'string' &&
        /\.docx$/i.test(caminhoDocx) &&
        fs.existsSync(caminhoDocx)
          ? caminhoDocx
          : null;
      try {
        // Antes de buscar fora, religa os PDFs que já estão na pasta
        if (!somenteLeitura) {
          await cadastrarPdfsSoltos(b, () => biblioteca === b).catch((e) =>
            console.warn(e.message)
          );
        }
        const res = await auditor.auditarManuscrito({
          texto,
          biblioteca: b,
          buscarEBaixar,
          pastaDestino,
          modulo,
          somenteLeitura,
          caminhoDocx: caminhoDocxValido,
          pastaProjeto: path.dirname(b.p('caderno.json')),
          signal: signalAtual,
          salvarPagina: salvarPaginaEmPdf,
          onProgresso: (p) => {
            if (janela && !janela.isDestroyed()) {
              janela.webContents.send('audit:progresso', p);
            }
          },
        });
        if (!somenteLeitura && janela && !janela.isDestroyed()) {
          janela.webContents.send('bib:atualizado');
        }
        return res;
      } finally {
        if (auditoriaAtivaAbortController?.signal === signalAtual) {
          auditoriaAtivaAbortController = null;
        }
      }
    }
  );

  h('audit:baixarPdfsParaPasta', async ({ pastaDestino, refs }) => {
    if (!pastaDestino) throw new Error('Pasta de destino não especificada.');
    await fs.promises.mkdir(pastaDestino, { recursive: true });
    const b = exigirBiblioteca();
    let baixados = 0;
    let copiados = 0;
    let erros = 0;
    const lista = [...(refs || [])];
    const tratar = async (r) => {
      try {
        const refBib = r.refBibId ? b.refs.get(r.refBibId) : null;
        if (refBib?.pdf && fs.existsSync(b.p('pdfs', refBib.pdf))) {
          await copiarSemDuplicar(b.p('pdfs', refBib.pdf), pastaDestino, refBib.pdf);
          copiados++;
          return;
        }
        const achado = await baixarOriginalDaRef(refBib, {
          doi: r.doiOficial || r.doi || refBib?.csl?.DOI,
          titulo: r.tituloBuscado,
          tituloOficial: r.tituloOficial,
          autor: r.primeiroSobrenome,
          ano: r.anoBase,
          textoOriginal: r.textoOriginal,
        });
        if (!achado.ok) return;
        try {
          // O título no nome evita que duas obras do mesmo autor e ano se sobrescrevam
          const nome = [r.anoBase || 'sem-ano', r.primeiroSobrenome || 'autor', r.tituloBuscado]
            .join(' ')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, 70)
            .replace(/^-|-$/g, '');
          await copiarSemDuplicar(achado.caminho, pastaDestino, `${nome}.pdf`);
          if (refBib) await b.anexarPdf(refBib.id, achado.caminho);
          baixados++;
        } finally {
          await fs.promises.rm(achado.caminho, { force: true });
        }
      } catch {
        erros++;
      }
    };
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (lista.length) await tratar(lista.shift());
      })
    );
    if (janela && !janela.isDestroyed()) {
      janela.webContents.send('bib:atualizado');
    }
    return { baixados, copiados, erros, pasta: pastaDestino };
  });

  // Cirurgia direta em arquivo .DOCX (remover citação, editar trecho, excluir frase, inserir referência nas Referências)
  h('audit:cirurgiaDocx', async ({ caminhoDocx, operacao }) => {
    let alvo = caminhoDocx;
    if (!alvo || !fs.existsSync(alvo) || path.extname(alvo).toLowerCase() !== '.docx') {
      const r = await dialog.showOpenDialog(janela, {
        title: 'Selecione o arquivo Word (.docx) onde aplicar a correção',
        properties: ['openFile'],
        filters: [{ name: 'Documento Microsoft Word (.docx)', extensions: ['docx'] }],
      });
      if (r.canceled || !r.filePaths.length) {
        return { ok: false, cancelado: true };
      }
      alvo = r.filePaths[0];
    }

    const res = await executarCirurgiaDocx(alvo, operacao);
    const textoAtualizado =
      res.ok && res.caminhoSalvo && fs.existsSync(res.caminhoSalvo)
        ? auditor.extrairTextoDocx(res.caminhoSalvo)
        : null;

    return {
      ...res,
      textoAtualizado,
      caminhoOrigem: alvo,
    };
  });

  // Atalho inteligente para abrir o documento no Microsoft Word e saltar diretamente para o trecho citado
  h('audit:abrirNoWord', async ({ caminhoDocx, textoBusca = '' }) => {
    const trechoCurto = String(textoBusca || '')
      .replace(/^["'“”\s]+|["'“”\s]+$/g, '')
      .slice(0, 75)
      .trim();

    if (trechoCurto) {
      clipboard.writeText(trechoCurto);
    }

    let arquivo = null;
    if (typeof caminhoDocx === 'string' && caminhoDocx.trim() && !/[\0\r\n]/.test(caminhoDocx)) {
      const resolvido = path.resolve(caminhoDocx);
      const ext = path.extname(resolvido).toLowerCase();
      if (
        path.isAbsolute(resolvido) &&
        ['.docx', '.doc', '.rtf', '.odt'].includes(ext) &&
        fs.existsSync(resolvido)
      ) {
        arquivo = resolvido;
      }
    }
    if (!arquivo) {
      return {
        ok: false,
        trechoCopiado: trechoCurto,
        mensagem: trechoCurto
          ? `Trecho copiado para a área de transferência! Pressione Ctrl+L e Ctrl+V no seu Word para ir direto ao ponto.`
          : 'Arquivo original inválido ou não vinculado; carregue um .docx válido para abrir direto pelo atalho.',
      };
    }

    const r = await wordCom.localizar({
      arquivo,
      trecho: trechoCurto.slice(0, 50).replace(/[\r\n]+/g, ' '),
    });
    if (!r.erro) {
      let mensagem = 'Documento aberto no Microsoft Word!';
      if (trechoCurto) {
        mensagem = r.achou
          ? `Documento aberto no Word com o trecho "${trechoCurto.slice(0, 40)}…" localizado (e copiado no Ctrl+V).`
          : 'Documento aberto no Word, mas o trecho não foi achado nele. Está copiado: use Ctrl+L e Ctrl+V para procurar.';
      }
      return { ok: true, trechoCopiado: trechoCurto, mensagem };
    }

    const erro = await shell.openPath(arquivo);
    if (erro) throw new Error(erro);
    return {
      ok: true,
      trechoCopiado: trechoCurto,
      mensagem: trechoCurto
        ? `Word aberto! O trecho foi copiado: pressione Ctrl+L (Localizar) e Ctrl+V no Word.`
        : 'Documento aberto!',
    };
  });

  // Injeção automática de comentários nativos do Word (<w:comment>) em uma cópia revisada
  h('audit:exportarDocxComentarios', async ({ caminhoDocxOriginal, inconformidades = [] }) => {
    let origem = caminhoDocxOriginal;
    if (!origem || !fs.existsSync(origem) || path.extname(origem).toLowerCase() !== '.docx') {
      const rOpen = await dialog.showOpenDialog(janela, {
        title: 'Escolha o arquivo Word (.docx) original para receber os comentários da auditoria',
        properties: ['openFile'],
        filters: [{ name: 'Documento Word (.docx)', extensions: ['docx'] }],
      });
      if (rOpen.canceled || !rOpen.filePaths.length) return { ok: false, cancelado: true };
      origem = rOpen.filePaths[0];
    }

    const dir = path.dirname(origem);
    const base = path.basename(origem, '.docx');
    const rSave = await dialog.showSaveDialog(janela, {
      title: 'Salvar Cópia Anotada com Balões de Comentários da Auditoria',
      defaultPath: path.join(dir, `${base}_revisado_comentarios.docx`),
      filters: [{ name: 'Documento Word Anotado (.docx)', extensions: ['docx'] }],
    });
    if (rSave.canceled || !rSave.filePath) return { ok: false, cancelado: true };

    const res = await injetarComentariosCirurgicosDocx(origem, rSave.filePath, inconformidades);
    return res;
  });

  // Geração e abertura do Laudo Pericial de Auditoria Bibliográfica (HTML imprimível / PDF)
  h('audit:gerarLaudoPericial', async ({ resultado, nomeArquivo, dataHora, statusItens = {} }) => {
    const resolvidosSet = Object.keys(statusItens || {});
    const html = gerarHtmlLaudoPericial(resultado, {
      nomeArquivo: nomeArquivo || 'Manuscrito_Auditado.docx',
      dataHora: dataHora || new Date(),
      inconformidadesResolvidas: resolvidosSet,
    });

    const janelaLaudo = new BrowserWindow({
      width: 1024,
      height: 840,
      title: `Laudo Pericial — ${nomeArquivo || 'Auditoria Bibliográfica'}`,
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });
    janelaLaudo.webContents.setWindowOpenHandler(({ url }) => {
      if (urlWeb(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    janelaLaudo.webContents.on('will-navigate', (e, url) => {
      e.preventDefault();
      if (urlWeb(url)) shell.openExternal(url);
    });
    janelaLaudo.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    return { ok: true };
  });

  // Fase 4: Memória de Decisão Editorial (SHA-256)
  h('audit:listarDecisoesEditoriais', async () => {
    const b = exigirBiblioteca();
    const pastaProjeto = path.dirname(b.p('caderno.json'));
    return carregarDecisoesEditoriais(pastaProjeto);
  });

  h('audit:salvarDecisaoEditorial', async (dados = {}) => {
    const b = exigirBiblioteca();
    const pastaProjeto = path.dirname(b.p('caderno.json'));
    return salvarDecisaoEditorial(pastaProjeto, dados);
  });

  h('audit:removerDecisaoEditorial', async ({ hash }) => {
    const b = exigirBiblioteca();
    const pastaProjeto = path.dirname(b.p('caderno.json'));
    return removerDecisaoEditorial(pastaProjeto, hash);
  });

  // Fase 4: Perfil de Periódico Alvo / Pre-Flight Editorial
  h('audit:executarPreflightEditorial', async (opts = {}) => {
    return {
      perfis: PERFIS_EDITORIAIS,
      resultado: executarPreflightEditorial(opts),
    };
  });

  // Fase 4: Gerador de Pacote de Submissão (.zip)
  h(
    'word:exportarPacoteSubmissao',
    async ({
      caminhoDocx = null,
      limparDocxCego = true,
      incluirPrismaRobSvg = true,
      incluirResumoAuditoria = true,
      resumoAuditoria = {},
      nomeBase = 'Manuscrito_Submissao',
      metricasPrisma: metricasPrismaRenderer = null,
    } = {}) => {
      const b = exigirBiblioteca();
      let docxAlvo =
        typeof caminhoDocx === 'string' &&
        /\.docx$/i.test(caminhoDocx) &&
        fs.existsSync(caminhoDocx)
          ? caminhoDocx
          : null;

      if (!docxAlvo && limparDocxCego) {
        const rOpen = await dialog.showOpenDialog(janela, {
          title:
            'Selecionar Manuscrito (.docx) para incluir no Pacote de Submissão (ou Cancelar para exportar apenas figuras/relatório)',
          properties: ['openFile'],
          filters: [{ name: 'Documento Word (.docx)', extensions: ['docx'] }],
        });
        if (!rOpen.canceled && rOpen.filePaths?.[0]) {
          docxAlvo = rOpen.filePaths[0];
        }
      }

      const rSave = await dialog.showSaveDialog(janela, {
        title: 'Salvar Pacote de Submissão (.zip)',
        defaultPath: path.join(
          docxAlvo ? path.dirname(docxAlvo) : path.dirname(b.p('caderno.json')),
          `${String(nomeBase || 'Pacote_Submissao').replace(/[<>:"/\\|?*]+/g, '_')}.zip`
        ),
        filters: [{ name: 'Pacote ZIP de Submissão (.zip)', extensions: ['zip'] }],
      });
      if (rSave.canceled || !rSave.filePath) {
        return { ok: false, cancelado: true };
      }

      const todasRefs = [...b.refs.values()];
      // Preferência: métricas PRISMA 2020 calculadas na interface (src/lib/prisma2020.mjs).
      // Reserva: estimativa conservadora a partir da biblioteca.
      let metricasPrisma = metricasPrismaRenderer;
      if (
        !metricasPrisma ||
        typeof metricasPrisma !== 'object' ||
        !Number.isFinite(Number(metricasPrisma.identificados))
      ) {
        const duplicatasRemovidas = todasRefs.reduce(
          (s, r) => s + (Number(r.duplicatasMescladas) || 0),
          0
        );
        const fase = (r) =>
          ['triagem', 'nao_recuperado', 'texto_completo'].includes(r.faseExclusao)
            ? r.faseExclusao
            : 'triagem';
        const descartadas = todasRefs.filter((r) => r.status === 'descartada');
        const triados = todasRefs.filter((r) => r.status !== 'a_ler').length;
        const excluidos = descartadas.filter((r) => fase(r) === 'triagem').length;
        const naoRecuperados = descartadas.filter((r) => fase(r) === 'nao_recuperado').length;
        metricasPrisma = {
          identificados: todasRefs.length + duplicatasRemovidas,
          duplicatasRemovidas,
          triados,
          excluidos,
          buscados: triados - excluidos,
          naoRecuperados,
          avaliados: triados - excluidos - naoRecuperados,
          excluidosTextoCompleto: descartadas.filter((r) => fase(r) === 'texto_completo').length,
          incluidos: todasRefs.filter(
            (r) =>
              ['consultada', 'citada'].includes(r.status) &&
              (r.incluidaRevisao === true ||
                (r.incluidaRevisao === undefined && r.status === 'citada'))
          ).length,
        };
      }

      let avaliacoesRob = [];
      try {
        const hist = await robAssessor.listarAvaliacoesRoB?.(path.dirname(b.p('caderno.json')));
        if (Array.isArray(hist)) avaliacoesRob = hist;
      } catch {
        /* ignora falha ao listar avaliações RoB */
      }

      const res = gerarPacoteSubmissaoZip({
        caminhoDocx: docxAlvo,
        caminhoSaidaZip: rSave.filePath,
        limparDocxCego,
        incluirPrismaRobSvg,
        incluirResumoAuditoria,
        metricasPrisma,
        avaliacoesRob,
        resumoAuditoria: {
          totalReferencias: todasRefs.filter((r) => r.status === 'citada').length,
          ...resumoAuditoria,
        },
        nomeBase: docxAlvo ? path.basename(docxAlvo, '.docx') : nomeBase,
      });

      shell.showItemInFolder(rSave.filePath);
      return {
        ok: true,
        caminhoSaidaZip: res.caminhoSaidaZip,
        arquivosIncluidos: res.arquivosIncluidos,
        tamanhoBytes: res.tamanhoBytes,
        detalhesLimpeza: res.detalhesLimpeza,
      };
    }
  );

  // Recursos estilo Mendeley: Caderno (Notebook) e Pasta Monitorada (Downloads)
  h('bib:lerCaderno', async () => {
    const b = exigirBiblioteca();
    try {
      return JSON.parse(await fs.promises.readFile(b.p('caderno.json'), 'utf8')).paginas || [];
    } catch {
      return [
        {
          id: 'p1',
          titulo: 'Rascunho / Síntese da Literatura',
          conteudo: '',
          atualizadoEm: new Date().toISOString(),
        },
      ];
    }
  });
  h('bib:salvarCaderno', async (paginas) => {
    const b = exigirBiblioteca();
    await escreverJsonAtomico(b.p('caderno.json'), { paginas });
    return paginas;
  });
  h('dialogo:listarPdfsDownloads', async () => {
    const dir = app.getPath('downloads');
    if (!dir || !fs.existsSync(dir)) return { pasta: dir, arquivos: [] };
    const nomes = (await fs.promises.readdir(dir)).filter((f) => f.toLowerCase().endsWith('.pdf'));
    const detalhes = [];
    for (const nome of nomes) {
      try {
        const caminho = path.join(dir, nome);
        const st = await fs.promises.stat(caminho);
        detalhes.push({
          nome,
          caminho,
          tamanhoKb: Math.round(st.size / 1024),
          modificadoEm: st.mtime.toISOString(),
        });
      } catch {
        /* ignora */
      }
    }
    detalhes.sort((a, b) => String(b.modificadoEm).localeCompare(String(a.modificadoEm)));
    return { pasta: dir, arquivos: detalhes.slice(0, 40) };
  });

  h('meta:doi', async (doi) => metadados.porDoi(doi));
  h('meta:pmid', async (pmid) => metadados.porPmid(pmid));
  h('meta:isbn', async (isbn) => metadados.porIsbn(isbn));
  h('meta:buscar', async (q) => metadados.buscarTitulo(q));
  h('meta:resolverIds', async (opts) => metadados.resolverIdentificadoresNcbi(opts));

  // Central de Buscadores
  h('busc:catalogo', async () => buscadores.lerCatalogo(exigirBiblioteca().raiz));
  h('busc:salvarCatalogo', async (dados) =>
    buscadores.salvarCatalogo(exigirBiblioteca().raiz, dados)
  );
  h('busc:contar', async (contador, q, opcoes) => buscadores.contar(contador, q, opcoes));
  h('busc:resultados', async (fonte, q, opcoes) => buscadores.resultados(fonte, q, opcoes));
  h('busc:resultadosPaginados', async (fonte, q, opcoes) =>
    buscadores.resultadosPaginados(fonte, q, opcoes)
  );
  h('busc:historico', async () => buscadores.listarBuscas(exigirBiblioteca().raiz));
  h('busc:salvarBusca', async (busca) => buscadores.salvarBusca(exigirBiblioteca().raiz, busca));
  h('busc:excluirBusca', async (id) => buscadores.excluirBusca(exigirBiblioteca().raiz, id));
  h('busc:abrir', async ({ url, usarProxy }) => {
    if (!/^https?:/.test(url)) throw new Error('Link inválido.');
    const final = usarProxy && cfg.proxy ? cfg.proxy + url : url;
    if (!urlWeb(final)) throw new Error('O proxy configurado não é um endereço http(s).');
    await shell.openExternal(final);
    return true;
  });

  // Conector opcional zotero/translation-server (serviço HTTP externo, AGPL-3.0).
  // Desligado por padrão; o usuário configura a URL e habilita explicitamente.
  h('zotero:config', async (configZotero) => {
    if (!configZotero || typeof configZotero !== 'object') {
      throw new Error('Configuração do zotero inválida.');
    }
    cfg.zotero = zotero.criarConfiguracaoZotero(configZotero);
    config.salvar(cfg);
    return cfg.zotero;
  });
  h('zotero:verificar', async () => {
    const cfgZotero = cfg.zotero || zotero.criarConfiguracaoZotero();
    return zotero.verificarServidorDisponivel(cfgZotero);
  });
  h('zotero:consultar', async (identificador, tipo = 'doi') => {
    const cfgZotero = cfg.zotero || zotero.criarConfiguracaoZotero();
    if (!cfgZotero.habilitado) {
      return {
        sucesso: false,
        motivo: 'conector_desligado',
        metadados: {},
        fonte: 'translation-server',
      };
    }
    return zotero.consultarZoteroTranslationServer(cfgZotero, identificador, tipo);
  });
  h('zotero:traduzir', async (referencia) => {
    const cfgZotero = cfg.zotero || zotero.criarConfiguracaoZotero();
    if (!cfgZotero.habilitado) {
      return {
        sucesso: false,
        motivo: 'conector_desligado',
        metadadosRegional: {},
        fonte: 'translation-server',
      };
    }
    return zotero.traduzirMetadadosRegional(cfgZotero, referencia);
  });

  // Cofre de contas (local, criptografado pelo Windows)
  h('cofre:disponivel', async () => cofre.disponivel());
  h('cofre:listar', async () => cofre.listar());
  h('cofre:salvar', async (id, dados) => cofre.salvar(id, dados));
  h('cofre:remover', async (id) => cofre.remover(id));
  h('cofre:revelar', async (id) => cofre.revelar(id));
  h('cofre:copiarSenha', async (id) => cofre.copiarSenha(id));
  h('sistema:copiarTexto', async (texto) => {
    clipboard.writeText(String(texto ?? ''));
    return true;
  });

  h('cit:estilos', async () =>
    citacoes.listarEstilos(biblioteca?.raiz).map(({ id, nome, origem }) => ({ id, nome, origem }))
  );
  h('cit:buscarOnline', async (q) => citacoes.buscarEstilosOnline(q));
  h('cit:instalarOnline', async (id) => citacoes.instalarEstiloOnline(id, exigirBiblioteca().raiz));
  h('cit:importarCsl', async () => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Escolha um arquivo de norma de formatação (.csl)',
      properties: ['openFile'],
      filters: [{ name: 'Estilo CSL (.csl)', extensions: ['csl', 'xml'] }],
    });
    if (r.canceled || !r.filePaths.length) return null;
    return citacoes.importarArquivoCsl(r.filePaths[0], exigirBiblioteca().raiz);
  });
  const itensDe = (ids) => ids.map((id) => exigirBiblioteca().refs.get(id)?.csl).filter(Boolean);
  h('cit:formatar', async ({ ids, estilo, idioma }) =>
    citacoes.formatar({
      itens: itensDe(ids),
      estiloId: estilo || cfg.estilo,
      idioma: idioma || cfg.idioma,
      raizBiblioteca: biblioteca?.raiz,
    })
  );
  h('cit:copiar', async ({ ids, estilo, idioma, tipo }) => {
    const f = citacoes.formatar({
      itens: itensDe(ids),
      estiloId: estilo || cfg.estilo,
      idioma: idioma || cfg.idioma,
      raizBiblioteca: biblioteca?.raiz,
    });
    if (tipo === 'citacao') {
      clipboard.write({ text: f.citacaoTexto, html: f.citacao });
    } else {
      // Cada entrada vira um parágrafo, com uma linha em branco entre elas (padrão ABNT).
      const corpo = f.entradas
        .map((e) =>
          e
            .replace(/^\s*<div class="csl-entry">/, '<p style="margin:0 0 12pt 0;text-align:left">')
            .replace(/<\/div>\s*$/, '</p>')
        )
        .map((e) =>
          e.replace(
            /<div class="csl-left-margin">(.*?)<\/div><div class="csl-right-inline">(.*?)<\/div>/g,
            '$1 $2'
          )
        )
        .join('');
      clipboard.write({ text: f.bibliografiaTexto, html: `<html><body>${corpo}</body></html>` });
    }
    return f.entradas.length;
  });
  h('sistema:abrirLink', async (url) => {
    if (/^https?:/.test(url)) await shell.openExternal(url);
    return true;
  });

  // ---------- Atualizador via GitHub Releases ----------
  h('updater:verificar', async () => {
    return await updater.verificarAtualizacao();
  });

  h('updater:baixarInstalar', async () =>
    updater.baixarInstalarAtualizacao((status, progresso) => {
      if (janela && !janela.isDestroyed())
        janela.webContents.send('updater:progresso', { status, progresso });
    })
  );
}

function destacarJanela() {
  if (!janela || janela.isDestroyed()) return;
  if (janela.isMinimized()) janela.restore();
  janela.show();
  janela.setAlwaysOnTop(true);
  janela.focus();
  setTimeout(() => {
    if (janela && !janela.isDestroyed()) janela.setAlwaysOnTop(false);
  }, 600);
}

function acionarAtalhoSeletorWord(origem = 'hotkey', payload = {}) {
  destacarJanela();
  if (janela && !janela.isDestroyed()) {
    janela.webContents.send('word:abrirSeletorCitacao', { origem, ...payload });
  }
}

function registrarAtalhoWordGlobal(habilitar = true) {
  try {
    globalShortcut.unregister('CommandOrControl+Shift+B');
    if (habilitar) {
      return globalShortcut.register('CommandOrControl+Shift+B', () => {
        acionarAtalhoSeletorWord('hotkey');
      });
    }
    return false;
  } catch {
    return false;
  }
}

// ---------- Inicialização ----------
const instanciaUnica = app.requestSingleInstanceLock();
if (!instanciaUnica) {
  app.quit();
} else {
  app.on('second-instance', () => {
    destacarJanela();
  });

  app
    .whenReady()
    .then(async () => {
      logBoot('app.whenReady disparado');
      Menu.setApplicationMenu(null);
      protocol.handle('app', async (req) => {
        const { pathname } = new URL(req.url);
        const alvo = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
        if (!alvo.startsWith(DIST + path.sep)) return new Response('Proibido', { status: 403 });
        try {
          const content = await fs.promises.readFile(alvo);
          const ext = path.extname(alvo).toLowerCase();
          const contentType =
            {
              '.html': 'text/html',
              '.css': 'text/css',
              '.js': 'application/javascript',
              '.mjs': 'application/javascript',
              '.svg': 'image/svg+xml',
              '.png': 'image/png',
              '.jpg': 'image/jpeg',
              '.jpeg': 'image/jpeg',
              '.ico': 'image/x-icon',
              '.woff': 'font/woff',
              '.woff2': 'font/woff2',
              '.ttf': 'font/ttf',
              '.otf': 'font/otf',
            }[ext] || 'application/octet-stream';
          return new Response(content, {
            status: 200,
            headers: { 'Content-Type': contentType },
          });
        } catch {
          return new Response('Não encontrado', { status: 404 });
        }
      });

      registrarIpc();
      if (cfg.libraryPath) {
        try {
          await abrirBiblioteca(cfg.libraryPath);
          logBoot('Biblioteca aberta: ' + cfg.libraryPath);
        } catch (e) {
          logBoot('Erro ao abrir biblioteca: ' + e.message);
          console.error('Falha ao abrir a biblioteca:', e);
          biblioteca = null;
        }
      }
      cfg.localApiToken = config.obterTokenApiLocal();
      iniciarServidorWord({
        obterBiblioteca: () => biblioteca,
        obterConfig: () => cfg,
        aoAtualizarBiblioteca: () => {
          if (janela && !janela.isDestroyed()) {
            janela.webContents.send('bib:atualizado');
          }
        },
        aoSolicitarSeletorCitacao: ({ termo, modo }) => {
          acionarAtalhoSeletorWord('word_ribbon', { termo, modo });
        },
      });
      if (cfg.atalhoWordAtivo !== false) {
        registrarAtalhoWordGlobal(true);
      }
      criarJanela();
      destacarJanela();
      // Pre-warming singleton da sessão ONNX e inicialização silenciosa do pipeline auxiliar Python em background
      semanticOnnx.prewarmOnnx().catch(() => {});
      semanticOnnx.prewarmNli().catch(() => {});
      pythonBridge.iniciarBackendPythonSilencioso().catch(() => {});
      logBoot('criarJanela concluído');
    })
    .catch((e) => {
      logBoot('Erro fatal no whenReady: ' + ((e && e.stack) || e));
    });

  let encerrando = false;
  app.on('before-quit', (event) => {
    if (encerrando) return;
    encerrando = true;
    event.preventDefault();
    (async () => {
      // Para o watcher de pasta ao sair
      if (watcherCleanup) {
        watcherCleanup();
        watcherCleanup = null;
      }
      try {
        await encerrarServidorWord();
      } catch {
        /* ignora falha ao encerrar servidor Word */
      }
      semanticOnnx.encerrarWorkerOnnx();
      pythonBridge.encerrarBackendPython();
      try {
        globalShortcut.unregisterAll();
      } catch {
        /* ignora falha ao desregistrar atalhos globais */
      }
      app.quit();
    })();
  });

  app.on('window-all-closed', () => {
    logBoot('window-all-closed');
    app.quit();
  });
}
