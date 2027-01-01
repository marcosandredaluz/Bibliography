'use strict';

/**
 * Guardiao Simbolico Forense (Aditivo - Nao altera escores base nem calibracao)
 * Atua apenas para detectar inversao de polaridade (NegEx), divergencia numerica
 * exata e citacao secundaria (apud oculto na Introducao).
 */

const NEGACAO_PT = [
  'nao houve',
  'não houve',
  'nao apresentou',
  'não apresentou',
  'nao demonstrou',
  'não demonstrou',
  'nao encontrou',
  'não encontrou',
  'nao observou',
  'não observou',
  'nao reduziu',
  'não reduziu',
  'nao aumentou',
  'não aumentou',
  'nao melhorou',
  'não melhorou',
  'nao diferiu',
  'não diferiu',
  'nao foi associad',
  'não foi associad',
  'sem diferenca significativa',
  'sem diferença significativa',
  'sem diferenca',
  'sem diferença',
  'sem associacao',
  'sem associação',
  'sem impacto',
  'sem efeito',
  'ausencia de associacao',
  'ausência de associação',
  'ausencia de diferenca',
  'ausência de diferença',
  'ausencia de efeito',
  'ausência de efeito',
  'falhou em',
  'nenhuma diferenca',
  'nenhuma diferença',
  'nenhuma associacao',
  'nenhuma associação',
  'nenhum efeito',
  'nenhum impacto',
  'efeito nulo',
  'resultado nulo',
];

const NEGACAO_EN_FRASES = [
  'no significant',
  'no statistically significant',
  'no difference',
  'no differences',
  'no association',
  'no associations',
  'no effect',
  'no effects',
  'no evidence',
  'no benefit',
  'no impact',
  'no reduction',
  'no improvement',
  'no correlation',
  'no change',
  'failed to',
  'did not show',
  'did not find',
  'did not observe',
  'did not reduce',
  'did not increase',
  'did not improve',
  'did not differ',
  'was not associated',
  'were not associated',
  'not significantly',
  'null effect',
  'null finding',
];

function normalizarSimples(txt) {
  return String(txt || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parecePortugues(norm) {
  return / (?:que|para|com|dos|das|uma|uns|umas|aos|pelo|pela|pelos|pelas|entre|sobre|em|na|nas|nos|foi|foram|sao|esta|este) /.test(
    ` ${norm} `
  );
}

/**
 * 1. Detector de Polaridade (NegEx Simplificado Bilingue)
 * Retorna true se houver gatilho explicito de negacao clinica/estatistica.
 * Protege a preposicao portuguesa "no" ("no estudo", "no SUS") contra falso disparo como ingles "no".
 */
function detectarPolaridadeNegativa(trecho) {
  const normSemPont = normalizarSimples(trecho);
  if (!normSemPont) return false;
  const norm = ` ${normSemPont} `;

  for (const g of [...NEGACAO_PT, ...NEGACAO_EN_FRASES]) {
    const gNorm = ` ${normalizarSimples(g)} `;
    if (norm.includes(gNorm)) return true;
  }

  return false;
}

const NUMERO_EXTENSO_EN_UNI = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};
const NUMERO_EXTENSO_EN_DEZ = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};
const NUMERO_EXTENSO_PT_UNI = {
  zero: 0,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  três: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  catorze: 14,
  quatorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
};
const NUMERO_EXTENSO_PT_DEZ = {
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
};

function parseNumeroPorExtenso(expr = '') {
  const norm = String(expr || '')
    .toLowerCase()
    .trim()
    .replace(/[-–—]/g, ' ');
  const tokens = norm.split(/\s+/).filter((t) => t && t !== 'e' && t !== 'and');
  if (!tokens.length || tokens.length > 2) return null;
  if (tokens.length === 1) {
    const t = tokens[0];
    if (t === 'hundred' || t === 'cem') return 100;
    if (t in NUMERO_EXTENSO_EN_UNI) return NUMERO_EXTENSO_EN_UNI[t];
    if (t in NUMERO_EXTENSO_EN_DEZ) return NUMERO_EXTENSO_EN_DEZ[t];
    if (t in NUMERO_EXTENSO_PT_UNI) return NUMERO_EXTENSO_PT_UNI[t];
    if (t in NUMERO_EXTENSO_PT_DEZ) return NUMERO_EXTENSO_PT_DEZ[t];
    return null;
  }
  const [a, b] = tokens;
  if (a in NUMERO_EXTENSO_EN_DEZ && b in NUMERO_EXTENSO_EN_UNI && NUMERO_EXTENSO_EN_UNI[b] < 10) {
    return NUMERO_EXTENSO_EN_DEZ[a] + NUMERO_EXTENSO_EN_UNI[b];
  }
  if (a in NUMERO_EXTENSO_PT_DEZ && b in NUMERO_EXTENSO_PT_UNI && NUMERO_EXTENSO_PT_UNI[b] < 10) {
    return NUMERO_EXTENSO_PT_DEZ[a] + NUMERO_EXTENSO_PT_UNI[b];
  }
  return null;
}

