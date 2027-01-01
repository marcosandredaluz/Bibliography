/** Leitura do manuscrito em PDF: colunas, recuo da lista, fim das referências e citações falsas. */
'use strict';

const assert = require('assert');
const { linhasDaPagina, montarTexto } = require('../electron/core/texto_pdf.cjs');
const auditor = require('../electron/audit/auditores/auditor.cjs');

const L = 600;
const it = (str, x, y, width, height = 10) => ({
  str,
  width,
  height,
  transform: [height, 0, 0, height, x, y],
});
const AUTORES = [
  'Silva',
  'Souza',
  'Lima',
  'Costa',
  'Rocha',
  'Moraes',
  'Prado',
  'Nunes',
  'Reis',
  'Melo',
];
const ref = (n, sep = '. ') =>
  `${n}${sep}${AUTORES[(n - 1) % 10]} AB, Dias CD. Estudo de caso numero ${n} sobre`;
const cauda = (n) => `registros de saude. Rev Teste. 20${10 + (n % 10)};${n}(1):1-9.`;
const lerRefs = (texto) =>
  auditor.analisarLinhasReferencias(auditor.dividirCorpoEReferencias(texto).linhasReferencias);

// 1. Lista em largura inteira: nenhuma linha é cortada ao meio
{
  const itens = [it('References', 43, 780, 60)];
  for (let n = 1; n <= 10; n++) {
    itens.push(
      it(`${n}.`, 43, 780 - n * 26, 9),
      it(ref(n).replace(/^\d+\. /, ''), 67, 780 - n * 26, 486)
    );
    itens.push(it(cauda(n), 67, 768 - n * 26, 300));
  }
  const texto = montarTexto([linhasDaPagina(itens, L)]);
  const refs = lerRefs(texto);
  assert.deepStrictEqual(
    refs.map((r) => r.numeroRef),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );
  assert.ok(refs.every((r) => /sobre registros de saude/.test(r.textoOriginal)));
}

// 2. Lista em duas colunas, com o número afastado do texto: a ordem é esquerda, depois direita
for (const ponto of ['.', '']) {
  const itens = [it('References', 43, 780, 60)];
  for (let n = 1; n <= 20; n++) {
    const x = n <= 10 ? 43 : 306;
    const y = 780 - ((n - 1) % 10) * 26 - 26;
    itens.push(it(`${n}${ponto}`, x, y, 9), it(ref(n).replace(/^\d+\. /, ''), x + 16, y, 226));
    itens.push(it(cauda(n), x + 16, y - 12, 200));
  }
  const refs = lerRefs(montarTexto([linhasDaPagina(itens, L)]));
  assert.deepStrictEqual(
    refs.map((r) => r.numeroRef),
    Array.from({ length: 20 }, (_, i) => i + 1)
  );
  assert.ok(refs.every((r) => r.textoOriginal.includes(`;${r.numeroRef}(1)`)));
}

// 3. Sobrescrito vira citação e as linhas numeradas do original submetido saem
{
  const corpo = [it('Os registros melhoram o cuidado', 43, 700, 150), it('3,4', 194, 704, 10, 6)];
  for (let i = 1; i < 12; i++)
    corpo.push(it('texto corrido do artigo em coluna unica', 43, 700 - i * 14, 500));
  assert.match(montarTexto([linhasDaPagina(corpo, L)]), /cuidado \[3,4\]/);
  const numeradas = Array.from({ length: 20 }, (_, i) =>
    it(`${i + 101} linha do original submetido`, 43, 780 - i * 14, 400)
  );
  assert.doesNotMatch(montarTexto([linhasDaPagina(numeradas, L)]), /1[01]\d/);
}

