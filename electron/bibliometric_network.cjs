'use strict';

/**
 * electron/bibliometric_network.cjs
 *
 * Bibliometria Local (Fase 5 - Aditivo):
 * Analisa a biblioteca local do manuscrito e produz:
 * 1. Grafo de Coautoria: nos = autores, arestas = coautoria em mesma referencia (peso = n ocorrencias).
 * 2. Grafo de Cocitacao: nos = referencias, arestas = citadas juntas em mesmo grupo de citacao.
 * 3. Grafo de Acoplamento Bibliografico: refs que compartilham citacoes (acoplamento por referencia compartilhada).
 * 4. Evolucao Temporal de Termos/Descritores: contagem por ano de termos extraidos de titulos/abstract/keywords.
 * 5. Exportacao: JSON, CSV e GraphML para analise externa (JabRef, Gephi, VOSviewer, bibliometrix).
 *
 * Tudo eh livre de dependencias externas (apenas Node.js stdlib).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Normaliza um nome/termo para chave canonica (minusculo, sem acentos, alfanumerico).
 */
function normalizarChave(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Extrai sobrenome de um autor (ultimo token do nome normalizado).
 */
function sobrenomeAutor(autor) {
  const norm = normalizarChave(autor || '');
  const partes = norm.split(/\s+/).filter(Boolean);
  return partes.length ? partes[partes.length - 1] : '';
}

/**
 * Extrai termos de uma referencia (titulo, abstract, keywords do CSL + descricao).
 */
function extrairTermos(ref = {}) {
  const csl = ref.csl || {};
  const blobs = [
    csl.title || '',
    csl.abstract || '',
    ref.descricao || '',
    typeof csl.keywords === 'string'
      ? csl.keywords
      : Array.isArray(csl.keywords)
        ? csl.keywords.join(' ')
        : '',
  ];
  const texto = blobs.join(' ').toLowerCase();
  const termos = texto
    .split(/[^a-zà-ú0-9]+/)
    .map((t) => normalizarChave(t).trim())
    .filter((t) => t.length >= 3);
  return termos;
}

/**
 * Constrroi grafo de Coautoria.
 * Nos = autores (sobrenome normalizado). Arestas entre autores que aparecem juntos
 * como coautores na mesma referencia. Peso = quantidade de referencias em que coautentram.
 */
function construirGrafoCoautoria(refsMapeadas = []) {
  const nosMap = new Map();
  const arestaMap = new Map();

  const registrarNo = (autor) => {
    const chave = normalizarChave(autor) || 'desconhecido';
    if (!nosMap.has(chave)) {
      nosMap.set(chave, { id: chave, rotulo: autor || 'Desconhecido', grau: 0, pesoCoautoria: 0 });
    }
    return chave;
  };

  const addAresta = (a, b) => {
    if (a === b) return;
    const chave = [a, b].sort().join('|');
    if (!arestaMap.has(chave)) {
      arestaMap.set(chave, { origem: a, destino: b, peso: 0, refs: [] });
    }
    const aresta = arestaMap.get(chave);
    aresta.peso++;
  };

  for (const ref of refsMapeadas || []) {
    const csl = ref.csl || {};
    const autores = Array.isArray(csl.author) ? csl.author : [];
    const chaves = [];

    for (const a of autores) {
      const fam = a.family || a.literal || '';
      if (!fam) continue;
      const chave = registrarNo(fam);
      chaves.push(chave);
      const no = nosMap.get(chave);
      no.pesoCoautoria++;
    }

    // Arestas entre todos os pares de coautores da mesma referencia
    for (let i = 0; i < chaves.length; i++) {
      for (let j = i + 1; j < chaves.length; j++) {
        addAresta(chaves[i], chaves[j]);
      }
    }
  }

  // Grau de cada no (quantidade de arestas incidentes)
  for (const aresta of arestaMap.values()) {
    const noO = nosMap.get(aresta.origem);
    const noD = nosMap.get(aresta.destino);
    if (noO) noO.grau = (noO.grau || 0) + 1;
    if (noD) noD.grau = (noD.grau || 0) + 1;
  }

  const nos = Array.from(nosMap.values());
  const arestas = Array.from(arestaMap.values());

  return {
    tipo: 'coautoria',
    totalNos: nos.length,
    totalArestas: arestas.length,
    nos,
    arestas,
  };
}

/**
 * Constrroi grafo de Cocitacao.
 * Nos = referencias (id). Arestas entre referencias citadas juntas no mesmo
 * grupo de citacao. Peso = numero de grupos em que aparecem juntas.
 */
function construirGrafoCocitacao(refsMapeadas = [], gruposCitacao = []) {
  const refIdSet = new Set((refsMapeadas || []).map((r) => r.id));
  const nosMap = new Map();
  const arestaMap = new Map();

  for (const r of refsMapeadas || []) {
    if (r.id)
      nosMap.set(r.id, { id: r.id, rotulo: r.primeiroSobrenome || r.id, ano: r.ano || null });
  }

  const addAresta = (a, b) => {
    if (a === b) return;
    if (!refIdSet.has(a) || !refIdSet.has(b)) return;
    const chave = [a, b].sort().join('|');
    if (!arestaMap.has(chave)) {
      arestaMap.set(chave, { origem: a, destino: b, peso: 0 });
    }
    arestaMap.get(chave).peso++;
  };

  for (const grupo of gruposCitacao || []) {
    const ids = Array.isArray(grupo) ? grupo.filter((id) => refIdSet.has(id)) : [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        addAresta(ids[i], ids[j]);
      }
    }
  }

  const nos = Array.from(nosMap.values());
  const arestas = Array.from(arestaMap.values());

  return {
    tipo: 'cocitacao',
    totalNos: nos.length,
    totalArestas: arestas.length,
    nos,
    arestas,
  };
}

