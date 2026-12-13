/**
 * Priorização da fila de triagem por aprendizado ativo, 100% local.
 *
 * Modelo: Naive Bayes multinomial com suavização de Laplace sobre termos ponderados
 * por TF-IDF (título, resumo e palavras-chave). O modelo é retreinado a cada decisão
 * humana e apenas REORDENA a fila: nenhuma decisão é tomada automaticamente.
 *
 * Inspiração conceitual: ASReview (Apache-2.0); van de Schoot R et al. An open source
 * machine learning framework for efficient and transparent systematic reviews.
 * Nat Mach Intell. 2021;3:125-133. Nenhum código foi copiado.
 *
 * Critério de parada: heurística de N registros irrelevantes consecutivos. É uma
 * sugestão para o revisor; a regra adotada deve constar no protocolo da revisão.
 */

const VAZIAS = new Set(
  (
    'the and for with from into that this were was are have has had been not but its their our also than then them these those such ' +
    'which who whom what when where while study studies patients patient results methods conclusion conclusions background objective ' +
    'para com uma por dos das nos nas que como mais entre sobre sem seu sua seus suas pelo pela pelos pelas este esta estes estas ' +
    'foi foram ser sao estudo estudos pacientes resultados metodos conclusao objetivo'
  ).split(' ')
);

export function tokenizar(texto) {
  return String(texto ?? '')
    .replace(/<[^>]+>/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !VAZIAS.has(w) && !/^\d+$/.test(w));
}

export function textoDaRef(ref) {
  const c = ref?.csl || {};
  const kw = Array.isArray(c.keyword) ? c.keyword.join(' ') : c.keyword || '';
  // título com peso dobrado
  return `${c.title || ''} ${c.title || ''} ${c.abstract || ''} ${kw}`;
}

/**
 * Rótulos a partir das decisões humanas de triagem de título e resumo.
 * Relevante: passou da triagem (consultada, citada, ou excluída/não recuperada no texto completo).
 * Irrelevante: excluída na triagem (inclui exclusões antigas sem fase).
 * Com `revisor`, decisões individuais ainda pendentes de consenso também contam.
 */
export function rotulosDaBiblioteca(refs = [], { revisor = null } = {}) {
  const relevantes = [];
  const irrelevantes = [];
  for (const r of refs) {
    if (!r?.id) continue;
    if (r.status === 'consultada' || r.status === 'citada') relevantes.push(r.id);
    else if (r.status === 'descartada') {
      if (r.faseExclusao === 'texto_completo' || r.faseExclusao === 'nao_recuperado')
        relevantes.push(r.id);
      else irrelevantes.push(r.id);
    } else if (r.status === 'a_ler' && revisor) {
      const d = r.triagem?.decisoes?.[revisor]?.decisao;
      if (d === 'incluir') relevantes.push(r.id);
      else if (d === 'excluir') irrelevantes.push(r.id);
    }
  }
  return { relevantes, irrelevantes };
}

function contar(tokens) {
  const m = new Map();
  for (const t of tokens) m.set(t, (m.get(t) || 0) + 1);
  return m;
}

/** Treina o modelo e devolve uma função de pontuação. */
export function treinarModelo(docs) {
  // docs: [{ tokens: Map, rotulo: 0|1 }], mais o corpus inteiro para o IDF
  const N = docs.length;
  const df = new Map();
  for (const d of docs) for (const t of d.tf.keys()) df.set(t, (df.get(t) || 0) + 1);
  const idf = (t) => Math.log((N + 1) / ((df.get(t) || 0) + 1)) + 1;

  const massa = [new Map(), new Map()];
  const total = [0, 0];
  const nDocs = [0, 0];
  for (const d of docs) {
    if (d.rotulo !== 0 && d.rotulo !== 1) continue;
    nDocs[d.rotulo] += 1;
    for (const [t, n] of d.tf) {
      const w = (1 + Math.log(n)) * idf(t);
      massa[d.rotulo].set(t, (massa[d.rotulo].get(t) || 0) + w);
      total[d.rotulo] += w;
    }
  }
  const V = df.size || 1;
  const logPrior = [
    Math.log((nDocs[0] + 1) / (nDocs[0] + nDocs[1] + 2)),
    Math.log((nDocs[1] + 1) / (nDocs[0] + nDocs[1] + 2)),
  ];
  const logP = (c, t) => Math.log(((massa[c].get(t) || 0) + 1) / (total[c] + V));

  return (tf) => {
    let s0 = logPrior[0];
    let s1 = logPrior[1];
    const contrib = [];
    for (const [t, n] of tf) {
      if (!df.has(t)) continue;
      const w = (1 + Math.log(n)) * idf(t);
      const d = w * (logP(1, t) - logP(0, t));
      s0 += w * logP(0, t);
      s1 += w * logP(1, t);
      contrib.push([t, d]);
    }
    const m = Math.max(s0, s1);
    const p1 = Math.exp(s1 - m) / (Math.exp(s0 - m) + Math.exp(s1 - m));
    const termos = contrib
      .filter(([, d]) => d > 0)
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, 5)
      .map(([t]) => t);
    return { pontuacao: p1, termos };
  };
}

