'use strict';

/**
 * src/lib/exportar_robsvg.cjs
 *
 * Utilitários para exportação dos gráficos de Risco de Viés (RoB 2 / ROBINS-I)
 * renderizados pelo RiskOfBiasPanel.jsx.
 *
 * Fornece:
 *   - serializarSvg(elemento): transforma um elemento SVG do DOM em string XML.
 *   - gerarDownloadUrl(conteudo, mimeType): cria data URI para download.
 *   - exportarPng(svgString, width, height): renderiza SVG em <canvas> e retorna
 *     data URI PNG (ou degrada elegantemente sem canvas no ambiente Node).
 *
 * Regras:
 *   - Nunca depende de bibliotecas externas de captura de canvas (peso desnecessário).
 *   - Nunca importa canvas do Node; usa a API do navegador quando disponível.
 *   - Degradação elegante: sem exceções quando canvas não existe.
 */

function serializarSvg(elemento) {
  if (!elemento) return '';
  // eslint-disable-next-line no-underscore-dangle
  if (typeof elemento.outerHTML === 'string') {
    return elemento.outerHTML;
  }
  if (typeof XMLSerializer !== 'undefined' && elemento instanceof Element) {
    return new XMLSerializer().serializeToString(elemento);
  }
  return String(elemento);
}

function gerarDownloadUrl(conteudo, mimeType) {
  if (!conteudo || typeof conteudo !== 'string') return '';
  const base64 =
    typeof btoa !== 'undefined'
      ? btoa(unescape(encodeURIComponent(conteudo)))
      : Buffer.from(conteudo).toString('base64');
  return `data:${mimeType};base64,${base64}`;
}

async function exportarPng(svgString, width, height) {
  if (!svgString) {
    return { ok: false, erro: 'svgString ausente' };
  }

  // No navegador: renderiza SVG em <canvas> e exporta PNG.
  if (typeof document !== 'undefined' && typeof HTMLCanvasElement !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Number(width) || 300;
      canvas.height = Number(height) || 200;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { ok: false, erro: 'contexto 2D do canvas indisponível' };
      }

      const img = new Image();
      const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svgString).toString('base64')}`;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = dataUrl;
      });

      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngDataUrl = canvas.toDataURL('image/png');
      return { ok: true, dataUrl: pngDataUrl };
    } catch (erro) {
      return {
        ok: false,
        erro: erro && erro.message ? erro.message : String(erro),
      };
    }
  }

  // Ambiente sem canvas (Node.js): degrada elegante.
  return { ok: false, erro: 'canvas indisponível neste ambiente' };
}

module.exports = {
  serializarSvg,
  gerarDownloadUrl,
  exportarPng,
};
