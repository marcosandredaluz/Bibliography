/**
 * Lista de projetos: abrir um projeto cria as subpastas da biblioteca, então só entram na lista
 * pastas que já são bibliotecas do app. Uma pasta comum chamada "TCC" ou "Mestrado" fica de fora.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'projetos-'));
const criar = (...p) => {
  const pasta = path.join(raiz, ...p);
  fs.mkdirSync(pasta, { recursive: true });
  return pasta;
};
const nuvem = criar('nuvem');
const comum = criar('nuvem', 'Mestrado');
const biblioteca = criar('nuvem', 'TCC');
criar('nuvem', 'TCC', 'referencias');
const atual = criar('atual');
fs.writeFileSync(path.join(raiz, 'config.json'), JSON.stringify({ libraryPath: atual }));
process.env.OneDrive = nuvem;

const carregar = Module._load;
Module._load = (pedido, ...resto) =>
  pedido === 'electron' ? { app: { getPath: () => raiz } } : carregar(pedido, ...resto);
const { obterProjetosRecentes, sugestoesDePasta } = require('../electron/core/config.cjs');
Module._load = carregar;

try {
  const caminhos = obterProjetosRecentes().map((p) => p.caminho);
  assert.ok(caminhos.includes(atual), 'o projeto aberto deve estar na lista');
  assert.ok(caminhos.includes(biblioteca), 'biblioteca existente na nuvem deve ser oferecida');
  assert.ok(!caminhos.includes(comum), 'pasta comum não pode ser oferecida como projeto');
  assert.ok(!caminhos.includes(path.join(nuvem, 'Bibliografia')), 'pasta inexistente na lista');

  // A tela inicial continua sugerindo a pasta padrão da nuvem para uma biblioteca nova
  assert.strictEqual(sugestoesDePasta()[0].caminho, path.join(nuvem, 'Bibliografia'));
  assert.ok(!fs.existsSync(path.join(nuvem, 'Bibliografia')), 'sugerir não pode criar a pasta');
  console.log('OK test_projetos_sugeridos');
} finally {
  fs.rmSync(raiz, { recursive: true, force: true });
}
