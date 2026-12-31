'use strict';

/**
 * Fase 6 - Passo 1: Exportação SVG/PNG dos gráficos RoB 2 / ROBINS-I.
 *
 * TDD: teste primeiro, implementação depois.
 *
 * O componente RiskOfBiasPanel renderiza SVGs inline (Traffic Light Plot e Summary Bar).
 * Esta fase adiciona botões de download para arquivo .svg e .png.
 *
 * Requisitos:
 * 1. Serialização de elemento SVG para string (data URI .svg)
 * 2. Renderização de SVG em canvas para exportar .png
 * 3. Botões de download funcionais quando houver estudos avaliados
 * 4. Sem download quando não há estudos avaliados (estado vazio)
 */

const assert = require('assert');
const fs = require('fs');
const vm = require('vm');

async function runTests() {
  console.log('=== Fase 6 Passo 1: Exportação SVG/PNG dos gráficos RoB ===');

  // ------------------------------------------------------------------
  // 1. Módulo de exportação existe e expõe API esperada
  // ------------------------------------------------------------------
  let exportMod;
  try {
    exportMod = require('./../src/lib/export/exportar_robsvg.cjs');
  } catch (e) {
    console.error('Módulo src/lib/exportar_robsvg.cjs ainda não implementado:', e.message);
    process.exit(1);
  }

  assert.strictEqual(
    typeof exportMod.serializarSvg,
    'function',
    'serializarSvg deve ser uma função'
  );
  assert.strictEqual(typeof exportMod.exportarPng, 'function', 'exportarPng deve ser uma função');
  assert.strictEqual(
    typeof exportMod.gerarDownloadUrl,
    'function',
    'gerarDownloadUrl deve ser uma função'
  );
  console.log('✓ 1. API de exportação RoB SVG/PNG exposta');

  // ------------------------------------------------------------------
  // 2. Serialização de elemento SVG → string válida (mock de elemento DOM)
  // ------------------------------------------------------------------
  const svgMock = {
    outerHTML:
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="100" height="100" fill="red"/></svg>',
  };

  const serializado = exportMod.serializarSvg(svgMock);
  assert.strictEqual(typeof serializado, 'string', 'serializarSvg deve retornar string');
  assert(serializado.includes('<svg'), 'SVG serializado deve conter tag <svg');
  assert(
    serializado.includes('xmlns="http://www.w3.org/2000/svg"'),
    'SVG serializado deve conter namespace xmlns'
  );
  console.log('✓ 2. Serialização de elemento SVG produz string válida');

  // ------------------------------------------------------------------
  // 3. gerarDownloadUrl retorna data URI com MIME correto
  // ------------------------------------------------------------------
  const urlSvg = exportMod.gerarDownloadUrl(serializado, 'image/svg+xml');
  assert.strictEqual(typeof urlSvg, 'string', 'gerarDownloadUrl deve retornar string');
  assert(
    urlSvg.startsWith('data:image/svg+xml'),
    'Data URI SVG deve começar com data:image/svg+xml'
  );
  const urlPng = exportMod.gerarDownloadUrl(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'image/png'
  );
  assert(urlPng.startsWith('data:image/png'), 'Data URI PNG deve começar com data:image/png');
  console.log('✓ 3. gerarDownloadUrl produz data URIs com MIME correto');

  // ------------------------------------------------------------------
  // 4. exportarPng: converte SVG string para data URI PNG (via canvas do navegador)
  // ------------------------------------------------------------------
  // Em Node sem canvas, a função deve degradar elegantemente (ok: false + erro)
  // ou tentar canvas quando disponível no navegador.
  const resultadoPng = await exportMod.exportarPng(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
    10,
    10
  );
  assert(
    typeof resultadoPng === 'object' && resultadoPng !== null,
    'exportarPng deve retornar objeto'
  );
  assert(typeof resultadoPng.ok === 'boolean', 'exportarPng deve reportar ok como booleano');
  if (!resultadoPng.ok) {
    assert(typeof resultadoPng.erro === 'string', 'Quando falhar, deve conter mensagem de erro');
  }
  console.log('✓ 4. exportarPng executa sem exceção (ok=', resultadoPng.ok, ')');

  // No navegador não existe Buffer, e o SVG da página não traz o xmlns
  const imagens = [];
  const contexto = {
    module: { exports: {} },
    btoa,
    unescape,
    encodeURIComponent,
    HTMLCanvasElement: class {},
    Image: class {
      set src(url) {
        imagens.push(url);
        this.onload();
      }
    },
    document: {
      createElement: () => ({
        getContext: () => ({ fillRect() {}, drawImage() {} }),
        toDataURL: () => 'data:image/png;base64,AAAA',
      }),
    },
  };
  vm.runInNewContext(
    fs.readFileSync(require.resolve('../src/lib/export/exportar_robsvg.cjs'), 'utf8'),
    contexto
  );
  const navegador = contexto.module.exports;
  const daPagina = navegador.serializarSvg({
    outerHTML: '<svg viewBox="0 0 40 20" width="100%"><text>São João</text></svg>',
  });
  const png = await navegador.exportarPng(daPagina, 40, 20);
  assert.strictEqual(png.ok, true, png.erro);
  const enviado = Buffer.from(imagens[0].split(',')[1], 'base64').toString('utf8');
  assert.match(enviado, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(enviado, /width="40" height="20"/);
  assert.match(enviado, /São João/);
  console.log('✓ 4b. PNG é gerado no navegador (sem Buffer) e o SVG vale como arquivo');

  // ------------------------------------------------------------------
  // 5. Não há dependência de código externo não permitido
  // ------------------------------------------------------------------
  const fonte = fs.readFileSync(require.resolve('../src/lib/export/exportar_robsvg.cjs'), 'utf8');
  assert(!/html2canvas/i.test(fonte), 'Não deve depender de html2canvas (peso desnecessário)');
  assert(
    !/require\(['"]canvas['"]\)/i.test(fonte),
    'Não deve importar canvas do Node (usa API do navegador)'
  );
  console.log('✓ 5. Sem dependências externas proibidas');

  console.log('TODOS OS TESTES DE EXPORTAÇÃO ROB SVG/PNG PASSARAM!');
}

runTests().catch((err) => {
  console.error('FALHOU:', err);
  process.exit(1);
});
