// Utilidades para lidar com CSL-JSON na interface.

export const STATUS = [
  { id: 'a_ler', nome: 'A ler', nomeEn: 'To read', cor: '#8a94a6' },
  { id: 'consultada', nome: 'Consultada', nomeEn: 'Consulted', cor: '#2f80ed' },
  { id: 'citada', nome: 'Citada', nomeEn: 'Cited', cor: '#27ae60' },
  { id: 'descartada', nome: 'Descartada', nomeEn: 'Excluded', cor: '#c0392b' },
];
export const statusPorId = Object.fromEntries(STATUS.map((s) => [s.id, s]));
export const rotuloStatus = (id, idioma = 'pt-BR') => {
  const s = statusPorId[id];
  if (!s) return id;
  return idioma === 'en' ? s.nomeEn || s.nome : s.nome;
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
export const tipoPorId = Object.fromEntries(TIPOS.map((t) => [t.id, t]));
export const rotuloTipo = (id, idioma = 'pt-BR') => {
  const t = tipoPorId[id];
  if (!t) return id;
  return idioma === 'en' ? t.nomeEn || t.nome : t.nome;
};

// Campos exibidos no editor, por tipo. [campo CSL, rótulo]
const C = {
  container: ['container-title', 'Periódico'],
  volume: ['volume', 'Volume'],
  issue: ['issue', 'Número/fascículo'],
  page: ['page', 'Páginas'],
  publisher: ['publisher', 'Editora'],
  place: ['publisher-place', 'Local'],
  edition: ['edition', 'Edição'],
  pages: ['number-of-pages', 'Nº de páginas'],
  doi: ['DOI', 'DOI'],
  url: ['URL', 'URL'],
  isbn: ['ISBN', 'ISBN'],
  issn: ['ISSN', 'ISSN'],
  genre: ['genre', 'Tipo de trabalho'],
  number: ['number', 'Número'],
  event: ['event-title', 'Nome do evento'],
  eventPlace: ['event-place', 'Local do evento'],
  collection: ['collection-title', 'Série/coleção'],
};
export const CAMPOS_POR_TIPO = {
  'article-journal': [C.container, C.volume, C.issue, C.page, C.doi, C.issn, C.url],
  book: [C.edition, C.place, C.publisher, C.pages, C.collection, C.isbn, C.doi, C.url],
  chapter: [
    ['container-title', 'Título do livro'],
    C.edition,
    C.place,
    C.publisher,
    C.page,
    C.isbn,
    C.doi,
    C.url,
  ],
  'paper-conference': [
    ['container-title', 'Anais / proceedings'],
    C.event,
    C.eventPlace,
    C.place,
    C.publisher,
    C.page,
    C.doi,
    C.url,
  ],
  thesis: [
    ['genre', 'Grau (ex.: Tese (Doutorado em Educação))'],
    ['publisher', 'Instituição'],
    C.place,
    C.pages,
    C.url,
  ],
  report: [['publisher', 'Instituição'], C.place, C.number, C.collection, C.doi, C.url],
  webpage: [['container-title', 'Nome do site'], C.url],
  'article-newspaper': [
    ['container-title', 'Jornal'],
    C.place,
    C.page,
    ['section', 'Caderno/seção'],
    C.url,
  ],
  'article-magazine': [['container-title', 'Revista'], C.volume, C.issue, C.page, C.url],
  legislation: [
    ['container-title', 'Publicação (ex.: Diário Oficial da União)'],
    C.number,
    C.place,
    C.page,
    C.url,
  ],
  standard: [['publisher', 'Órgão (ex.: ABNT)'], C.number, C.place, C.url],
  dataset: [C.publisher, ['version', 'Versão'], C.doi, C.url],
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

export function textoDeBusca(ref) {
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
}
