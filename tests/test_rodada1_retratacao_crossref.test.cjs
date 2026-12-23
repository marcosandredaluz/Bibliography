/**
 * Rodada 1, item A1: leitura correta dos avisos de atualização do Crossref.
 *
 * Referências:
 * - https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/
 * - https://community.crossref.org/t/deprecating-retraction-watch-annotations-in-the-labs-api/15884
 *
 * No Crossref, o artigo retratado traz o campo `updated-by`; o campo `update-to`
 * aparece no registro do aviso (notice) que aponta para o artigo atualizado.
 */
const assert = require('assert');
const { extrairRetratacaoCrossref } = require('../electron/core/metadata.cjs');

// 1. Artigo retratado, assinalado pelo Retraction Watch via updated-by
const rw = extrairRetratacaoCrossref({
  DOI: '10.1021/am300292v',
  title: ['Some original article'],
  'updated-by': [
    {
      DOI: '10.1021/acsami.9b11759',
      type: 'retraction',
      label: 'Retraction',
      source: 'retraction-watch',
      updated: { 'date-parts': [[2019, 7, 26]] },
      'record-id': '20946',
    },
  ],
});
assert.strictEqual(rw.retratado, true, 'updated-by retraction deve marcar o artigo como retratado');
assert.match(rw.fonte, /Retraction Watch/i, 'a fonte deve indicar Retraction Watch');
assert.strictEqual(rw.atualizacoes.length, 1);
assert.strictEqual(rw.atualizacoes[0].recordId, '20946');
assert.strictEqual(rw.atualizacoes[0].doiAviso, '10.1021/acsami.9b11759');
assert.strictEqual(rw.atualizacoes[0].origem, 'retraction-watch');
assert.strictEqual(rw.atualizacoes[0].data, '2019-07-26');
assert.strictEqual(rw.ehAvisoDeRetratacao, false);
console.log('✓ 1. updated-by (Retraction Watch) detectado com record-id e DOI do aviso.');

// 2. Retratação declarada pela própria editora
const pub = extrairRetratacaoCrossref({
  'updated-by': [
    { DOI: '10.1000/notice.1', type: 'retraction', label: 'Retraction', source: 'publisher' },
  ],
});
assert.strictEqual(pub.retratado, true);
assert.match(pub.fonte, /editora|publisher/i);
console.log('✓ 2. updated-by (editora) detectado.');

// 3. O registro é o próprio AVISO de retratação (update-to): não é artigo retratado
const aviso = extrairRetratacaoCrossref({
  DOI: '10.1177/17588359231172420',
  title: ['Retraction Notice'],
  'update-to': [
    {
      DOI: '10.1177/1758835920922055',
      type: 'retraction',
      label: 'Retraction',
      source: 'publisher',
    },
  ],
});
assert.strictEqual(
  aviso.retratado,
  false,
  'o aviso de retratação não pode ser sinalizado como artigo retratado'
);
assert.strictEqual(aviso.ehAvisoDeRetratacao, true);
assert.strictEqual(aviso.doiArtigoRetratado, '10.1177/1758835920922055');
console.log('✓ 3. Aviso de retratação (update-to) não gera falso positivo.');

// 4. Expressão de preocupação: alerta, mas não retratação
const eoc = extrairRetratacaoCrossref({
  'updated-by': [
    {
      DOI: '10.1000/eoc.1',
      type: 'expression_of_concern',
      label: 'Expression of Concern',
      source: 'publisher',
    },
  ],
});
assert.strictEqual(eoc.retratado, false);
assert.strictEqual(eoc.expressaoDePreocupacao, true);
console.log('✓ 4. Expressão de preocupação sinalizada separadamente.');

// 5. Correção / errata: informativo
const cor = extrairRetratacaoCrossref({
  'updated-by': [
    { DOI: '10.1000/cor.1', type: 'correction', label: 'Correction', source: 'publisher' },
  ],
});
assert.strictEqual(cor.retratado, false);
assert.strictEqual(cor.corrigido, true);
assert.strictEqual(cor.expressaoDePreocupacao, false);
console.log('✓ 5. Correção registrada sem acusação de retratação.');

// 6. Withdrawal e removal equivalem a despublicação
for (const tipo of ['withdrawal', 'removal']) {
  const r = extrairRetratacaoCrossref({ 'updated-by': [{ type: tipo, source: 'publisher' }] });
  assert.strictEqual(r.retratado, true, `${tipo} deve ser tratado como despublicação`);
}
console.log('✓ 6. Withdrawal/removal tratados como despublicação.');

// 7. Compatibilidade: is-retracted, título RETRACTED e registro limpo
assert.strictEqual(extrairRetratacaoCrossref({ 'is-retracted': true }).retratado, true);
assert.strictEqual(extrairRetratacaoCrossref({ title: ['RETRACTED: Fake trial'] }).retratado, true);
const limpo = extrairRetratacaoCrossref({
  title: 'Valid trial outcomes',
  'update-to': [],
  'updated-by': [],
});
assert.strictEqual(limpo.retratado, false);
assert.strictEqual(limpo.ehAvisoDeRetratacao, false);
assert.deepStrictEqual(limpo.atualizacoes, []);
assert.deepStrictEqual(extrairRetratacaoCrossref(null).retratado, false);
console.log('✓ 7. Compatibilidade com is-retracted, título e registros sem atualização.');

// 8. Variante com sublinhado (updated_by) vinda de caches antigos
assert.strictEqual(
  extrairRetratacaoCrossref({ updated_by: [{ type: 'retraction', source: 'publisher' }] })
    .retratado,
  true
);
console.log('✓ 8. Variante updated_by aceita.');

console.log('🎉 TODOS OS TESTES DA RODADA 1 (RETRATAÇÃO CROSSREF) PASSARAM!');
