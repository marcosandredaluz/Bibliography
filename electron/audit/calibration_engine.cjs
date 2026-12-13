'use strict';

/**
 * electron/audit/calibration_engine.cjs
 *
 * Motor de métricas de calibração (Precisão, Recall, F1, Acurácia, Youden's J),
 * ajuste ótimo de limiar para camadas probabilísticas (ML/ONNX) e geração de
 * matriz de confusão por módulo contra anotações gold standard.
 */

const fs = require('fs');
const path = require('path');

function arredondar(n, casas = 4) {
  if (!Number.isFinite(n)) return 0;
  return Number(n.toFixed(casas));
}

/**
 * Calcula métricas clássicas de classificação binária a partir da matriz de confusão.
 *
 * @param {number} vp - Verdadeiros positivos
 * @param {number} fp - Falsos positivos
 * @param {number} fn - Falsos negativos
 * @param {number} vn - Verdadeiros negativos
 * @returns {{ vp: number, fp: number, fn: number, vn: number, precisao: number, recall: number, f1: number, acuracia: number, especificidade: number }}
 */
function calcularMetricas(vp = 0, fp = 0, fn = 0, vn = 0) {
  const tp = Math.max(0, Number(vp) || 0);
  const fpos = Math.max(0, Number(fp) || 0);
  const fneg = Math.max(0, Number(fn) || 0);
  const tn = Math.max(0, Number(vn) || 0);

  const precisao = tp + fpos > 0 ? tp / (tp + fpos) : 0;
  const recall = tp + fneg > 0 ? tp / (tp + fneg) : 0;
  const f1 = precisao + recall > 0 ? (2 * precisao * recall) / (precisao + recall) : 0;
  const total = tp + fpos + fneg + tn;
  const acuracia = total > 0 ? (tp + tn) / total : 0;
  const especificidade = tn + fpos > 0 ? tn / (tn + fpos) : 0;

  return {
    vp: tp,
    fp: fpos,
    fn: fneg,
    vn: tn,
    precisao: arredondar(precisao),
    recall: arredondar(recall),
    f1: arredondar(f1),
    acuracia: arredondar(acuracia),
    especificidade: arredondar(especificidade),
  };
}

/**
 * Encontra o limiar de decisão que maximiza F1 ou Índice J de Youden.
 *
 * @param {number[]} pontuacoes
 * @param {Array<boolean | number>} rotulosReais
 * @param {{ criterio?: 'f1' | 'youden' }} [opcoes]
 */
function ajustarLimiar(pontuacoes = [], rotulosReais = [], opcoes = {}) {
  const n = Math.min(pontuacoes.length, rotulosReais.length);
  if (n === 0) {
    return {
      limiarOtimo: 0.5,
      criterio: opcoes.criterio || 'f1',
      f1: 0,
      youdenJ: 0,
      precisao: 0,
      recall: 0,
      especificidade: 0,
    };
  }

  const criterio = opcoes.criterio === 'youden' ? 'youden' : 'f1';
  const pares = [];
  const candidatosSet = new Set([0.25, 0.35, 0.45, 0.5, 0.55, 0.65, 0.72, 0.75, 0.85]);

  for (let i = 0; i < n; i++) {
    const score = Number(pontuacoes[i]);
    const label = Boolean(rotulosReais[i]);
    if (Number.isFinite(score)) {
      pares.push({ score, label });
      candidatosSet.add(arredondar(score, 4));
    }
  }

  const candidatos = [...candidatosSet].sort((a, b) => a - b);
  let melhor = null;

  for (const limiar of candidatos) {
    let vp = 0;
    let fp = 0;
    let fn = 0;
    let vn = 0;

    for (const p of pares) {
      const pred = p.score >= limiar;
      if (pred && p.label) vp++;
      else if (pred && !p.label) fp++;
      else if (!pred && p.label) fn++;
      else vn++;
    }

    const m = calcularMetricas(vp, fp, fn, vn);
    const youdenJ = arredondar(m.recall + m.especificidade - 1);
    const pontuacaoCriterio = criterio === 'youden' ? youdenJ : m.f1;
    const desempate = criterio === 'youden' ? m.f1 : youdenJ;

    if (
      !melhor ||
      pontuacaoCriterio > melhor.pontuacaoCriterio ||
      (pontuacaoCriterio === melhor.pontuacaoCriterio && desempate > melhor.desempate)
    ) {
      melhor = {
        limiarOtimo: limiar,
        criterio,
        f1: m.f1,
        youdenJ,
        precisao: m.precisao,
        recall: m.recall,
        especificidade: m.especificidade,
        pontuacaoCriterio,
        desempate,
      };
    }
  }

  return {
    limiarOtimo: melhor.limiarOtimo,
    criterio: melhor.criterio,
    f1: melhor.f1,
    youdenJ: melhor.youdenJ,
    precisao: melhor.precisao,
    recall: melhor.recall,
    especificidade: melhor.especificidade,
  };
}

