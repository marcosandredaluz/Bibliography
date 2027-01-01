/* Seções e parágrafos do PDF, títulos pelo DOI e alarmes que não se sustentavam. */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { linhasDaPagina, montarTexto } = require('../electron/core/texto_pdf.cjs');
const auditor = require('../electron/audit/auditores/auditor.cjs');
const {
  tituloErrado,
  comDadosOficiais,
  comTituloDaReferencia,
} = require('../electron/audit/engines/metadados_oficiais.cjs');
const { encontrarMesmaObra } = require('../electron/audit/engines/mesma_obra.cjs');
const { auditarPareamentoSimbolico } = require('../electron/audit/engines/symbolic_guardian.cjs');
const {
  verificarSiglasSemDefinicao,
  reconciliarIntraDocumento,
} = require('../electron/analysis/document/intra_doc_reconciler.cjs');

const it = (str, x, y, width, height = 10, fontName = 'f1') => ({
  str,
  width,
  height,
  fontName,
  transform: [height, 0, 0, height, x, y],
});
const ler = (itens) => montarTexto([linhasDaPagina(itens, 600)]).split('\n\n');

// O instalador leva uma só versão do pdf.js: a que o aplicativo usa
{
  const raiz = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'));
  const lock = JSON.parse(fs.readFileSync(path.join(raiz, 'package-lock.json'), 'utf8'));
  assert.ok(pkg.dependencies['pdfjs-dist']);
  const noPacote = Object.entries(lock.packages).filter(
    ([k, v]) => k.endsWith('node_modules/pdfjs-dist') && !v.dev
  );
  assert.deepStrictEqual(
    noPacote.map(([k]) => k),
    ['node_modules/pdfjs-dist']
  );
}

// Título maior que o texto, parágrafos separados por espaço, marcadores e letra acentuada à parte
{
  const linhas = (y, n, fim) =>
    Array.from({ length: n }, (_, i) =>
      it(
        i === n - 1 ? fim : 'texto corrido do artigo que segue na outra linha',
        43,
        y - i * 12,
        400
      )
    );
  const p = ler([
    it('Methods', 43, 760, 50, 14, 'f2'),
    it('Overview', 43, 738, 50, 11, 'f2'),
    ...linhas(722, 5, 'fim do primeiro.'),
    ...linhas(656, 5, 'fim do segundo.'),
    it('•', 43, 590, 4, 8.5),
    it('Primeiro item', 60, 590, 80),
    it('•', 43, 578, 4, 8.5),
    it('Segundo item', 60, 578, 80),
    it('Discussion', 43, 553, 60, 14, 'f2'),
    it('Zentrum f', 43, 531, 50),
    it('ü', 93, 531, 5),
    it('r Daten e outras palavras', 98, 531, 200),
  ]);
  assert.deepStrictEqual(p.slice(0, 2), ['Methods', 'Overview']);
  assert.match(p[2], /^texto.*fim do primeiro\.$/);
  assert.match(p[3], /^texto.*fim do segundo\.$/);
  assert.deepStrictEqual(p.slice(4), [
    '• Primeiro item',
    '• Segundo item',
    'Discussion',
    'Zentrum für Daten e outras palavras',
  ]);
}

// Abreviaturas na mesma linha do título não entram na última referência; a lista pode continuar
{
  const ref = (n) =>
    `${n}. Silva AB, Dias CD. Estudo de caso numero ${n}. Rev Teste. 2019;${n}(1):1-9.`;
  const dividir = (fim) =>
    auditor.dividirCorpoEReferencias(
      ['Introduction', 'Um texto [1].', 'References', ...[1, 2, 3, 4, 5].map(ref), ...fim].join(
        '\n\n'
      )
    ).linhasReferencias;
  assert.strictEqual(dividir(['Abbreviations FHIR: Fast Healthcare Resources']).length, 5);
  assert.strictEqual(dividir(['ACKNOWLEDGMENTS', 'We thank all.', ref(6), ref(7)]).length, 7);
}

// Página da internet: qual das partes é o título
{
  const titulo = (s) =>
    auditor.analisarLinhasReferencias([`${s}. URL: https://a.org/x`])[0].tituloBuscado;
  assert.strictEqual(
    titulo('26. ONKOSTAR Tumordokumentation. IT-Choice Software AG'),
    'ONKOSTAR Tumordokumentation'
  );
  assert.strictEqual(
    titulo('40. Kafka 4.0 documentation. Apache Kafka'),
    'Kafka 4.0 documentation'
  );
  assert.strictEqual(
    titulo('59. Bayerisches Landesamt für Gesundheit. Manual der Registrierung'),
    'Manual der Registrierung'
  );
}