/**
 * Constrroi grafo de Acoplamento Bibliografico.
 * Duas referencias estao acopladas quando compartilham pelo menos uma citacao
 * (aparecem juntas em algum grupo de citacao). Peso = numero de citacoes compartilhadas.
 */
function construirGrafoAcoplamentoBibliografico(gruposCitacao = []) {
  const arestaMap = new Map();
  const refsEnvolvidas = new Set();

  const addAresta = (a, b) => {
    if (a === b) return;
    const chave = [a, b].sort().join('|');
    if (!arestaMap.has(chave)) {
      arestaMap.set(chave, { origem: a, destino: b, peso: 0 });
    }
    arestaMap.get(chave).peso++;
  };

  for (const grupo of gruposCitacao || []) {
    const ids = Array.isArray(grupo) ? grupo : [];
    for (const id of ids) refsEnvolvidas.add(id);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        addAresta(ids[i], ids[j]);
      }
    }
  }

  const arestas = Array.from(arestaMap.values());

  return {
    tipo: 'acoplamento_bibliografico',
    totalRefsEnvolvidas: refsEnvolvidas.size,
    totalArestas: arestas.length,
    arestas,
  };
}

/**
 * Evolucao temporal de termos/descritores: contagem de ocorrencias de cada termo por ano.
 */
