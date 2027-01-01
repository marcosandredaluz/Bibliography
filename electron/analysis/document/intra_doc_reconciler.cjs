'use strict';

/**
 * electron/intra_doc_reconciler.cjs
 *
 * Reconciliador Intra-Documento (Fase 2 - Aditivo):
 * 1. Extrai tabelas XML (<w:tbl>) de word/document.xml e confronta com chamadas "Tabela N" no texto.
 * 2. Confronta grandezas numericas (%, n=, OR/RR/HR, p=) entre Resumo/Abstract e Resultados.
 * 3. Rastreia siglas/acronimos (3 a 10 letras em caixa alta) usados sem definicao na primeira mencao.
 */

const fs = require('fs');
const {
  extrairArquivoDoZip,
  sanitizarCamposGerenciadorBibliografia,
} = require('../../audit/engines/docx_extractor.cjs');
const {
  detectarAcrostico,
  ehTokenEmExpansaoOuNomeProprio,
} = require('../../audit/detectors/acrostic_detector.cjs');

const PREPOSICOES_CAIXA_ALTA = new Set([
  'COM',
  'POR',
  'SEM',
  'SOB',
  'DAS',
  'DOS',
  'NAS',
  'NOS',
  'AOS',
  'QUE',
  'NAO',
  'THE',
  'AND',
  'FOR',
  'NOT',
  'ALL',
  'ARE',
  'WAS',
  'HAS',
  'CAN',
  'MAY',
  'ONE',
  'TWO',
]);

const SIGLAS_UNIVERSAIS = new Set([
  'SQL',
  'SUS',
  'OMS',
  'WHO',
  'OPAS',
  'PAHO',
  'COVID',
  'COVID-19',
  'KEYWORDS',
  'SARS',
  'MERS',
  'HIV',
  'AIDS',
  'DNA',
  'RNA',
  'MRNA',
  'PCR',
  'UTI',
  'ICU',
  'IBGE',
  'CID',
  'ICD',
  'FHIR',
  'HL7',
  'IHE',
  'ISO',
  'IEEE',
  'ANSI',
  'SNOMED',
  'LOINC',
  'RNDS',
  'DOI',
  'PMID',
  'PMCID',
  'URL',
  'PDF',
  'DOCX',
  'XML',
  'ISBN',
  'ISSN',
  'ABNT',
  'NBR',
  'APA',
  'CAPES',
  'CNPQ',
  'FAPESP',
  'ANVISA',
  'ANS',
  'CFM',
  'CONITEC',
  'NIH',
  'CDC',
  'FDA',
  'EMA',
  'PRISMA',
  'CONSORT',
  'STROBE',
  'GRADE',
  'PICO',
  'PICOS',
  'ROB',
  'ANOVA',
  'USA',
  'EUA',
  'ONU',
  'UNESCO',
  'UNICEF',
  'HTTP',
  'HTTPS',
  'HTML',
  'JSON',
  'CSV',
  'API',
  'USB',
  'CPU',
  'GPU',
  'CTI',
  'SAMU',
  'UBS',
  'ESF',
  'APS',
  'UFMG',
  'UFRGS',
  'USP',
  'UNIFESP',
  'FIOCRUZ',
  'INCA',
  'MS',
  'MEC',
  'MCTI',
  'CNES',
  'SINAN',
  'SIM',
  'SIH',
  'SIA',
  'DATASUS',
  'TABNET',
  'SISCAN',
  'SINASC',
  'SIAB',
  'SISAB',
  'SISMAMA',
  'SISCOLO',
  'SISREG',
  'RHC',
  'RCBP',
  'TNM',
  'PSA',
  'CNS',
  'CEP',
  'CONEP',
  'TCC',
  'SUBMETIDO',
  'ACEITO',
  'PUBLICADO',
  'RESUMO',
  'ABSTRACT',
  'RESUMEN',
  'CONFIRMAR',
  'II',
  'III',
  'IV',
  'VI',
  'VII',
  'VIII',
  'IX',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
]);

