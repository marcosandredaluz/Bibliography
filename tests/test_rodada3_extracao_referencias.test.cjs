/**
 * tests/test_rodada3_extracao_referencias.test.cjs
 *
 * Rodada 3, item 7 da matriz: benchmark de extracao de referencias de PDF.
 * Compara o pipeline atual do aplicativo com o GROBID no corpus eLife de
 * tests/bancada, com precisao, revocacao e F1 por campo.
 *
 * Os testes nao dependem de um servico GROBID: usam TEI e fetch simulados.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const xml = require('../benchmarks/lib/xml.cjs');
const ouroJats = require('../benchmarks/extracao_referencias/ouro_jats.cjs');
const tei = require('../benchmarks/extracao_referencias/tei.cjs');
const avaliacao = require('../benchmarks/extracao_referencias/avaliacao.cjs');
const pipelineAtual = require('../benchmarks/extracao_referencias/pipeline_atual.cjs');
const grobid = require('../benchmarks/extracao_referencias/grobid.cjs');
const relatorio = require('../benchmarks/extracao_referencias/relatorio.cjs');

const casos = [];
function caso(nome, fn) {
  casos.push({ nome, fn });
}
const quase = (a, b, tol = 1e-3) => Math.abs(a - b) <= tol;

// ---------------------------------------------------------------------------
// Leitor XML minimo
// ---------------------------------------------------------------------------
caso('1. parser XML: atributos, entidades, CDATA, comentarios e texto misto', () => {
  const raiz = xml.parseXml(
    '<?xml version="1.0"?><!DOCTYPE x><a id="1"><!-- c --><b t=\'2\'>A &amp; B &#233; &#x41;</b><b>x<i>y</i>z</b><c><![CDATA[<raw>]]></c><d/></a>'
  );
  assert.strictEqual(raiz.nome, 'a');
  assert.strictEqual(raiz.atributos.id, '1');
  const bs = xml.filhos(raiz, 'b');
  assert.strictEqual(bs.length, 2);
  assert.strictEqual(bs[0].atributos.t, '2');
  assert.strictEqual(xml.texto(bs[0]), 'A & B é A');
  assert.strictEqual(xml.texto(bs[1]), 'xyz');
  assert.strictEqual(xml.texto(xml.primeiro(raiz, 'c')), '<raw>');
  assert.ok(xml.primeiro(raiz, 'd'));
  assert.strictEqual(xml.todos(raiz, 'i').length, 1);
});

// ---------------------------------------------------------------------------
// Gabarito a partir do JATS
// ---------------------------------------------------------------------------
const jatsMinimo = `<article><back><ref-list><title>References</title>
<ref id="bib1"><element-citation publication-type="journal"><person-group person-group-type="author">
<name><surname>Le Maréchal</surname><given-names>P</given-names></name><name><surname>Chaby</surname><given-names>R</given-names></name></person-group>
<year>2003a</year><article-title>Histones: a <italic>novel</italic> class &amp; more</article-title><article-title>second part</article-title>
<source>Biochemistry</source><volume>42</volume><fpage>3929</fpage><lpage>3938</lpage><pub-id pub-id-type="doi">10.1021/BI027.X</pub-id></element-citation></ref>
<ref id="bib2"><element-citation publication-type="book"><person-group person-group-type="author"><collab>WHO</collab></person-group>
<year>1999</year><source>A book title</source><publisher-name>Pub</publisher-name></element-citation></ref>
<ref id="bib3"><element-citation publication-type="journal"><person-group person-group-type="author"><name><surname>Zed</surname></name></person-group>
<year>2010</year><article-title>Not rendered</article-title><source>J</source></element-citation></ref>
</ref-list></back></article>`;

caso('2. JATS: campos de cada referencia, primeiro article-title, collab como autor e DOI', () => {
  const refs = ouroJats.lerReferenciasJats(jatsMinimo);
  assert.strictEqual(refs.length, 3);
  const r1 = refs[0];
  assert.strictEqual(r1.id, 'bib1');
  assert.strictEqual(r1.primeiroAutor, 'Le Maréchal');
  assert.strictEqual(r1.ano, '2003');
  assert.strictEqual(r1.titulo, 'Histones: a novel class & more');
  assert.strictEqual(r1.periodico, 'Biochemistry');
  assert.strictEqual(r1.volume, '42');
  assert.strictEqual(r1.paginaInicial, '3929');
  assert.strictEqual(r1.doi, '10.1021/BI027.X');
  const r2 = refs[1];
  assert.strictEqual(r2.primeiroAutor, 'WHO');
  assert.strictEqual(r2.titulo, 'A book title', 'livro sem article-title usa source como titulo');
  assert.strictEqual(r2.periodico, null, 'livro nao tem periodico');
});

caso('3. gabarito so com referencias renderizadas e campos visiveis no texto do PDF', () => {
  const gabarito = {
    referencias: [
      {
        indice: 0,
        item: 'bib1',
        texto:
          'Le Maréchal P, Chaby R. 2003a. Histones: a novel class & more. Biochemistry 42:3929–3938.',
      },
      { indice: 1, item: 'bib2', texto: 'WHO. 1999. A book title. Pub.' },
    ],
  };
  const ouro = ouroJats.montarOuro(jatsMinimo, gabarito);
  assert.strictEqual(ouro.length, 2, 'bib3 nao aparece no PDF e fica fora');
  assert.strictEqual(
    ouro[0].doi,
    null,
    'DOI que nao aparece no texto renderizado nao entra no gabarito'
  );
  assert.strictEqual(ouro[0].titulo, 'Histones: a novel class & more');
  assert.strictEqual(ouro[0].volume, '42');
  assert.strictEqual(ouro[1].primeiroAutor, 'WHO');
});

caso('4. gabarito real elife-00003 (44 referencias), se o corpus estiver presente', () => {
  const base = path.join(__dirname, 'bancada');
  const xmlPath = path.join(base, 'src', 'elife', 'elife-00003.xml');
  const gabPath = path.join(base, 'corpus', 'reais', 'reais', 'elife-00003_limpo.gabarito.json');
  if (!fs.existsSync(xmlPath) || !fs.existsSync(gabPath)) {
    console.log('   (corpus eLife ausente; caso ignorado)');
    return;
  }
  const ouro = ouroJats.montarOuro(
    fs.readFileSync(xmlPath, 'utf8'),
    JSON.parse(fs.readFileSync(gabPath, 'utf8'))
  );
  assert.strictEqual(ouro.length, 44);
  assert.strictEqual(ouro[0].primeiroAutor, 'Augusto');
  assert.strictEqual(ouro[0].ano, '2003');
  assert.strictEqual(ouro[2].titulo, 'Intracellular pathogenic bacteria and fungi');
});

// ---------------------------------------------------------------------------
// TEI do GROBID
// ---------------------------------------------------------------------------
const teiMinimo = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0"><text><back><div><listBibl>
<biblStruct xml:id="b0"><analytic><title level="a" type="main">Histones: a novel class &amp; more</title>
<author><persName><forename type="first">P</forename><surname>Le Maréchal</surname></persName></author>
<author><persName><surname>Chaby</surname></persName></author><idno type="DOI">10.1021/bi027.x</idno></analytic>
<monogr><title level="j">Biochemistry</title><imprint><biblScope unit="volume">42</biblScope><biblScope unit="page" from="3929" to="3938"/><date type="published" when="2003"/></imprint></monogr></biblStruct>
<biblStruct xml:id="b1"><monogr><title level="m">A book title</title><author><orgName>WHO</orgName></author><imprint><date when="1999-05"/></imprint></monogr></biblStruct>
</listBibl></div></back></text></TEI>`;

caso('5. TEI: biblStruct de artigo e de livro no mesmo esquema do gabarito', () => {
  const refs = tei.lerReferenciasTei(teiMinimo);
  assert.strictEqual(refs.length, 2);
  assert.deepStrictEqual(
    { ...refs[0], textoOriginal: undefined },
    {
      id: 'b0',
      primeiroAutor: 'Le Maréchal',
      ano: '2003',
      titulo: 'Histones: a novel class & more',
      periodico: 'Biochemistry',
      volume: '42',
      paginaInicial: '3929',
      doi: '10.1021/bi027.x',
      textoOriginal: undefined,
    }
  );
  assert.strictEqual(refs[1].titulo, 'A book title');
  assert.strictEqual(refs[1].primeiroAutor, 'WHO');
  assert.strictEqual(refs[1].ano, '1999');
  assert.strictEqual(refs[1].periodico, null);
});

// ---------------------------------------------------------------------------
// Alinhamento e metricas por campo
// ---------------------------------------------------------------------------
const ouroAval = [
  {
    id: 'g1',
    primeiroAutor: 'Augusto',
    ano: '2003',
    titulo: 'Histones a novel class of lipopolysaccharide binding molecules',
    periodico: 'Biochemistry',
    volume: '42',
    paginaInicial: '3929',
    doi: null,
  },
  {
    id: 'g2',
    primeiroAutor: 'Bielecki',
    ano: '1990',
    titulo: 'Bacillus subtilis expressing a haemolysin gene',
    periodico: 'Nature',
    volume: '345',
    paginaInicial: '175',
    doi: '10.1038/345175a0',
  },
  {
    id: 'g3',
    primeiroAutor: 'Bliska',
    ano: '2009',
    titulo: 'Intracellular pathogenic bacteria and fungi',
    periodico: 'Nat Rev Microbiol',
    volume: '7',
    paginaInicial: '165',
    doi: null,
  },
];
const previstoAval = [
  // titulo com erro de digitacao, mesmo assim alinhado e correto pela tolerancia
  {
    primeiroAutor: 'Augusto',
    ano: '2003',
    titulo: 'Histones: a novel clas of lipopolysaccharide-binding molecules',
    doi: null,
  },
  // ano errado e DOI com prefixo e caixa diferente, que deve ser normalizado
  {
    primeiroAutor: 'BIELECKI',
    ano: '1991',
    titulo: 'Bacillus subtilis expressing a haemolysin gene.',
    doi: 'https://doi.org/10.1038/345175A0.',
  },
  // referencia espuria
  {
    primeiroAutor: 'Ninguem',
    ano: '2020',
    titulo: 'Texto do rodape lido como referencia',
    doi: null,
  },
];

caso('6. alinhamento guloso e deterministico entre gabarito e previsto', () => {
  const pares = avaliacao.alinharReferencias(ouroAval, previstoAval);
  assert.deepStrictEqual(
    pares.map((p) => [p.ouro, p.previsto]),
    [
      [0, 0],
      [1, 1],
    ]
  );
});

caso('7. P, R e F1 de segmentacao e por campo; campo nao suportado fica fora', () => {
  const c = avaliacao.avaliarDocumento(ouroAval, previstoAval, {
    camposSuportados: ['primeiroAutor', 'ano', 'titulo', 'doi'],
  });
  assert.deepStrictEqual(c.segmentacao, { tp: 2, fp: 1, fn: 1 });
  assert.deepStrictEqual(c.campos.primeiroAutor, { tp: 2, fp: 1, fn: 1 });
  assert.deepStrictEqual(c.campos.ano, { tp: 1, fp: 2, fn: 2 });
  assert.deepStrictEqual(c.campos.titulo, { tp: 2, fp: 1, fn: 1 });
  assert.deepStrictEqual(c.campos.doi, { tp: 1, fp: 0, fn: 0 });
  assert.strictEqual(
    c.campos.periodico,
    undefined,
    'campo nao extraido pelo pipeline nao e avaliado'
  );
  const m = avaliacao.metricasDeContagens(avaliacao.somarContagens([c, c]));
  assert.ok(quase(m.segmentacao.precisao, 0.6667));
  assert.ok(quase(m.segmentacao.revocacao, 0.6667));
  assert.ok(quase(m.campos.ano.f1, 0.3333));
  assert.ok(quase(m.campos.doi.f1, 1));
});

caso('8. normalizacao por campo', () => {
  assert.strictEqual(
    avaliacao.normalizarCampo('doi', ' https://dx.doi.org/10.1000/ABC.1. '),
    '10.1000/abc.1'
  );
  assert.strictEqual(avaliacao.normalizarCampo('primeiroAutor', 'Le Maréchal'), 'lemarechal');
  assert.strictEqual(avaliacao.normalizarCampo('ano', '2003a'), '2003');
  assert.strictEqual(avaliacao.normalizarCampo('paginaInicial', 'e1002'), 'e1002');
  assert.strictEqual(avaliacao.normalizarCampo('titulo', ''), null);
});

// ---------------------------------------------------------------------------
// Pipeline atual do aplicativo
// ---------------------------------------------------------------------------
caso(
  '9. pipeline atual: usa dividirCorpoEReferencias e analisarLinhasReferencias do auditor',
  () => {
    const texto = [
      'INTRODUÇÃO',
      'Texto do corpo citando Silva (2020) e Souza (2019).',
      '',
      'REFERÊNCIAS',
      'SILVA, J. A. Avaliação de sistemas de informação em saúde. Revista Brasileira de Saúde, v. 10, n. 2, p. 1-10, 2020. DOI: 10.1590/abc.2020.1.',
      'SOUZA, M. B. Interoperabilidade na atenção primária. Cadernos de Saúde Pública, v. 35, 2019.',
    ].join('\n');
    const refs = pipelineAtual.extrairDoTexto(texto);
    assert.strictEqual(refs.length, 2);
    assert.deepStrictEqual(
      refs.map((r) => r.ano),
      ['2020', '2019']
    );
    assert.strictEqual(refs[0].doi, '10.1590/abc.2020.1');
    assert.ok(/silva/i.test(refs[0].primeiroAutor));
    assert.deepStrictEqual(pipelineAtual.CAMPOS_SUPORTADOS, [
      'primeiroAutor',
      'ano',
      'titulo',
      'doi',
    ]);
  }
);

// ---------------------------------------------------------------------------
// Cliente GROBID (servico externo, opcional)
// ---------------------------------------------------------------------------
caso('10. GROBID: envia o PDF para processReferences sem consolidacao e le o TEI', async () => {
  const chamadas = [];
  const fetchSimulado = async (url, opcoes) => {
    chamadas.push({ url, opcoes });
    return { ok: true, status: 200, text: async () => teiMinimo };
  };
  const r = await grobid.extrairComGrobid(Buffer.from('%PDF-1.4 teste'), {
    url: 'http://localhost:8070/',
    fetchImpl: fetchSimulado,
  });
  assert.strictEqual(r.disponivel, true);
  assert.strictEqual(r.referencias.length, 2);
  assert.strictEqual(chamadas.length, 1);
  assert.strictEqual(chamadas[0].url, 'http://localhost:8070/api/processReferences');
  assert.strictEqual(chamadas[0].opcoes.method, 'POST');
  const corpo = chamadas[0].opcoes.body;
  assert.strictEqual(corpo.get('consolidateCitations'), '0');
  assert.strictEqual(corpo.get('includeRawCitations'), '1');
  assert.ok(corpo.get('input'), 'arquivo enviado no campo input');
});

caso('11. GROBID fora do ar vira "nao executado", sem numeros inventados', async () => {
  const r = await grobid.extrairComGrobid(Buffer.from('x'), {
    url: 'http://localhost:8070',
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  assert.strictEqual(r.disponivel, false);
  assert.ok(/ECONNREFUSED/.test(r.erro));
  const vivo = await grobid.verificarGrobid('http://localhost:8070', async () => {
    throw new Error('ECONNREFUSED');
  });
  assert.strictEqual(vivo, false);
});

// ---------------------------------------------------------------------------
// Relatorio
// ---------------------------------------------------------------------------
caso('12. relatorio deterministico; GROBID ausente aparece como nao executado', () => {
  const c = avaliacao.avaliarDocumento(ouroAval, previstoAval, {
    camposSuportados: pipelineAtual.CAMPOS_SUPORTADOS,
  });
  const entrada = {
    corpus: { documentos: 1, referenciasOuro: 3, sha256Lista: 'abc' },
    extratores: {
      atual: {
        disponivel: true,
        documentos: 1,
        falhas: 0,
        contagens: avaliacao.somarContagens([c]),
        camposSuportados: pipelineAtual.CAMPOS_SUPORTADOS,
      },
      grobid: { disponivel: false, motivo: 'servico nao respondeu em http://localhost:8070' },
    },
  };
  const a = relatorio.gerarRelatorioExtracao(entrada);
  const b = relatorio.gerarRelatorioExtracao(entrada);
  assert.strictEqual(a.json, b.json);
  assert.ok(
    /GROBID[^\n]*não executado/i.test(a.markdown),
    'markdown deve dizer que o GROBID nao foi executado'
  );
  assert.ok(!/NaN|undefined/.test(a.markdown));
  for (const termo of ['Segmentação', 'primeiroAutor', 'titulo', 'doi', 'Apache-2.0', 'eLife']) {
    assert.ok(a.markdown.includes(termo), `markdown sem "${termo}"`);
  }
  const j = JSON.parse(a.json);
  assert.strictEqual(j.extratores.grobid.disponivel, false);
  assert.strictEqual(j.extratores.grobid.metricas, undefined);
});

(async () => {
  console.log('--- RODADA 3: BENCHMARK DE EXTRACAO DE REFERENCIAS ---');
  let falhas = 0;
  for (const c of casos) {
    try {
      await c.fn();
      console.log(`OK   ${c.nome}`);
    } catch (e) {
      falhas++;
      console.log(`FALHA ${c.nome}\n      ${e.message}`);
    }
  }
  console.log(`${casos.length - falhas}/${casos.length} casos aprovados`);
  process.exit(falhas ? 1 : 0);
})();