/**
 * 2. Extrator de Assinaturas Numericas Tipadas
 * Captura percentuais (inclusive por extenso como "Eighty per cent"), N amostral e medidas OR/RR/HR para confronto exato.
 */
function extrairAssinaturasNumericas(trecho) {
  const txt = String(trecho || '')
    .replace(/\b(?:IC|CI)\s*(?:de\s*)?95\s*%/gi, 'IC_NIVEL')
    .replace(/\b95\s*%\s*(?:CI|IC|confidence\s+intervals?|de\s+confian[cç]a)\b/gi, 'CI_NIVEL')
    .replace(/\bintervalos?\s+de\s+confian[cç]a\s+(?:de\s+)?95\s*%/gi, 'IC_NIVEL');
  const assinaturas = [];

  const rePct = /(\d+(?:[.,]\d+)?)\s*%/g;
  let m;
  while ((m = rePct.exec(txt)) !== null) {
    assinaturas.push({
      tipo: 'percentual',
      valor: parseFloat(m[1].replace(',', '.')),
      bruto: m[0],
    });
  }

  const rePctExtenso =
    /\b([a-zà-ú]+(?:[\s-]+(?:e\s+|and\s+)?[a-zà-ú]+)?)\s+(?:per\s*cent|percent|por\s+cento)\b/gi;
  while ((m = rePctExtenso.exec(txt)) !== null) {
    const valExt = parseNumeroPorExtenso(m[1]);
    if (valExt !== null) {
      assinaturas.push({ tipo: 'percentual', valor: valExt, bruto: m[0] });
    }
  }

  const reN = /\bn\s*=\s*(\d+(?:\.\d{3})*)\b/gi;
  while ((m = reN.exec(txt)) !== null) {
    assinaturas.push({
      tipo: 'amostra_n',
      valor: parseInt(m[1].replace(/\./g, ''), 10),
      bruto: m[0],
    });
  }

  const reAssoc = /\b(OR|RR|HR)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\b/gi;
  while ((m = reAssoc.exec(txt)) !== null) {
    assinaturas.push({
      tipo: `medida_${m[1].toUpperCase()}`,
      valor: parseFloat(m[2].replace(',', '.')),
      bruto: m[0],
    });
  }

  return assinaturas;
}

function contarCasasDecimais(bruto) {
  const m = String(bruto || '').match(/[.,](\d+)/);
  return m ? m[1].length : 0;
}

function valoresCompativeisComArredondamento(aMs, aPdf) {
  if (Math.abs(aPdf.valor - aMs.valor) < 0.01) return true;
  if (aMs.tipo !== 'percentual' && !String(aMs.tipo || '').startsWith('medida_')) return false;
  const casasMs = contarCasasDecimais(aMs.bruto);
  const casasPdf = contarCasasDecimais(aPdf.bruto);
  if (casasPdf > casasMs) {
    const tol = casasMs === 0 ? 0.55 : casasMs === 1 ? 0.055 : 0.01;
    if (Math.abs(aPdf.valor - aMs.valor) <= tol) return true;
  }
  return false;
}

/**
 * Compara assinaturas do manuscrito contra o bloco vencedor do PDF (e opcionalmente o texto completo da fonte).
 * So acusa divergencia se AMBOS declararem a mesma metrica com valores diferentes.
 */
