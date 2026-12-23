'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  construirGrafoCoautoria,
  construirGrafoCocitacao,
  construirGrafoAcoplamentoBibliografico,
  evolucaoTemporalTermos,
  exportarGraphMl,
  exportarCsv,
  exportarJson,
  metricasGrafo,
} = require('../electron/analysis/bibliometrics/bibliometric_network.cjs');

function ref(autor, ano, coautores = [], desc = '', termos = []) {
  return {
    id: `ref-${autor}-${ano}`,
    primeiroSobrenome: autor,
    ano,
    coautores: Array.isArray(coautores) ? coautores : [],
    csl: {
      author: [{ family: autor, given: '' }, ...coautores.map((a) => ({ family: a, given: '' }))],
      issued: { 'date-parts': [[ano]] },
      title: desc,
      abstract: desc,
      keywords: termos.join('; '),
    },
    descricao: desc,
    termos,
  };
}

async function runTests() {
  console.log('=== Fase 5 Tests: Bibliometria Local (Grafos, Evolucao Temporal, Exportacao) ===');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-fase5-'));

  try {
    // ------------------------------------------------------------------
    // 1. Grafo de Coautoria (nos = autores, arestas = coautoria em mesma ref)
    // ------------------------------------------------------------------
    const refsCoautoria = [
      ref('Silva', 2024, ['Santos', 'Oliveira'], 'Artigo A sobre saude', ['saude', 'fhir']),
      ref('Santos', 2024, ['Silva', 'Oliveira'], 'Artigo A sobre saude', ['saude']),
      ref('Costa', 2023, ['Pereira'], 'Artigo B sobre vacinas', ['vacina']),
      ref('Pereira', 2023, ['Costa'], 'Artigo B sobre vacinas', ['vacina', 'saude']),
      ref('Almeida', 2022, [], 'Artigo C so', ['outro']),
    ];

    const grafoCoautoria = construirGrafoCoautoria(refsCoautoria);

    // Nós únicos: Silva, Santos, Oliveira, Costa, Pereira, Almeida = 6
    assert.strictEqual(
      grafoCoautoria.nos.length,
      6,
      'Grafo de coautoria deve ter 6 autores distintos'
    );
    // Silva-Santos, Silva-Oliveira, Santos-Oliveira (ref 2024 x2) + Costa-Pereira (ref 2023 x2) = 4 arestas unicas
    assert.strictEqual(grafoCoautoria.arestas.length, 4, 'Quatro arestas unicas de coautoria');

    // Silva e Santos coautentram (refs 2024 x2)
    const arestaSilvaSantos = grafoCoautoria.arestas.find(
      (a) =>
        (a.origem === 'silva' && a.destino === 'santos') ||
        (a.origem === 'santos' && a.destino === 'silva')
    );
    assert(arestaSilvaSantos, 'Aresta Silva-Santos deve existir');
    assert.strictEqual(
      arestaSilvaSantos.peso,
      2,
      'Peso da aresta Silva-Santos = 2 (duas referencias de 2024)'
    );

    // Almeida sozinho => grau 0, sem arestas
    const noAlmeida = grafoCoautoria.nos.find((n) => n.id === 'almeida');
    assert(noAlmeida, 'No Almeida deve existir');
    assert.strictEqual(noAlmeida.grau, 0, 'Almeida nao tem coautores => grau 0');

    console.log('✓ Grafo de Coautoria (nos, arestas, pesos, grau) passed');

    // ------------------------------------------------------------------
    // 2. Grafo de Cocitacao (nos = referencias, arestas = citadas juntas)
    // ------------------------------------------------------------------
    const gruposCita = [
      ['ref-Silva-2024', 'ref-Santos-2024', 'ref-Costa-2023'], // citadas juntas no paragrafo 1
      ['ref-Silva-2024', 'ref-Almeida-2022'], // citadas juntas no paragrafo 2
      ['ref-Costa-2023', 'ref-Pereira-2023'], // citadas juntas no paragrafo 3
    ];

    const grafoCocitacao = construirGrafoCocitacao(refsCoautoria, gruposCita);

    assert.strictEqual(grafoCocitacao.nos.length, 5, '5 referencias sao nos do grafo de cocitacao');
    // Silva-2024 e Santos-2024 aparecem juntas no grupo 1 => aresta
    const arestaCocit = grafoCocitacao.arestas.find(
      (a) =>
        (a.origem === 'ref-Silva-2024' && a.destino === 'ref-Santos-2024') ||
        (a.origem === 'ref-Santos-2024' && a.destino === 'ref-Silva-2024')
    );
    assert(arestaCocit, 'Aresta de cocitacao Silva-2024 <-> Santos-2024 deve existir');
    assert.strictEqual(arestaCocit.peso, 1, 'Peso da cocitacao = 1');

    // Silva-2024 e Almeida-2022 aparecem juntas no grupo 2
    const arestaCocit2 = grafoCocitacao.arestas.find(
      (a) =>
        (a.origem === 'ref-Silva-2024' && a.destino === 'ref-Almeida-2022') ||
        (a.origem === 'ref-Almeida-2022' && a.destino === 'ref-Silva-2024')
    );
    assert(arestaCocit2, 'Aresta de cocitacao Silva-2024 <-> Almeida-2022 deve existir');

    console.log('✓ Grafo de Cocitacao (nos, arestas por grupos de citacao) passed');

    // ------------------------------------------------------------------
    // 3. Grafo de Acoplamento Bibliografico (ref compartilha citacoes)
    // ------------------------------------------------------------------
    const grafoAcoplamento = construirGrafoAcoplamentoBibliografico(gruposCita);

    assert(Array.isArray(grafoAcoplamento.arestas), 'Deve retornar lista de arestas');
    // Acoplamento entre refs que aparecem juntas em algum grupo
    assert.strictEqual(
      grafoAcoplamento.arestas.length >= 1,
      true,
      'Deve haver pelo menos 1 aresta de acoplamento'
    );

    console.log('✓ Grafo de Acoplamento Bibliografico passed');

    // ------------------------------------------------------------------
    // 4. Evolucao Temporal de Termos/Descritores (contagem por ano)
    // ------------------------------------------------------------------
    const evolucao = evolucaoTemporalTermos(refsCoautoria).evolucao;

    // 2024: saude(2), fhir(1); 2023: vacina(2), saude(1); 2022: outro(1)
    const termo2024 = evolucao.find((e) => e.ano === 2024);
    assert(termo2024, 'Evolucao deve incluir ano 2024');
    assert.strictEqual(termo2024.totalReferencias, 2, 'Duas referencias de 2024');
    const saude2024 = termo2024.termos.find((t) => t.termo === 'saude');
    assert(saude2024, 'Termo saude deve aparecer em 2024');
    assert.strictEqual(
      saude2024.contagem,
      8,
      'saude aparece 8 vezes em 2024 (title+abstract+descricao+keywords em 2 refs)'
    );

    const termo2023 = evolucao.find((e) => e.ano === 2023);
    assert(termo2023, 'Evolucao deve incluir ano 2023');
    assert.strictEqual(termo2023.totalReferencias, 2, 'Duas referencias de 2023');

    console.log('✓ Evolucao Temporal de Termos (contagem por ano) passed');

    // ------------------------------------------------------------------
    // 5. Exportacao JSON
    // ------------------------------------------------------------------
    const jsonPath = path.join(tmpDir, 'bibliometria.json');
    const resJson = exportarJson({ grafoCoautoria, grafoCocitacao, evolucao }, jsonPath);
    assert.strictEqual(resJson.ok, true);
    assert(fs.existsSync(jsonPath), 'Arquivo JSON deve ser gravado');
    const conteudoJson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    assert(
      Array.isArray(conteudoJson.grafoCoautoria.nos),
      'JSON deve conter nos do grafo de coautoria'
    );
    assert(Array.isArray(conteudoJson.evolucaoTemporal), 'JSON deve conter evolucao temporal');

    console.log('✓ Exportacao JSON passed');

    // ------------------------------------------------------------------
    // 6. Exportacao CSV
    // ------------------------------------------------------------------
    const csvPath = path.join(tmpDir, 'bibliometria.csv');
    const resCsv = exportarCsv({ grafoCoautoria, grafoCocitacao, evolucao }, csvPath);
    assert.strictEqual(resCsv.ok, true);
    assert(fs.existsSync(csvPath), 'Arquivo CSV deve ser gravado');
    const conteudoCsv = fs.readFileSync(csvPath, 'utf8');
    assert(conteudoCsv.includes('autor,grau'), 'CSV deve conter cabecalho de autores/grau');
    assert(
      conteudoCsv.includes('ano,termo,contagem'),
      'CSV deve conter cabecalho de evolucao temporal'
    );

    console.log('✓ Exportacao CSV passed');

    // ------------------------------------------------------------------
    // 7. Exportacao GraphML
    // ------------------------------------------------------------------
    const graphmlPath = path.join(tmpDir, 'bibliometria.graphml');
    const resGraphml = exportarGraphMl(grafoCoautoria, graphmlPath);
    assert.strictEqual(resGraphml.ok, true);
    assert(fs.existsSync(graphmlPath), 'Arquivo GraphML deve ser gravado');
    const conteudoGraphml = fs.readFileSync(graphmlPath, 'utf8');
    assert(conteudoGraphml.includes('<graphml'), 'GraphML deve conter raiz graphml');
    assert(conteudoGraphml.includes('<graph'), 'GraphML deve conter elemento graph');
    assert(conteudoGraphml.includes('<node'), 'GraphML deve conter elementos node');
    assert(conteudoGraphml.includes('<edge'), 'GraphML deve conter elementos edge');

    console.log('✓ Exportacao GraphML passed');

    // ------------------------------------------------------------------
    // 8. Metricas de Grafo (densidade, componentes, grau medio)
    // ------------------------------------------------------------------
    const metricas = metricasGrafo(grafoCoautoria);
    assert(Number.isFinite(metricas.densidade), 'Densidade deve ser numerica finita');
    assert(Number.isFinite(metricas.grauMedio), 'Grau medio deve ser numerico finito');
    assert(
      Number.isInteger(metricas.componentesConectados),
      'Componentes conectados deve ser inteiro'
    );

    console.log('✓ Metricas de Grafo passed');
    console.log('ALL FASE 5 TESTS PASSED');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
