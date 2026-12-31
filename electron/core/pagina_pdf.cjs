'use strict';

/** Salva em PDF uma página pública (lei, portaria, página de órgão oficial) e devolve o texto dela. */

const fs = require('fs');
const { BrowserWindow, session } = require('electron');
const { enderecoPublico } = require('../search/localizar_original.cjs');

const TEMPO_MS = 25000;
let fila = Promise.resolve();
let sessaoIsolada = null;

/** Sessão só em memória, sem permissões, sem downloads e sem acesso à rede interna. */
function obterSessao() {
  if (sessaoIsolada) return sessaoIsolada;
  sessaoIsolada = session.fromPartition('paginas-publicas');
  sessaoIsolada.setPermissionRequestHandler((_wc, _permissao, responder) => responder(false));
  sessaoIsolada.setPermissionCheckHandler(() => false);
  sessaoIsolada.on('will-download', (evento) => evento.preventDefault());
  sessaoIsolada.webRequest.onBeforeRequest((pedido, responder) => {
    const interno = /^(?:data|blob|about):/i.test(pedido.url);
    responder({ cancel: !interno && !enderecoPublico(pedido.url) });
  });
  return sessaoIsolada;
}

async function imprimir(url, destino) {
  const janela = new BrowserWindow({
    show: false,
    width: 1100,
    height: 1400,
    webPreferences: {
      session: obterSessao(),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      images: true,
    },
  });
  const wc = janela.webContents;
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-prevent-unload', (evento) => evento.preventDefault());
  let relogio = null;
  try {
    const limite = new Promise((_, falhar) => {
      relogio = setTimeout(() => falhar(new Error('A página demorou demais')), TEMPO_MS);
    });
    const trabalho = (async () => {
      await wc.loadURL(url);
      await new Promise((r) => setTimeout(r, 800));
      const texto = await wc.executeJavaScript('document.body ? document.body.innerText : ""');
      const pdf = await wc.printToPDF({ pageSize: 'A4', printBackground: false });
      return { texto: String(texto || ''), pdf };
    })();
    trabalho.catch(() => {});
    const { texto, pdf } = await Promise.race([trabalho, limite]);
    await fs.promises.writeFile(destino, pdf);
    return texto.slice(0, 150000);
  } finally {
    clearTimeout(relogio);
    if (!janela.isDestroyed()) janela.destroy();
  }
}

/** Uma página por vez, para não pesar na máquina. */
function salvarPaginaEmPdf(url, destino) {
  if (!enderecoPublico(url)) return Promise.reject(new Error('Endereço recusado'));
  const vez = fila.then(() => imprimir(url, destino));
  fila = vez.catch(() => {});
  return vez;
}

module.exports = { salvarPaginaEmPdf };