function verificarDivergenciaNumerica(fraseManuscrito, blocoPdf, opcoes = {}) {
  const numMs = extrairAssinaturasNumericas(fraseManuscrito);
  const numPdf = extrairAssinaturasNumericas(blocoPdf);
  if (numMs.length === 0 || numPdf.length === 0) return null;

  const numFonteCompleta = opcoes?.textoCompletoFonte
    ? extrairAssinaturasNumericas(opcoes.textoCompletoFonte)
    : [];

  const ehComparativa =
    Boolean(opcoes?.multiplasCitacoesNaFrase) ||
    /\b(?:pr[oó]xim[oa]\s+d[aeo]|alinhando-se|semelhante|similar|difere|em\s+rela[cç][aã]o\s+a|comparad[oa]|curitiba|neste\s+estudo|presente\s+estudo|nosso\s+estudo)\b/i.test(
      String(fraseManuscrito || '')
    );

  let algumBateu = false;
  const divergencias = [];

  for (const aMs of numMs) {
    const mesmosTiposBloco = numPdf.filter((aPdf) => aPdf.tipo === aMs.tipo);
    const mesmosTiposFull = numFonteCompleta.filter((aPdf) => aPdf.tipo === aMs.tipo);
    if (mesmosTiposBloco.length > 0) {
      const bateuBloco = mesmosTiposBloco.some((aPdf) =>
        valoresCompativeisComArredondamento(aMs, aPdf)
      );
      let bateuFull = mesmosTiposFull.some((aPdf) =>
        valoresCompativeisComArredondamento(aMs, aPdf)
      );
      // Em tabelas de PDFs, percentuais frequentemente aparecem sem "%" na celula (ex.: coluna "% (95%CI)" -> "75.6")
      if (
        !bateuFull &&
        aMs.tipo === 'percentual' &&
        opcoes?.textoCompletoFonte &&
        (contarCasasDecimais(aMs.bruto) >= 1 || aMs.valor >= 10)
      ) {
        const valStr = String(aMs.valor);
        const esc = valStr.replace('.', '[.,]');
        const reTabela = new RegExp(`(?<!\\d)${esc}(?!\\d)`);
        if (reTabela.test(String(opcoes.textoCompletoFonte))) {
          bateuFull = true;
        }
      }
      if (bateuBloco || bateuFull) {
        algumBateu = true;
      } else {
        divergencias.push({
          divergente: true,
          tipo: aMs.tipo,
          manuscrito: aMs.bruto,
          fonte: mesmosTiposBloco.map((x) => x.bruto).join(', '),
        });
      }
    }
  }

  if (divergencias.length === 0) return null;
  if (ehComparativa && algumBateu) return null;
  return divergencias[0];
}

/**
 * 3. Classificador Heuristico de Secao IMRaD e Citacao Secundaria (Apud)
 */
const NAO_AUTORES_APUD = new Set([
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
  'janeiro',
  'fevereiro',
  'marco',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
  'spring',
  'summer',
  'fall',
  'autumn',
  'winter',
  'table',
  'figure',
  'tabela',
  'figura',
  'stage',
  'grade',
  'phase',
  'type',
  'group',
  'grupo',
  'ano',
  'year',
  'years',
  'anos',
  'since',
  'from',
  'until',
  'between',
  'during',
]);

function verificarApudOcultoNaIntroducao(blocoPdf, posicaoRelativaNoTexto, opcoes = {}) {
  if (opcoes && opcoes.ehTextoIntegral === false) return false;
  if (posicaoRelativaNoTexto > 0.18) return false;
  const txt = String(blocoPdf || '');
  const reAutorAno = /\(([A-Z][a-zA-Z-]+)(?:\s+et\s+al\.?)?,?\s*\d{4}\)/g;
  let m;
  while ((m = reAutorAno.exec(txt)) !== null) {
    if (!NAO_AUTORES_APUD.has(m[1].toLowerCase())) return true;
  }
  return /\[\d{1,3}(?:,\s*\d{1,3})*\]/.test(txt);
}

