/**
 * benchmarks/scifact/scifact.cjs
 *
 * Benchmark do Cross-Encoder NLI do aplicativo no SciFact (Wadden et al., 2020).
 * Rotulos: SUPPORTS, REFUTES e NEI (sem informacao suficiente).
 *
 * Dados: claims_*.jsonl (CC BY 4.0) e corpus.jsonl (ODC-By 1.0), baixados a
 * parte e nunca versionados. Codigo escrito do zero; nada do repositorio
 * allenai/scifact foi copiado.
 */
'use strict';

const metricas = require('../lib/metricas.cjs');

const ROTULOS = ['SUPPORTS', 'REFUTES', 'NEI'];
const LIMIARES_CURVA = [0.5, 0.6, 0.7, 0.72, 0.8, 0.9];

function lerJsonl(texto) {
  return String(texto || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function indexarCorpus(docs) {
  const mapa = new Map();
  for (const d of docs || []) mapa.set(Number(d.doc_id), d);
  return mapa;
}

function mapearRotuloSciFact(label) {
  if (label === 'SUPPORT') return 'SUPPORTS';
  if (label === 'CONTRADICT') return 'REFUTES';
  return 'NEI';
}

function mapearVereditoNli(veredito) {
  if (veredito === 'entailment') return 'SUPPORTS';
  if (veredito === 'contradiction') return 'REFUTES';
  return 'NEI';
}

/** Mesmo criterio do aplicativo (classificarVereditoNli em electron/semantic_onnx.cjs). */
function vereditoPorArgmax(probs) {
  const e = Number(probs?.entailment) || 0;
  const n = Number(probs?.neutral) || 0;
  const c = Number(probs?.contradiction) || 0;
  if (c >= e && c >= n) return 'contradiction';
  if (e >= n && e >= c) return 'entailment';
  return 'neutral';
}

/** Entrada exatamente como o aplicativo monta para o pipeline (premissa [SEP] hipotese). */
function montarEntradaApp(premissa, hipotese) {
  const h = String(hipotese || '')
    .trim()
    .slice(0, 900);
  const p = String(premissa || '')
    .trim()
    .slice(0, 1200);
  return `${p} [SEP] ${h}`;
}

function semearPar(semente, claimId, docId) {
  // combina semente, claim e documento num inteiro de 32 bits
  let h = (semente >>> 0) ^ 0x9e3779b9;
  for (const v of [claimId, docId]) {
    h = Math.imul(h ^ (Number(v) >>> 0), 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
  }
  return h >>> 0;
}

/**
 * Monta pares (premissa, hipotese, rotulo) a partir das afirmacoes e do corpus.
 *
 * modo 'racional' (padrao): SUPPORTS e REFUTES usam as sentencas do racional
 *   anotado; NEI usa `sentencasNei` sentencas sorteadas pela semente.
 * modo 'resumo': premissa = titulo + resumo inteiro, para todos os rotulos.
 */
function montarPares(claims, corpus, opcoes = {}) {
  const modo = opcoes.modo === 'resumo' ? 'resumo' : 'racional';
  const semente = Number.isFinite(opcoes.semente) ? opcoes.semente : 13;
  const kNei = Number.isFinite(opcoes.sentencasNei) ? opcoes.sentencasNei : 2;
  const pares = [];
  for (const c of claims || []) {
    const evidencia = c.evidence || {};
    const ids = new Set([
      ...(c.cited_doc_ids || []).map(Number),
      ...Object.keys(evidencia).map(Number),
    ]);
    for (const docId of [...ids].sort((a, b) => a - b)) {
      const doc = corpus.get(docId);
      if (!doc) continue;
      const sentencas = Array.isArray(doc.abstract)
        ? doc.abstract.map((s) => String(s).trim())
        : [];
      const racionais = evidencia[docId] || evidencia[String(docId)] || [];
      const rotulo = racionais.length ? mapearRotuloSciFact(racionais[0].label) : 'NEI';
      let premissa;
      if (modo === 'resumo') {
        premissa = [
          String(doc.title || '')
            .trim()
            .replace(/\.$/, '') + '.',
          ...sentencas,
        ]
          .join(' ')
          .trim();
      } else if (racionais.length) {
        const idx = [...new Set(racionais.flatMap((r) => r.sentences || []))].sort((a, b) => a - b);
        premissa = idx
          .map((i) => sentencas[i])
          .filter(Boolean)
          .join(' ');
      } else {
        const sorteio = metricas.embaralharDeterministico(
          sentencas.map((_, i) => i),
          semearPar(semente, c.id, docId)
        );
        premissa = sorteio
          .slice(0, kNei)
          .sort((a, b) => a - b)
          .map((i) => sentencas[i])
          .join(' ');
      }
      if (!premissa) continue;
      pares.push({
        claimId: Number(c.id),
        docId,
        hipotese: String(c.claim || '').trim(),
        premissa,
        rotulo,
      });
    }
  }
  pares.sort((a, b) => a.claimId - b.claimId || a.docId - b.docId);
  return pares;
}

function arredondarProbs(p) {
  const r = (x) => Math.round((Number(x) || 0) * 1e6) / 1e6;
  return {
    entailment: r(p?.entailment),
    neutral: r(p?.neutral),
    contradiction: r(p?.contradiction),
  };
}

/**
 * Avalia os pares com um classificador async (premissa, hipotese) => probabilidades
 * { entailment, neutral, contradiction }. Falhas do classificador sao contadas
 * e o par fica fora das metricas.
 */
async function avaliarPares(pares, classificador, opcoes = {}) {
  const limiar = typeof opcoes.limiarContradicao === 'number' ? opcoes.limiarContradicao : 0.72;
  const limiares = [...new Set([...(opcoes.limiares || LIMIARES_CURVA), limiar])].sort(
    (a, b) => a - b
  );
  const aoProgredir = typeof opcoes.aoProgredir === 'function' ? opcoes.aoProgredir : null;
  const previsoes = [];
  let falhas = 0;
  for (let i = 0; i < pares.length; i++) {
    const par = pares[i];
    let probs = null;
    try {
      probs = await classificador(par.premissa, par.hipotese);
    } catch {
      probs = null;
    }
    if (!probs || typeof probs !== 'object') {
      falhas++;
    } else {
      const p = arredondarProbs(probs);
      previsoes.push({
        claimId: par.claimId,
        docId: par.docId,
        rotulo: par.rotulo,
        previsto: mapearVereditoNli(vereditoPorArgmax(p)),
        probs: p,
      });
    }
    if (aoProgredir) aoProgredir(i + 1, pares.length);
  }
  const ouro = previsoes.map((p) => p.rotulo);
  const prev = previsoes.map((p) => p.previsto);
  const m = metricas.metricasClassificacao(ROTULOS, ouro, prev);
  const acertos = previsoes.filter((p) => p.rotulo === p.previsto).length;

  const alertaEm = (t) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (const p of previsoes) {
      const alerta = p.probs.contradiction >= t;
      const ehRefuta = p.rotulo === 'REFUTES';
      if (alerta && ehRefuta) tp++;
      else if (alerta) fp++;
      else if (ehRefuta) fn++;
    }
    return { limiar: t, ...metricas.prf(tp, fp, fn), alertas: tp + fp };
  };

  return {
    nPares: pares.length,
    falhas,
    previsoes,
    metricas: m,
    ic95Acuracia: metricas.intervaloWilson(acertos, previsoes.length),
    alertaContradicao: alertaEm(limiar),
    curvaContradicao: limiares.map(alertaEm),
  };
}

function gerarRelatorio(resultado, meta = {}) {
  const f = metricas.fmt;
  const m = resultado.metricas;
  const corpo = {
    benchmark: 'SciFact (rotulagem com racional oraculo ou resumo) para o Cross-Encoder NLI',
    meta,
    resultado: {
      nPares: resultado.nPares,
      avaliados: resultado.previsoes.length,
      falhas: resultado.falhas,
      acuracia: m.acuracia,
      ic95Acuracia: resultado.ic95Acuracia,
      macroF1: m.macroF1,
      porClasse: m.porClasse,
      matriz: m.matriz,
      alertaContradicao: resultado.alertaContradicao,
      curvaContradicao: resultado.curvaContradicao,
    },
    previsoes: resultado.previsoes,
  };
  const json = JSON.stringify(corpo, null, 2) + '\n';

  const L = [];
  L.push('# Benchmark SciFact do NLI ONNX');
  L.push('');
  L.push(
    'Mede o Cross-Encoder NLI usado na conferência de afirmações contra o conjunto SciFact, com três rótulos: SUPPORTS (a fonte sustenta), REFUTES (a fonte contradiz) e NEI (a fonte não traz informação suficiente).'
  );
  L.push('');
  L.push('## Configuração');
  L.push('');
  L.push('| Item | Valor |');
  L.push('|---|---|');
  L.push(`| Modelo | \`${meta.modelo || 'não informado'}\` |`);
  if (meta.sha256Modelo) L.push(`| SHA-256 do modelo | \`${meta.sha256Modelo}\` |`);
  L.push(`| Partição | ${meta.split || 'não informada'} |`);
  L.push(
    `| Modo da premissa | ${meta.modo === 'resumo' ? 'resumo completo (título e resumo)' : 'racional oráculo (sentenças anotadas; NEI com sentenças sorteadas)'} |`
  );
  L.push(
    `| Formato de entrada | ${meta.formato === 'par' ? 'par de textos do tokenizador (text, text_pair)' : 'igual ao aplicativo: premissa [SEP] hipótese'} |`
  );
  L.push(`| Semente | ${meta.semente ?? 'não informada'} |`);
  if (meta.limite) L.push(`| Limite de pares | ${meta.limite} |`);
  if (meta.arquivos) {
    for (const [k, v] of Object.entries(meta.arquivos)) L.push(`| SHA-256 de ${k} | \`${v}\` |`);
  }
  L.push(
    `| Pares avaliados | ${resultado.previsoes.length} de ${resultado.nPares} (falhas: ${resultado.falhas}) |`
  );
  L.push('');
  L.push('## Resultado');
  L.push('');
  L.push(
    `- Acurácia: ${f(m.acuracia)} (IC 95% de Wilson: ${f(resultado.ic95Acuracia[0])} a ${f(resultado.ic95Acuracia[1])})`
  );
  L.push(`- macro-F1: ${f(m.macroF1)}`);
  L.push('');
  L.push('| Classe | Precisão | Revocação | F1 | Suporte |');
  L.push('|---|---|---|---|---|');
  for (const c of ROTULOS) {
    const pc = m.porClasse[c];
    L.push(`| ${c} | ${f(pc.precisao)} | ${f(pc.revocacao)} | ${f(pc.f1)} | ${pc.suporte} |`);
  }
  L.push('');
  L.push('### Matriz de confusão (linhas: gabarito; colunas: previsto)');
  L.push('');
  L.push(`| | ${ROTULOS.join(' | ')} |`);
  L.push(`|---|${ROTULOS.map(() => '---').join('|')}|`);
  for (const a of ROTULOS) L.push(`| ${a} | ${ROTULOS.map((b) => m.matriz[a][b]).join(' | ')} |`);
  L.push('');
  L.push('## Alerta de contradição');
  L.push('');
  const ac = resultado.alertaContradicao;
  L.push(
    `O aplicativo marca contradição quando a probabilidade de contradição é de pelo menos ${f(ac.limiar, 2)}. Tratando REFUTES como classe positiva, esse alerta teve precisão ${f(ac.precisao)}, revocação ${f(ac.revocacao)} e F1 ${f(ac.f1)} (${ac.alertas} alertas).`
  );
  L.push('');
  L.push('| Limiar | Alertas | Precisão | Revocação | F1 |');
  L.push('|---|---|---|---|---|');
  for (const c of resultado.curvaContradicao) {
    L.push(
      `| ${f(c.limiar, 2)} | ${c.alertas} | ${f(c.precisao)} | ${f(c.revocacao)} | ${f(c.f1)} |`
    );
  }
  L.push('');
  L.push('## Limitações');
  L.push('');
  L.push(
    '- O SciFact está em inglês nos dois lados do par. No aplicativo, a afirmação costuma estar em português e a fonte em inglês, então este número não substitui um teste bilíngue.'
  );
  L.push(
    '- No modo racional, as sentenças que sustentam ou contradizem são dadas (racional oráculo). Isso mede só o classificador, sem a etapa de recuperação de trechos, e tende a dar números mais altos que o uso real.'
  );
  L.push(
    '- As premissas NEI do modo racional são sorteadas do resumo pela semente; outra semente muda um pouco o resultado.'
  );
  L.push(
    '- O resultado serve para comparar versões do modelo e escolher limiares. Ele não autoriza nenhuma decisão automática: o veredito continua sujeito à revisão humana.'
  );
  L.push('');
  L.push('## Dados, licenças e citação');
  L.push('');
  L.push(
    '- Afirmações e anotações (`claims_*.jsonl`): CC BY 4.0. Resumos (`corpus.jsonl`): ODC-By 1.0, do S2ORC. Os dados não fazem parte do repositório.'
  );
  L.push(
    '- Wadden D, Lin S, Lo K, Wang LL, van Zuylen M, Cohan A, Hajishirzi H. Fact or Fiction: Verifying Scientific Claims. EMNLP 2020. https://aclanthology.org/2020.emnlp-main.609/'
  );
  L.push('- Conjunto: https://github.com/allenai/scifact');
  L.push('');
  return { json, markdown: L.join('\n') };
}

module.exports = {
  ROTULOS,
  LIMIARES_CURVA,
  lerJsonl,
  indexarCorpus,
  mapearRotuloSciFact,
  mapearVereditoNli,
  vereditoPorArgmax,
  montarEntradaApp,
  montarPares,
  avaliarPares,
  gerarRelatorio,
};
