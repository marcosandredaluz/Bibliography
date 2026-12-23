/**
 * scripts/sync_csl.cjs
 *
 * Controlled synchronization and attribution audit script for CSL styles
 * (citation-style-language/styles) and locales (citation-style-language/locales),
 * both licensed under CC-BY-SA-3.0 (https://citationstyles.org/).
 * Preserves all <info>, <author>, <contributor>, <translator>, and <rights> XML tags.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { escreverArquivoAtomico } = require('../electron/core/atomicWrite.cjs');

const BASE_STYLES_URL = 'https://raw.githubusercontent.com/citation-style-language/styles/master';
const BASE_LOCALES_URL = 'https://raw.githubusercontent.com/citation-style-language/locales/master';

const LOCALES_CURADOS = ['pt-BR', 'pt-PT', 'en-US', 'es-ES', 'fr-FR'];

function listarEstilosCuradosPadrao(recursosDir) {
  const dirEstilos = path.join(recursosDir, 'estilos');
  if (!fs.existsSync(dirEstilos)) {
    return [
      'associacao-brasileira-de-normas-tecnicas',
      'associacao-brasileira-de-normas-tecnicas-numerico',
      'vancouver',
      'apa',
      'chicago-author-date',
      'harvard-cite-them-right',
      'ieee',
    ];
  }
  return fs
    .readdirSync(dirEstilos)
    .filter((f) => f.toLowerCase().endsWith('.csl'))
    .map((f) => f.slice(0, -4))
    .sort();
}

function extrairNomesTags(xml, tag) {
  const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<name>([^<]+)</name>[\\s\\S]*?</${tag}>`, 'gi');
  const nomes = [];
  let m;
  while ((m = re.exec(xml)) !== null) {
    nomes.push(m[1].trim());
  }
  return nomes;
}

/**
 * Validates a CSL style or locale XML string and verifies mandatory CC-BY-SA-3.0 attribution.
 */
function validarXmlCsl(xml, tipo = 'style') {
  const texto = String(xml || '');
  if (!texto.trim()) {
    return { valido: false, motivo: 'Conteúdo XML vazio.' };
  }
  const rootTag = tipo === 'locale' ? 'locale' : 'style';
  if (
    !new RegExp(`<${rootTag}\\b[^>]*>`, 'i').test(texto) ||
    !new RegExp(`</${rootTag}>`, 'i').test(texto)
  ) {
    return { valido: false, motivo: `Tag raiz <${rootTag}> ausente ou malformada.` };
  }
  const infoMatch = texto.match(/<info>([\s\S]*?)<\/info>/i);
  if (!infoMatch) {
    return { valido: false, motivo: 'Bloco <info> obrigatório ausente.' };
  }
  const infoXml = infoMatch[1];
  const rightsMatch = infoXml.match(/<rights\b([^>]*)>([\s\S]*?)<\/rights>/i);
  if (
    !rightsMatch ||
    !/creativecommons\.org\/licenses\/by-sa\/3\.0/i.test(rightsMatch[1] + rightsMatch[2])
  ) {
    return { valido: false, motivo: 'Atribuição obrigatória <rights> CC-BY-SA-3.0 ausente.' };
  }

  const titulo = infoXml.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim() || null;
  const updated = infoXml.match(/<updated>([^<]+)<\/updated>/i)?.[1]?.trim() || null;
  const info = {
    titulo,
    updated,
    autores: extrairNomesTags(infoXml, 'author'),
    contribuidores: extrairNomesTags(infoXml, 'contributor'),
    tradutores: extrairNomesTags(infoXml, 'translator'),
    licenca: 'CC-BY-SA-3.0',
  };
  return { valido: true, motivo: null, info };
}

/**
 * Audits all local .csl styles and locales-*.xml files inside a resources directory.
 */
function auditarCslLocal(recursosDir = path.join(__dirname, '..', 'resources')) {
  const erros = [];
  const itens = [];
  const dirEstilos = path.join(recursosDir, 'estilos');
  const dirLocales = path.join(recursosDir, 'locales');

  let totalEstilos = 0;
  let totalLocales = 0;

  if (fs.existsSync(dirEstilos)) {
    for (const f of fs
      .readdirSync(dirEstilos)
      .filter((x) => x.toLowerCase().endsWith('.csl'))
      .sort()) {
      totalEstilos++;
      const xml = fs.readFileSync(path.join(dirEstilos, f), 'utf8');
      const v = validarXmlCsl(xml, 'style');
      if (!v.valido) {
        erros.push({ arquivo: `estilos/${f}`, motivo: v.motivo });
      } else {
        itens.push({ tipo: 'style', id: f.slice(0, -4), ...v.info });
      }
    }
  }

  if (fs.existsSync(dirLocales)) {
    for (const f of fs
      .readdirSync(dirLocales)
      .filter((x) => /^locales-.*\.xml$/i.test(x))
      .sort()) {
      totalLocales++;
      const xml = fs.readFileSync(path.join(dirLocales, f), 'utf8');
      const v = validarXmlCsl(xml, 'locale');
      if (!v.valido) {
        erros.push({ arquivo: `locales/${f}`, motivo: v.motivo });
      } else {
        itens.push({ tipo: 'locale', id: f.replace(/^locales-|\.xml$/gi, ''), ...v.info });
      }
    }
  }

  return { totalEstilos, totalLocales, erros, itens };
}