function decodificarXmlSimples(str = '') {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extrairTextoCelulaXml(xmlCelula = '') {
  const tokens = [];
  const re = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/g;
  let m;
  while ((m = re.exec(xmlCelula)) !== null) {
    tokens.push(decodificarXmlSimples(m[1]));
  }
  return sanitizarCamposGerenciadorBibliografia(tokens.join('')).replace(/\s+/g, ' ').trim();
}

/**
 * Extrai todas as tabelas <w:tbl> de word/document.xml preservando linhas, celulas e titulo/numero.
 */
function extrairTabelasXml(xmlPrincipal = '') {
  const xml = String(xmlPrincipal || '');
  if (!xml.includes('<w:tbl')) return [];

  const tabelas = [];
  const reTbl = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>/g;
  let mTbl;
  let idxSeq = 0;

  while ((mTbl = reTbl.exec(xml)) !== null) {
    idxSeq++;
    const tblXml = mTbl[0];
    const linhas = [];
    const reRow = /<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g;
    let mRow;
    while ((mRow = reRow.exec(tblXml)) !== null) {
      const celulas = [];
      const reCell = /<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g;
      let mCell;
      while ((mCell = reCell.exec(mRow[0])) !== null) {
        celulas.push(extrairTextoCelulaXml(mCell[0]));
      }
      if (celulas.some(Boolean)) linhas.push(celulas);
    }
    if (!linhas.length) continue;

    // Detecta legenda imediatamente anterior (ate 1200 chars antes de <w:tbl>) ou na 1a linha da tabela
    const contextoAntesXml = xml.slice(Math.max(0, mTbl.index - 1200), mTbl.index);
    const ultimosParagrafos = [...contextoAntesXml.matchAll(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g)]
      .slice(-2)
      .map((mp) => extrairTextoCelulaXml(mp[0]))
      .join(' ');
    const textoHeader = `${ultimosParagrafos} ${linhas[0].join(' ')}`.trim();
    const mNum = textoHeader.match(/\b(?:Tabela|Table|Quadro)\s+(\d{1,3})\b/i);
    const numero = mNum ? Number(mNum[1]) : idxSeq;

    const textoTabela = linhas.map((r) => r.join(' | ')).join('\n');
    const assinaturas = extrairAssinaturasIntra(textoTabela, { ehTabela: true, linhas });
    tabelas.push({
      indice: idxSeq,
      numero,
      rotulo: `Tabela ${numero}`,
      linhas,
      textoTabela,
      assinaturas,
    });
  }

  return tabelas;
}

/**
 * Extrai assinaturas numericas tipadas (%, n=, OR/RR/HR/RP, p=) para reconciliacao interna.
 * Ignora rotulos de nivel de confianca (IC 95% / 95% CI) e, quando em tabelas com colunas (%),
 * tambem reconhece percentuais em celulas no formato "n (pct)" ou "pct" sem simbolo "%" repetido.
 */
function extrairAssinaturasIntra(texto = '', opcoes = {}) {
  const txtOriginal = String(texto || '');
  // Remove rotulos estatisticos "IC 95%", "IC95%", "95% CI", "95% confidence interval(s)", "intervalo(s) de confianca de 95%" para nunca confundir o nivel de confianca com frequencia percentual
  const txt = txtOriginal
    .replace(/\b(?:IC|CI)\s*(?:de\s*)?95\s*%/gi, 'IC_NIVEL')
    .replace(/\b95\s*%\s*(?:CI|IC|confidence\s+intervals?|de\s+confian[cç]a)\b/gi, 'CI_NIVEL')
    .replace(/\bintervalos?\s+de\s+confian[cç]a\s+(?:de\s+)?95\s*%/gi, 'IC_NIVEL');
  const saida = [];
  let m;

  const rePct = /(\d+(?:[.,]\d+)?)\s*%/g;
  while ((m = rePct.exec(txt)) !== null) {
    saida.push({ tipo: 'percentual', valor: parseFloat(m[1].replace(',', '.')), bruto: m[0] });
  }

  // Em tabelas cientificas onde (%) fica apenas no cabecalho, extrai percentuais de celulas "n (pct)" e celulas decimais sob colunas (%)
  if (opcoes && opcoes.ehTabela && /(?:\(\s*%|\b%\b)/.test(txt)) {
    const reNPct = /\b\d+(?:\.\d{3})*\s*\(\s*(\d{1,3}(?:[.,]\d+)?)\s*\)/g;
    while ((m = reNPct.exec(txt)) !== null) {
      const val = parseFloat(m[1].replace(',', '.'));
      if (val >= 0 && val <= 100) {
        saida.push({ tipo: 'percentual', valor: val, bruto: `${m[1]}%` });
      }
    }
    const linhasTab = Array.isArray(opcoes.linhas) ? opcoes.linhas : [];
    for (const linha of linhasTab) {
      for (const cel of linha) {
        const celLimpa = String(cel || '').trim();
        const mDecIso = celLimpa.match(/^(\d{1,3}[.,]\d+)\*?$/);
        if (mDecIso) {
          const val = parseFloat(mDecIso[1].replace(',', '.'));
          if (val >= 0 && val <= 100) {
            saida.push({ tipo: 'percentual', valor: val, bruto: `${mDecIso[1]}%` });
          }
        }
      }
    }
  }

  const reN = /\bn\s*=\s*(\d+(?:\.\d{3})*)\b/gi;
  while ((m = reN.exec(txt)) !== null) {
    saida.push({ tipo: 'amostra_n', valor: parseInt(m[1].replace(/\./g, ''), 10), bruto: m[0] });
  }

  const reMed = /\b(OR|RR|HR)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\b/gi;
  while ((m = reMed.exec(txt)) !== null) {
    saida.push({
      tipo: `medida_${m[1].toUpperCase()}`,
      valor: parseFloat(m[2].replace(',', '.')),
      bruto: m[0],
    });
  }

  const reP = /\bp\s*([=<>≤≥])\s*(0[.,]\d+|1[.,]0+)\b/gi;
  while ((m = reP.exec(txt)) !== null) {
    saida.push({ tipo: 'valor_p', valor: parseFloat(m[2].replace(',', '.')), bruto: m[0] });
  }

  return saida;
}

function compararConjuntoAssinaturas(sigsA = [], sigsB = []) {
  const divergencias = [];
  for (const a of sigsA) {
    const mesmosTiposB = sigsB.filter((b) => b.tipo === a.tipo);
    if (!mesmosTiposB.length) continue;
    const tol = a.tipo === 'valor_p' ? 0.002 : a.tipo === 'amostra_n' ? 0 : 0.05;
    const bateu = mesmosTiposB.some((b) => Math.abs(b.valor - a.valor) <= tol);
    if (!bateu) {
      divergencias.push({
        tipo: a.tipo,
        valorOrigem: a.bruto,
        valoresComparados: [...new Set(mesmosTiposB.map((x) => x.bruto))].slice(0, 4),
      });
    }
  }
  return divergencias;
}

function normalizarParagrafosEntrada(paragrafosCorpo = [], textoCompleto = '') {
  if (Array.isArray(paragrafosCorpo) && paragrafosCorpo.length > 0) {
    return paragrafosCorpo.map((p, i) =>
      typeof p === 'string'
        ? { texto: p, numParagrafo: i + 1, numLinha: i + 1, secao: 'Corpo do Texto' }
        : p
    );
  }
  return String(textoCompleto || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i) => ({ texto: l, numParagrafo: i + 1, numLinha: i + 1, secao: 'Corpo do Texto' }));
}

function limparCitacoesParaSiglas(texto = '') {
  return (
    String(texto || '')
      // Remove marcadores editoriais entre colchetes como [CONFIRMAR], [REVISAR], [INSERIR], [TODO]
      .replace(/\[[^\]]*\]/g, ' ')
      // Remove chamadas narrativas estilo "SILVA (2020)" ANTES de remover parênteses isolados "(2020)"
      .replace(
        /\b[A-ZÀ-Ú]{2,15}(?:\s+(?:et\s+al\.?|[A-ZÀ-Ú]{2,15})){0,3}\s*\(\s*(?:19|20)\d\d[a-f]?\s*\)/g,
        ' '
      )
      // Remove blocos inteiros de citacao autor-data onde sobrenomes vem em CAIXA ALTA: (SILVA, 2020; SOUZA, 2021)
      .replace(/\([^)]*\b(?:19|20)\d\d[a-f]?\b[^)]*\)/g, ' ')
      // Código de projeto ou processo ("project NUM-DIZ", "processo ABC-12") não é sigla do texto
      .replace(
        /\b(?:project|grant|award|contract|projeto|processo|edital|conv[eê]nio)(?:\s+(?:no|number|n[º°.]*))?[\s:]+[A-Z][A-Z0-9/-]{2,}/g,
        ' '
      )
      // Remove URLs e DOIs
      .replace(/https?:\/\/\S+|10\.\d{4,9}\/\S+/gi, ' ')
  );
}

