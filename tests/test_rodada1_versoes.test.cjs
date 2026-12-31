/**
 * Rodada 1, item A6: versão única do produto em todos os metadados.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const ler = (f) => fs.readFileSync(path.join(raiz, f), 'utf8');
const versao = JSON.parse(ler('package.json')).version;
assert.match(versao, /^\d+\.\d+\.\d+$/);

const checagens = [
  ['README.md', new RegExp(`\\(\`v${versao.replace(/\./g, '\\.')}\`\\)`)],
  ['README_pt.md', new RegExp(`\\(\`v${versao.replace(/\./g, '\\.')}\`\\)`)],
  ['pyproject.toml', new RegExp(`^version = "${versao.replace(/\./g, '\\.')}"`, 'm')],
  ['CITATION.cff', new RegExp(`^version: ${versao.replace(/\./g, '\\.')}`, 'm')],
  ['backend/app/main.py', new RegExp(`version="${versao.replace(/\./g, '\\.')}"`)],
  [
    'src/components/sistema/SystemVersionModal.jsx',
    new RegExp(`app: '${versao.replace(/\./g, '\\.')}'`),
  ],
];
for (const [arq, re] of checagens) {
  assert.match(ler(arq), re, `${arq} deve declarar a versão ${versao}`);
}
const cz = ler('pyproject.toml').match(/\[tool\.commitizen\][\s\S]*?version = "([^"]+)"/);
assert(cz && cz[1] === versao, `[tool.commitizen] deve declarar ${versao}`);
console.log(`🎉 VERSÃO ${versao} CONSISTENTE EM TODOS OS METADADOS!`);
