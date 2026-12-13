/**
 * Triagem de títulos e resumos por dois (ou mais) revisores independentes.
 *
 * - Cada revisor registra a própria decisão em `ref.triagem.decisoes[revisor]`.
 * - A fila de um revisor não mostra a decisão dos outros (cegamento na interface).
 * - Acordo entre dois revisores aplica a decisão; divergência ou "talvez" vira conflito.
 * - Conflitos são resolvidos por consenso ou terceiro revisor, com autor e justificativa,
 *   sem apagar as decisões originais.
 * - Concordância medida pelo kappa de Cohen (Cohen, 1960), interpretado pela escala de
 *   Landis e Koch (1977).
 *
 * Limite: o cegamento é garantido pela interface. Quem tem acesso aos arquivos da
 * biblioteca pode ler as decisões gravadas em disco.
 *
 * Módulo puro (sem React, sem Electron), testável em Node.
 */

export const DECISOES = ['incluir', 'excluir', 'talvez'];

export function normalizarRevisor(nome) {
  const id = String(nome ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!id) throw new Error('Informe o nome do revisor.');
  return id;
}

/** Retorna um NOVO objeto `triagem` com a decisão registrada. */
export function registrarDecisao(triagem, { revisor, decisao, motivo, em } = {}) {
  const id = normalizarRevisor(revisor);
  if (!DECISOES.includes(decisao)) {
    throw new Error(`Decisão inválida: "${decisao}". Use incluir, excluir ou talvez.`);
  }
  if (decisao === 'excluir' && !String(motivo || '').trim()) {
    throw new Error('A exclusão na triagem exige um motivo.');
  }
  const base = triagem && typeof triagem === 'object' ? triagem : {};
  const registro = { decisao, em: em || new Date().toISOString() };
  if (motivo) registro.motivo = String(motivo);
  return {
    ...base,
    decisoes: { ...(base.decisoes || {}), [id]: registro },
  };
}

function decisoesDe(ref) {
  return ref?.triagem?.decisoes && typeof ref.triagem.decisoes === 'object'
    ? ref.triagem.decisoes
    : {};
}

/** Visão de um registro para um revisor: só a própria decisão. */
export function visaoCega(ref, revisor) {
  const id = normalizarRevisor(revisor);
  const minha = decisoesDe(ref)[id];
  return { minhaDecisao: minha ? { ...minha } : null };
}

/** Registros ainda não decididos por este revisor (status "a_ler"). */
export function filaDoRevisor(refs = [], revisor) {
  const id = normalizarRevisor(revisor);
  return refs.filter((r) => r?.status === 'a_ler' && !decisoesDe(r)[id] && !r?.triagem?.resolucao);
}

/**
 * Situação do registro: 'pendente' | 'aguardando_segundo' | 'acordo_incluir' |
 * 'acordo_excluir' | 'conflito' | 'resolvido'.
 */
export function situacaoConsenso(ref) {
  if (ref?.triagem?.resolucao) return 'resolvido';
  const lista = Object.values(decisoesDe(ref));
  if (lista.length === 0) return 'pendente';
  if (lista.length === 1) return 'aguardando_segundo';
  const tipos = new Set(lista.map((d) => d.decisao));
  if (tipos.has('talvez') || tipos.size > 1) return 'conflito';
  return tipos.has('incluir') ? 'acordo_incluir' : 'acordo_excluir';
}

function motivoMaisFrequente(lista) {
  const cont = new Map();
  for (const d of lista) if (d.motivo) cont.set(d.motivo, (cont.get(d.motivo) || 0) + 1);
  return (
    [...cont.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null
  );
}

/** Patch a aplicar quando há acordo; `null` quando não há. */
export function aplicarConsenso(ref) {
  const s = situacaoConsenso(ref);
  const agora = new Date().toISOString();
  if (s === 'acordo_incluir') return { status: 'consultada', triadoEm: ref.triadoEm || agora };
  if (s === 'acordo_excluir') {
    return {
      status: 'descartada',
      faseExclusao: 'triagem',
      motivoExclusao:
        motivoMaisFrequente(Object.values(decisoesDe(ref))) || 'Fora do escopo / PICO',
      triadoEm: ref.triadoEm || agora,
    };
  }
  return null;
}

export function listarConflitos(refs = []) {
  return refs.filter((r) => r?.status === 'a_ler' && situacaoConsenso(r) === 'conflito');
}

/** Resolve um conflito por consenso ou terceiro revisor. */
export function resolverConflito(ref, { decisao, motivo, por, justificativa, em } = {}) {
  if (!['incluir', 'excluir'].includes(decisao)) {
    throw new Error('A resolução precisa ser incluir ou excluir.');
  }
  if (decisao === 'excluir' && !String(motivo || '').trim()) {
    throw new Error('A exclusão exige um motivo.');
  }
  const quando = em || new Date().toISOString();
  const triagem = {
    ...(ref?.triagem || {}),
    decisoes: { ...decisoesDe(ref) },
    resolucao: {
      decisao,
      por: normalizarRevisor(por),
      justificativa: justificativa ? String(justificativa) : '',
      em: quando,
      ...(motivo ? { motivo: String(motivo) } : {}),
    },
  };
  if (decisao === 'incluir')
    return { triagem, status: 'consultada', triadoEm: ref?.triadoEm || quando };
  return {
    triagem,
    status: 'descartada',
    faseExclusao: 'triagem',
    motivoExclusao: String(motivo),
    triadoEm: ref?.triadoEm || quando,
  };
}

export function revisoresDaBiblioteca(refs = []) {
  const s = new Set();
  for (const r of refs) for (const k of Object.keys(decisoesDe(r))) s.add(k);
  return [...s].sort();
}

function interpretarKappa(k) {
  if (k == null) return 'indefinido';
  if (k < 0) return 'pobre (abaixo do acaso)';
  if (k <= 0.2) return 'leve';
  if (k <= 0.4) return 'razoável';
  if (k <= 0.6) return 'moderada';
  if (k <= 0.8) return 'substancial';
  return 'quase perfeita';
}

/** Kappa de Cohen entre dois revisores, nos registros decididos por ambos. */
export function kappaCohen(refs = [], revisorA, revisorB) {
  const a = normalizarRevisor(revisorA);
  const b = normalizarRevisor(revisorB);
  const matriz = {};
  for (const x of DECISOES) {
    matriz[x] = {};
    for (const y of DECISOES) matriz[x][y] = 0;
  }
  let n = 0;
  for (const r of refs) {
    const d = decisoesDe(r);
    if (!d[a] || !d[b]) continue;
    matriz[d[a].decisao][d[b].decisao] += 1;
    n += 1;
  }
  if (n === 0) {
    return {
      n: 0,
      kappa: null,
      concordanciaObservada: null,
      concordanciaEsperada: null,
      matriz,
      interpretacao: interpretarKappa(null),
    };
  }
  let po = 0;
  let pe = 0;
  for (const x of DECISOES) {
    po += matriz[x][x];
    const linha = DECISOES.reduce((s, y) => s + matriz[x][y], 0);
    const coluna = DECISOES.reduce((s, y) => s + matriz[y][x], 0);
    pe += (linha / n) * (coluna / n);
  }
  po /= n;
  const kappa = pe >= 1 ? null : (po - pe) / (1 - pe);
  return {
    n,
    kappa,
    concordanciaObservada: po,
    concordanciaEsperada: pe,
    matriz,
    interpretacao: interpretarKappa(kappa),
  };
}