function normalizarTokenComparacao(v = '') {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function inferirModuloAlerta(alerta = {}) {
  if (
    alerta.modulo &&
    ['integridade', 'logica', 'normas', 'rastreabilidade'].includes(alerta.modulo)
  ) {
    return alerta.modulo;
  }
  const desc = `${alerta.tipo || ''} ${alerta.codigo || ''}`.toLowerCase();
  if (/negex|contradicao|atribuicao|plagio|sustent|simbol|nli/.test(desc)) return 'logica';
  if (/sigla|abnt|6023|fig|tab|quadro|norma|preposicao|estilometr/.test(desc)) return 'normas';
  if (/sem_referencia|nao_citada|orfa|conflito_pareamento/.test(desc)) return 'rastreabilidade';
  return 'integridade';
}

function extrairIdAlerta(alerta = {}) {
  return normalizarTokenComparacao(
    alerta.id ||
      alerta.chaveNormalizada ||
      alerta.sigla ||
      alerta.chave ||
      alerta.autorCitado ||
      alerta.codigo ||
      alerta.tipo ||
      ''
  );
}

/**
 * Compara alertas produzidos pelo auditor contra as anotações gold standard por módulo.
 *
 * @param {string} documento
 * @param {Array<Object>} alertasSistema
 * @param {Object} anotacoesGold
 */
function gerarRelatorioCalibracao(documento, alertasSistema = [], anotacoesGold = {}) {
  const esperadoPorModulo = anotacoesGold?.esperado_por_modulo || {};
  const pend = anotacoesGold?.pendencias_reais || {};

  const goldPositivos = {
    integridade:
      esperadoPorModulo.integridade?.positivos_reais || pend.fontes_cinzas_verificacao_manual || [],
    logica: esperadoPorModulo.logica?.positivos_reais || [
      ...(pend.inversao_polaridade_negex || []),
      ...(pend.afirmacao_parcialmente_sustentada || []),
    ],
    normas: esperadoPorModulo.normas?.positivos_reais || [
      ...(pend.quadro_6_inexistente || []),
      ...(pend.abrangencia_abnt_6023 || []),
    ],
    rastreabilidade: esperadoPorModulo.rastreabilidade?.positivos_reais || [
      ...(pend.referencia_orfa || []),
      ...(pend.referencia_nao_citada || []),
    ],
  };

  const goldNegativosConhecidos = {
    integridade: [],
    logica: [],
    normas: esperadoPorModulo.normas?.falsos_positivos_siglas || [
      ...(pend.falsos_positivos_siglas_acrostico || []),
      ...(pend.falsos_positivos_nomes_proprios || []),
    ],
    rastreabilidade: [],
  };

  const modulos = ['integridade', 'logica', 'normas', 'rastreabilidade'];
  const porModulo = {};

  let totalVp = 0;
  let totalFp = 0;
  let totalFn = 0;
  let totalVn = 0;

  for (const mod of modulos) {
    const alertasMod = (alertasSistema || []).filter(
      (a) => inferirModuloAlerta(a) === mod && !a.suprime
    );
    const esperados = goldPositivos[mod].map((x) => ({
      raw: x,
      norm: normalizarTokenComparacao(x),
    }));
    const negativos = goldNegativosConhecidos[mod].map((x) => ({
      raw: x,
      norm: normalizarTokenComparacao(x),
    }));

    const matchedGold = new Set();
    let vp = 0;
    let fp = 0;

    for (const al of alertasMod) {
      const idAl = extrairIdAlerta(al);
      const match = esperados.find(
        (g) =>
          !matchedGold.has(g.norm) &&
          (idAl === g.norm || idAl.includes(g.norm) || g.norm.includes(idAl))
      );
      if (match) {
        matchedGold.add(match.norm);
        vp++;
      } else {
        fp++;
      }
    }

    const fn = Math.max(0, esperados.length - matchedGold.size);
    const vn = Math.max(
      0,
      negativos.filter((neg) => !alertasMod.some((al) => extrairIdAlerta(al).includes(neg.norm)))
        .length
    );

    totalVp += vp;
    totalFp += fp;
    totalFn += fn;
    totalVn += vn;

    porModulo[mod] = {
      ...calcularMetricas(vp, fp, fn, vn),
      esperados: esperados.map((e) => e.raw),
      detectados: alertasMod.map((a) => extrairIdAlerta(a)),
    };
  }

  return {
    documento: documento || anotacoesGold?.documento || 'desconhecido',
    geradoEm: new Date().toISOString(),
    modulos: porModulo,
    consolidado: calcularMetricas(totalVp, totalFp, totalFn, totalVn),
  };
}

function parseCliArgs(argv = []) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k.startsWith('--') && i + 1 < argv.length) {
      args[k.slice(2)] = argv[i + 1];
      i++;
    }
  }
  return args;
}

if (require.main === module) {
  const args = parseCliArgs(process.argv.slice(2));
  if (!args.gold || !args.alertas) {
    console.error(
      'Uso: node electron/audit/calibration_engine.cjs --gold <gold.json> --alertas <alertas.json> [--saida <saida.json>]'
    );
    process.exit(1);
  }
  const gold = JSON.parse(fs.readFileSync(path.resolve(args.gold), 'utf8'));
  const alertasRaw = JSON.parse(fs.readFileSync(path.resolve(args.alertas), 'utf8'));
  const alertas = Array.isArray(alertasRaw) ? alertasRaw : alertasRaw.alertas || [];
  const relatorio = gerarRelatorioCalibracao(args.documento || gold.documento, alertas, gold);

  if (args.saida) {
    fs.writeFileSync(path.resolve(args.saida), JSON.stringify(relatorio, null, 2), 'utf8');
  } else {
    console.log(JSON.stringify(relatorio, null, 2));
  }
}

module.exports = {
  calcularMetricas,
  ajustarLimiar,
  gerarRelatorioCalibracao,
};
