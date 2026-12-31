/**
 * electron/word_ref_extractor.cjs
 *
 * Extrator Reverso de Campos Bibliográficos do Microsoft Word (.DOCX),
 * inspirado no projeto open-source `rmzelle/ref-extractor` e na arquitetura Zotero/Mendeley/EndNote.
 *
 * Lê diretamente os XMLs internos do pacote OOXML (`word/document.xml`, `word/footnotes.xml`,
 * `word/endnotes.xml`), extraindo:
 * 1. Campos dinâmicos Zotero (`ADDIN ZOTERO_ITEM CSL_CITATION {...}`)
 * 2. Campos dinâmicos Mendeley (`ADDIN CSL_CITATION {...}`)
 * 3. Campos EndNote (`ADDIN EN.CITE ...`)
 * 4. Campos e Content Controls nativos do Bibliografia (`BIB_REF:...`, `BIBLIOGRAFIA_ITEM ...`)
 * 5. Fallback para lista de Referências em texto plano quando os campos já foram convertidos em texto estático.
 */

'use strict';

const fs = require('fs');
const JSZip = require('jszip');
const { extrairBlocosJsonCslDeString } = require('../importers/csl_mendeley_parser.cjs');
const auditor = require('../audit/auditores/auditor.cjs');

function normalizarChaveMatch(str = '') {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function limparDoi(doi) {
  if (!doi) return null;
  const m = String(doi).match(/10\.\d{4,9}\/[^\s"'<>]+/i);
  return m ? m[0].replace(/[.,;:)\]}]+$/, '').toLowerCase() : null;
}

function extrairCamposEndNoteDeXml(xmlStr = '') {
  const registros = [];
  const reInstr = /<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g;
  const concatenado = [...String(xmlStr).matchAll(reInstr)]
    .map((m) => m[1])
    .join('')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

  if (!concatenado.includes('EN.CITE') && !concatenado.includes('<EndNote>')) return registros;

  const reRec = /<record>([\s\S]*?)<\/record>/gi;
  let m;
  while ((m = reRec.exec(concatenado)) !== null) {
    const rec = m[1];
    const tag = (nome) => {
      const mt = rec.match(new RegExp(`<${nome}[^>]*>([\\s\\S]*?)<\\/${nome}>`, 'i'));
      return mt
        ? mt[1]
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        : '';
    };
    const titulo = tag('title');
    if (!titulo) continue;
    const ano = tag('year').match(/(?:19|20)\d\d/)?.[0] || '';
    const doi = limparDoi(tag('electronic-resource-num'));
    const periodico = tag('secondary-title') || tag('full-title') || '';
    const volume = tag('volume');
    const issue = tag('number');
    const pages = tag('pages');
    const autores = [...rec.matchAll(/<author[^>]*>([\s\S]*?)<\/author>/gi)].map((ma) => {
      const nome = ma[1]
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const partes = nome.split(',');
      if (partes.length >= 2)
        return { family: partes[0].trim(), given: partes.slice(1).join(' ').trim() };
      const toks = nome.split(/\s+/);
      return toks.length > 1
        ? { family: toks[toks.length - 1], given: toks.slice(0, -1).join(' ') }
        : { literal: nome };
    });

    registros.push({
      origemCampo: 'endnote',
      csl: {
        type: 'article-journal',
        title: titulo,
        author: autores,
        issued: ano ? { 'date-parts': [[Number(ano)]] } : undefined,
        'container-title': periodico || undefined,
        volume: volume || undefined,
        issue: issue || undefined,
        page: pages || undefined,
        DOI: doi || undefined,
      },
    });
  }
  return registros;
}

