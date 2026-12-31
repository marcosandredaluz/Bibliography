// Utilidades para lidar com CSL-JSON na interface.

export const STATUS = [
  { id: 'a_ler', nome: 'A ler', nomeEn: 'To read', cor: 'var(--texto-suave)' },
  { id: 'consultada', nome: 'Consultada', nomeEn: 'Consulted', cor: 'var(--txt-azul)' },
  { id: 'citada', nome: 'Citada', nomeEn: 'Cited', cor: 'var(--txt-verde)' },
  { id: 'descartada', nome: 'Descartada', nomeEn: 'Excluded', cor: 'var(--txt-vermelho)' },
];
export const statusPorId = Object.fromEntries(STATUS.map((s) => [s.id, s]));
export const rotuloStatus = (id, tr) => {
  const s = statusPorId[id];
  return s ? tr(s.nome, s.nomeEn) : id;
};

export const TIPOS = [
  { id: 'article-journal', nome: 'Artigo de periódico', nomeEn: 'Journal article' },
  { id: 'book', nome: 'Livro', nomeEn: 'Book' },
  { id: 'chapter', nome: 'Capítulo de livro', nomeEn: 'Book chapter' },
  { id: 'paper-conference', nome: 'Trabalho em evento', nomeEn: 'Conference paper' },
  { id: 'thesis', nome: 'Tese / Dissertação / TCC', nomeEn: 'Thesis / Dissertation' },
  { id: 'report', nome: 'Relatório técnico', nomeEn: 'Technical report' },
  { id: 'webpage', nome: 'Página da web', nomeEn: 'Webpage' },
  { id: 'article-newspaper', nome: 'Notícia de jornal', nomeEn: 'Newspaper article' },
  { id: 'article-magazine', nome: 'Artigo de revista', nomeEn: 'Magazine article' },
  { id: 'legislation', nome: 'Legislação', nomeEn: 'Legislation' },
  { id: 'standard', nome: 'Norma técnica', nomeEn: 'Technical standard' },
  { id: 'dataset', nome: 'Conjunto de dados', nomeEn: 'Dataset' },
  { id: 'document', nome: 'Outro documento', nomeEn: 'Other document' },
];

// Campos exibidos no editor, por tipo. [campo CSL, rótulo, rótulo em inglês]
const C = {
  container: ['container-title', 'Periódico', 'Journal'],
  volume: ['volume', 'Volume', 'Volume'],
  issue: ['issue', 'Número/fascículo', 'Issue'],
  page: ['page', 'Páginas', 'Pages'],
  publisher: ['publisher', 'Editora', 'Publisher'],
  place: ['publisher-place', 'Local', 'Place'],
  edition: ['edition', 'Edição', 'Edition'],
  pages: ['number-of-pages', 'Nº de páginas', 'Number of pages'],
  doi: ['DOI', 'DOI'],
  url: ['URL', 'URL'],
  isbn: ['ISBN', 'ISBN'],
  issn: ['ISSN', 'ISSN'],
  genre: ['genre', 'Tipo de trabalho', 'Type of work'],
  number: ['number', 'Número', 'Number'],
  event: ['event-title', 'Nome do evento', 'Event name'],
  eventPlace: ['event-place', 'Local do evento', 'Event place'],
  collection: ['collection-title', 'Série/coleção', 'Series/collection'],
};
export const CAMPOS_POR_TIPO = {
  'article-journal': [C.container, C.volume, C.issue, C.page, C.doi, C.issn, C.url],
  book: [C.edition, C.place, C.publisher, C.pages, C.collection, C.isbn, C.doi, C.url],
  chapter: [
    ['container-title', 'Título do livro', 'Book title'],
    C.edition,
    C.place,
    C.publisher,
    C.page,
    C.isbn,
    C.doi,
    C.url,
  ],
  'paper-conference': [
    ['container-title', 'Anais / proceedings', 'Proceedings'],
    C.event,
    C.eventPlace,
    C.place,
    C.publisher,
    C.page,
    C.doi,
    C.url,
  ],
  thesis: [
    ['genre', 'Grau (ex.: Tese (Doutorado em Educação))', 'Degree (e.g., PhD thesis in Education)'],
    ['publisher', 'Instituição', 'Institution'],
    C.place,
    C.pages,
    C.url,
  ],
  report: [
    ['publisher', 'Instituição', 'Institution'],
    C.place,
    C.number,
    C.collection,
    C.doi,
    C.url,
  ],
  webpage: [['container-title', 'Nome do site', 'Website name'], C.url],
  'article-newspaper': [
    ['container-title', 'Jornal', 'Newspaper'],
    C.place,
    C.page,
    ['section', 'Caderno/seção', 'Section'],
    C.url,
  ],
  'article-magazine': [
    ['container-title', 'Revista', 'Magazine'],
    C.volume,
    C.issue,
    C.page,
    C.url,
  ],
  legislation: [
    [
      'container-title',
      'Publicação (ex.: Diário Oficial da União)',
      'Publication (e.g., Official Gazette)',
    ],
    C.number,
    C.place,
    C.page,
    C.url,
  ],
  standard: [['publisher', 'Órgão (ex.: ABNT)', 'Body (e.g., ISO)'], C.number, C.place, C.url],
  dataset: [C.publisher, ['version', 'Versão', 'Version'], C.doi, C.url],
  document: [C.container, C.publisher, C.place, C.page, C.doi, C.url],
};
export const camposDoTipo = (tipo) => CAMPOS_POR_TIPO[tipo] || CAMPOS_POR_TIPO.document;

