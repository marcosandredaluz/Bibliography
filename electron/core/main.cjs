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
const { execFile } = require('child_process');
const { escreverArquivoAtomico, escreverJsonAtomico } = require('./atomicWrite.cjs');
const updater = require('./updater.cjs');
const { recurso } = require('./caminhos.cjs');
const { SUBPASTAS, exigirPdf } = require('./acesso_arquivos.cjs');
const {
  iniciarServidorWord,
  PORTA,
  telemetriaWord,
  resolverSeletorPendente,
  gerarCodigoCampoBibliografia,
  parsearCodigoCampoBibliografia,
} = require('../word/wordServer.cjs');
const { extrairReferenciasDeDocx } = require('../word/word_ref_extractor.cjs');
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
  // Para o watcher anterior se existir
  if (watcherCleanup) {
    watcherCleanup();
    watcherCleanup = null;
  }

  const b = new Biblioteca(caminho);
  await b.iniciar();
  biblioteca = b;

  // Inicia o watcher automaticamente ao abrir a biblioteca
  if (iniciarWatcher) {
    watcherCleanup = iniciarWatcher(biblioteca, (info) => {
      if (janela && !janela.isDestroyed()) {
        janela.webContents.send('biblioteca:atualizada', info);
      }
    });
  }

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
    if (!url.startsWith('app://') && !url.startsWith('http://localhost:5173')) {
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
    cfg = { ...cfg, ...patch, libraryPath: cfg.libraryPath };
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

  h('bib:estado', async () => (biblioteca ? biblioteca.carregarTudo() : null));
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

  // Watcher de pasta - detecta mudanças na pasta referencias/
  let watcherCleanup = null;
  h('bib:iniciarWatcher', async () => {
    if (!biblioteca) throw new Error('Nenhuma biblioteca aberta.');
    if (watcherCleanup) return { ok: true, jaIniciado: true };
    watcherCleanup = iniciarWatcher(biblioteca, (info) => {
      // Envia evento unilateral para o renderer
      if (janela && !janela.isDestroyed()) {
        janela.webContents.send('biblioteca:atualizada', info);
      }
    });
    return { ok: true, jaIniciado: false };
  });

  // Detecta PDFs soltos na pasta pdfs/ que ainda não têm referência em referencias/
  h('bib:detectarNovosPDFs', async () => {
    if (!biblioteca) throw new Error('Nenhuma biblioteca aberta.');
    const fsp = require('fs').promises;
    const fs = require('fs');
    const path = require('path');
    const pdfParse = require('pdf-parse');
    const pastaPDFs = biblioteca.p('pdfs');
    const pastaRefs = biblioteca.p('referencias');

    // IDs já existentes na biblioteca (memória) e arquivos .json em disco
    const idsExistentes = new Set(biblioteca.refs.keys());
    const arquivosJSON = await fsp.readdir(pastaRefs).catch(() => []);
    const idsJSON = new Set(
      arquivosJSON.filter((f) => f.toLowerCase().endsWith('.json')).map((f) => f.slice(0, -5))
    );

    // Lista PDFs na pasta pdfs/
    const pdfs = (await fsp.readdir(pastaPDFs).catch(() => [])).filter((f) =>
      f.toLowerCase().endsWith('.pdf')
    );

    let detectados = 0;
    let criados = 0;

    for (const pdfNome of pdfs) {
      detectados++;
      const idBase = path.basename(pdfNome, '.pdf');

      // Se já existe referência com esse ID ou JSON correspondente, pula
      if (idsExistentes.has(idBase) || idsJSON.has(idBase)) continue;

      let idFinal = idBase;
      if (
        biblioteca.refs.has(idFinal) ||
        fs.existsSync(biblioteca.p('referencias', `${idFinal}.json`))
      ) {
        idFinal = biblioteca.idUnico(idBase);
      }

      let tituloExtraido = null;
      let autorExtraido = null;
      let anoExtraido = null;

      try {
        const caminhoPDF = path.join(pastaPDFs, pdfNome);
        const buffer = await fsp.readFile(caminhoPDF);
        const pdfInfo = await pdfParse(buffer);
        // Tenta extrair título dos metadados do PDF ou do texto
        if (pdfInfo.metadata && pdfInfo.metadata.Title && pdfInfo.metadata.Title.trim()) {
          tituloExtraido = pdfInfo.metadata.Title.trim();
        } else if (pdfInfo.text) {
          // Pega a primeira linha não vazia como título candidato
          const primeiraLinha = pdfInfo.text.split('\n').find((l) => l.trim().length > 10);
          if (primeiraLinha) {
            tituloExtraido = primeiraLinha.trim().slice(0, 200);
          }
        }
        if (pdfInfo.metadata && pdfInfo.metadata.Author && pdfInfo.metadata.Author.trim()) {
          autorExtraido = pdfInfo.metadata.Author.trim();
        }
        // Ano: busca 4 dígitos no texto ou metadados
        const anoMatch = (pdfInfo.text || pdfInfo.metadata || '').match(/\b(19|20)\d{2}\b/);
        if (anoMatch) anoExtraido = parseInt(anoMatch[0], 10);
      } catch {
        /* ignora erro de extração — fica com título do nome do arquivo */
      }

      const tituloFinal = tituloExtraido || idBase;
      const agora = new Date().toISOString();

      const autores = autorExtraido ? [autorExtraido] : [];

      try {
        const ref = {
          status: 'a_ler',
          tags: [],
          colecoes: [],
          notas: '',
          pdf: pdfNome,
          favorito: false,
          metadadosIncompletos: !tituloExtraido,
          adicionadoEm: agora,
          id: idFinal,
          ano: anoExtraido || null,
          csl: {
            type: 'article-journal',
            title: tituloFinal,
            id: idFinal,
            author: autores.map((a) => ({ given: a, family: '' })),
            issued: anoExtraido ? { 'date-parts': [[anoExtraido]] } : undefined,
          },
        };
        await biblioteca.salvar(ref);
        biblioteca.refs.set(idFinal, ref);
        criados++;
      } catch {
        /* ignora PDFs que não conseguem ser criados */
      }
    }

    // Recalcula citekeys para as novas referências
    try {
      const { atribuirCitekeysBiblioteca } = require('./citekey.cjs');
      const mapaCitekeys = atribuirCitekeysBiblioteca([...biblioteca.refs.values()], {
        padrao: biblioteca.padraoCitekey,
        preservarExistentes: true,
      });
      for (const [refId, ck] of mapaCitekeys.entries()) {
        const refObj = biblioteca.refs.get(refId);
        if (refObj && !refObj.citekey) refObj.citekey = ck;
      }
    } catch {
      /* ignora */
    }

    return { detectados, criados, totalPDFs: pdfs.length };
  });
  h('bib:pararWatcher', async () => {
    if (watcherCleanup) {
      watcherCleanup();
      watcherCleanup = null;
      return { ok: true, parado: true };
    }
    return { ok: true, parado: false };
  });

  // Fase 2 & 4: RIS/BibTeX, Unpaywall PDF aberto, Retratação e Rede de Citações
  h('imp:escolherEImportar', async (statusInicial = 'a_ler') => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Importar arquivo RIS (.ris / .nbib) ou BibTeX (.bib)',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Bibliografia (RIS, NBIB, BibTeX)', extensions: ['ris', 'nbib', 'bib', 'txt'] },
      ],
    });
    if (r.canceled || !r.filePaths.length) return { importadas: 0 };
    const b = exigirBiblioteca();
    let importadas = 0;
    for (const arq of r.filePaths) {
      const texto = await fs.promises.readFile(arq, 'utf8');
      const itens = importadores.importarTextoBibliografia(texto, arq);
      for (const it of itens) {
        if (it.csl?.DOI && b.porDoi(it.csl.DOI)) continue;
        await b.criar({ csl: it.csl, tags: it.tags || [], status: statusInicial });
        importadas++;
      }
    }
    return { importadas };
  });

  h('imp:exportarArquivo', async ({ ids, formato }) => {
    const b = exigirBiblioteca();
    const lista = (ids?.length ? ids.map((id) => b.refs.get(id)) : [...b.refs.values()]).filter(
      Boolean
    );
    const ext = formato === 'bib' ? 'bib' : 'ris';
    const r = await dialog.showSaveDialog(janela, {
      title: `Exportar ${lista.length} referências (.${ext})`,
      defaultPath: `bibliografia-exportada.${ext}`,
      filters: [{ name: formato === 'bib' ? 'BibTeX' : 'RIS', extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    const conteudo =
      formato === 'bib' ? importadores.exportarBibtex(lista) : importadores.exportarRis(lista);
    await escreverArquivoAtomico(r.filePath, conteudo, 'utf8');
    return r.filePath;
  });

  h('meta:buscarPdfAberto', async (id) => {
    const b = exigirBiblioteca();
    const ref = b.refs.get(id);
    if (!ref) throw new Error('Referência não encontrada.');
    const achado = await importadores.localizarUrlPdfAberto({
      doi: ref.csl?.DOI,
      pmid: ref.csl?.PMID,
    });
    if (!achado?.urlPdf)
      throw new Error('Nenhum PDF gratuito (Open Access) encontrado para este artigo.');
    if (achado.retratado) await b.atualizar(id, { retratado: true });
    const temp = path.join(os.tmpdir(), `bib-oa-${Date.now()}.pdf`);
    try {
      await importadores.baixarPdfParaArquivo(achado.urlPdf, temp);
      const atualizada = await b.anexarPdf(id, temp);
      await fs.promises.rm(temp, { force: true });
      return { baixado: true, ref: atualizada, url: achado.urlPdf };
    } catch {
      await fs.promises.rm(temp, { force: true });
      await shell.openExternal(achado.urlPdf);
      return { baixado: false, ref: b.refs.get(id), url: achado.urlPdf };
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

  const injetarCitacaoNoCursorWordCom = async (
    citacaoTexto,
    codigoCampo,
    comCampoNativo = true
  ) => {
    let injetadoDireto = false;
    let documentoAtivoNome = '';
    if (process.platform === 'win32') {
      const txtB64 = Buffer.from(citacaoTexto, 'utf8').toString('base64');
      const codeB64 = Buffer.from(codigoCampo, 'utf8').toString('base64');
      const psScript = `
        $OutputEncoding = [System.Text.Encoding]::UTF8
        try {
          $word = [Runtime.InteropServices.Marshal]::GetActiveObject("Word.Application")
          if ($word.Documents.Count -gt 0 -and $word.Selection) {
            $txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:BIB_TXT_B64))
            $codigo = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:BIB_CODE_B64))
            $sel = $word.Selection
            $rng = $sel.Range
            if ($env:BIB_USE_FIELD -eq '1') {
              $fld = $word.ActiveDocument.Fields.Add($rng, 81, $codigo, $true)
              $fld.Result.Text = $txt
            } else {
              $rng.Text = $txt
            }
            $word.Activate()
            Write-Output ("OK:" + $word.ActiveDocument.Name)
          }
        } catch {
          Write-Output "NO_WORD"
        }
      `;
      const out = await new Promise((resolve) => {
        execFile(
          'powershell',
          ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript],
          {
            timeout: 5000,
            env: {
              ...process.env,
              BIB_TXT_B64: txtB64,
              BIB_CODE_B64: codeB64,
              BIB_USE_FIELD: comCampoNativo ? '1' : '0',
            },
          },
          (_e, stdout) => {
            resolve(String(stdout || '').trim());
          }
        );
      });
      if (out.startsWith('OK:')) {
        injetadoDireto = true;
        documentoAtivoNome = out.slice(3).trim();
      }
    }
    return { injetadoDireto, documentoAtivoNome };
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
    const b = exigirBiblioteca();
    let adicionadas = 0;
    let jaExistentes = 0;
    let atualizadasCitada = 0;

    for (const it of itens) {
      const csl = it?.csl;
      if (!csl || (!csl.title && !csl.DOI)) continue;
      let existente = csl.DOI ? b.porDoi(csl.DOI) : null;
      if (!existente && csl.title) {
        const chTit = String(csl.title)
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 36);
        if (chTit.length >= 10) {
          existente =
            [...b.refs.values()].find(
              (r) =>
                String(r.csl?.title || '')
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                  .toLowerCase()
                  .replace(/[^a-z0-9]/g, '')
                  .slice(0, 36) === chTit
            ) || null;
        }
      }
      if (existente) {
        jaExistentes++;
        if (marcarComoCitada && existente.status !== 'citada') {
          await b.atualizar(existente.id, { status: 'citada' });
          atualizadasCitada++;
        }
        continue;
      }
      await b.criar({
        csl,
        tags: ['ExtraidaDoWord'],
        status: marcarComoCitada ? 'citada' : 'a_ler',
      });
      adicionadas++;
    }

    if (janela && !janela.isDestroyed()) {
      janela.webContents.send('bib:atualizado');
    }
    return { adicionadas, jaExistentes, atualizadasCitada };
  });

  h(
    'word:inserirCitacaoWordAtivo',
    async ({ ids = [], estilo, idioma, pagina = '', comCampoNativo = true, docId, tituloDoc }) => {
      const b = exigirBiblioteca();
      const itens = ids.map((id) => b.refs.get(id)?.csl).filter(Boolean);
      if (!itens.length) throw new Error('Selecione ao menos uma referência válida.');
      const f = citacoes.formatar({
        itens,
        estiloId: estilo || cfg.estilo,
        idioma: idioma || cfg.idioma,
        raizBiblioteca: b.raiz,
      });
      const pgLimpa = String(pagina || '')
        .trim()
        .replace(/^p\.?\s*/i, '');
      let citacaoTexto = f.citacaoTexto;
      if (pgLimpa) {
        citacaoTexto = citacaoTexto.replace(/\)\s*$/, `, p. ${pgLimpa})`);
      }
      clipboard.writeText(citacaoTexto);

      for (const id of ids) {
        if (b.refs.has(id)) await b.atualizar(id, { status: 'citada' });
      }
      if (docId) {
        await b.sincronizarDocumentoWord({
          docId,
          titulo: tituloDoc || docId,
          estilo: estilo || cfg.estilo,
          citadasIds: ids,
        });
      }

      const codigoCampo = gerarCodigoCampoBibliografia(ids, pgLimpa);
      const { injetadoDireto, documentoAtivoNome } = await injetarCitacaoNoCursorWordCom(
        citacaoTexto,
        codigoCampo,
        comCampoNativo
      );

      if (janela && !janela.isDestroyed()) {
        janela.webContents.send('bib:atualizado');
      }
      return {
        ok: true,
        injetadoDireto,
        documentoAtivoNome,
        citacaoTexto,
        comCampoNativo,
      };
    }
  );

  h(
    'word:responderSeletorCitacao',
    async ({
      origem = 'app',
      cancelado = false,
      ids = [],
      pagina = '',
      estilo,
      idioma,
      comCampoNativo = true,
    }) => {
      if (origem === 'word_ribbon') {
        resolverSeletorPendente(
          cancelado ? { cancelado: true } : { cancelado: false, ids, pagina, estilo }
        );
        return { ok: true, enviadoParaRibbon: true };
      }
      if (cancelado || !ids.length) {
        return { ok: true, cancelado: true };
      }
      const b = exigirBiblioteca();
      const itens = ids.map((id) => b.refs.get(id)?.csl).filter(Boolean);
      if (!itens.length) return { ok: true, cancelado: true };
      const f = citacoes.formatar({
        itens,
        estiloId: estilo || cfg.estilo,
        idioma: idioma || cfg.idioma,
        raizBiblioteca: b.raiz,
      });
      const pgLimpa = String(pagina || '')
        .trim()
        .replace(/^p\.?\s*/i, '');
      let citacaoTexto = f.citacaoTexto;
      if (pgLimpa) {
        citacaoTexto = citacaoTexto.replace(/\)\s*$/, `, p. ${pgLimpa})`);
      }
      clipboard.writeText(citacaoTexto);
      for (const id of ids) {
        if (b.refs.has(id)) await b.atualizar(id, { status: 'citada' });
      }
      const codigoCampo = gerarCodigoCampoBibliografia(ids, pgLimpa);
      const { injetadoDireto, documentoAtivoNome } = await injetarCitacaoNoCursorWordCom(
        citacaoTexto,
        codigoCampo,
        comCampoNativo
      );
      if (janela && !janela.isDestroyed()) {
        janela.webContents.send('bib:atualizado');
      }
      return { ok: true, injetadoDireto, documentoAtivoNome, citacaoTexto };
    }
  );

  h('word:atualizarCamposWordAtivo', async ({ estilo, idioma } = {}) => {
    const b = exigirBiblioteca();
    const estiloAlvo = estilo || cfg.estilo;
    const idiomaAlvo = idioma || cfg.idioma;
    if (process.platform !== 'win32') {
      throw new Error('Atualização COM direta disponível no Windows.');
    }

    // 1. Lê todos os códigos BIBLIOGRAFIA_ITEM presentes no documento ativo no Word
    const psLer = `
      $OutputEncoding = [System.Text.Encoding]::UTF8
      try {
        $word = [Runtime.InteropServices.Marshal]::GetActiveObject("Word.Application")
        if ($word.Documents.Count -eq 0) { Write-Output "ERR:NO_DOC"; exit 0 }
        $doc = $word.ActiveDocument
        $arr = @()
        for ($i = 1; $i -le $doc.Fields.Count; $i++) {
          $c = $doc.Fields.Item($i).Code.Text
          if ($c -match "BIBLIOGRAFIA_ITEM") {
            $arr += [PSCustomObject]@{ idx = $i; codigo = $c.Trim() }
          }
        }
        Write-Output ("DOC:" + $doc.Name)
        if ($arr.Count -gt 0) {
          Write-Output ("JSON:" + ($arr | ConvertTo-Json -Compress))
        } else {
          Write-Output "JSON:[]"
        }
      } catch {
        Write-Output "ERR:NO_WORD"
      }
    `;
    const outLer = await new Promise((resolve) => {
      execFile(
        'powershell',
        ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psLer],
        { timeout: 6000 },
        (_e, stdout) => {
          resolve(String(stdout || ''));
        }
      );
    });

    if (outLer.includes('ERR:NO_WORD')) {
      throw new Error('Abra o Microsoft Word com seu documento antes de atualizar os campos.');
    }
    if (outLer.includes('ERR:NO_DOC')) {
      throw new Error('Nenhum documento aberto no Microsoft Word.');
    }

    const mDoc = outLer.match(/DOC:([^\r\n]+)/);
    const nomeDocWord = mDoc ? mDoc[1].trim() : 'Word';
    const mJson = outLer.match(/JSON:(\[.*\]|\{.*\})/s);
    let campos = [];
    if (mJson) {
      const parsed = JSON.parse(mJson[1]);
      campos = Array.isArray(parsed) ? parsed : [parsed];
    }

    // 2. Recalcula textos formatados pela norma ativa para cada campo encontrado
    const atualizacoes = [];
    const idsEncontrados = new Set();
    for (const cp of campos) {
      const parsed = parsearCodigoCampoBibliografia(cp.codigo || '');
      const idsValidos = parsed.ids.filter((id) => b.refs.has(id));
      if (!idsValidos.length) continue;
      idsValidos.forEach((id) => idsEncontrados.add(id));
      const f = citacoes.formatar({
        itens: idsValidos.map((id) => b.refs.get(id).csl),
        estiloId: estiloAlvo,
        idioma: idiomaAlvo,
        raizBiblioteca: b.raiz,
      });
      let citTxt = f.citacaoTexto;
      if (parsed.pagina) {
        citTxt = citTxt.replace(
          /\)\s*$/,
          `, p. ${String(parsed.pagina).replace(/^p\.?\s*/i, '')})`
        );
      }
      atualizacoes.push({ idx: cp.idx, texto: citTxt });
    }

    for (const id of idsEncontrados) {
      await b.atualizar(id, { status: 'citada' });
    }

    // 3. Gera bibliografia final atualizada das obras citadas
    const filtradasBib = [...b.refs.values()].filter((r) => r.status === 'citada');
    let textoBib = '';
    if (filtradasBib.length) {
      const fBib = citacoes.formatar({
        itens: filtradasBib.map((r) => r.csl).filter(Boolean),
        estiloId: estiloAlvo,
        idioma: idiomaAlvo,
        raizBiblioteca: b.raiz,
      });
      textoBib = (fBib.entradas || [])
        .map((h) =>
          String(h || '')
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&nbsp;/g, ' ')
            .trim()
        )
        .filter(Boolean)
        .join('\r\n\r\n');
    }

    // 4. Aplica atualização de cada campo + marcador BIBLIOGRAFIA_REFERENCIAS_FINAL no Word ativo
    const updB64 = Buffer.from(JSON.stringify(atualizacoes), 'utf8').toString('base64');
    const bibB64 = Buffer.from(textoBib, 'utf8').toString('base64');
    const psAplicar = `
      $OutputEncoding = [System.Text.Encoding]::UTF8
      $word = [Runtime.InteropServices.Marshal]::GetActiveObject("Word.Application")
      $doc = $word.ActiveDocument
      $updsJson = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:BIB_UPDS_B64))
      $upds = $updsJson | ConvertFrom-Json
      foreach ($u in $upds) {
        if ($u.idx -ge 1 -and $u.idx -le $doc.Fields.Count) {
          $doc.Fields.Item([int]$u.idx).Result.Text = [string]$u.texto
        }
      }
      $bib = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:BIB_TEXT_B64))
      if ($bib.Length -gt 0 -and $doc.Bookmarks.Exists("BIBLIOGRAFIA_REFERENCIAS_FINAL")) {
        $rng = $doc.Bookmarks("BIBLIOGRAFIA_REFERENCIAS_FINAL").Range
        $rng.Text = $bib
        $doc.Bookmarks.Add("BIBLIOGRAFIA_REFERENCIAS_FINAL", $rng) | Out-Null
      }
      Write-Output ("ATUALIZADO:" + $upds.Count)
    `;
    await new Promise((resolve, reject) => {
      execFile(
        'powershell',
        ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psAplicar],
        { timeout: 10000, env: { ...process.env, BIB_UPDS_B64: updB64, BIB_TEXT_B64: bibB64 } },
        (err) => {
          if (err) return reject(err);
          resolve();
        }
      );
    });

    if (janela && !janela.isDestroyed()) {
      janela.webContents.send('bib:atualizado');
    }
    return {
      ok: true,
      documentoAtivoNome: nomeDocWord,
      totalCamposAtualizados: atualizacoes.length,
      totalReferencias: filtradasBib.length,
    };
  });

  h('word:inserirBibliografiaWordAtivo', async ({ escopo = 'citadas', estilo, idioma }) => {
    const b = exigirBiblioteca();
    const filtradas = [...b.refs.values()].filter((r) =>
      escopo === 'citadas' ? r.status === 'citada' : r.status === 'consultada'
    );
    if (!filtradas.length) {
      throw new Error(
        escopo === 'citadas'
          ? 'Nenhuma obra está marcada como Citada ainda.'
          : 'Nenhuma obra está marcada apenas como Consultada.'
      );
    }
    const f = citacoes.formatar({
      itens: filtradas.map((r) => r.csl).filter(Boolean),
      estiloId: estilo || cfg.estilo,
      idioma: idioma || cfg.idioma,
      raizBiblioteca: b.raiz,
    });
    const textoPlano = (f.entradas || [])
      .map((h) =>
        String(h || '')
          .replace(/<[^>]+>/g, '')
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/&nbsp;/g, ' ')
          .trim()
      )
      .filter(Boolean)
      .join('\r\n\r\n');
    clipboard.writeText(textoPlano);

    let injetadoDireto = false;
    let documentoAtivoNome = '';
    if (process.platform === 'win32' && textoPlano) {
      const tituloSec = escopo === 'citadas' ? 'REFERÊNCIAS' : 'BIBLIOGRAFIA CONSULTADA';
      const marcador =
        escopo === 'citadas' ? 'BIBLIOGRAFIA_REFERENCIAS_FINAL' : 'BIBLIOGRAFIA_CONSULTADA_FINAL';
      const bibB64 = Buffer.from(textoPlano, 'utf8').toString('base64');
      const titB64 = Buffer.from(tituloSec, 'utf8').toString('base64');
      const psScript = `
        $OutputEncoding = [System.Text.Encoding]::UTF8
        try {
          $word = [Runtime.InteropServices.Marshal]::GetActiveObject("Word.Application")
          if ($word.Documents.Count -gt 0) {
            $doc = $word.ActiveDocument
            $bib = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:BIB_TEXT_B64))
            $tit = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:BIB_TIT_B64))
            $marcador = $env:BIB_BOOKMARK
            if ($doc.Bookmarks.Exists($marcador)) {
              $rng = $doc.Bookmarks($marcador).Range
              $rng.Text = $bib
              $doc.Bookmarks.Add($marcador, $rng) | Out-Null
            } else {
              $rng = $doc.Content
              $rng.Collapse(0)
              $rng.InsertParagraphAfter()
              $rng.InsertAfter($tit + "\r\n")
              $rng.Collapse(0)
              $rng.Text = $bib
              $doc.Bookmarks.Add($marcador, $rng) | Out-Null
            }
            Write-Output ("OK:" + $doc.Name)
          }
        } catch {
          Write-Output "NO_WORD"
        }
      `;
      const out = await new Promise((resolve) => {
        execFile(
          'powershell',
          ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript],
          {
            timeout: 6000,
            env: {
              ...process.env,
              BIB_TEXT_B64: bibB64,
              BIB_TIT_B64: titB64,
              BIB_BOOKMARK: marcador,
            },
          },
          (_e, stdout) => {
            resolve(String(stdout || '').trim());
          }
        );
      });
      if (out.startsWith('OK:')) {
        injetadoDireto = true;
        documentoAtivoNome = out.slice(3).trim();
      }
    }

    return {
      ok: true,
      total: filtradas.length,
      injetadoDireto,
      documentoAtivoNome,
    };
  });

  // Auditoria Reversa de Manuscrito (.docx, .pdf, .txt)
  h('audit:escolherArquivo', async () => {
    const r = await dialog.showOpenDialog(janela, {
      title: 'Escolha o seu arquivo (.docx do Word, .pdf ou .txt) com citações e referências',
      properties: ['openFile'],
      filters: [
        { name: 'Manuscrito (Word .docx, PDF, TXT)', extensions: ['docx', 'pdf', 'txt', 'md'] },
      ],
    });
    if (r.canceled || !r.filePaths.length) return null;
    const caminho = r.filePaths[0];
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
      return {
        nome: path.basename(caminho),
        caminho,
        tipo: 'pdf',
        bytes: await fs.promises.readFile(caminho),
      };
    }
    return {
      nome: path.basename(caminho),
      caminho,
      tipo: 'txt',
      texto: await fs.promises.readFile(caminho, 'utf8'),
    };
  });

  h('audit:extrairLayoutPdf', async (caminhoPdf) => {
    return await pythonBridge.extrairLayoutPdfComBackend(caminhoPdf);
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
          await oaBiblioteca.reconciliarLocal(b).catch((e) => console.warn(e.message));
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
    for (const r of refs || []) {
      try {
        if (r.refBibId) {
          const refBib = b.refs.get(r.refBibId);
          if (refBib?.pdf) {
            const origem = b.p('pdfs', refBib.pdf);
            const destino = path.join(pastaDestino, refBib.pdf);
            if (fs.existsSync(origem)) {
              if (!fs.existsSync(destino)) {
                await fs.promises.copyFile(origem, destino);
              }
              copiados++;
              continue;
            }
          }
        }
        const doiOuUrl =
          r.doi || r.doiOficial || r.textoOriginal?.match(/https?:\/\/[^\s)>]+/i)?.[0];
        if (doiOuUrl) {
          const achado = await importadores.localizarUrlPdfAberto({
            doi: r.doi || r.doiOficial,
            titulo: r.tituloOficial || r.tituloBuscado,
            autor: r.primeiroSobrenome,
            ano: r.anoBase,
          });
          if (achado?.urlPdf) {
            const nomeArq = `${r.anoBase || 'artigo'}-${(r.primeiroSobrenome || 'autor').toLowerCase().replace(/[^a-z0-9]/g, '-')}.pdf`;
            const destino = path.join(pastaDestino, nomeArq);
            await importadores.baixarPdfParaArquivo(achado.urlPdf, destino);
            baixados++;
            if (r.refBibId) {
              await b.anexarPdf(r.refBibId, destino);
            }
          }
        }
      } catch (err) {
        erros++;
      }
    }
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

    // Tenta automação Word.Application via PowerShell no Windows para abrir e selecionar o trecho exato na tela
    if (process.platform === 'win32') {
      const queryB64 = Buffer.from(
        trechoCurto.slice(0, 50).replace(/[\r\n]+/g, ' '),
        'utf8'
      ).toString('base64');
      const psScript = `
        $OutputEncoding = [System.Text.Encoding]::UTF8
        try {
          $word = [Runtime.InteropServices.Marshal]::GetActiveObject("Word.Application")
        } catch {
          $word = New-Object -ComObject Word.Application
        }
        $word.Visible = $true
        $alvoFull = [System.IO.Path]::GetFullPath($env:BIB_DOC_PATH)
        $doc = $null
        foreach ($d in $word.Documents) {
          if ($d.FullName -ieq $alvoFull) { $doc = $d; break }
        }
        if (-not $doc) {
          $doc = $word.Documents.Open($alvoFull)
        }
        $doc.Activate()
        $word.Activate()
        $q = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:BIB_QUERY_B64))
        if ($q.Length -gt 5) {
          $rng = $doc.Content
          $rng.Find.ClearFormatting()
          $ok = $rng.Find.Execute($q, $false, $false, $false, $false, $false, $true, 1)
          if ($ok) { $rng.Select(); $word.ActiveWindow.ScrollIntoView($rng, $true) }
        }
      `;
      try {
        await new Promise((resolve) => {
          execFile(
            'powershell',
            ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', psScript],
            {
              timeout: 6000,
              env: { ...process.env, BIB_DOC_PATH: arquivo, BIB_QUERY_B64: queryB64 },
            },
            () => resolve()
          );
        });
        return {
          ok: true,
          trechoCopiado: trechoCurto,
          mensagem: trechoCurto
            ? `Documento aberto no Word com o trecho "${trechoCurto.slice(0, 40)}…" localizado (e copiado no Ctrl+V).`
            : 'Documento aberto no Microsoft Word!',
        };
      } catch {
        // Fallback shell.openPath abaixo
      }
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

  h('updater:baixarInstalar', async () => {
    return await updater.baixarInstalarAtualizacao();
  });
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
        if (!alvo.startsWith(DIST)) return new Response('Proibido', { status: 403 });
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

  app.on('before-quit', (event) => {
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