/**
 * Ordena a fila pendente ("a_ler") pela probabilidade estimada de relevância.
 * Não altera nenhuma referência.
 */
export function priorizarFila({
  refs = [],
  revisor = null,
  minimoPorClasse = 1,
  fila = null,
} = {}) {
  const pendentes = (Array.isArray(fila) ? fila : refs.filter((r) => r?.status === 'a_ler')).filter(
    (r) => r?.id
  );
  const { relevantes, irrelevantes } = rotulosDaBiblioteca(refs, { revisor });
  const treino = { relevantes: relevantes.length, irrelevantes: irrelevantes.length };
  if (relevantes.length < minimoPorClasse || irrelevantes.length < minimoPorClasse) {
    return {
      modeloAtivo: false,
      motivo: `Ordem original mantida: são necessários ao menos ${minimoPorClasse} registro(s) incluído(s) e ${minimoPorClasse} excluído(s) na triagem (agora: ${relevantes.length} relevante(s), ${irrelevantes.length} irrelevante(s)).`,
      treino,
      ordenados: pendentes.map((ref) => ({ ref, pontuacao: null, termos: [] })),
    };
  }
  const rotulo = new Map();
  for (const id of relevantes) rotulo.set(id, 1);
  for (const id of irrelevantes) rotulo.set(id, 0);
  const docs = refs
    .filter((r) => r?.id)
    .map((r) => ({
      id: r.id,
      tf: contar(tokenizar(textoDaRef(r))),
      rotulo: rotulo.has(r.id) ? rotulo.get(r.id) : null,
    }));
  const tfPorId = new Map(docs.map((d) => [d.id, d.tf]));
  const pontuar = treinarModelo(docs);
  const pendentesNaoRotulados = pendentes.filter((r) => !rotulo.has(r.id));
  const ordenados = pendentesNaoRotulados
    .map((ref, i) => ({
      ref,
      i,
      ...pontuar(tfPorId.get(ref.id) || contar(tokenizar(textoDaRef(ref)))),
    }))
    .sort((a, b) => b.pontuacao - a.pontuacao || a.i - b.i)
    .map(({ ref, pontuacao, termos }) => ({
      ref,
      pontuacao: Math.round(pontuacao * 10000) / 10000,
      termos,
    }));
  return {
    modeloAtivo: true,
    motivo: `Modelo treinado com ${relevantes.length} relevante(s) e ${irrelevantes.length} irrelevante(s).`,
    treino,
    ordenados,
  };
}

/**
 * Critério de parada sugerido: N decisões irrelevantes consecutivas desde a última
 * relevante, na ordem em que a triagem foi feita (`triadoEm`).
 */
export function avaliarParada({ refs = [], limiarConsecutivo = null } = {}) {
  const triados = refs
    .filter((r) => r?.triadoEm && r.status !== 'a_ler')
    .slice()
    .sort((a, b) => (a.triadoEm < b.triadoEm ? -1 : a.triadoEm > b.triadoEm ? 1 : 0));
  const pendentes = refs.filter((r) => r?.status === 'a_ler').length;
  const limiar =
    Number.isFinite(limiarConsecutivo) && limiarConsecutivo > 0
      ? limiarConsecutivo
      : Math.max(50, Math.ceil(0.05 * refs.length));
  let consecutivos = 0;
  for (let i = triados.length - 1; i >= 0; i--) {
    const r = triados[i];
    const irrelevante =
      r.status === 'descartada' && !['texto_completo', 'nao_recuperado'].includes(r.faseExclusao);
    if (!irrelevante) break;
    consecutivos += 1;
  }
  const atingido = pendentes > 0 && consecutivos >= limiar;
  const mensagem = atingido
    ? `${consecutivos} registros irrelevantes seguidos (limiar ${limiar}). Você pode considerar encerrar a triagem dos ${pendentes} restantes, se essa regra estiver prevista no protocolo da revisão. Nenhum registro é excluído automaticamente.`
    : `${consecutivos} irrelevante(s) seguido(s) desde o último relevante (limiar ${limiar}). Documente no protocolo a regra de parada adotada.`;
  return { consecutivosIrrelevantes: consecutivos, limiar, atingido, pendentes, mensagem };
}
