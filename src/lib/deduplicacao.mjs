/**
 * Desduplicação em dois níveis.
 *
 * Nível 1 (exato): DOI, PMID ou título normalizado idêntico, em prisma2020.mjs.
 * Nível 2 (aproximado): pares candidatos pontuados por título, primeiro autor, ano,
 * página inicial e periódico, para revisão humana par a par. Nada é mesclado aqui.
 *
 * Implementação própria (clean-room). A ideia de combinar campos bibliográficos é
 * descrita na literatura (ex.: ASySD, Hair et al., BMC Biology 2023), mas nenhum
 * código de ASySD (GPL-3) foi consultado ou copiado.
 *
 * Módulo puro, testável em Node.
 */
import { detectarGruposDuplicados } from './prisma2020.mjs';

export const LIMIAR_PADRAO = 0.85;
const LIMIAR_TITULO = 0.75;
const PESOS = { titulo: 0.55, autor: 0.15, ano: 0.1, paginas: 0.1, periodico: 0.1 };
const VAZIAS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'para',
  'como',
  'sobre',
  'entre',
  'uma',
  'dos',
  'das',
  'nos',
  'nas',
  'del',
  'los',
  'las',
  'une',
  'des',
  'les',
  'study',
  'estudo',
  'review',
  'revisao',
]);

function semAcento(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function normalizarTitulo(t) {
  return semAcento(String(t ?? '').replace(/<[^>]+>/g, ''))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function bigramas(s) {
  const t = s.replace(/ /g, '');
  const m = new Map();
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) || 0) + 1);
  }
  return m;
}

function dice(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigramas(a);
  const B = bigramas(b);
  let inter = 0;
  let total = 0;
  for (const [g, n] of A) {
    total += n;
    if (B.has(g)) inter += Math.min(n, B.get(g));
  }
  for (const n of B.values()) total += n;
  return total ? (2 * inter) / total : 0;
}

/** Coeficiente de Dice sobre bigramas de caracteres do título normalizado (0 a 1). */
export function similaridadeTitulo(a, b) {
  return dice(normalizarTitulo(a), normalizarTitulo(b));
}

function primeiroAutor(csl) {
  const a = Array.isArray(csl?.author) ? csl.author[0] : null;
  if (!a) return '';
  return normalizarTitulo(a.family || a.literal || a.name || '');
}