function extrairIdsNativosBibliografia(xmlStr = '') {
  const counts = new Map();
  const s = String(xmlStr || '');
  // ContentControls Office.js (<w:tag w:val="BIB_REF:id1,id2"/>)
  for (const m of s.matchAll(/BIB_REF:([a-zA-Z0-9_,-]+)/g)) {
    for (const id of m[1]
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)) {
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  // Campos VBA wdFieldAddin (`BIBLIOGRAFIA_ITEM ...`)
  for (const m of s.matchAll(/BIBLIOGRAFIA_ITEM\s+([^\s<"]+)/g)) {
    const token = m[1].trim();
    if (token.startsWith('id=')) {
      const id = token.slice(3);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return counts;
}

function extrairReferenciasDeXml(xmlStr = '') {
  const mapaUnicos = new Map();
  let zoteroCount = 0;
  let mendeleyCount = 0;

  const adicionarItem = (cslBruto, origemCampo) => {
    if (!cslBruto || (!cslBruto.title && !cslBruto.DOI)) return;
    const doi = limparDoi(cslBruto.DOI);
    const chaveTit = normalizarChaveMatch(cslBruto.title).slice(0, 48);
    const ano = String(cslBruto.issued?.['date-parts']?.[0]?.[0] || '');
    const chaveUnica = doi ? `doi:${doi}` : `tit:${chaveTit}:${ano}`;

    if (mapaUnicos.has(chaveUnica)) {
      const existente = mapaUnicos.get(chaveUnica);
      existente.ocorrencias += 1;
      if (!existente.origens.includes(origemCampo)) existente.origens.push(origemCampo);
      return;
    }

    mapaUnicos.set(chaveUnica, {
      chaveUnica,
      ocorrencias: 1,
      origens: [origemCampo],
      csl: {
        type: cslBruto.type || 'article-journal',
        title: String(cslBruto.title || '')
          .replace(/<[^>]+>/g, '')
          .trim(),
        author: Array.isArray(cslBruto.author) ? cslBruto.author : [],
        issued: cslBruto.issued || (ano ? { 'date-parts': [[Number(ano)]] } : undefined),
        'container-title': cslBruto['container-title'] || undefined,
        publisher: cslBruto.publisher || undefined,
        volume: cslBruto.volume || undefined,
        issue: cslBruto.issue || undefined,
        page: cslBruto.page || undefined,
        DOI: doi || undefined,
        URL: cslBruto.URL || undefined,
      },
    });
  };

  // Zotero & Mendeley CSL_CITATION blocks
  const isZoteroXml = /ZOTERO_ITEM\s+CSL_CITATION/i.test(xmlStr);
  const blocos = extrairBlocosJsonCslDeString(xmlStr);
  for (const bloco of blocos) {
    const origem = bloco?.mendeley ? 'mendeley' : isZoteroXml ? 'zotero' : 'csl_addin';
    if (origem === 'zotero') zoteroCount++;
    else mendeleyCount++;
    for (const item of bloco.citationItems || []) {
      if (item?.itemData) {
        adicionarItem(item.itemData, origem);
      }
    }
  }

  // EndNote blocks
  const endNoteItens = extrairCamposEndNoteDeXml(xmlStr);
  for (const en of endNoteItens) {
    adicionarItem(en.csl, 'endnote');
  }

  return {
    itens: [...mapaUnicos.values()],
    zoteroCount,
    mendeleyCount,
    endnoteCount: endNoteItens.length,
  };
}

const autorPrincipal = (csl) =>
  normalizarChaveMatch(csl?.author?.[0]?.family || csl?.author?.[0]?.literal || '');
const anoDoCsl = (csl) => Number(csl?.issued?.['date-parts']?.[0]?.[0]) || 0;

/** Palavras e números que identificam um título. */
const termosDoTitulo = (s) => [
  ...new Set(
    String(s || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .match(/[a-z]{4,}|\d+/g) || []
  ),
];
/** Número de lei, portaria ou nota técnica ("nº 13.709" → "13709"). */
const numeroDoAto = (s) =>
  String(s || '')
    .match(/\bn[º°o.]\s*([\d.]+)/i)?.[1]
    .replace(/\D/g, '');

/**
 * Encontra na biblioteca a obra de cada item do documento.
 * Primeiro por DOI ou título; o que sobra, por autor + ano, sem repetir registro já usado
 * (cobre título traduzido ou mal preenchido, mas não junta duas leis do mesmo ano).
 */
function casarComBiblioteca(itens, refs) {
  const base = refs.map((r) => ({
    r,
    doi: limparDoi(r.csl?.DOI),
    titulo: normalizarChaveMatch(r.csl?.title),
    termos: termosDoTitulo(r.csl?.title),
    numero: numeroDoAto(r.csl?.title),
    autor: autorPrincipal(r.csl),
    ano: anoDoCsl(r.csl),
  }));
  const usados = new Set();
  const pares = itens.map((it) => {
    const doi = limparDoi(it.csl?.DOI);
    const titulo = normalizarChaveMatch(it.csl?.title);
    const termos = new Set(termosDoTitulo(`${it.csl?.title || ''} ${it.textoOriginal || ''}`));
    const autor = autorPrincipal(it.csl);
    const ano = anoDoCsl(it.csl);
    let melhor = null;
    for (const b of base) {
      let nota = 0;
      if (doi && doi === b.doi) nota = 3;
      else if (titulo.length >= 10 && titulo.slice(0, 36) === b.titulo.slice(0, 36)) nota = 2;
      else if (b.termos.length >= 3 && Math.abs(ano - b.ano) <= 1) {
        const comuns = b.termos.filter((x) => termos.has(x)).length / b.termos.length;
        if (comuns >= 0.8 || (comuns >= 0.6 && autor && autor === b.autor)) nota = comuns;
      }
      if (nota && nota < 3 && numeroDoAto(it.csl?.title) !== b.numero) nota = 0;
      if (nota > (melhor?.nota || 0)) melhor = { nota, r: b.r };
    }
    if (melhor) usados.add(melhor.r.id);
    return melhor?.r || null;
  });
  return pares.map((par, i) => {
    if (par) return par;
    const { csl } = itens[i];
    const autor = autorPrincipal(csl);
    const numero = numeroDoAto(csl?.title);
    if (autor.length < 3 || !anoDoCsl(csl)) return null;
    const b = base.find(
      (x) =>
        !usados.has(x.r.id) &&
        x.autor === autor &&
        x.ano === anoDoCsl(csl) &&
        !(numero && x.numero && numero !== x.numero)
    );
    if (b) usados.add(b.r.id);
    return b?.r || null;
  });
}

/** "SOUZA, A. B.; LIMA, C." → [{family, given}…]; entrada institucional vira `literal`. */
function autoresDaReferencia(texto, entrada) {
  const capitalizar = (s) =>
    s === s.toUpperCase()
      ? s
          .toLowerCase()
          .replace(/(^|[\s'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())
          .replace(/ (D[aeo]s?|E) /g, (p) => p.toLowerCase())
      : s;
  const autores = [];
  let resto = String(texto || '');
  let m;
  while (
    (m = resto.match(
      /^([\p{Lu}][\p{L}'’ -]{1,60}),\s*((?:\p{Lu}\.(?:-\p{Lu}\.)?\s*|d[aeo]s?\s+)+(?:d[aeo]s?\b)?)\s*[;.]?\s*/u
    ))
  ) {
    autores.push({ family: capitalizar(m[1].trim()), given: m[2].trim() });
    resto = resto.slice(m[0].length);
  }
  if (autores.length) return autores;
  return entrada ? [{ literal: entrada }] : [];
}

/** Monta o registro de uma referência escrita como texto comum na lista final. */
function cslDaReferenciaEstatica(rf) {
  const titulo = auditor.extrairAutorETituloDeReferencia(rf.textoOriginal).tituloExtraido;
  const anoNum = /^\d{4}/.test(rf.anoBase || '') ? Number(rf.anoBase) : undefined;
  return {
    type: rf.natureza === 'artigo_periodico' ? 'article-journal' : 'report',
    title: titulo || rf.textoOriginal.slice(0, 120),
    author: autoresDaReferencia(rf.textoOriginal, rf.primeiroSobrenome),
    issued: anoNum ? { 'date-parts': [[anoNum]] } : undefined,
    DOI: rf.doi || undefined,
  };
}

/** Grava só as obras que faltam; as que já existem são apenas marcadas como citadas. */
async function importarReferenciasExtraidas(b, itens = [], marcarComoCitada = true) {
  const validos = itens.filter((it) => it?.csl && (it.csl.title || it.csl.DOI));
  const pares = casarComBiblioteca(validos, [...b.refs.values()]);
  const criadas = new Set();
  const total = { adicionadas: 0, jaExistentes: 0, atualizadasCitada: 0 };
  for (const [i, it] of validos.entries()) {
    const existente = b.refs.get(it.refBibId) || pares[i];
    const chave = `${normalizarChaveMatch(it.csl.title)}|${anoDoCsl(it.csl)}`;
    if (existente || criadas.has(chave)) {
      total.jaExistentes++;
      if (existente && marcarComoCitada && existente.status !== 'citada') {
        await b.atualizar(existente.id, { status: 'citada' });
        total.atualizadasCitada++;
      }
      continue;
    }
    criadas.add(chave);
    await b.criar({
      csl: it.csl,
      tags: ['ExtraidaDoWord'],
      status: marcarComoCitada ? 'citada' : 'a_ler',
    });
    total.adicionadas++;
  }
  return total;
}

/**
 * Lê um arquivo `.docx` e extrai todas as citações e referências (dinâmicas ou estáticas),
 * confrontando com a biblioteca local ativa.
 */
async function extrairReferenciasDeDocx(caminhoDocx, biblioteca = null) {
  if (!caminhoDocx || !fs.existsSync(caminhoDocx)) {
    throw new Error('Arquivo .docx não encontrado para extração de citações.');
  }
  const buffer = await fs.promises.readFile(caminhoDocx);
  const zip = await JSZip.loadAsync(buffer);

  const partesXml = ['word/document.xml', 'word/footnotes.xml', 'word/endnotes.xml'];
  let xmlCombinado = '';
  for (const p of partesXml) {
    const f = zip.file(p);
    if (f) xmlCombinado += '\n' + (await f.async('string'));
  }

  const extracaoCampos = extrairReferenciasDeXml(xmlCombinado);
  const bibIdsMap = extrairIdsNativosBibliografia(xmlCombinado);

  const refsBib = biblioteca?.refs ? [...biblioteca.refs.values()] : [];
  const paresCampos = casarComBiblioteca(extracaoCampos.itens, refsBib);

  const itensResultado = extracaoCampos.itens.map((it, i) => {
    const matchBib = paresCampos[i];
    return {
      ...it,
      naBiblioteca: Boolean(matchBib),
      refBibId: matchBib?.id || null,
      statusNaBiblioteca: matchBib?.status || null,
    };
  });

  // Inclui IDs nativos do próprio Bibliografia inseridos via Office.js / VBA
  for (const [id, qtd] of bibIdsMap.entries()) {
    const refBib = biblioteca?.refs?.get(id);
    if (!refBib) continue;
    const jaExiste = itensResultado.some((x) => x.refBibId === id);
    if (jaExiste) continue;
    itensResultado.push({
      chaveUnica: `bib:${id}`,
      ocorrencias: qtd,
      origens: ['bibliografia_field'],
      csl: refBib.csl,
      naBiblioteca: true,
      refBibId: id,
      statusNaBiblioteca: refBib.status,
    });
  }

  // Fallback para lista de Referências em texto estático se não havia campos XML (ou poucos comparados ao texto)
  let origemModo = 'campos_dinamicos';
  if (itensResultado.length === 0) {
    origemModo = 'texto_plano_referencias';
    try {
      const texto = auditor.extrairTextoDocx(caminhoDocx);
      const { paragrafosCorpo, linhasReferencias } = auditor.dividirCorpoEReferencias(texto);
      const refsFinais = auditor.analisarLinhasReferencias(linhasReferencias);
      const { citacoes } = auditor.extrairCitacoesDoCorpo(paragrafosCorpo, refsFinais);

      const estaticos = refsFinais.map((rf, i) => {
        const ocorrencias = citacoes.filter(
          (c) =>
            c.chave === rf.chave ||
            ((c.ano === rf.ano || c.anoBase === rf.anoBase) &&
              c.chavesAutorAlias.some((al) => rf.chavesAutorAlias.includes(al)))
        ).length;
        return {
          chaveUnica: `texto:${i}:${rf.chave}`,
          ocorrencias: Math.max(1, ocorrencias),
          origens: ['texto_abnt_vancouver'],
          textoOriginal: rf.textoOriginal,
          csl: cslDaReferenciaEstatica(rf),
        };
      });
      const paresEstaticos = casarComBiblioteca(estaticos, refsBib);
      estaticos.forEach((it, i) => {
        const matchBib = paresEstaticos[i];
        itensResultado.push({
          ...it,
          naBiblioteca: Boolean(matchBib),
          refBibId: matchBib?.id || null,
          statusNaBiblioteca: matchBib?.status || null,
        });
      });
    } catch {
      /* mantém lista vazia se falhar leitura textual */
    }
  }

  return {
    caminhoDocx,
    origemModo,
    resumo: {
      zoteroCount: extracaoCampos.zoteroCount,
      mendeleyCount: extracaoCampos.mendeleyCount,
      endnoteCount: extracaoCampos.endnoteCount,
      bibliografiaCount: bibIdsMap.size,
      totalObrasUnicas: itensResultado.length,
      jaNaBiblioteca: itensResultado.filter((i) => i.naBiblioteca).length,
      novasParaImportar: itensResultado.filter((i) => !i.naBiblioteca).length,
    },
    itens: itensResultado,
  };
}

module.exports = {
  extrairReferenciasDeXml,
  extrairIdsNativosBibliografia,
  extrairReferenciasDeDocx,
  importarReferenciasExtraidas,
};