function evolucaoTemporalTermos(refsMapeadas = [], anoReferencia = new Date().getFullYear()) {
  const anoRef = Number(anoReferencia) || new Date().getFullYear();
  const porAno = new Map();

  for (const ref of refsMapeadas || []) {
    const ano = Number(
      ref.ano ||
        (ref.csl &&
          ref.csl.issued &&
          ref.csl.issued['date-parts'] &&
          ref.csl.issued['date-parts'][0][0]) ||
        0
    );
    if (!ano) continue;
    const termos = extrairTermos(ref);
    if (!porAno.has(ano)) porAno.set(ano, new Map());
    const mapaTermos = porAno.get(ano);
    for (const termo of termos) {
      mapaTermos.set(termo, (mapaTermos.get(termo) || 0) + 1);
    }
  }

  const resultado = [];
  for (const [ano, mapaTermos] of porAno.entries()) {
    const totalReferencias = (refsMapeadas || []).filter((r) => {
      const a = Number(
        r.ano ||
          (r.csl &&
            r.csl.issued &&
            r.csl.issued['date-parts'] &&
            r.csl.issued['date-parts'][0][0]) ||
          0
      );
      return a === ano;
    }).length;
    const termos = Array.from(mapaTermos.entries())
      .map(([termo, contagem]) => ({ termo, contagem }))
      .sort((a, b) => b.contagem - a.contagem);
    resultado.push({
      ano,
      totalReferencias,
      termos,
      totalTermos: termos.reduce((s, t) => s + t.contagem, 0),
    });
  }

  resultado.sort((a, b) => b.ano - a.ano);
  return {
    anoReferencia: anoRef,
    totalAnos: resultado.length,
    evolucao: resultado,
  };
}

/**
 * Metricas resumidas de um grafo (nos + arestas).
 */
function metricasGrafo(grafo = {}) {
  const nos = Array.isArray(grafo.nos) ? grafo.nos : [];
  const arestas = Array.isArray(grafo.arestas) ? grafo.arestas : [];
  const n = nos.length;
  const m = arestas.length;

  const densidade = n > 1 ? (2 * m) / (n * (n - 1)) : 0;
  const grauMedio = n > 0 ? (2 * m) / n : 0;

  // Componentes conectados via Union-Find simples
  const pai = {};
  const find = (x) => {
    if (pai[x] === undefined) pai[x] = x;
    if (pai[x] !== x) pai[x] = find(pai[x]);
    return pai[x];
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) pai[rb] = ra;
  };
  for (const no of nos) find(no.id);
  for (const aresta of arestas) {
    if (aresta.origem && aresta.destino) union(aresta.origem, aresta.destino);
  }
  const componentes = new Set(nos.map((no) => find(no.id))).size;

  const grauMaximo = nos.reduce((max, no) => Math.max(max, no.grau || 0), 0);
  const autorMaisConectado = nos.reduce(
    (best, no) => ((no.grau || 0) > (best.grau || 0) ? no : best),
    { id: null, grau: 0 }
  );

  return {
    totalNos: n,
    totalArestas: m,
    densidade: Number(densidade.toFixed(4)),
    grauMedio: Number(grauMedio.toFixed(2)),
    grauMaximo,
    componentesConectados: componentes,
    autorMaisConectado: autorMaisConectado.id || null,
  };
}

/**
 * Escapa atributo XML para GraphML.
 */
function escXmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Exporta grafo para GraphML (formato padronizado para Gephi, VOSviewer, etc.).
 */
function exportarGraphMl(grafo = {}, caminhoSaida = null) {
  const nos = Array.isArray(grafo.nos) ? grafo.nos : [];
  const arestas = Array.isArray(grafo.arestas) ? grafo.arestas : [];

  const linhas = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<graphml xmlns="http://graphml.graphdrawing.org/xmlns" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://graphml.graphdrawing.org/xmlns http://graphml.graphdrawing.org/xmlns/1.0/graphml.xsd">',
    '  <key id="label" for="node" attr.name="label" attr.type="string"/>',
    `  <key id="tipo" for="graph" attr.name="tipo" attr.type="string"/>`,
    '  <graph edgedefault="undirected">',
  ];

  for (const no of nos) {
    const label = escXmlAttr(no.rotulo || no.id || '');
    linhas.push(`    <node id="${escXmlAttr(no.id)}"><data key="label">${label}</data></node>`);
  }

  for (const aresta of arestas) {
    const peso = Number(aresta.peso || 1);
    linhas.push(
      `    <edge source="${escXmlAttr(aresta.origem)}" target="${escXmlAttr(aresta.destino)}"><data key="peso">${peso}</data></edge>`
    );
  }

  linhas.push('  </graph>', '</graphml>');
  const conteudo = linhas.join('\n') + '\n';

  if (caminhoSaida) {
    fs.writeFileSync(caminhoSaida, conteudo, 'utf8');
  }

  return { ok: true, caminhoSaida, tamanhoBytes: Buffer.byteLength(conteudo, 'utf8'), conteudo };
}

