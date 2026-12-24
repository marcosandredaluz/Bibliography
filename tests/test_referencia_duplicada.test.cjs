'use strict';

const assert = require('assert');
const { corrigirNomesInvertidos, nomeNcbi } = require('../electron/core/metadata.cjs');
const {
  encontrarMesmaObra,
  institucionalCompativel,
  arquivoConfirmaObra,
} = require('../electron/audit/engines/mesma_obra.cjs');

// PubMed/PMC: "Sobrenome Iniciais"
assert.deepStrictEqual(nomeNcbi('Aminpour F'), { family: 'Aminpour', given: 'F' });
assert.deepStrictEqual(nomeNcbi('van der Berg JM'), { family: 'van der Berg', given: 'JM' });
assert.deepStrictEqual(nomeNcbi('World Health Organization'), {
  family: 'Organization',
  given: 'World Health',
});

// Registros já gravados invertidos são consertados; nomes normais ficam como estão
assert.deepStrictEqual(corrigirNomesInvertidos([{ family: 'F', given: 'Aminpour' }]), [
  { family: 'Aminpour', given: 'F' },
]);
const normais = [{ family: 'Li', given: 'Wei' }, { literal: 'BRASIL' }];
assert.deepStrictEqual(corrigirNomesInvertidos(normais), normais);

// Mesma obra, sem DOI e com pontuação diferente no título
const existente = {
  id: 'a',
  csl: {
    title: 'Towards the Application of Open Source Software-Narrative Review Article.',
    issued: { 'date-parts': [[2013]] },
    author: [{ family: 'F', given: 'Aminpour' }],
  },
};
const refDoc = {
  anoBase: '2013',
  tituloBuscado: 'Towards the application of open source software: narrative review article',
};
assert.strictEqual(encontrarMesmaObra([existente], refDoc), existente);
assert.strictEqual(encontrarMesmaObra([existente], { ...refDoc, anoBase: '2014' }), null);

// Autor institucional: Nota Técnica não pode cair no registro "Câncer de mama"
const nota = {
  chaveAutor: 'brasil',
  tituloBuscado: 'Ministério da Saúde',
  textoOriginal:
    'BRASIL. Ministério da Saúde. Nota Técnica nº 626/2025. Disponível em: https://ninho.inca.gov.br/jspui/handle/123456789/17713.',
};
const cancerMama = {
  csl: {
    title: 'Câncer de mama',
    author: [{ family: 'INSTITUTO NACIONAL DE CÂNCER' }],
    note: 'INCA. Câncer de mama. Disponível em: https://www.gov.br/inca/pt-br/assuntos/cancer/tipos/mama.',
  },
};
const propria = {
  csl: { ...cancerMama.csl, title: 'Ministério da Saúde', note: nota.textoOriginal },
};
assert.strictEqual(institucionalCompativel(cancerMama, nota), false);
assert.strictEqual(institucionalCompativel(propria, nota), true);

// Arquivo do computador sem DOI: exige o número do ato ou o título
assert.strictEqual(arquivoConfirmaObra('NOTA TÉCNICA Nº 626/2025-CGCAN', nota), true);
assert.strictEqual(arquivoConfirmaObra('Portaria nº 12.301 sobre câncer de mama', nota), false);

console.log('OK test_referencia_duplicada');