// 4. Códigos e filiações não são citações quando o artigo usa [n]; o fim editorial não é referência
const refsTexto = Array.from({ length: 10 }, (_, i) => `${ref(i + 1)} ${cauda(i + 1)}`);
const manuscrito = [
  'Modular Software for Federated Analysis of Hospital Records: Implementation Study',
  'Ana Silva1,2, MSc; Bruno Souza3, PhD',
  'Abstract',
  'We mapped the records to HL7 FHIR resources in Q1 and Q2 of the year.',
  'Introduction',
  'Real-world data support research [1-3] and complement clinical trials [4,5].',
  'Cases with codes C50, C61 and D05 were selected according to the registry [6].',
  'The pipeline followed the published recommendations [7-9] and local rules [10].',
  'References',
  ...refsTexto,
  'Abbreviations',
  'HL7: Health Level Seven',
  'Please cite as: Silva A, Souza B. Modular Software for Federated Analysis of Hospital Records. 2025.',
].join('\n\n');
{
  const seg = auditor.dividirCorpoEReferencias(manuscrito);
  const refs = auditor.analisarLinhasReferencias(seg.linhasReferencias);
  assert.strictEqual(refs.length, 10, 'abreviaturas e "Please cite as" ficam de fora');
  const { citacoes } = auditor.extrairCitacoesDoCorpo(seg.paragrafosCorpo, refs);
  assert.deepStrictEqual(
    citacoes.map((c) => c.numeroRef).sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
  );
}

// 4b. Trabalho misto: colchetes no corpo e número colado à palavra no apêndice
{
  const seg = auditor.dividirCorpoEReferencias(
    manuscrito.replace(' and local rules [10].', ' and local rules of the regional network10.')
  );
  const refs = auditor.analisarLinhasReferencias(seg.linhasReferencias);
  const { citacoes } = auditor.extrairCitacoesDoCorpo(seg.paragrafosCorpo, refs);
  assert.ok(citacoes.some((c) => c.numeroRef === 10));
  assert.strictEqual(citacoes.length, 10);
}

// 4c. Resumo de congresso fora das bases não é "referência fantasma"
{
  const { classificarFonte } = require('../electron/audit/detectors/gray_source_classifier.cjs');
  assert.strictEqual(
    classificarFonte(
      'Dias L, Lopes W. A generic tool for registries. 2013. Presented at: 8th Annual Conference of Epidemiology; 2013:245-246; Leipzig.'
    ).tipo,
    'trabalho_em_evento'
  );
}

// 4d. Financiador declarado por extenso conta como declaração de financiamento
{
  const {
    auditarFomentoEAfiliacoes,
  } = require('../electron/analysis/academic/fomento_afiliacoes_auditor.cjs');
  const corpo = Array.from({ length: 12 }, () => 'Parágrafo comum do trabalho.');
  assert.strictEqual(auditarFomentoEAfiliacoes(corpo).totalAlertasFomento, 1);
  corpo.push('This study was funded by the Regional Cancer Research Center.');
  assert.strictEqual(auditarFomentoEAfiliacoes(corpo).totalAlertasFomento, 0);
}

// 4e. Dois programas do mesmo órgão: o título é o nome, não o endereço
{
  const titulo = (s) => auditor.analisarLinhasReferencias([s])[0].tituloBuscado;
  const fim = 'URL: https://github.com/orgao/x [accessed 2024-08-16]';
  assert.strictEqual(
    titulo(`41. Centro Regional de Pesquisa. dados-para-fhir. ${fim}`),
    'dados-para-fhir'
  );
  assert.strictEqual(titulo(`47. Helm. ${fim}`), 'Helm');
}

// 5. O próprio trabalho na biblioteca não é fonte copiada; outra obra com o mesmo trecho é
(async () => {
  const frase =
    'The pipeline followed the published recommendations and transformed every hospital record into a common format for shared analysis.';
  const auditar = async (title) => {
    const refs = new Map([
      ['a', { id: 'a', csl: { title, author: [{ family: 'Silva' }] }, textoExtraido: frase }],
    ]);
    const r = await auditor.auditarManuscrito({
      texto: manuscrito.replace('Introduction', `Introduction\n\n${frase}`),
      biblioteca: { refs },
      modulo: 'plagio',
    });
    return r.alertasPlagio.length;
  };
  assert.strictEqual(
    await auditar(
      'Modular software for federated analysis of hospital records: implementation study'
    ),
    0
  );
  assert.ok((await auditar('Common data formats for shared hospital analysis in Europe')) > 0);
  console.log('Leitura do manuscrito em PDF: ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