/**
 * Exporta resultados para CSV (nos, arestas e evolucao temporal).
 */
function exportarCsv({ grafoCoautoria, grafoCocitacao, evolucao } = {}, caminhoSaida = null) {
  const linhas = [];

  // Secao: nos de coautoria (autor, grau, peso_coautoria)
  linhas.push('# Grafo de Coautoria');
  linhas.push('autor,grau,peso_coautoria');
  const nosCo = Array.isArray(grafoCoautoria?.nos) ? grafoCoautoria.nos : [];
  for (const no of nosCo) {
    linhas.push(`${escXmlAttr(no.rotulo || no.id)},${no.grau || 0},${no.pesoCoautoria || 0}`);
  }

  linhas.push('');
  linhas.push('# Arestas de Coautoria (origem,destino,peso)');
  linhas.push('origem,destino,peso');
  const arestasCo = Array.isArray(grafoCoautoria?.arestas) ? grafoCoautoria.arestas : [];
  for (const a of arestasCo) {
    linhas.push(`${escXmlAttr(a.origem)},${escXmlAttr(a.destino)},${a.peso || 0}`);
  }

  linhas.push('');
  linhas.push('# Evolucao Temporal de Termos (ano,termo,contagem,total_referencias)');
  linhas.push('ano,termo,contagem,total_referencias');
  const evo = Array.isArray(evolucao?.evolucao) ? evolucao.evolucao : [];
  for (const epoca of evo) {
    for (const t of epoca.termos || []) {
      linhas.push(
        `${epoca.ano},${escXmlAttr(t.termo)},${t.contagem},${epoca.totalReferencias || 0}`
      );
    }
  }

  const conteudo = linhas.join('\n') + '\n';

  if (caminhoSaida) {
    fs.writeFileSync(caminhoSaida, conteudo, 'utf8');
  }

  return { ok: true, caminhoSaida, tamanhoBytes: Buffer.byteLength(conteudo, 'utf8'), conteudo };
}

/**
 * Exporta resultados para JSON.
 */
function exportarJson(resultado = {}, caminhoSaida = null) {
  const payload = {
    versao: 1,
    geradoEm: new Date().toISOString(),
    grafoCoautoria: resultado.grafoCoautoria || null,
    grafoCocitacao: resultado.grafoCocitacao || null,
    grafoAcoplamento: resultado.grafoAcoplamento || null,
    evolucaoTemporal: resultado.evolucao || null,
    metricasCoautoria: resultado.grafoCoautoria ? metricasGrafo(resultado.grafoCoautoria) : null,
    metricasCocitacao: resultado.grafoCocitacao ? metricasGrafo(resultado.grafoCocitacao) : null,
  };
  const conteudo = JSON.stringify(payload, null, 2) + '\n';

  if (caminhoSaida) {
    fs.writeFileSync(caminhoSaida, conteudo, 'utf8');
  }

  return { ok: true, caminhoSaida, tamanhoBytes: Buffer.byteLength(conteudo, 'utf8'), conteudo };
}

module.exports = {
  normalizarChave,
  sobrenomeAutor,
  extrairTermos,
  construirGrafoCoautoria,
  construirGrafoCocitacao,
  construirGrafoAcoplamentoBibliografico,
  evolucaoTemporalTermos,
  metricasGrafo,
  exportarGraphMl,
  exportarCsv,
  exportarJson,
};
