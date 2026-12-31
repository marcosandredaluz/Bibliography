// Ponte segura entre a interface (React) e o processo principal.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const chamar = async (canal, ...args) => {
  const r = await ipcRenderer.invoke(canal, ...args);
  if (!r.ok) throw new Error(r.erro);
  return r.dados;
};

contextBridge.exposeInMainWorld('api', {
  config: {
    obter: () => chamar('config:obter'),
    definir: (patch) => chamar('config:definir', patch),
    tokenLocal: () => chamar('config:tokenLocal'),
    definirBiblioteca: (caminho, nome) => chamar('config:definirBiblioteca', caminho, nome),
    projetosRecentes: () => chamar('config:projetosRecentes'),
    alternarProjeto: (caminho, nome) => chamar('config:alternarProjeto', caminho, nome),
    criarNovoProjeto: (nome, pastaBase) => chamar('config:criarNovoProjeto', nome, pastaBase),
    removerProjetoRecente: (caminho) => chamar('config:removerProjetoRecente', caminho),
  },
  dialogo: {
    escolherPasta: () => chamar('dialogo:escolherPasta'),
    escolherPdfs: () => chamar('dialogo:escolherPdfs'),
    escolherPastaComPdfs: () => chamar('dialogo:escolherPastaComPdfs'),
  },
  artigos: {
    status: () => chamar('artigos:status'),
    atualizarTodos: () => chamar('artigos:atualizarTodos'),
  },
  bib: {
    estado: () => chamar('bib:estado'),
    criar: (dados) => chamar('bib:criar', dados),
    atualizar: (id, patch) => chamar('bib:atualizar', id, patch),
    excluir: (ids) => chamar('bib:excluir', ids),
    porDoi: (doi) => chamar('bib:porDoi', doi),
    anexarPdf: (id, origem) => chamar('bib:anexarPdf', id, origem),
    lerArquivo: (caminho) => chamar('bib:lerArquivo', caminho),
    abrirPdf: (id) => chamar('bib:abrirPdf', id),
    mostrarPdf: (id) => chamar('bib:mostrarPdf', id),
    abrirPasta: (sub) => chamar('bib:abrirPasta', sub),
    salvarColecoes: (c) => chamar('bib:salvarColecoes', c),
    lerPdfBytes: (id) => chamar('bib:lerPdfBytes', id),
    lerGrifos: (id) => chamar('bib:lerGrifos', id),
    salvarGrifos: (id, g) => chamar('bib:salvarGrifos', id, g),
    mesclar: (idPrincipal, idsDup) => chamar('bib:mesclar', idPrincipal, idsDup),
    sincronizarWord: (d) => chamar('bib:sincronizarWord', d),
    padronizarNomesPdfs: () => chamar('bib:padronizarNomesPdfs'),
    verificarIntegridade: () => chamar('bib:verificarIntegridade'),
    definirCitekey: (id, citekey, fixa = true) =>
      chamar('bib:definirCitekey', { id, citekey, fixa }),
    regenerarCitekeys: (opts) => chamar('bib:regenerarCitekeys', opts),
    robSugerir: (opts) => chamar('bib:robSugerir', opts),
    robConfirmar: (opts) => chamar('bib:robConfirmar', opts),
    robHistorico: () => chamar('bib:robHistorico'),
    detectarNovosPDFs: () => chamar('bib:detectarNovosPDFs'),
    moverCopiasParaLixeira: (nomes) => chamar('bib:moverCopiasParaLixeira', nomes),
    aoAtualizar: (cb) => {
      const fn = () => cb();
      ipcRenderer.on('bib:atualizado', fn);
      return () => ipcRenderer.removeListener('bib:atualizado', fn);
    },
    aoAtualizadaExterna: (cb) => {
      const fn = (_e, info) => cb(info);
      ipcRenderer.on('biblioteca:atualizada', fn);
      return () => ipcRenderer.removeListener('biblioteca:atualizada', fn);
    },
  },
  imp: {
    escolherEImportar: (st) => chamar('imp:escolherEImportar', st),
    exportarArquivo: (opts) => chamar('imp:exportarArquivo', opts),
  },
  meta: {
    doi: (doi) => chamar('meta:doi', doi),
    pmid: (pmid) => chamar('meta:pmid', pmid),
    isbn: (isbn) => chamar('meta:isbn', isbn),
    buscar: (q) => chamar('meta:buscar', q),
    resolverIds: (opts) => chamar('meta:resolverIds', opts),
    buscarPdfAberto: (id) => chamar('meta:buscarPdfAberto', id),
    redeCitacoes: (id) => chamar('meta:redeCitacoes', id),
    gerarInsights: (opts) => chamar('meta:gerarInsights', opts),
    gerarInsightsLote: (opts) => chamar('meta:gerarInsightsLote', opts),
  },
  word: {
    info: () => chamar('word:info'),
    mostrarManifesto: () => chamar('word:mostrarManifesto'),
    abrirPastaVba: () => chamar('word:abrirPastaVba'),
    modoTopo: (ativo) => chamar('word:modoTopo', ativo),
    statusExtensao: () => chamar('word:statusExtensao'),
    compilarEInstalarDotm: () => chamar('word:compilarEInstalarDotm'),
    escolherEInstalarDotm: () => chamar('word:escolherEInstalarDotm'),
    removerExtensaoWord: () => chamar('word:removerExtensaoWord'),
    alternarAtalhoGlobal: (ativo) => chamar('word:alternarAtalhoGlobal', ativo),
    abrirSeletorRapido: () => chamar('word:abrirSeletorRapido'),
    responderSeletorCitacao: (dados) => chamar('word:responderSeletorCitacao', dados),
    atualizarCamposWordAtivo: (opts) => chamar('word:atualizarCamposWordAtivo', opts),
    aoAbrirSeletorCitacao: (cb) => {
      const fn = (_e, dados) => cb(dados);
      ipcRenderer.on('word:abrirSeletorCitacao', fn);
      return () => ipcRenderer.removeListener('word:abrirSeletorCitacao', fn);
    },
    extrairReferenciasDocx: (caminhoDocx) => chamar('word:extrairReferenciasDocx', caminhoDocx),
    importarExtraidas: (opts) => chamar('word:importarExtraidas', opts),
    inserirCitacaoWordAtivo: (opts) => chamar('word:inserirCitacaoWordAtivo', opts),
    inserirBibliografiaWordAtivo: (opts) => chamar('word:inserirBibliografiaWordAtivo', opts),
    exportarPacoteSubmissao: (opts) => chamar('word:exportarPacoteSubmissao', opts),
  },
  audit: {
    escolherArquivo: () => chamar('audit:escolherArquivo'),
    extrairLayoutPdf: (caminhoPdf) => chamar('audit:extrairLayoutPdf', caminhoPdf),
    executar: (opts) => chamar('audit:executar', opts),
    cancelar: () => chamar('audit:cancelar'),
    baixarPdfsParaPasta: (opts) => chamar('audit:baixarPdfsParaPasta', opts),
    cirurgiaDocx: (opts) => chamar('audit:cirurgiaDocx', opts),
    abrirNoWord: (opts) => chamar('audit:abrirNoWord', opts),
    exportarDocxComentarios: (opts) => chamar('audit:exportarDocxComentarios', opts),
    gerarLaudoPericial: (opts) => chamar('audit:gerarLaudoPericial', opts),
    listarDecisoesEditoriais: () => chamar('audit:listarDecisoesEditoriais'),
    salvarDecisaoEditorial: (dados) => chamar('audit:salvarDecisaoEditorial', dados),
    removerDecisaoEditorial: (hash) => chamar('audit:removerDecisaoEditorial', { hash }),
    executarPreflightEditorial: (opts) => chamar('audit:executarPreflightEditorial', opts),
    aoProgresso: (cb) => {
      const fn = (_e, dados) => cb(dados);
      ipcRenderer.on('audit:progresso', fn);
      return () => ipcRenderer.removeListener('audit:progresso', fn);
    },
  },
  mendeley: {
    lerCaderno: () => chamar('bib:lerCaderno'),
    salvarCaderno: (p) => chamar('bib:salvarCaderno', p),
    listarPdfsDownloads: () => chamar('dialogo:listarPdfsDownloads'),
  },
  busc: {
    catalogo: () => chamar('busc:catalogo'),
    salvarCatalogo: (d) => chamar('busc:salvarCatalogo', d),
    contar: (contador, q, opcoes) => chamar('busc:contar', contador, q, opcoes),
    resultados: (fonte, q, opcoes) => chamar('busc:resultados', fonte, q, opcoes),
    resultadosPaginados: (fonte, q, opcoes) => chamar('busc:resultadosPaginados', fonte, q, opcoes),
    historico: () => chamar('busc:historico'),
    salvarBusca: (b) => chamar('busc:salvarBusca', b),
    excluirBusca: (id) => chamar('busc:excluirBusca', id),
    abrir: (url, usarProxy) => chamar('busc:abrir', { url, usarProxy }),
  },
  zotero: {
    verificar: () => chamar('zotero:verificar'),
    consultar: (identificador, tipo) => chamar('zotero:consultar', identificador, tipo),
    traduzir: (referencia) => chamar('zotero:traduzir', referencia),
    configurar: (configZotero) => chamar('zotero:config', configZotero),
  },
  cofre: {
    disponivel: () => chamar('cofre:disponivel'),
    listar: () => chamar('cofre:listar'),
    salvar: (id, d) => chamar('cofre:salvar', id, d),
    remover: (id) => chamar('cofre:remover', id),
    revelar: (id) => chamar('cofre:revelar', id),
    copiarSenha: (id) => chamar('cofre:copiarSenha', id),
  },
  cit: {
    estilos: () => chamar('cit:estilos'),
    buscarOnline: (q) => chamar('cit:buscarOnline', q),
    instalarOnline: (id) => chamar('cit:instalarOnline', id),
    importarCsl: () => chamar('cit:importarCsl'),
    formatar: (opts) => chamar('cit:formatar', opts),
    copiar: (opts) => chamar('cit:copiar', opts),
  },
  sistema: {
    abrirLink: (url) => chamar('sistema:abrirLink', url),
    copiarTexto: (t) => chamar('sistema:copiarTexto', t),
    caminhoDoArquivo: (file) => webUtils.getPathForFile(file),
  },
  versao: {
    obterInfo: () => ({
      app: ipcRenderer.sendSync('versao:app'),
      electron: process.versions.electron,
      node: process.versions.node,
      chrome: process.versions.chrome,
      v8: process.versions.v8,
      plataforma: process.platform,
      arquitetura: process.arch,
    }),
  },
  updater: {
    verificar: () => chamar('updater:verificar'),
    baixarInstalar: () => chamar('updater:baixarInstalar'),
    aoProgresso: (cb) => {
      const fn = (_e, info) => cb(info);
      ipcRenderer.on('updater:progresso', fn);
      return () => ipcRenderer.removeListener('updater:progresso', fn);
    },
  },
});
