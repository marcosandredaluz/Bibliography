'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const { recurso, DIR_BACKEND } = require('../electron/core/caminhos.cjs');
const { nomePdfSeguro, nomeSimples, exigirPdf } = require('../electron/core/acesso_arquivos.cjs');
const { Biblioteca } = require('../electron/core/library.cjs');
const { processarRequisicaoClip } = require('../electron/api/clipperRoute.cjs');
const metadata = require('../electron/core/metadata.cjs');
const citacoes = require('../electron/analysis/citations/citations.cjs');

// updater.cjs importa "electron", que não existe fora do app
const carregar = Module._load;
Module._load = (pedido, ...resto) => (pedido === 'electron' ? {} : carregar(pedido, ...resto));
const { conferirSha256 } = require('../electron/core/updater.cjs');
Module._load = carregar;

(async () => {
  // Recursos apontam para pastas que existem
  for (const p of ['estilos', 'locales', 'web-clipper', 'word-addin', 'word-vba-integration']) {
    assert.ok(fs.existsSync(recurso(p)), `recurso ausente: ${p}`);
  }
  assert.ok(fs.existsSync(path.join(DIR_BACKEND, 'app', 'main.py')));
  assert.ok(citacoes.listarEstilos().length > 10, 'estilos de citação não carregados');

  assert.ok(nomePdfSeguro('2025-silva.pdf'));
  for (const ruim of ['..\\..\\x.pdf', '../x.pdf', 'C:x.pdf', 'x.exe', '']) {
    assert.ok(!nomePdfSeguro(ruim), ruim);
  }
  assert.ok(!nomeSimples('..'));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-urg-'));
  const falso = path.join(dir, 'segredo.pdf');
  fs.writeFileSync(falso, 'isto não é um PDF');
  await assert.rejects(exigirPdf(falso));
  fs.writeFileSync(falso, '%PDF-1.4\n');
  assert.strictEqual(await exigirPdf(falso), falso);

  const bib = new Biblioteca(path.join(dir, 'lib'));
  for (const sub of ['referencias', 'pdfs', 'grifos', 'lixeira']) {
    fs.mkdirSync(path.join(dir, 'lib', sub), { recursive: true });
  }
  await assert.rejects(bib.salvarGrifos('..\\fora', []));
  await assert.rejects(bib.criar({ csl: { title: 'Obra' }, pdf: '..\\fora.pdf' }));

  // Captura de página grava a referência
  const res = await processarRequisicaoClip(
    { source_url: 'https://exemplo.org/pagina', title: 'Página capturada' },
    { bib, metadata }
  );
  assert.strictEqual(res.dedupe_status, 'created');
  assert.ok(bib.refs.has(res.reference_id));

  const exe = path.join(dir, 'i.exe');
  fs.writeFileSync(exe, 'abc');
  const sha = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  assert.strictEqual(await conferirSha256(exe, `sha256:${sha}`), true);
  assert.strictEqual(await conferirSha256(exe, `sha256:${'0'.repeat(64)}`), false);
  assert.strictEqual(await conferirSha256(exe, null), false);

  await new Promise((r) => setTimeout(r, 500)); // library.bib é regravado em segundo plano
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  console.log('OK test_urgentes_seguranca');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
