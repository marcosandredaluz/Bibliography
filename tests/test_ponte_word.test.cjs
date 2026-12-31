/**
 * Ponte do Word: pedidos como a macro os envia, numeração conjunta e lista sem códigos HTML.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Biblioteca } = require('../electron/core/library.cjs');
const { iniciarServidorWord, localizadorDeParagrafos } = require('../electron/word/wordServer.cjs');

const obra = (family, title, ano) => ({
  type: 'article-journal',
  title,
  author: [{ family, given: 'J' }],
  issued: { 'date-parts': [[ano]] },
  'container-title': 'Rev',
  URL: 'https://exemplo.org/a',
});

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-ponte-'));
  const b = new Biblioteca(dir);
  await b.iniciar();
  const ids = [];
  for (const csl of [
    obra('Silva', 'Primeiro', 2020),
    obra('Silva', 'Segundo', 2020),
    obra('Souza', 'Terceiro', 2021),
  ]) {
    ids.push((await b.criar({ csl })).id);
  }
  const { srv: servidor } = iniciarServidorWord({
    obterBiblioteca: () => b,
    obterConfig: () => ({ estilo: 'vancouver', idioma: 'pt-BR' }),
    porta: 0,
  });
  if (!servidor.listening) await new Promise((r) => servidor.once('listening', r));
  const url = `http://127.0.0.1:${servidor.address().port}`;
  // A macro grava o corpo com marca BOM, e o Word deixa caracteres de controle no texto
  const enviar = async (rota, corpo) => {
    const r = await fetch(url + rota, { method: 'POST', body: '\ufeff' + corpo });
    assert.strictEqual(r.status, 200, `${rota}: ${r.status}`);
    return r.json();
  };

  const campo = (idx, id) => ({ idx, codigo: `ADDIN BIBLIOGRAFIA_ITEM id=${id}` });
  const lote = (estilo) =>
    enviar(
      '/api/word/atualizar-lote-campos',
      JSON.stringify({ estilo, campos: [campo(1, ids[2]), campo(2, ids[0]), campo(3, ids[1])] })
    );
  const textos = (r) => r.atualizados.map((a) => a.citacaoTexto);
  assert.deepStrictEqual(textos(await lote('vancouver')), ['[1]', '[2]', '[3]']);
  const [, a, letraB] = textos(await lote('associacao-brasileira-de-normas-tecnicas'));
  assert(/2020a/.test(a) && /2020b/.test(letraB), `letras de desempate: ${a} ${letraB}`);

  const lista = await (await fetch(`${url}/api/word/gerar-bibliografia`)).text();
  assert(lista.indexOf('Terceiro') < lista.indexOf('Primeiro'), 'lista na ordem do texto');
  assert(!/&#\d+;|&lt;|<i>/.test(lista), 'lista sem códigos HTML');

  const auditoria = await enviar(
    '/api/word/auditar',
    '{"modulo":"chamadas","texto":"Introdução\\nTexto\u0007 de abertura.\\nO estudo mostra isso (LIMA, 2019).\\nREFERÊNCIAS\\nSOUZA, J. Terceiro. Rev, 2021."}'
  );
  const orfa = auditoria.alertas.find((x) => /LIMA/.test(x.mensagem));
  assert.strictEqual(orfa?.paragrafo, 3, JSON.stringify(auditoria.alertas));

  // O auditor emenda a tabela seguinte sem os números: a citação ainda é localizada
  const onde = localizadorDeParagrafos('Título\nA frase cita (SILVA, 2020)\n100\nExames');
  assert.strictEqual(onde('A frase cita (SILVA, 2020) Exames', '(SILVA, 2020)'), 2);
  assert.strictEqual(onde('Frase inexistente'), 0);

  // O editor de macros do Word só aceita o módulo em Windows-1252 com CRLF
  const bas = fs.readFileSync(
    path.join(__dirname, '../resources/word-vba-integration/Bibliografia.bas'),
    'latin1'
  );
  assert(!/Ã[£§©¡ª]|ï»¿/.test(bas), 'macro gravada em UTF-8');
  assert(!/[^\r]\n/.test(bas), 'macro sem CRLF');

  await new Promise((r) => servidor.close(r) || servidor.closeAllConnections?.());
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✓ Ponte do Word');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