async function baixarTextoUrl(url, fetcher = null) {
  if (typeof fetcher === 'function') {
    return fetcher(url);
  }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Bibliografia/1.2.1 (https://github.com/marcosandredaluz/Bibliography)',
      },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ao baixar ${url}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

/**
 * Synchronizes selected CSL styles and locales, validating XML and preserving CC-BY-SA-3.0 metadata.
 */
async function sincronizarCsl({
  estilos = null,
  locales = LOCALES_CURADOS,
  destDir = path.join(__dirname, '..', 'resources'),
  dryRun = false,
  modoOffline = false,
  fetcher = null,
} = {}) {
  if (modoOffline) {
    const audit = auditarCslLocal(destDir);
    return {
      modoOffline: true,
      atualizados: 0,
      erros: audit.erros,
      totalEstilos: audit.totalEstilos,
      totalLocales: audit.totalLocales,
    };
  }

  const listaEstilos =
    Array.isArray(estilos) && estilos.length ? estilos : listarEstilosCuradosPadrao(destDir);
  const listaLocales = Array.isArray(locales) && locales.length ? locales : LOCALES_CURADOS;

  const dirEstilos = path.join(destDir, 'estilos');
  const dirLocales = path.join(destDir, 'locales');
  if (!dryRun) {
    await fs.promises.mkdir(dirEstilos, { recursive: true });
    await fs.promises.mkdir(dirLocales, { recursive: true });
  }

  const manifestItens = [];
  const erros = [];
  let atualizados = 0;

  for (const id of listaEstilos) {
    const limpo = String(id).replace(/[^a-z0-9_-]/gi, '');
    try {
      const xml = await baixarTextoUrl(`${BASE_STYLES_URL}/${limpo}.csl`, fetcher);
      const val = validarXmlCsl(xml, 'style');
      if (!val.valido) {
        erros.push({ tipo: 'style', id: limpo, motivo: val.motivo });
        continue;
      }
      if (!dryRun) {
        await escreverArquivoAtomico(path.join(dirEstilos, `${limpo}.csl`), xml, 'utf8');
      }
      manifestItens.push({ tipo: 'style', id: limpo, ...val.info });
      atualizados++;
    } catch (e) {
      erros.push({ tipo: 'style', id: limpo, motivo: e.message });
    }
  }

  for (const loc of listaLocales) {
    const limpo = String(loc).replace(/[^a-z0-9_-]/gi, '');
    try {
      const xml = await baixarTextoUrl(`${BASE_LOCALES_URL}/locales-${limpo}.xml`, fetcher);
      const val = validarXmlCsl(xml, 'locale');
      if (!val.valido) {
        erros.push({ tipo: 'locale', id: limpo, motivo: val.motivo });
        continue;
      }
      if (!dryRun) {
        await escreverArquivoAtomico(path.join(dirLocales, `locales-${limpo}.xml`), xml, 'utf8');
      }
      manifestItens.push({ tipo: 'locale', id: limpo, ...val.info });
      atualizados++;
    } catch (e) {
      erros.push({ tipo: 'locale', id: limpo, motivo: e.message });
    }
  }

  if (!dryRun) {
    const manifesto = {
      projeto: 'Citation Style Language (https://citationstyles.org/)',
      licenca: 'CC-BY-SA-3.0 (http://creativecommons.org/licenses/by-sa/3.0/)',
      atualizadoEm: new Date().toISOString(),
      itens: manifestItens,
    };
    await escreverArquivoAtomico(
      path.join(destDir, 'csl-manifest.json'),
      JSON.stringify(manifesto, null, 2),
      'utf8'
    );
  }

  return { atualizados, erros, manifestItens };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const dryRun = args.includes('--dry-run');
  const offline = args.includes('--offline');

  (async () => {
    if (checkOnly || offline) {
      const audit = auditarCslLocal();
      console.log(
        `Estilos CSL: ${audit.totalEstilos} | Locales: ${audit.totalLocales} | Erros: ${audit.erros.length}`
      );
      if (audit.erros.length) {
        console.error(audit.erros);
        process.exit(1);
      }
      process.exit(0);
    }
    const res = await sincronizarCsl({ dryRun });
    console.log(`CSL sincronizados: ${res.atualizados} | Erros: ${res.erros.length}`);
    if (res.erros.length) {
      console.error(res.erros);
      process.exit(1);
    }
  })().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = {
  LOCALES_CURADOS,
  listarEstilosCuradosPadrao,
  validarXmlCsl,
  auditarCslLocal,
  sincronizarCsl,
};
