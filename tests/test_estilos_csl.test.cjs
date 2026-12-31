'use strict';

// Instalação de estilos do repositório oficial (sem rede: fetch simulado)
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { instalarEstiloOnline } = require('../electron/analysis/citations/citations.cjs');

const BASE = 'https://raw.githubusercontent.com/citation-style-language/styles/master/';
const REPOSITORIO = {
  'proprio.csl': '<style><info><title>Estilo próprio</title></info></style>',
  'dependent/revista.csl':
    '<style><info><title>Revista $1 de Saúde</title>' +
    '<link href="http://www.zotero.org/styles/proprio" rel="independent-parent"/></info></style>',
  'dependent/orfao.csl':
    '<style><info><title>Órfão</title>' +
    '<link href="http://www.zotero.org/styles/sumiu" rel="independent-parent"/></info></style>',
};

async function main() {
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const xml = REPOSITORIO[url.replace(BASE, '')];
    return { ok: Boolean(xml), status: xml ? 200 : 404, text: async () => xml };
  };
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'estilos-'));
  const gravado = (id) => fs.readFileSync(path.join(raiz, 'estilos', `${id}.csl`), 'utf8');
  try {
    assert.strictEqual((await instalarEstiloOnline('proprio', raiz)).nome, 'Estilo próprio');

    // Dependente: vem da subpasta, com o conteúdo do estilo-pai e o próprio título
    const revista = await instalarEstiloOnline('revista', raiz);
    assert.strictEqual(revista.nome, 'Revista $1 de Saúde');
    assert.doesNotMatch(gravado('revista'), /independent-parent/);

    // Sem o pai o estilo não formata nada: não pode ser gravado
    await assert.rejects(instalarEstiloOnline('orfao', raiz), /não existe no repositório/);
    await assert.rejects(instalarEstiloOnline('inventado', raiz), /não existe no repositório/);
    assert.deepStrictEqual(fs.readdirSync(path.join(raiz, 'estilos')).sort(), [
      'proprio.csl',
      'revista.csl',
    ]);
    console.log('OK test_estilos_csl');
  } finally {
    globalThis.fetch = fetchOriginal;
    fs.rmSync(raiz, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
