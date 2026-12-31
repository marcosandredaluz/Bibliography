// "Tirar Apenas a Citação": sai só a citação pedida, e nada quando ela não está no trecho
const assert = require('assert');

(async () => {
  const { removerCitacao } = await import('../src/lib/analysis/removerCitacao.mjs');
  const casos = [
    // [trecho, chave, esperado]
    ['A taxa caiu (SILVA, 2020).', 'SILVA (2020)', 'A taxa caiu.'],
    ['A taxa caiu (SILVA, 2020; SOUZA, 2021).', 'SILVA (2020)', 'A taxa caiu (SOUZA, 2021).'],
    ['A taxa caiu (SILVA, 2020; SOUZA, 2021).', 'SOUZA (2021)', 'A taxa caiu (SILVA, 2020).'],
    [
      'A taxa caiu (SILVA; SOUZA, 2020; COSTA, 2021).',
      'SILVA (2020)',
      'A taxa caiu (COSTA, 2021).',
    ],
    ['A taxa caiu (SILVA et al., 2020, p. 1999).', 'Silva et al. (2020)', 'A taxa caiu.'],
    ['A taxa caiu (SILVA, 2019, 2020).', 'SILVA (2020)', 'A taxa caiu (SILVA, 2019).'],
    [
      'Houve queda (GALVÃO, 2020), segundo a série.',
      'Galvão (2020)',
      'Houve queda, segundo a série.',
    ],
    ['A taxa caiu (SILVA, 2020).', 'SILVA', 'A taxa caiu.'],
    ['A taxa caiu (SILVA, 2020).', '', 'A taxa caiu.'],
    // Nada a tirar: o texto volta igual, em vez de perder outra citação
    ['Segundo Silva (2020), caiu (SOUZA, 2021).', 'SILVA (2020)', null],
    ['A taxa caiu (SILVA, 2019).', 'SILVA (2020)', null],
    ['A taxa caiu (SILVA, 2020; SOUZA, 2021).', '', null],
    ['Foram 82 mulheres (média de 54 anos).', 'SILVA (2020)', null],
    ['Sem citação  nenhuma aqui .', '', null],
  ];
  for (const [trecho, chave, esperado] of casos) {
    assert.strictEqual(
      removerCitacao(trecho, chave),
      esperado ?? trecho,
      `${chave} em "${trecho}"`
    );
  }
  console.log(`OK test_remover_citacao (${casos.length} casos)`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