function anoDe(csl) {
  const y = csl?.issued?.['date-parts']?.[0]?.[0] ?? csl?.year;
  const n = Number(y);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function paginaInicial(csl) {
  const p = String(csl?.page ?? csl?.['page-first'] ?? '').trim();
  const m = p.match(/[A-Za-z]?\d+/);
  return m ? m[0].toLowerCase() : '';
}

function periodico(csl) {
  const c = csl?.['container-title'];
  return normalizarTitulo(Array.isArray(c) ? c[0] : c);
}

/** "j telemed" casa com "journal of telemedicine": cada termo é prefixo do próximo termo útil. */
function ehAbreviacao(curto, longo) {
  const ct = curto.split(' ').filter(Boolean);
  const lt = longo
    .split(' ')
    .filter((w) => !['of', 'the', 'and', 'de', 'da', 'do', 'e'].includes(w));
  if (!ct.length || ct.length > lt.length) return false;
  let j = 0;
  for (const w of ct) {
    while (j < lt.length && !lt[j].startsWith(w)) j++;
    if (j >= lt.length) return false;
    j++;
  }
  return true;
}

function simPeriodico(a, b) {
  if (a === b) return 1;
  const [c, l] = a.length <= b.length ? [a, b] : [b, a];
  if (ehAbreviacao(c, l)) return 1;
  return dice(a, b);
}

function doiDe(csl) {
  return csl?.DOI ? String(csl.DOI).trim().toLowerCase() : '';
}

/** Compara dois registros e explica a pontuação. */
export function compararRegistros(ra, rb) {
  const a = ra?.csl || {};
  const b = rb?.csl || {};
  const componentes = {};
  const alertas = [];
  const ta = normalizarTitulo(a.title);
  const tb = normalizarTitulo(b.title);
  if (!ta || !tb) return { score: 0, componentes: {}, alertas: ['sem_titulo'] };
  componentes.titulo = dice(ta, tb);

  const fa = primeiroAutor(a);
  const fb = primeiroAutor(b);
  if (fa && fb) componentes.autor = fa === fb ? 1 : dice(fa, fb);

  const ya = anoDe(a);
  const yb = anoDe(b);
  if (ya && yb) {
    const dif = Math.abs(ya - yb);
    componentes.ano = dif === 0 ? 1 : dif === 1 ? 0.7 : 0;
    if (dif > 1) alertas.push('ano_diferente');
  }

  const pa = paginaInicial(a);
  const pb = paginaInicial(b);
  if (pa && pb) componentes.paginas = pa === pb ? 1 : 0;

  const ja = periodico(a);
  const jb = periodico(b);
  if (ja && jb) componentes.periodico = simPeriodico(ja, jb);

  let soma = 0;
  let pesos = 0;
  for (const [k, v] of Object.entries(componentes)) {
    soma += PESOS[k] * v;
    pesos += PESOS[k];
  }
  let score = pesos ? soma / pesos : 0;

  const da = doiDe(a);
  const db = doiDe(b);
  if (da && db && da !== db) {
    alertas.push('doi_diferente');
    score = Math.min(score, 0.5);
  }
  return { score: Math.round(score * 10000) / 10000, componentes, alertas };
}

function tokensBloco(t) {
  return [
    ...new Set(
      normalizarTitulo(t)
        .split(' ')
        .filter((w) => w.length >= 4 && !VAZIAS.has(w))
    ),
  ];
}

/**
 * Pares candidatos a duplicata que escaparam do nível 1.
 * Blocagem: termos raros do título em comum, mais vizinhança na ordenação por título.
 */
export function encontrarCandidatosAproximados(
  refs = [],
  { limiar = LIMIAR_PADRAO, janela = 6, maxBloco = 60 } = {}
) {
  const lista = refs
    .filter((r) => r?.id && normalizarTitulo(r.csl?.title))
    .slice()
    .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const grupoDe = new Map();
  for (const g of detectarGruposDuplicados(lista))
    for (const it of g.itens) grupoDe.set(it.id, g.id);
  const distintos = (x, y) =>
    (Array.isArray(x.naoDuplicatas) && x.naoDuplicatas.includes(y.id)) ||
    (Array.isArray(y.naoDuplicatas) && y.naoDuplicatas.includes(x.id));

  const paresVistos = new Set();
  const candidatos = [];
  const avaliar = (x, y) => {
    if (x.id === y.id) return;
    const [p, q] = x.id < y.id ? [x, y] : [y, x];
    const chave = `${p.id}|${q.id}`;
    if (paresVistos.has(chave)) return;
    paresVistos.add(chave);
    if (grupoDe.has(p.id) && grupoDe.get(p.id) === grupoDe.get(q.id)) return;
    if (distintos(p, q)) return;
    const c = compararRegistros(p, q);
    if (c.score >= limiar && (c.componentes.titulo || 0) >= LIMIAR_TITULO) {
      candidatos.push({
        a: p,
        b: q,
        score: c.score,
        componentes: c.componentes,
        alertas: c.alertas,
      });
    }
  };

  // Blocagem por termos raros
  const indice = new Map();
  for (const r of lista) {
    for (const tk of tokensBloco(r.csl.title)) {
      if (!indice.has(tk)) indice.set(tk, []);
      indice.get(tk).push(r);
    }
  }
  for (const membros of indice.values()) {
    if (membros.length < 2 || membros.length > maxBloco) continue;
    for (let i = 0; i < membros.length; i++)
      for (let j = i + 1; j < membros.length; j++) avaliar(membros[i], membros[j]);
  }
  // Vizinhança ordenada
  const ordenada = lista.slice().sort((x, y) => {
    const a = normalizarTitulo(x.csl.title);
    const b = normalizarTitulo(y.csl.title);
    return a < b ? -1 : a > b ? 1 : x.id < y.id ? -1 : 1;
  });
  for (let i = 0; i < ordenada.length; i++) {
    for (let j = i + 1; j < Math.min(ordenada.length, i + 1 + janela); j++)
      avaliar(ordenada[i], ordenada[j]);
  }

  return candidatos.sort(
    (x, y) => y.score - x.score || (x.a.id + x.b.id < y.a.id + y.b.id ? -1 : 1)
  );
}

/** Patches para lembrar que dois registros NÃO são duplicatas. */
export function marcarNaoDuplicatas(ra, rb) {
  const junta = (lista, id) => [...new Set([...(Array.isArray(lista) ? lista : []), id])].sort();
  return {
    [ra.id]: { naoDuplicatas: junta(ra.naoDuplicatas, rb.id) },
    [rb.id]: { naoDuplicatas: junta(rb.naoDuplicatas, ra.id) },
  };
}

/** Resumo do impacto da mescla em lote, exibido antes da confirmação. */
export function planejarMesclaEmLote(grupos = []) {
  const totalGrupos = grupos.length;
  const totalCopias = grupos.reduce(
    (s, g) => s + (g.copias?.length ?? Math.max(0, (g.itens?.length || 0) - 1)),
    0
  );
  const comPdf = grupos.reduce((s, g) => s + (g.copias || []).filter((c) => c.pdf).length, 0);
  const mensagemConfirmacao =
    `Mesclar ${totalGrupos} grupo(s) de duplicatas exatas (DOI, PMID ou título idêntico) e remover ${totalCopias} cópia(s) redundante(s)?` +
    (comPdf
      ? ` ${comPdf} cópia(s) têm PDF, que será transferido ao registro principal quando ele não tiver PDF.`
      : '') +
    ' Esta ação não pode ser desfeita pela interface. Pares apenas semelhantes não entram no lote e precisam de revisão individual.';
  return { totalGrupos, totalCopias, mensagemConfirmacao };
}
