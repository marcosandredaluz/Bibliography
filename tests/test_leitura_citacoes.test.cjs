'use strict';
// Leitura de citações e anos em formatos variados, segunda conferência e selos que não prometem demais.
const assert = require('node:assert');
const A = require('../electron/audit/auditores/auditor.cjs');

const refs = (linhas) => {
  const r = A.analisarLinhasReferencias(linhas);
  return r.referencias || r;
};
const citar = (texto, R = []) =>
  A.extrairCitacoesDoCorpo([{ texto, numParagrafo: 1, numLinha: 1, secao: 'Corpo do Texto' }], R)
    .citacoes;

// 1. Complementos depois do ano, em português e inglês
const complementos = [
  ['p. 12', '12'],
  ['p. 365-366', '365-366'],
  ['pág. 4', '4'],
  ['art. 1º', null],
  ['artº. 4, V a VII', null],
  ['art. 11, II, b', null],
  ['Anexo, art. 3º, VII, e art. 9º, V e VII', null],
  ['§ 2º', null],
  ['inciso III', null],
  ['cap. 3', null],
  ['cap. 3, p. 45', '45'],
  ['v. 2, p. 10', '10'],
  ['tabela 2', null],
  ['Table 3', null],
  ['quadro 1', null],
  ['seção 4.2', null],
  ['chap. 5', null],
  ['para. 7', null],
  ['no prelo', null],
  ['tradução nossa', null],
  ['p. 9, grifo nosso', '9'],
  ['slide 14', null],
];
for (const autor of ['Silva', 'Silva; Souza', 'Silva et al.', 'World Health Organization']) {
  for (const [comp, pag] of complementos) {
    const c = citar(`O prazo foi definido em norma (${autor}, 2019, ${comp}).`);
    assert.strictEqual(c.length, 1, `(${autor}, 2019, ${comp})`);
    assert.strictEqual(c[0].ano, '2019');
    assert.strictEqual(c[0].paginaDeclarada, pag, comp);
  }
}
assert.strictEqual(citar('Segundo Silva (2019, cap. 3), houve ganho.').length, 1);
assert.strictEqual(citar('Segundo Silva (2019, p. 3), houve ganho.')[0].paginaDeclarada, '3');
assert.strictEqual(citar('Houve ganho (Silva, 2019: 45).')[0].paginaDeclarada, '45');
assert.strictEqual(citar('Houve ganho (Organização Mundial da Saúde (OMS), 2020).').length, 1);
assert.strictEqual(citar('Houve ganho (Silva, 2019, art. 2º; Souza, 2020, p. 3).').length, 2);

// Sobrenome no primeiro lugar nunca é descartado como se fosse sigla
for (const nome of [
  'Mendes',
  'Gil',
  'Freitas',
  'Prodanov',
  'Nielsen',
  'Starfield',
  'Lemos',

  'Donabedian',
]) {
  assert.strictEqual(
    citar(`Houve ganho (${nome}; Souza, 2013).`)[0].chaveAutor,
    nome.toLowerCase()
  );
}

// 2. O que não é citação continua fora
for (const t of [
  'Em Curitiba (2020, segundo dados locais), houve queda.',
  'O valor (cerca de 12 mil, 2019 em diante, por ano) subiu.',
  'O período (de janeiro de 2019 a março de 2020) foi atípico.',
]) {
  assert.strictEqual(citar(t).length, 0, t);
}

// 3. Ano da obra, não o da atualização, da revogação ou do acesso
const anos = [
  [
    'INSTITUTO X. Tema. Rio de Janeiro: X, 2022. Atualizado em: 10 dez. 2025. Disponível em: https://x.br. Acesso em: 30 nov. 2026.',
    '2022',
  ],
  [
    'BRASIL. Portaria nº 1, de 30 de dezembro de 2013. Institui algo. Diário Oficial da União, Brasília, DF, p. 5, 31 dez. 2013. Revogada pela Portaria nº 2, de 28 de setembro de 2017.',
    '2013',
  ],
  [
    'BRASIL. Lei nº 9, de 3 de maio de 1990. Dispõe sobre algo. Brasília, DF, 1990. Alterada pela Lei nº 10, de 2011.',
    '1990',
  ],
  [
    'WORLD HEALTH ORGANIZATION. Topic. Geneva: WHO, 2019. Updated 4 May 2023. Available from: https://who.int.',
    '2019',
  ],
  ['SILVA, A. Mortalidade, 2012-2021. Revista, v. 3, n. 1, p. 1-9, 2023.', '2023'],
  ['SILVA, A. Atualizado manual de rotinas. São Paulo: Y, 2018.', '2018'],
];
for (const [linha, ano] of anos) {
  assert.strictEqual(A.extrairAnoPublicacaoReferencia(linha).anoBase, ano, linha);
}