// Título gravado por leitura errada dá lugar ao oficial; o escolhido pela pessoa fica
{
  const oficial = 'Electronic health records to facilitate clinical research: a review';
  const texto = `7. Cowie MR, et al. ${oficial}. Clin Res Cardiol. 2017.`;
  assert.ok(tituloErrado('Defining the role of real-world data', oficial, texto));
  assert.ok(tituloErrado('Electronic health records to facil', oficial, texto));
  assert.ok(
    !tituloErrado('Electronic health records to facilitate clinical research', oficial, texto)
  );
  assert.ok(!tituloErrado(oficial.toUpperCase(), oficial, texto));
  const atual = {
    title: 'Defining the role',
    author: [{ family: 'Cowie' }],
    abstract: 'meu resumo',
  };
  const novo = comDadosOficiais(
    atual,
    { title: oficial, author: [{ family: 'Cowie' }, { family: 'Blomster' }], volume: '106' },
    { textoOriginal: texto }
  );
  assert.strictEqual(novo.title, oficial);
  assert.strictEqual(novo.author.length, 2);
  assert.strictEqual(novo.abstract, 'meu resumo');

  const note =
    '44. Gulden C, St ö cker S. MIRACUM FHIR Pseudonymizer. GitHub. URL: https://github.com/x';
  const refDoc = {
    textoOriginal: note.replace('St ö cker', 'Stöcker'),
    tituloBuscado: 'MIRACUM FHIR Pseudonymizer',
  };
  const salva = { id: 'g', csl: { title: 'St ö cker S', note } };
  assert.strictEqual(comTituloDaReferencia(salva.csl, refDoc).title, refDoc.tituloBuscado);
  assert.strictEqual(encontrarMesmaObra([salva], refDoc), salva);
  const misturada = {
    title: 'MIRACUM FHIR Pseudonymizer. [accessed 2024-06-19]',
    note: '44. Gulden C. MIRACUM FHIR Pseudonymizer. [accessed 2024-06-19] v2 URL: https://github.com/y',
  };
  assert.strictEqual(comTituloDaReferencia(misturada, refDoc).title, refDoc.tituloBuscado);
  const escolhido = { title: 'Meu nome para a ferramenta', note };
  assert.strictEqual(comTituloDaReferencia(escolhido, refDoc), escolhido);
}

// Saiu na internet em 2020 e no volume impresso em 2022: os dois anos valem
{
  const comparar = (anos) =>
    auditor.compararCamposDoiOficial(
      { anoBase: '2022', textoOriginal: 'Brammen D. Registro. 2022;117(1):24-33.' },
      { issued: { 'date-parts': [[2020]] }, _anos: anos }
    );
  {
    assert.ok(!comparar(['2020', '2022']).temDivergencia);
    assert.ok(comparar(['2020']).temDivergencia);
  }
}

// Apud só para dado; iniciais de autor, código de projeto e lista no fim não são siglas soltas
{
  const apud = (fraseManuscrito) =>
    auditarPareamentoSimbolico({
      fraseManuscrito,
      blocoPdf: 'Registries improve care in 45.2% of the patients [12].',
      posicaoRelativaNoTexto: 0.05,
    }).some((a) => a.codigo === 'POSSIVEL_APUD_INTRODUCAO');
  assert.ok(!apud('Registries improve the care of patients [3].'));
  assert.ok(apud('Registries improve care in 45.2% of the patients [3].'));

  const siglas = (texto, secao = 'Methods') =>
    verificarSiglasSemDefinicao([{ texto, secao, numParagrafo: 1 }]).map((a) => a.sigla);
  assert.deepStrictEqual(siglas('The JZW and MPE wrote the text.', "Authors' Contributions"), []);
  assert.deepStrictEqual(siglas('Funded by the ministry (grant 01KX2121, project NUM-DIZ).'), []);
  assert.deepStrictEqual(siglas('The data went to the QWZ server of each site.'), ['QWZ']);
  assert.deepStrictEqual(
    reconciliarIntraDocumento({
      paragrafosCorpo: [
        { texto: 'The data went to the QWZ server of each site.', secao: 'Methods' },
      ],
      textoPosReferencias: 'QWZ: Quality Warehouse Zone',
    }).alertasSiglas,
    []
  );
}

// Idioma: a falta de termos em inglês num PDF alemão não é inconformidade
(async () => {
  const fonte = fs.readFileSync(path.join(__dirname, '../src/lib/idioma.js'), 'utf8');
  const { detectarIdioma } = await import(
    `data:text/javascript;base64,${Buffer.from(fonte).toString('base64')}`
  );
  assert.strictEqual(
    detectarIdioma(
      'Das Gesetz regelt die Meldung der Daten und ist für alle Ärzte mit dem Register'
    ),
    'de'
  );
  assert.strictEqual(
    detectarIdioma('The law and the data of each site are sent to the registry'),
    'en'
  );
  assert.strictEqual(
    detectarIdioma('Os dados de cada município são enviados para o registro do estado'),
    'pt'
  );
  assert.strictEqual(detectarIdioma('Helm Kubernetes'), '');
  console.log('Leitura, títulos e alarmes: ok');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
