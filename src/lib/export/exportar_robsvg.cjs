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

const ESCALA_PNG = 3; // nitidez para impressão

function serializarSvg(elemento) {
  if (!elemento) return '';
  const texto = typeof elemento.outerHTML === 'string' ? elemento.outerHTML : String(elemento);
  // Dentro da página o SVG dispensa o xmlns; num arquivo ou imagem ele é obrigatório
  return /^<svg[^>]*\sxmlns=/.test(texto)
    ? texto
    : texto.replace(/^<svg/, '<svg xmlns="http://www.w3.org/2000/svg"');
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
      const largura = Number(width) || 300;
      const altura = Number(height) || 200;
      const canvas = document.createElement('canvas');
      canvas.width = largura * ESCALA_PNG;
      canvas.height = altura * ESCALA_PNG;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return { ok: false, erro: 'contexto 2D do canvas indisponível' };
      }

      const img = new Image();
      const comMedidas = svgString.replace(
        /^<svg([^>]*?)\swidth="[^"]*"/,
        `<svg$1 width="${largura}" height="${altura}"`
      );
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = gerarDownloadUrl(comMedidas, 'image/svg+xml');
      });

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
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

module.exports = { serializarSvg, gerarDownloadUrl, exportarPng };
