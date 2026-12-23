/**
 * tests/test_rodada4_referencias_autor_data.test.cjs
 *
 * Rodada 4, correcao A: referencias no estilo autor e data sem numeracao
 * (Vancouver em caixa mista, como eLife: "Augusto LA, Decottignies P. 2003. Titulo.")
 * e APA ("Smith, J. A., & Doe, B. (2010). Titulo.").
 *
 * O benchmark da rodada 3 mostrou que o pipeline encontrava menos de 1% dessas
 * referencias: ehLinhaReferenciaValida so aceitava linhas numeradas ou com duas
 * maiusculas no inicio, ehInicioNovaReferencia nao reconhecia "Sobrenome I," com
 * uma inicial so, e o titulo saia como o ano.
 *
 * Os casos de regressao garantem que ABNT, Vancouver numerado e a rejeicao de
 * texto narrativo continuam como estavam.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const auditor = require('../electron/audit/auditores/auditor.cjs');

const casos = [];
function caso(nome, fn) {
  casos.push({ nome, fn });
}

// Trecho real extraido pelo pdfjs de tests/bancada/.../elife-00003_limpo.pdf
const BLOCO_ELIFE = [
  'INTRODUCTION',
  'Texto do corpo do artigo com uma citacao (Augusto et al., 2003).',
  'References',
  'Augusto LA, Decottignies P, Synguelakis M, Nicaise M, Le Maréchal P, Chaby R. 2003. Histones: a',
  'novel class of lipopolysaccharide-binding molecules. Biochemistry 42:3929–3938.',
  'Bielecki J, Youngman P, Connelly P, Portnoy DA. 1990. Bacillus subtilis expressing a haemolysin',
  'gene from Listeria monocytogenes can grow in mammalian cells. Nature 345:175–176.',
  'Bliska JB, Casadevall A. 2009. Intracellular pathogenic bacteria and fungi. Nat Rev Microbiol',
  '7:165–171.',
  'Bolton SJ, Perry VH. 1997. Histone H1; a neuronal protein that binds bacterial',
  'lipopolysaccharide. J Neurocytol 26:823–831.',
  'Bozza PT, Viola JP. 2010. Lipid droplets in inflammation and cancer. Prostaglandins Leukot',
  'Essent Fatty Acids 82:243–250.',
  'Brasaemle DL, Dolios G, Shapiro L, Wang R. 2004. Proteomic analysis of proteins associated with',
  'lipid droplets of basal and lipolytically stimulated 3T3-L1 adipocytes. J Biol Chem 279:46835–',
  '46842.',
  'Cermelli S, Guo Y, Gross SP, Welte MA. 2006. The lipid-droplet proteome reveals that droplets are',
  'a protein-storage depot. Curr Biol 16:1783–1795.',
  '',
  'De Lucca AJ, Heden LO, Ingber B, Bhatnagar D. 2011. Antifungal properties of wheat histones',
  '(H1-H4) and purified wheat histone H1. J Agric Food Chem 59:6933–6939.',
  'Fernandes JM, Molle G, Kemp GD, Smith VJ. 2004. Isolation and characterisation of oncorhyncin',
  'II, a histone H1-derived antimicrobial peptide from skin secretions of rainbow trout,',
  'Oncorhynchus mykiss. Dev Comp Immunol 28:127–138.',
  'Xu Y, Zhang Z, Wang Q, Li P, Chen L, Zhou H, Liu J, Sun X, Zhao Y, Huang W, Yang M, Wu T,',
  'Ma K, Lin S. 2012. A long author list that wraps across lines. Cell 150:1–10. doi: 10.1016/j.cell.2012.01.001',
].join('\n');

const PRIMEIROS_ESPERADOS = [
  'Augusto',
  'Bielecki',
  'Bliska',
  'Bolton',
  'Bozza',
  'Brasaemle',
  'Cermelli',
  'Lucca',
  'Fernandes',
  'Xu',
];

// ---------------------------------------------------------------------------
// Validacao de linha
// ---------------------------------------------------------------------------
caso(
  '1. aceita referencias autor e data em caixa mista (uma ou varias iniciais, particulas)',
  () => {
    const aceitas = [
      'Bliska JB, Casadevall A. 2009. Intracellular pathogenic bacteria and fungi. Nat Rev Microbiol 7:165–171.',
      'Bielecki J, Youngman P, Connelly P, Portnoy DA. 1990. Bacillus subtilis expressing a haemolysin gene. Nature 345:175–176.',
      'De Lucca AJ, Heden LO, Ingber B, Bhatnagar D. 2011. Antifungal properties of wheat histones. J Agric Food Chem 59:6933–6939.',
      'van der Waals JD, Smith A. 2010. A title about molecular forces. J Chem 1:2–3.',
      'Le Maréchal P, Chaby R. 2003. Histones as binding molecules. Biochemistry 42:3929–3938.',
      "O'Brien KM, Smith J. 2015. Another reference title here. PLOS ONE 10:e0123456.",
    ];
    for (const l of aceitas) assert.ok(auditor.ehLinhaReferenciaValida(l), `deveria aceitar: ${l}`);
  }
);

caso('2. aceita APA em caixa mista com ano entre parenteses', () => {
  const aceitas = [
    'Smith, J. A., & Doe, B. (2010). A study of something important. Journal of Things, 12(3), 45–67.',
    'Silva, M. R. (2019). Avaliação de sistemas de informação em saúde. Revista de Saúde Pública, 53, 1-10. https://doi.org/10.11606/s1518-8787.2019053000001',
  ];
  for (const l of aceitas) assert.ok(auditor.ehLinhaReferenciaValida(l), `deveria aceitar: ${l}`);
});

caso('3. regressao: ABNT, Vancouver numerado e institucional continuam aceitos', () => {
  const aceitas = [
    'SILVA, J. A.; SOUZA, M. Título da obra em português. Revista X, v. 2, n. 3, p. 10-20, 2019.',
    '1. Smith J, Doe A. A numbered Vancouver reference title. Lancet. 2018;391:100-10.',
    '[12] Brown T, Green R. Bracket numbered reference. BMJ. 2020;368:m100.',
    'BRASIL. Ministério da Saúde. Política Nacional de Atenção Básica. Brasília: Ministério da Saúde, 2017.',
  ];
  for (const l of aceitas) assert.ok(auditor.ehLinhaReferenciaValida(l), `deveria aceitar: ${l}`);
});

caso('4. regressao: texto narrativo e legendas com ano continuam rejeitados', () => {
  const rejeitadas = [
    'In 2010, Smith and colleagues found that the effect was significant in most patients.',
    'Os resultados de 2019 mostraram que a cobertura aumentou em todas as regiões do país.',
    'Table 2 shows the distribution of cases by year between 2015 and 2020 in the cohort.',
    'Figure 3. Monthly incidence from 2018 to 2021 in the three municipalities studied.',
    'esta seção descreve os dados de 2020 coletados nas unidades básicas de saúde.',
    'Dev Comp Immunol 28:127–138, published in 2004 by the society.',
  ];
  for (const l of rejeitadas)
    assert.ok(!auditor.ehLinhaReferenciaValida(l), `deveria rejeitar: ${l}`);
});

// ---------------------------------------------------------------------------
// Segmentacao
// ---------------------------------------------------------------------------
caso('5. segmenta o bloco eLife em uma entrada por referencia, sem colar vizinhas', () => {
  const { linhasReferencias } = auditor.dividirCorpoEReferencias(BLOCO_ELIFE);
  assert.strictEqual(
    linhasReferencias.length,
    PRIMEIROS_ESPERADOS.length,
    `esperava ${PRIMEIROS_ESPERADOS.length} entradas, veio ${linhasReferencias.length}:\n${linhasReferencias.join('\n')}`
  );
  assert.ok(linhasReferencias[1].startsWith('Bielecki J,'));
  assert.ok(
    /Biochemistry 42:3929–3938\.$/.test(linhasReferencias[0]),
    'Augusto nao pode absorver Bielecki'
  );
  assert.ok(/46842\.$/.test(linhasReferencias[5]), 'a pagina quebrada fica na mesma entrada');
  assert.ok(
    /Oncorhynchus mykiss\. Dev Comp Immunol 28:127–138\.$/.test(linhasReferencias[8]),
    'linha "II, a histone" e continuacao'
  );
  assert.ok(
    /^Xu Y, .*Ma K, Lin S\. 2012\./.test(linhasReferencias[9]),
    'lista longa de autores quebrada fica junta'
  );
});

caso(
  '6. regressao: "Sobrenome AB," no meio de lista de autores sem ano ainda nao inicia nova referencia',
  () => {
    const ini = auditor.ehInicioNovaReferencia;
    assert.strictEqual(
      typeof ini,
      'function',
      'ehInicioNovaReferencia precisa ser exportada para teste'
    );
    assert.ok(!ini('Ma K, Lin S. 2012. A long author list.', 'Xu Y, Zhang Z, Wang Q, Li P,'));
    assert.ok(
      ini(
        'Bielecki J, Youngman P. 1990. Title.',
        'Augusto LA, Chaby R. 2003. Histones. Biochemistry 42:3929–3938.'
      )
    );
    assert.ok(
      ini(
        'De Lucca AJ, Heden LO. 2011. Title.',
        'Cermelli S. 2006. The proteome. Curr Biol 16:1783–1795.'
      )
    );
    assert.ok(
      !ini(
        'II, a histone H1-derived antimicrobial peptide,',
        'Fernandes JM, Smith VJ. 2004. Isolation of oncorhyncin'
      )
    );
    assert.ok(
      !ini(
        'Essent Fatty Acids 82:243–250.',
        'Bozza PT, Viola JP. 2010. Lipid droplets. Prostaglandins Leukot'
      )
    );
  }
);

// ---------------------------------------------------------------------------
// Campos
// ---------------------------------------------------------------------------
caso('7. titulo autor e data: o ano depois dos autores nao vira titulo', () => {
  const f = auditor.extrairAutorETituloDeReferencia;
  const a = f(
    'Augusto LA, Decottignies P, Synguelakis M, Nicaise M, Le Maréchal P, Chaby R. 2003. Histones: a novel class of lipopolysaccharide-binding molecules. Biochemistry 42:3929–3938.'
  );
  assert.strictEqual(a.primeiroSobrenome, 'Augusto');
  assert.strictEqual(
    a.tituloExtraido,
    'Histones: a novel class of lipopolysaccharide-binding molecules'
  );
  const b = f(
    'Bliska JB, Casadevall A. 2009b. Intracellular pathogenic bacteria and fungi. Nat Rev Microbiol 7:165–171.'
  );
  assert.strictEqual(b.tituloExtraido, 'Intracellular pathogenic bacteria and fungi');
  const apa = f(
    'Smith, J. A., & Doe, B. (2010). A study of something important. Journal of Things, 12(3), 45–67.'
  );
  assert.strictEqual(apa.tituloExtraido, 'A study of something important');
});

caso('8. regressao: titulos ABNT e Vancouver numerado nao mudam', () => {
  const f = auditor.extrairAutorETituloDeReferencia;
  assert.strictEqual(
    f('SILVA, J. A.; SOUZA, M. Título da obra em português. Revista X, v. 2, n. 3, p. 10-20, 2019.')
      .tituloExtraido,
    'Título da obra em português'
  );
  assert.strictEqual(
    f('1. Smith J, Doe A. A numbered Vancouver reference title. Lancet. 2018;391:100-10.')
      .tituloExtraido,
    'A numbered Vancouver reference title'
  );
});

caso(
  '9. analisarLinhasReferencias devolve todas as entradas do bloco eLife com autor, ano, titulo e DOI',
  () => {
    const { linhasReferencias } = auditor.dividirCorpoEReferencias(BLOCO_ELIFE);
    const ents = auditor.analisarLinhasReferencias(linhasReferencias, null);
    assert.deepStrictEqual(
      ents.map((e) => e.primeiroSobrenome),
      PRIMEIROS_ESPERADOS
    );
    assert.deepStrictEqual(
      ents.map((e) => e.ano),
      ['2003', '1990', '2009', '1997', '2010', '2004', '2006', '2011', '2004', '2012']
    );
    assert.ok(
      ents.every((e) => e.tituloBuscado && !/^(?:19|20)\d\d/.test(e.tituloBuscado)),
      'nenhum titulo pode ser so o ano'
    );
    assert.strictEqual(ents[9].doi, '10.1016/j.cell.2012.01.001');
  }
);

// ---------------------------------------------------------------------------
// Benchmark (subconjunto da bancada, metas fixadas antes da correcao)
// ---------------------------------------------------------------------------
caso(
  '10. benchmark em 8 PDFs eLife: segmentacao F1 >= 0,80; autor >= 0,70; ano >= 0,75; titulo >= 0,50',
  async () => {
    const pipeline = require('../benchmarks/extracao_referencias/pipeline_atual.cjs');
    const avaliacao = require('../benchmarks/extracao_referencias/avaliacao.cjs');
    const { montarOuro } = require('../benchmarks/extracao_referencias/ouro_jats.cjs');
    const dirCorpus = path.join(__dirname, 'bancada', 'corpus', 'reais', 'reais');
    const dirJats = path.join(__dirname, 'bancada', 'src', 'elife');
    if (!fs.existsSync(dirCorpus) || !fs.existsSync(dirJats)) {
      console.log('   (aviso: corpus da bancada ausente; caso ignorado)');
      return;
    }
    const gabs = fs
      .readdirSync(dirCorpus)
      .filter((n) => n.endsWith('_limpo.gabarito.json'))
      .sort()
      .slice(0, 8);
    assert.strictEqual(gabs.length, 8);
    const contagens = [];
    for (const g of gabs) {
      const gab = JSON.parse(fs.readFileSync(path.join(dirCorpus, g), 'utf8'));
      const ouro = montarOuro(fs.readFileSync(path.join(dirJats, gab.fonte), 'utf8'), gab);
      const texto = await pipeline.extrairTextoComPdfjs(
        path.join(dirCorpus, g.replace('.gabarito.json', '.pdf'))
      );
      contagens.push(
        avaliacao.avaliarDocumento(ouro, pipeline.extrairDoTexto(texto), {
          camposSuportados: pipeline.CAMPOS_SUPORTADOS,
        })
      );
    }
    const m = avaliacao.metricasDeContagens(avaliacao.somarContagens(contagens));
    const resumo = `seg ${m.segmentacao.f1.toFixed(3)} autor ${m.campos.primeiroAutor.f1.toFixed(3)} ano ${m.campos.ano.f1.toFixed(3)} titulo ${m.campos.titulo.f1.toFixed(3)}`;
    console.log(`   (${resumo})`);
    assert.ok(m.segmentacao.f1 >= 0.8, resumo);
    assert.ok(m.campos.primeiroAutor.f1 >= 0.7, resumo);
    assert.ok(m.campos.ano.f1 >= 0.75, resumo);
    assert.ok(m.campos.titulo.f1 >= 0.5, resumo);
  }
);

(async () => {
  console.log('--- RODADA 4: REFERENCIAS AUTOR E DATA ---');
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
