'use strict';

// Todo texto passado a tr() precisa existir em inglês, espanhol, francês e chinês,
// com os mesmos marcadores {0}, {1}… do português.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const espree = require('espree'); // instalado com o ESLint

const SRC = path.join(__dirname, '..', 'src');
const frases = (idioma) =>
  JSON.parse(fs.readFileSync(path.join(SRC, 'locales', `${idioma}.json`), 'utf8')).phrases;
const listar = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((x) => {
    const p = path.join(dir, x.name);
    if (x.isDirectory()) return listar(p);
    return /\.jsx?$/.test(x.name) ? [p] : [];
  });
const marcadores = (s) => [...new Set(s.match(/\{\d+\}/g) || [])].sort().join();

const usados = []; // { texto, ingles, onde }
const comVariavelDentro = [];

for (const arquivo of listar(SRC)) {
  const ast = espree.parse(fs.readFileSync(arquivo, 'utf8'), {
    ecmaVersion: 'latest',
    sourceType: 'module',
    ecmaFeatures: { jsx: true },
    loc: true,
  });
  const coletar = (no, ingles, onde) => {
    if (!no) return;
    if (no.type === 'Literal' && typeof no.value === 'string') {
      usados.push({ texto: no.value, ingles, onde });
    } else if (no.type === 'TemplateLiteral') {
      if (no.expressions.length) comVariavelDentro.push(onde);
      else usados.push({ texto: no.quasis[0].value.cooked, ingles, onde });
    } else if (no.type === 'ConditionalExpression') {
      coletar(no.consequent, ingles, onde);
      coletar(no.alternate, ingles, onde);
    }
  };
  const visitar = (no) => {
    if (!no || typeof no !== 'object') return;
    if (Array.isArray(no)) return no.forEach(visitar);
    if (no.type === 'CallExpression' && no.callee.name === 'tr') {
      const [pt, en] = no.arguments;
      coletar(
        pt,
        Boolean(en && en.value !== null),
        `${path.basename(arquivo)}:${no.loc.start.line}`
      );
    }
    for (const chave in no) if (chave !== 'loc') visitar(no[chave]);
  };
  visitar(ast);
}

assert.ok(usados.length > 1500, `só ${usados.length} textos encontrados: a coleta falhou?`);
// O dicionário é consultado pelo texto exato: variável vai em tr('… {0}', '… {0}', [valor])
assert.deepStrictEqual(comVariavelDentro, []);

const en = frases('en');
const problemas = [];
for (const { texto, ingles, onde } of usados) {
  if (!/\p{L}{2}/u.test(texto)) continue;
  if (!ingles && !en[texto]) problemas.push(`${onde} sem inglês: ${texto}`);
}
for (const idioma of ['es', 'fr', 'zh-CN']) {
  const dicionario = frases(idioma);
  for (const { texto, onde } of usados) {
    if (!/\p{L}{2}/u.test(texto)) continue;
    const traducao = dicionario[texto];
    if (!traducao) problemas.push(`${onde} sem ${idioma}: ${texto}`);
    else if (marcadores(traducao) !== marcadores(texto)) {
      problemas.push(`${onde} marcadores diferentes em ${idioma}: ${texto}`);
    }
  }
}
assert.deepStrictEqual(problemas, []);
console.log(`OK test_i18n_cobertura (${usados.length} textos em 5 idiomas)`);