export function semHtml(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

export function normalizar(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function nomeCurto(n) {
  return n?.family || n?.literal || '';
}

export function autoresResumo(csl) {
  const a = csl?.author?.length ? csl.author : csl?.editor || [];
  if (!a.length) return '';
  if (a.length === 1) return nomeCurto(a[0]);
  if (a.length === 2) return `${nomeCurto(a[0])} e ${nomeCurto(a[1])}`;
  return `${nomeCurto(a[0])} et al.`;
}

export function ano(csl) {
  return csl?.issued?.['date-parts']?.[0]?.[0] || csl?.issued?.literal || '';
}

// --- Autores como texto: um por linha, "Sobrenome, Nome" ---
export function autoresParaTexto(lista) {
  return (lista || [])
    .map((n) => (n.literal ? n.literal : [n.family, n.given].filter(Boolean).join(', ')))
    .join('\n');
}

export function textoParaAutores(texto) {
  return String(texto || '')
    .split(/\n|;/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      if (l.startsWith('{') && l.endsWith('}')) return { literal: l.slice(1, -1) }; // instituição: {Universidade X}
      if (l.includes(',')) {
        const [family, ...resto] = l.split(',');
        return { family: family.trim(), given: resto.join(',').trim() || undefined };
      }
      const p = l.split(/\s+/);
      if (p.length === 1) return { family: p[0] };
      return { family: p[p.length - 1], given: p.slice(0, -1).join(' ') };
    });
}

// --- Datas ---
export function dataParaTexto(d) {
  const partes = d?.['date-parts']?.[0];
  if (!partes) return d?.literal || '';
  return partes.map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, '0'))).join('-');
}

export function textoParaData(t) {
  const s = String(t || '').trim();
  if (!s) return undefined;
  let m = s.match(/^(\d{4})(?:[-/.](\d{1,2}))?(?:[-/.](\d{1,2}))?$/);
  if (m) return { 'date-parts': [[m[1], m[2], m[3]].filter(Boolean).map(Number)] };
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); // 31/12/2023
  if (m) return { 'date-parts': [[Number(m[3]), Number(m[2]), Number(m[1])]] };
  return { literal: s };
}

export function hoje() {
  const d = new Date();
  return { 'date-parts': [[d.getFullYear(), d.getMonth() + 1, d.getDate()]] };
}

/** Guarda o resultado por referência; uma referência alterada chega como objeto novo. */
function memorizar(calcular) {
  const cache = new WeakMap();
  return (ref) => {
    let texto = cache.get(ref);
    if (texto === undefined) {
      texto = calcular(ref);
      cache.set(ref, texto);
    }
    return texto;
  };
}

export const textoPdfDeBusca = memorizar((ref) => normalizar(ref.textoExtraido));

export const textoDeBusca = memorizar((ref) => {
  const c = ref.csl || {};
  return normalizar(
    [
      c.title,
      (c.author || [])
        .map((a) => `${a.family || ''} ${a.given || ''} ${a.literal || ''}`)
        .join(' '),
      ano(c),
      c['container-title'],
      c.publisher,
      c.DOI,
      c.ISBN,
      (ref.tags || []).join(' '),
      ref.notas,
      ref.textoExtraido,
    ].join(' ')
  );
});
