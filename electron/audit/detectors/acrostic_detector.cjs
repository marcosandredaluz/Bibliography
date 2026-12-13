'use strict';

/**
 * electron/audit/acrostic_detector.cjs
 *
 * Detector estrutural de acrósticos, expansões por extenso e sequências
 * nominais em caixa alta para redução de falsos positivos de siglas.
 */

const STOPWORDS_ACROSTICO = new Set([
  'a',
  'o',
  'as',
  'os',
  'um',
  'uma',
  'uns',
  'umas',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'para',
  'por',
  'com',
  'sem',
  'sob',
  'sobre',
  'entre',
  'ao',
  'aos',
  'the',
  'and',
  'of',
  'for',
  'in',
  'on',
  'to',
  'with',
  'by',
  'at',
  'from',
  'an',
  'as',
]);

function removerAcentos(str = '') {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizarSigla(sigla = '') {
  return removerAcentos(String(sigla || ''))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function tokenizarPalavras(texto = '') {
  return (
    removerAcentos(String(texto || ''))
      .replace(/[-_/]/g, ' ')
      .match(/[A-Za-z0-9]+/g) || []
  );
}

/**
 * Extrai letras maiúsculas destacadas de palavras em caixa mista (ex.: "breAst" -> "A")
 * ou a letra inicial quando a palavra inicia em maiúscula sem destaque interno óbvio.
 */
function extrairMaiusculasDestacadas(tokensOriginais = []) {
  const letras = [];
  for (const tok of tokensOriginais) {
    if (/^[A-Z0-9]{2,}$/.test(tok)) {
      // Palavra toda em caixa alta: contribui apenas com a inicial para evitar confundir sigla inteira
      letras.push(tok[0]);
      continue;
    }
    const internas = tok.match(/[A-Z]/g);
    if (internas && internas.length > 0) {
      letras.push(...internas);
    }
  }
  return letras.join('').toUpperCase();
}

/**
 * Verifica correspondência ordenada de `alvo` como subsequência exata de `iniciais`
 * dentro de um único trecho contíguo, tolerando no máximo `maxPulos` letras extras.
 */
function verificarSubsequenciaContigua(iniciais = [], alvo = '', maxPulos = 1) {
  if (!alvo || iniciais.length < alvo.length) return null;

  for (let start = 0; start <= iniciais.length - alvo.length; start++) {
    if (iniciais[start] !== alvo[0]) continue;
    let j = 0;
    let pulos = 0;
    let end = start;

    for (let i = start; i < iniciais.length && j < alvo.length; i++) {
      if (iniciais[i] === alvo[j]) {
        j++;
        end = i;
      } else {
        pulos++;
        if (pulos > maxPulos) break;
      }
    }

    if (j === alvo.length) {
      return { start, end, pulos };
    }
  }
  return null;
}

/**
 * Detecta se uma sigla é formada como acróstico (iniciais ou letras destacadas)
 * de uma expressão ou título presente em `texto`.
 *
 * @param {string} texto
 * @param {string} sigla
 * @returns {{ ehAcrostico: boolean, confianca: number, metodo: string | null, trechoCorrespondente: string | null }}
 */
function detectarAcrostico(texto = '', sigla = '') {
  const alvo = normalizarSigla(sigla);
  const textoBruto = String(texto || '').trim();
  if (!alvo || alvo.length < 2 || !textoBruto) {
    return { ehAcrostico: false, confianca: 0, metodo: null, trechoCorrespondente: null };
  }

  // 1. Verifica letras maiúsculas destacadas em janelas de tokens originais (camelCase / destaque estilizado)
  const tokensOriginais =
    removerAcentos(textoBruto)
      .replace(/[-_/]/g, ' ')
      .match(/[A-Za-z0-9]+/g) || [];

  const maxJanela = Math.min(tokensOriginais.length, Math.max(alvo.length * 2 + 4, 14));
  for (let i = 0; i < tokensOriginais.length; i++) {
    const janela = tokensOriginais.slice(i, i + maxJanela);
    const seqDestacada = extrairMaiusculasDestacadas(janela);
    if (seqDestacada.includes(alvo)) {
      const temDestaqueInterno = janela.some((t) => /[a-z][A-Z]/.test(t));
      return {
        ehAcrostico: true,
        confianca: temDestaqueInterno ? 0.98 : 0.92,
        metodo: temDestaqueInterno ? 'letras_destacadas' : 'iniciais_maiusculas',
        trechoCorrespondente: janela.join(' '),
      };
    }
  }

  // 2. Verifica iniciais de palavras significativas (ignorando stopwords)
  const todasPalavras = tokenizarPalavras(textoBruto);
  const palavrasSemStop = todasPalavras.filter((w) => !STOPWORDS_ACROSTICO.has(w.toLowerCase()));

  const iniciaisSemStop = palavrasSemStop.map((w) => w[0].toUpperCase());
  const matchSemStopExato = verificarSubsequenciaContigua(iniciaisSemStop, alvo, 0);
  if (matchSemStopExato) {
    return {
      ehAcrostico: true,
      confianca: 0.95,
      metodo: 'iniciais_conteudo',
      trechoCorrespondente: palavrasSemStop
        .slice(matchSemStopExato.start, matchSemStopExato.end + 1)
        .join(' '),
    };
  }

  const iniciaisTodas = todasPalavras.map((w) => w[0].toUpperCase());
  const matchTodasExato = verificarSubsequenciaContigua(iniciaisTodas, alvo, 0);
  if (matchTodasExato) {
    return {
      ehAcrostico: true,
      confianca: 0.92,
      metodo: 'iniciais_sequenciais',
      trechoCorrespondente: todasPalavras
        .slice(matchTodasExato.start, matchTodasExato.end + 1)
        .join(' '),
    };
  }

  if (alvo.length >= 4) {
    const matchComPulo = verificarSubsequenciaContigua(iniciaisSemStop, alvo, 1);
    if (matchComPulo) {
      return {
        ehAcrostico: true,
        confianca: 0.8,
        metodo: 'iniciais_conteudo_tolerante',
        trechoCorrespondente: palavrasSemStop
          .slice(matchComPulo.start, matchComPulo.end + 1)
          .join(' '),
      };
    }
  }

  return { ehAcrostico: false, confianca: 0, metodo: null, trechoCorrespondente: null };
}

/**
 * Verifica se um token em caixa alta faz parte de uma expansão estilizada de acróstico
 * ou de um nome próprio / título institucional multi-palavra em caixa alta.
 */
function ehTokenEmExpansaoOuNomeProprio(texto = '', token = '', idxToken = -1) {
  const txt = String(texto || '');
  const sig = String(token || '').trim();
  if (!txt || !sig) return false;

  // 1. Verifica sequência contígua de palavras em caixa alta (permitindo conectores curtos em minúscula)
  const janela =
    idxToken >= 0
      ? txt.slice(Math.max(0, idxToken - 55), Math.min(txt.length, idxToken + sig.length + 55))
      : txt;

  const reSequenciaNomeProprio =
    /\b[A-ZÀ-Ú]{2,}(?:\s+(?:da|de|do|das|dos|e|em|of|for|and|the|in|on|to)\s+|\s+)[A-ZÀ-Ú]{2,}(?:(?:\s+(?:da|de|do|das|dos|e|em|of|for|and|the|in|on|to)\s+|\s+)[A-ZÀ-Ú]{2,})*\b/;
  const mProp = janela.match(reSequenciaNomeProprio);
  if (mProp && mProp[0].includes(sig)) {
    const palavrasCapsSeq = mProp[0].match(/\b[A-ZÀ-Ú]{2,}\b/g) || [];
    if (palavrasCapsSeq.length >= 2) {
      // Se ao menos uma palavra tem >= 5 letras (nome/substantivo por extenso) ou há >= 3 palavras em caps
      if (palavrasCapsSeq.some((p) => p.length >= 5) || palavrasCapsSeq.length >= 3) {
        return true;
      }
    }
  }

  // 2. Verifica expansão estilizada de acróstico: linha/título com múltiplas palavras em caixa alta
  // intercaladas com conectores em minúscula (ex.: "SIGLA: PALAVRA1 do PALAVRA2 com PALAVRA3")
  const tokensCapsLinha = txt.match(/\b[A-ZÀ-Ú]{3,}\b/g) || [];
  if (tokensCapsLinha.length >= 3 && tokensCapsLinha.includes(sig)) {
    // Verifica se alguma palavra em caixa alta da linha é explicada pelas demais, ou se várias palavras >= 4 letras são vocábulos por extenso
    const longasCaps = tokensCapsLinha.filter((p) => p.length >= 5);
    if (longasCaps.length >= 2) {
      return true;
    }
  }

  return false;
}

module.exports = {
  STOPWORDS_ACROSTICO,
  detectarAcrostico,
  ehTokenEmExpansaoOuNomeProprio,
};