/**
 * Rastreia siglas/acronimos (3 a 10 letras, incluindo compostas com hifen como BI-RADS) sem definicao por extenso na 1a ocorrencia.
 */
function verificarSiglasSemDefinicao(paragrafos = [], siglasDaLista = []) {
  const definicoesVistas = new Set(siglasDaLista);
  const siglasAlertadas = new Set();
  const alertas = [];

  // Pre-passada: registra siglas formalmente declaradas na Lista de Siglas / Abreviaturas (ABNT NBR 14724)
  for (let i = 0; i < paragrafos.length; i++) {
    const par = paragrafos[i];
    const txt = String(par?.texto || '').trim();
    if (!txt) continue;
    const secNorm = String(par?.secao || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (/lista\s+de\s+(?:siglas|abreviaturas)/.test(secNorm)) {
      const mSiglaLinha = txt.match(/^([A-ZÀ-Ú][A-Za-zÀ-ÿ0-9-]{1,15})\s*(?:[-–—:|]\s*(.+))?$/);
      if (mSiglaLinha) {
        const cand = mSiglaLinha[1].trim();
        const temProxCelula = !mSiglaLinha[2] && Boolean(paragrafos[i + 1]?.ehCelulaTabela);
        if (
          mSiglaLinha[2] ||
          temProxCelula ||
          /^[A-ZÀ-Ú]{2,10}(?:-[A-ZÀ-Ú0-9]{2,10})*$/.test(cand)
        ) {
          definicoesVistas.add(cand.toUpperCase());
        }
      }
    }
  }

  const reDefParen = /\(\s*([A-ZÀ-Ú]{2,10}(?:-[A-ZÀ-Ú0-9]{2,10})+|[A-ZÀ-Ú]{3,10})\s*\)/g;
  const reDefTraco =
    /\b([A-ZÀ-Ú]{2,10}(?:-[A-ZÀ-Ú0-9]{2,10})+|[A-ZÀ-Ú]{3,10})\s*(?:[-–—:]\s*[A-Za-zÀ-ÿ]{3,}|\([^)]{6,}\))/g;
  const reSigla =
    /(?:^|[^A-Za-zÀ-ÿ0-9-])([A-Z]{2,10}(?:-[A-Z0-9]{2,10})+|[A-Z]{3,10})(?=$|[^A-Za-zÀ-ÿ0-9-])/g;

  const textosCabecalho = paragrafos
    .slice(0, 8)
    .map((p) => String(p?.texto || ''))
    .filter(Boolean);
  const textosAcumulados = [];

  for (let idxPar = 0; idxPar < paragrafos.length; idxPar++) {
    const par = paragrafos[idxPar];
    const txtOriginal = String(par?.texto || '');
    if (!txtOriginal) continue;
    textosAcumulados.push(txtOriginal);
    const secNorm = String(par?.secao || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    // Contribuição dos autores: as letras maiúsculas são as iniciais deles
    if (/contribui|contribution/.test(secNorm)) continue;
    if (
      /^(?:authors?['’]?s?['’]?|contribui[cç][oõ]es)\b.{0,20}\bcontribu/i.test(
        txtOriginal.slice(0, 60)
      )
    )
      continue;
    if (/^(?:[A-Z]{2,5}(?:,\s*|\s+(?:and|e)\s+|,\s*(?:and|e)\s+)){2,}/.test(txtOriginal)) continue;
    if (/referencia|bibliografia|apendice|anexo|lista\s+de\s+(?:siglas|abreviaturas)/.test(secNorm))
      continue;

    // 1. Captura definicoes explicitas em parenteses "(SIGLA)" ou "(BI-RADS)" ou "SIGLA — ..." / "SIGLA:"
    reDefParen.lastIndex = 0;
    let mDef;
    while ((mDef = reDefParen.exec(txtOriginal)) !== null) {
      definicoesVistas.add(mDef[1]);
    }
    reDefTraco.lastIndex = 0;
    while ((mDef = reDefTraco.exec(txtOriginal)) !== null) {
      definicoesVistas.add(mDef[1]);
    }
    // Capture inline apposition definitions such as "o SISCAN-API, interface de programacao..."
    const reDefAposto =
      /\b([A-ZÀ-Ú]{2,10}(?:-[A-ZÀ-Ú0-9]{2,10})+|[A-ZÀ-Ú]{3,10}),\s+(?:interface|sistema|m[oó]dulo|plataforma|protocolo|ferramenta|modelo|padr[aã]o|servi[cç]o|programa|aplicativo|banco|base|rede|indicador|exame|teste|m[eé]todo)\b/gi;
    while ((mDef = reDefAposto.exec(txtOriginal)) !== null) {
      definicoesVistas.add(mDef[1].toUpperCase());
    }

    // 2. Varre siglas restantes no texto livre (sem sobrenomes de citacoes)
    const textoSemCits = limparCitacoesParaSiglas(txtOriginal);
    reSigla.lastIndex = 0;
    let mSig;
    while ((mSig = reSigla.exec(textoSemCits)) !== null) {
      const sigla = mSig[1];
      if (SIGLAS_UNIVERSAIS.has(sigla)) continue;
      if (definicoesVistas.has(sigla)) continue;
      if (siglasAlertadas.has(sigla)) continue;
      // Treat hyphenated compound acronyms (e.g. SISCAN-API, HL7-FHIR) as defined when all alphabetic parts are known
      if (sigla.includes('-')) {
        const partes = sigla.split('-').filter((p) => /[A-Z]{2,}/.test(p));
        if (
          partes.length >= 2 &&
          partes.every((p) => SIGLAS_UNIVERSAIS.has(p) || definicoesVistas.has(p))
        ) {
          definicoesVistas.add(sigla);
          continue;
        }
      }

      // Ignora preposições/conectivos curtos em caixa alta e titulos inteiros em CAIXA ALTA
      if (PREPOSICOES_CAIXA_ALTA.has(sigla)) continue;
      if (txtOriginal === txtOriginal.toUpperCase() && txtOriginal.trim().split(/\s+/).length >= 1)
        continue;
      const idxSigla = mSig.index + (mSig[0].length - sigla.length);
      const janela = textoSemCits.slice(
        Math.max(0, idxSigla - 25),
        Math.min(textoSemCits.length, idxSigla + sigla.length + 25)
      );
      const palavrasCaps = (janela.match(/\b[A-ZÀ-Ú]{3,}\b/g) || []).length;
      const temPalavrasMinusculas = /[a-zá-ú]{4,}/.test(janela);
      if (palavrasCaps >= 3 && !temPalavrasMinusculas) continue;

      // Suprime tokens que compõem expansão estilizada de acróstico ou nomes próprios multi-palavra em caixa alta
      if (ehTokenEmExpansaoOuNomeProprio(textoSemCits, sigla, idxSigla)) continue;

      // Verifica se a sigla corresponde a um acróstico/expansão por extenso no parágrafo, cabeçalho ou parágrafos prévios
      const contextoAcrostico = [
        txtOriginal,
        ...textosCabecalho,
        ...textosAcumulados.slice(Math.max(0, textosAcumulados.length - 12)),
      ];
      const ehAcrosticoDefinido = contextoAcrostico.some((trecho) => {
        const resAcr = detectarAcrostico(trecho, sigla);
        return resAcr.ehAcrostico && resAcr.confianca >= 0.75;
      });
      if (ehAcrosticoDefinido) {
        definicoesVistas.add(sigla);
        continue;
      }

      // Nome composto cortado no fim da linha: "Data" + "SHIELD" é o DataSHIELD do resto do texto
      const colada = new RegExp(`\\p{Ll}${sigla}(?![\\p{L}\\d])`, 'u');
      if (paragrafos.some((p) => colada.test(String(p?.texto || '')))) continue;

      siglasAlertadas.add(sigla);
      alertas.push({
        codigo: 'SIGLA_SEM_DEFINICAO',
        tipo: 'intra_sigla_sem_definicao',
        severidade: 'media',
        sigla,
        numParagrafo: par.numParagrafo || 0,
        numLinha: par.numLinha || 0,
        secao: par.secao || 'Corpo do Texto',
        fraseWord: txtOriginal.slice(0, 220),
        mensagem: `Sigla "${sigla}" utilizada no §${par.numParagrafo || '?'} (${par.secao || 'Texto'}) sem definição prévia por extenso na primeira menção.`,
      });
    }
  }

  return alertas;
}

/**
 * Confronta grandezas entre paragrafos do texto e celulas reais <w:tbl> do DOCX.
 */
function verificarTabelasContraTexto(tabelas = [], paragrafos = []) {
  if (!tabelas.length || !paragrafos.length) return [];
  const alertas = [];
  const mapaTabelas = new Map();
  for (const t of tabelas) {
    mapaTabelas.set(t.numero, t);
  }

  for (const par of paragrafos) {
    const txt = String(par?.texto || '');
    const mRefs = [...txt.matchAll(/\b(?:Tabela|Table|Quadro)\s+(\d{1,3})\b/gi)];
    if (!mRefs.length) continue;

    // Ignora a propria legenda "Tabela 1 — Distribuicao..."
    if (/^\s*(?:Tabela|Table|Quadro)\s+\d{1,3}\s*[:.–—-]/i.test(txt)) continue;

    const sigsPar = extrairAssinaturasIntra(txt);
    if (!sigsPar.length) continue;

    for (const mr of mRefs) {
      const numTab = Number(mr[1]);
      const tab = mapaTabelas.get(numTab);
      if (!tab || !tab.assinaturas.length) continue;

      const divs = compararConjuntoAssinaturas(sigsPar, tab.assinaturas);
      for (const d of divs) {
        alertas.push({
          codigo: 'DIVERGENCIA_TABELA_XML',
          tipo: 'intra_divergencia_tabela_xml',
          severidade: 'alta',
          tabelaNumero: numTab,
          numParagrafo: par.numParagrafo || 0,
          numLinha: par.numLinha || 0,
          secao: par.secao || 'Resultados',
          fraseWord: txt.slice(0, 240),
          mensagem: `Divergência interna com ${tab.rotulo} (${d.tipo}): o texto no §${par.numParagrafo || '?'} cita "${d.valorOrigem}", enquanto as células XML da ${tab.rotulo} registram "${d.valoresComparados.join(', ')}".`,
        });
      }
    }
  }

  return alertas;
}

/**
 * Confronta metricas principais declaradas no Resumo/Abstract contra a secao Resultados.
 */
function verificarResumoContraResultados(paragrafos = []) {
  const txtResumo = [];
  const txtResultados = [];
  let parResumoRef = null;

  for (const p of paragrafos) {
    const sec = String(p?.secao || '').toLowerCase();
    if (/^(?:resumo|abstract)\b/.test(sec) || /\bresumo\b|\babstract\b/.test(sec)) {
      txtResumo.push(p.texto);
      if (!parResumoRef) parResumoRef = p;
    } else if (/\bresultados?\b|\bresults?\b/.test(sec)) {
      txtResultados.push(p.texto);
    }
  }

  if (!txtResumo.length || !txtResultados.length) return [];

  const sigsResumo = extrairAssinaturasIntra(txtResumo.join(' '));
  const sigsResultados = extrairAssinaturasIntra(txtResultados.join(' '));
  if (!sigsResumo.length || !sigsResultados.length) return [];

  // Foca nas grandezas de amostra (n=) e percentuais declarados no Resumo que nao aparecem em Resultados
  const divs = compararConjuntoAssinaturas(sigsResumo, sigsResultados);
  const alertas = [];
  const vistas = new Set();

  for (const d of divs) {
    const chave = `${d.tipo}:${d.valorOrigem}`;
    if (vistas.has(chave)) continue;
    vistas.add(chave);
    alertas.push({
      codigo: 'DIVERGENCIA_RESUMO_RESULTADOS',
      tipo: 'intra_divergencia_resumo_resultados',
      severidade: 'alta',
      numParagrafo: parResumoRef?.numParagrafo || 1,
      numLinha: parResumoRef?.numLinha || 1,
      secao: 'Resumo × Resultados',
      fraseWord: txtResumo[0]?.slice(0, 240) || '',
      mensagem: `Divergência interna Resumo × Resultados (${d.tipo}): o Resumo informa "${d.valorOrigem}", mas a seção Resultados apresenta "${d.valoresComparados.join(', ')}".`,
    });
  }

  return alertas;
}

/**
 * Ponto de entrada principal da Fase 2.1: reconcilia tabelas XML, Resumo vs Resultados e siglas.
 */
function reconciliarIntraDocumento({
  bufferDocx = null,
  xmlDocument = null,
  textoCompleto = '',
  paragrafosCorpo = [],
  textoPosReferencias = '',
} = {}) {
  let xml = xmlDocument || '';
  if (!xml && bufferDocx) {
    const buf = Buffer.isBuffer(bufferDocx)
      ? bufferDocx
      : typeof bufferDocx === 'string' && fs.existsSync(bufferDocx)
        ? fs.readFileSync(bufferDocx)
        : null;
    if (buf) {
      const xmlBuf = extrairArquivoDoZip(buf, 'word/document.xml');
      if (xmlBuf) xml = xmlBuf.toString('utf8');
    }
  }

  const paragrafos = normalizarParagrafosEntrada(paragrafosCorpo, textoCompleto);
  const tabelasXml = xml ? extrairTabelasXml(xml) : [];

  const alertasTabelas = verificarTabelasContraTexto(tabelasXml, paragrafos);
  const alertasResumo = verificarResumoContraResultados(paragrafos);
  // Lista de abreviaturas impressa no fim do artigo: "FHIR: Fast Healthcare..."
  const siglasDaLista = [
    ...String(textoPosReferencias).matchAll(/(?<![\p{L}\d-])([A-Z][A-Z0-9-]{1,11}):\s+\p{L}/gu),
  ].map((m) => m[1]);
  const alertasSiglas = verificarSiglasSemDefinicao(paragrafos, siglasDaLista);

  const alertas = [...alertasTabelas, ...alertasResumo, ...alertasSiglas];

  return {
    tabelasDetectadas: tabelasXml.length,
    tabelasXml,
    alertasTabelas,
    alertasResumo,
    alertasSiglas,
    alertas,
  };
}

module.exports = {
  SIGLAS_UNIVERSAIS,
  extrairTabelasXml,
  extrairAssinaturasIntra,
  verificarTabelasContraTexto,
  verificarResumoContraResultados,
  verificarSiglasSemDefinicao,
  reconciliarIntraDocumento,
};
