'use strict';

/**
 * Fase 6: Internacionalização (i18n) e atualização do MANUAL_DE_USO.md.
 *
 * Requisitos:
 * - Locales es.json e fr.json completos (mesmas chaves de pt-BR.json e en.json)
 * - menu.version alinhado entre pt-BR.json, en.json, es.json, fr.json (v1.2.1)
 * - MANUAL_DE_USO.md atualizado com seções da Fase 6 (RoB/PRISMA export, zotero connector, i18n)
 * - UA em metadata.cjs e searchers.cjs atualizado para v1.2.1
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

async function runTests() {
  console.log('=== Fase 6 Tests: i18n e MANUAL_DE_USO.md ===');

  const localesDir = path.join(__dirname, '..', 'src', 'locales');
  const ptBr = JSON.parse(fs.readFileSync(path.join(localesDir, 'pt-BR.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(localesDir, 'en.json'), 'utf8'));
  const es = JSON.parse(fs.readFileSync(path.join(localesDir, 'es.json'), 'utf8'));
  const fr = JSON.parse(fs.readFileSync(path.join(localesDir, 'fr.json'), 'utf8'));

  // ------------------------------------------------------------------
  // 1. Chaves de pt-BR e en são idênticas (estrutura de referência)
  // ------------------------------------------------------------------
  const chavesPtBr = coletarChaves(ptBr);
  const chavesEn = coletarChaves(en);
  assert.deepStrictEqual(
    chavesPtBr.sort(),
    chavesEn.sort(),
    'pt-BR.json e en.json devem ter as mesmas chaves'
  );
  console.log('✓ 1. pt-BR.json e en.json têm a mesma estrutura de chaves');

  // ------------------------------------------------------------------
  // 2. menu.version alinhado em todos os locales
  // ------------------------------------------------------------------
  const versoes = {
    'pt-BR': ptBr.menu.version,
    en: en.menu.version,
    es: es.menu.version,
    fr: fr.menu.version,
  };
  const versaoEsperada = 'v1.2.1';
  for (const [lang, ver] of Object.entries(versoes)) {
    assert.strictEqual(
      ver,
      versaoEsperada,
      `menu.version de ${lang} deve ser ${versaoEsperada}, encontrado: ${ver}`
    );
  }
  console.log('✓ 2. menu.version alinhado em todos os locales (v1.2.1)');

  // ------------------------------------------------------------------
  // 3. es.json e fr.json têm todas as chaves de pt-BR
  // ------------------------------------------------------------------
  const chavesEs = coletarChaves(es);
  const chavesFr = coletarChaves(fr);
  const faltandoEs = chavesPtBr.filter((c) => !chavesEs.includes(c));
  const faltandoFr = chavesPtBr.filter((c) => !chavesFr.includes(c));
  assert.strictEqual(
    faltandoEs.length,
    0,
    `es.json não deve faltar chaves: ${JSON.stringify(faltandoEs)}`
  );
  assert.strictEqual(
    faltandoFr.length,
    0,
    `fr.json não deve faltar chaves: ${JSON.stringify(faltandoFr)}`
  );
  console.log('✓ 3. es.json e fr.json têm todas as chaves de pt-BR.json');

  // ------------------------------------------------------------------
  // 4. Valores traduzidos não estão vazios nem iguais ao original (exceto app.title)
  // ------------------------------------------------------------------
  const valoresVaziosEs = [];
  const valoresVaziosFr = [];
  const naoTraduzidosEs = [];
  const naoTraduzidosFr = [];

  for (const chave of chavesPtBr) {
    const vPt = valorPorChave(ptBr, chave);
    const vEs = valorPorChave(es, chave);
    const vFr = valorPorChave(fr, chave);

    if (!vEs || vEs.trim() === '') valoresVaziosEs.push(chave);
    if (!vFr || vFr.trim() === '') valoresVaziosFr.push(chave);

    // app.title é um nome próprio, pode permanecer igual
    if (chave !== `app${SEP}title`) {
      if (vEs === vPt) naoTraduzidosEs.push(chave);
      if (vFr === vPt) naoTraduzidosFr.push(chave);
    }
  }

  assert.strictEqual(
    valoresVaziosEs.length,
    0,
    `es.json não deve ter valores vazios: ${JSON.stringify(valoresVaziosEs)}`
  );
  assert.strictEqual(
    valoresVaziosFr.length,
    0,
    `fr.json não deve ter valores vazios: ${JSON.stringify(valoresVaziosFr)}`
  );
  console.log('✓ 4. es.json e fr.json não têm valores vazios');

  // Aviso (não falha): algumas chaves podem legitimamente permanecer iguais (nomes próprios)
  if (naoTraduzidosEs.length > 0) {
    console.log(
      `  ⚠ es.json: ${naoTraduzidosEs.length} chave(s) igual(is) ao pt-BR (verificar se são nomes próprios)`
    );
  }
  if (naoTraduzidosFr.length > 0) {
    console.log(
      `  ⚠ fr.json: ${naoTraduzidosFr.length} chave(s) igual(is) ao pt-BR (verificar se são nomes próprios)`
    );
  }

  // ------------------------------------------------------------------
  // 5. UA em metadata.cjs e searchers.cjs atualizado para v1.2.1
  // ------------------------------------------------------------------
  const metadataCjs = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'core', 'metadata.cjs'),
    'utf8'
  );
  const searchersCjs = fs.readFileSync(
    path.join(__dirname, '..', 'electron', 'search', 'searchers.cjs'),
    'utf8'
  );
  assert(
    metadataCjs.includes('Bibliografia/1.2.1'),
    'metadata.cjs deve conter UA Bibliografia/1.2.1'
  );
  assert(
    searchersCjs.includes('Bibliografia/1.2.1'),
    'searchers.cjs deve conter UA Bibliografia/1.2.1'
  );
  console.log('✓ 5. UA em metadata.cjs e searchers.cjs atualizado para v1.2.1');

  // ------------------------------------------------------------------
  // 6. MANUAL_DE_USO.md atualizado com seções da Fase 6
  // ------------------------------------------------------------------
  const manualPath = path.join(__dirname, '..', 'MANUAL_DE_USO.md');
  const manual = fs.readFileSync(manualPath, 'utf8');

  const secoesFase6 = [
    'Risco de Viés (RoB 2 / ROBINS-I)',
    'PRISMA 2020',
    'zotero',
    'translation-server',
    'idioma',
    'i18n',
  ];
  for (const secao of secoesFase6) {
    assert(
      manual.toLowerCase().includes(secao.toLowerCase()),
      `MANUAL_DE_USO.md deve mencionar "${secao}" (Fase 6)`
    );
  }
  console.log('✓ 6. MANUAL_DE_USO.md atualizado com seções da Fase 6');

  // ------------------------------------------------------------------
  // 7. MANUAL menciona exportação SVG/PNG dos gráficos
  // ------------------------------------------------------------------
  assert(/svg|png/i.test(manual), 'MANUAL_DE_USO.md deve mencionar exportação SVG/PNG');
  console.log('✓ 7. MANUAL_DE_USO.md menciona exportação SVG/PNG dos gráficos');

  console.log('TODOS OS TESTES DE I18N E MANUAL PASSARAM!');
}

// Separador que não aparece nas frases usadas como chave
const SEP = '\u0000';

function coletarChaves(obj, prefixo = '') {
  const chaves = [];
  for (const [k, v] of Object.entries(obj)) {
    const chaveCompleta = prefixo ? `${prefixo}${SEP}${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      chaves.push(...coletarChaves(v, chaveCompleta));
    } else {
      chaves.push(chaveCompleta);
    }
  }
  return chaves;
}

function valorPorChave(obj, chaveCompleta) {
  const partes = chaveCompleta.split(SEP);
  let atual = obj;
  for (const p of partes) {
    if (!atual || typeof atual !== 'object' || !(p in atual)) return undefined;
    atual = atual[p];
  }
  return typeof atual === 'string' ? atual : String(atual || '');
}

runTests().catch((err) => {
  console.error('FALHOU:', err);
  process.exit(1);
});
