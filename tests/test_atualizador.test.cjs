/**
 * Atualizador de ponta a ponta contra um servidor local que imita o GitHub Releases: consulta,
 * redirecionamento do anexo, download, conferência do SHA-256, confirmação e início do instalador.
 */
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');
const Module = require('module');

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'atualizador-'));
const conteudo = crypto.randomBytes(300000);
const digest = 'sha256:' + crypto.createHash('sha256').update(conteudo).digest('hex');
const iniciados = [];
let resposta = 0;
let perguntas = 0;
let release = {};

const carregar = Module._load;
Module._load = (pedido, ...resto) =>
  pedido === 'electron'
    ? {
        app: { getPath: () => pasta, quit() {} },
        dialog: { showMessageBox: async () => (perguntas++, { response: resposta }) },
      }
    : carregar(pedido, ...resto);
const updater = require('../electron/core/updater.cjs');
Module._load = carregar;
childProcess.spawn = (cmd, args) => {
  iniciados.push({ cmd, args, existe: fs.existsSync(cmd) });
  return { unref() {}, on() {} };
};

const servidor = http.createServer((req, res) => {
  if (req.url.endsWith('/releases/latest')) return res.end(JSON.stringify(release));
  if (req.url === '/anexo') {
    res.writeHead(302, { Location: 'https://exemplo.test/arquivo' });
    return res.end();
  }
  res.writeHead(200, { 'Content-Length': conteudo.length });
  return res.end(conteudo);
});

(async () => {
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  https.get = (url, ...resto) => http.get(base + new URL(url).pathname, ...resto);
  const publicar = (tag, assinatura) => {
    release = {
      tag_name: tag,
      assets: [
        {
          name: 'Bibliografia.Setup.exe',
          browser_download_url: 'https://exemplo.test/anexo',
          digest: assinatura,
        },
      ],
    };
  };
  const baixado = path.join(pasta, 'Bibliografia.Setup.exe');

  assert.strictEqual(updater.VERSAO_ATUAL, require('../package.json').version);
  publicar('v' + updater.VERSAO_ATUAL, digest);
  assert.strictEqual((await updater.verificarAtualizacao()).temAtualizacao, false);

  // Arquivo adulterado ou release sem assinatura: não pergunta, não instala e apaga o download
  for (const assinatura of ['sha256:' + '0'.repeat(64), undefined]) {
    publicar('v99.0.0', assinatura);
    await assert.rejects(updater.baixarInstalarAtualizacao(), /integridade/);
    assert.ok(!fs.existsSync(baixado), 'o arquivo recusado ficou no disco');
  }
  assert.strictEqual(perguntas, 0);
  assert.strictEqual(iniciados.length, 0);

  // Usuário cancela
  publicar('v99.0.0', digest);
  resposta = 1;
  assert.strictEqual((await updater.baixarInstalarAtualizacao()).sucesso, false);
  assert.strictEqual(iniciados.length, 0);
  assert.ok(!fs.existsSync(baixado));

  // Usuário confirma: o progresso é o do download e o instalador é o arquivo conferido
  resposta = 0;
  const progresso = [];
  const r = await updater.baixarInstalarAtualizacao((_etapa, pct) => progresso.push(pct));
  assert.ok(r.sucesso);
  assert.deepStrictEqual(iniciados, [{ cmd: baixado, args: ['/S'], existe: true }]);
  assert.ok(progresso.some((p) => p > 0 && p < 100) && progresso.includes(100), String(progresso));
  console.log('OK test_atualizador');
})()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    servidor.close();
    fs.rmSync(pasta, { recursive: true, force: true });
  });