/** O alerta de apud fala de um dado: a afirmação precisa trazer um número que esteja no trecho. */
function trazDadoDoTrecho(frase, bloco) {
  const numeros = (s) =>
    String(s || '')
      .replace(/\[[\d\s,;–—-]+\]/g, ' ')
      .replace(/\([^()]*\b(?:19|20)\d\d[a-z]?\b[^()]*\)/g, ' ')
      .match(/(?<![\p{L}\d.,-])\d+(?:[.,]\d+)*(?![\p{L}\d])/gu) || [];
  const noTrecho = new Set(numeros(bloco).map((n) => n.replace(',', '.')));
  return numeros(frase).some(
    (n) => !/^(?:\d|(?:19|20)\d\d)$/.test(n) && noTrecho.has(n.replace(',', '.'))
  );
}

function selecionarSentencaMaisAderenteParaNegEx(fraseManuscrito, blocoPdf) {
  const sentencas = String(blocoPdf || '')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
  if (sentencas.length <= 1) return String(blocoPdf || '');

  const tokensMs = normalizarSimples(fraseManuscrito)
    .split(' ')
    .filter((t) => t.length >= 2);
  if (tokensMs.length === 0) return String(blocoPdf || '');

  const setMsExato = new Set(tokensMs);
  const radicaisMs = new Set(tokensMs.filter((t) => t.length >= 5).map((t) => t.slice(0, 5)));

  let melhor = sentencas[0];
  let melhorScore = 0;
  for (const s of sentencas) {
    const tokensS = normalizarSimples(s)
      .split(' ')
      .filter((t) => t.length >= 2);
    let hits = 0;
    for (const t of tokensS) {
      if (setMsExato.has(t)) hits += /^\d+$/.test(t) ? 2 : 1;
      else if (t.length >= 5 && radicaisMs.has(t.slice(0, 5))) hits += 1;
    }
    if (hits > melhorScore) {
      melhorScore = hits;
      melhor = s;
    }
  }
  return melhorScore >= 1 ? melhor : String(blocoPdf || '');
}

/**
 * Funcao principal aditiva: avalia um pareamento ja aprovado pelo ONNX/BM25.
 */
function auditarPareamentoSimbolico({
  fraseManuscrito,
  blocoPdf,
  posicaoRelativaNoTexto = 0.5,
  textoCompletoFonte = '',
  ehTextoIntegral = true,
  multiplasCitacoesNaFrase = false,
}) {
  const alertas = [];

  const negMs = detectarPolaridadeNegativa(fraseManuscrito);
  const blocoParaNegEx = selecionarSentencaMaisAderenteParaNegEx(fraseManuscrito, blocoPdf);
  const negPdf = detectarPolaridadeNegativa(blocoParaNegEx);
  if (negMs !== negPdf) {
    alertas.push({
      codigo: 'INVERSAO_POLARIDADE_NEGEX',
      severidade: 'alta',
      mensagem: negMs
        ? 'O manuscrito afirma negacao/ausencia de efeito, mas o trecho correspondente na fonte tem polaridade afirmativa.'
        : 'O manuscrito faz afirmacao positiva, mas o trecho correspondente na fonte contem termos de negacao ou ausencia de significancia.',
    });
  }

  const divNum = verificarDivergenciaNumerica(fraseManuscrito, blocoPdf, {
    textoCompletoFonte,
    multiplasCitacoesNaFrase,
  });
  if (divNum) {
    alertas.push({
      codigo: 'DIVERGENCIA_NUMERICA_EXATA',
      severidade: 'alta',
      mensagem: `Divergencia factual (${divNum.tipo}): manuscrito informa "${divNum.manuscrito}", enquanto o trecho da fonte registra "${divNum.fonte}".`,
    });
  }

  if (
    trazDadoDoTrecho(fraseManuscrito, blocoPdf) &&
    verificarApudOcultoNaIntroducao(blocoPdf, posicaoRelativaNoTexto, { ehTextoIntegral })
  ) {
    alertas.push({
      codigo: 'POSSIVEL_APUD_INTRODUCAO',
      severidade: 'media',
      mensagem:
        'O dado foi localizado apenas na secao inicial (Introducao) do artigo citado acompanhado de outra referencia. Verifique se o dado pertence originalmente a terceiros (apud).',
    });
  }

  return alertas;
}

module.exports = {
  detectarPolaridadeNegativa,
  extrairAssinaturasNumericas,
  verificarDivergenciaNumerica,
  verificarApudOcultoNaIntroducao,
  auditarPareamentoSimbolico,
};