// 4. Entrada pelo título ("Curitiba [...]") não se confunde com o órgão de mesmo nome
const R = refs([
  'CURITIBA. Secretaria Municipal da Saúde. Protocolo de rotina. Curitiba: SMS, 2026.',
  'CURITIBA lança plataforma para acompanhamento de pacientes. Bem Paraná, Curitiba, 6 out. 2026.',
]);
assert.strictEqual(R.length, 2);
assert.strictEqual(citar('Projeto municipal (Curitiba [...], 2026).', R)[0].chave, R[1].chave);
assert.strictEqual(citar('Protocolo municipal (Curitiba, 2026).', R)[0].chave, R[0].chave);

// 5. Segunda conferência: indício em contrário vira "verificar"
const [ref] = refs(['PEREIRA, A. B. Um título qualquer. Revista, v. 1, p. 1-9, 2017.']);
const corpo = (texto) => [{ texto, numParagrafo: 7, numLinha: 20, secao: 'X' }];
assert.strictEqual(
  A.localizarMencaoProvavel(ref, corpo('Como Pereira mostrou em 2017, há ganho.')).numParagrafo,
  7
);
assert.strictEqual(A.localizarMencaoProvavel(ref, corpo('Pereira não tratou disso.')), null);
assert.ok(
  A.localizarReferenciaProvavel({ autor: 'Pereira', anoBase: '2017' }, [ref]).startsWith('PEREIRA')
);
assert.strictEqual(
  A.localizarReferenciaProvavel({ autor: 'Pereira', anoBase: '2011' }, [ref]),
  null
);

// 6. Handle: cada obra mantém o próprio endereço, e o selo não afirma leitura
for (const h of ['123456789/17713', '123456789/18062']) {
  const i = A.verificarHandleRepositorio(
    `Disponível em: https://ninho.inca.gov.br/jspui/handle/${h}.`
  );
  assert.strictEqual(i.handle, h);
  assert.match(i.alertaAutenticidade, /conteúdo não conferido/);
}
assert.strictEqual(A.verificarHandleRepositorio('Sem endereço de repositório.'), null);

// 7. Outras normas e idiomas
const lista = (l) =>
  refs(
    A.dividirCorpoEReferencias(`Texto do corpo.\n${l.titulo}\n${l.itens.join('\n')}`)
      .linhasReferencias
  );
const vancouver = lista({
  titulo: 'Referências',
  itens: [
    '1. Alves A, Reis B. Um título. Rev Saude. 2016;74(4):89-91.',
    '2. Dias C. Outro título. Rev Med. 2018;4(1):8-9.',
    '3. Lima D. Mais um título. Rev Enf. 2019;7(2):1-9.',
    '4. Melo E. Último título. Rev Bras. 2020;1(1):3-4.',
  ],
});
assert.strictEqual(vancouver.length, 4);
const ler = (textos, R) =>
  A.extrairCitacoesDoCorpo(
    textos.map((texto, i) => ({ texto, numParagrafo: i + 1, numLinha: i })),
    R
  ).citacoes.map((c) => c.numeroRef || `${c.chaveAutor}:${c.ano}`);
assert.deepStrictEqual(
  ler(['Houve queda (1,3). Alves e Reis (2) discordam. O dado mudou (4).'], vancouver),
  [1, 3, 2, 4]
);
// Percentual de tabela não é citação
assert.deepStrictEqual(ler(['43 (1,3)', '61 (2,4)', '32 (4,1)', '15 (3,2)'], vancouver), []);
// Enumeração não é citação
assert.deepStrictEqual(
  ler(['Etapas: (1) coletar; (2) limpar; (3) analisar; e (4) relatar.'], vancouver),
  []
);

const chicago = lista({
  titulo: 'References',
  itens: [
    'Nguyen, Ana, Ivo Reis, and Bia Melo. 2005. “First Title.” Some Journal 1 (2): 3–9.',
    'O’Connor, Lia. 2010. “Second Title.” Some Journal 4 (1): 10–19.',
    'da Cunha, Rui. n.d. Third Title. Lisbon: Press.',
    'Jensen, S. D., and Bo Juhl. 2021. “Fourth Title.” Some Journal 9 (9): 1–2.',
  ],
});
assert.deepStrictEqual(
  chicago.map((r) => r.ano),
  ['2005', '2010', 's.d.', '2021']
);
const lidas = ler(['One (Nguyen et al. 2005; O’Connor 2010, 45). Two (da Cunha n.d.).'], chicago);
assert.strictEqual(lidas.length, 3);
// Lugar e data só valem como citação se o documento usar essa forma
assert.deepStrictEqual(ler(['In May (Lisbon 2020) it rained.'], chicago), []);
for (const [titulo, item] of [
  ['Works Cited', 'Smith, J. (2019). A title here for testing. Press.'],
  ['Références', 'Dupont, J. (sans date). Un titre pour les essais. Presse.'],
  ['Literaturverzeichnis', 'Müller, J. und Koch, B. (2019) Ein Titel zum Testen. Verlag.'],
]) {
  assert.strictEqual(lista({ titulo, itens: [item] }).length, 1, titulo);
}
// Iniciais "S. D." não são "sem data"
assert.strictEqual(
  refs(['JENSEN, S. D. et al. Um título longo. Revista, v. 3, p. 1-9, 2021.'])[0].ano,
  '2021'
);

console.log('✓ leitura de citações, anos, segunda conferência e selos');
