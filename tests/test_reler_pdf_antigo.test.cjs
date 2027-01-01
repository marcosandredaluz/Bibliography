/* O próprio artigo na biblioteca não é fonte copiada, mesmo com o título embaralhado. */
const assert = require('assert');
const { semOProprioManuscrito } = require('../electron/audit/auditores/auditor.cjs');

const proprio = { titulo: 'A Modular Pipeline for Oncology Real-World Data', doi: '10.2196/65681' };
const outro = { titulo: 'Another Long Enough Title About Registries', doi: '10.2196/58548' };
const ids = (texto) => semOProprioManuscrito([proprio, outro], texto).map((a) => a.doi);

// DOI na folha de rosto identifica o próprio artigo
assert.deepStrictEqual(ids('Modular for Oncology\n\ndoi: 10.2196/65681\n\nIntroduction\n\nx'), [
  outro.doi,
]);
// DOI citado depois da introdução ou nas referências continua sendo fonte
assert.strictEqual(ids('Tese\n\nIntroduction\n\nver 10.2196/65681').length, 2);
assert.strictEqual(ids('Tese\n\nReferências\n\n1. X. doi: 10.2196/65681').length, 2);
// DOI mais longo que apenas começa igual não conta
assert.strictEqual(ids('Tese doi: 10.2196/656812').length, 2);
// Título inteiro na abertura continua valendo
assert.deepStrictEqual(ids(`${proprio.titulo}\n\nTexto`), [outro.doi]);
console.log('ok');
