'use strict';

/** Busca do original (sem rede) e varredura da pasta: nada de artigo errado nem de cópia repetida. */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../electron/search/localizar_original.cjs');
const { Biblioteca } = require('../electron/core/library.cjs');
const { cadastrarPdfsSoltos, moverCopiasParaLixeira } = require('../electron/core/pdfs_soltos.cjs');

/** PDF mínimo válido, com o texto pedido na primeira página. */
function pdf(linhas, marca = '') {
  const esc = (s) => s.replace(/[\\()]/g, '\\$&');
  const fluxo = `BT /F1 10 Tf 40 780 Td 14 TL ${linhas.map((l) => `(${esc(l)}) Tj T*`).join(' ')} ET`;
  const objs = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${fluxo.length}>>stream\n${fluxo}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ];
  let s = `%PDF-1.4\n%${marca}\n`;
  const pos = objs.map((o, i) => {
    const p = s.length;
    s += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return p;
  });
  const x = s.length;
  s += `xref\n0 6\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${s}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`, 'latin1');
}

const corpo = Array.from(
  { length: 12 },
  (_, i) => `Paragraph ${i} about soil water retention in tropical fields.`
);
const TITULO = 'Soil water retention under conservation tillage in tropical fields';
const ref = (id, csl) => ({
  id,
  status: 'a_ler',
  tags: [],
  colecoes: [],
  notas: '',
  csl: { id, type: 'article-journal', ...csl },
});

async function testarBusca(raiz) {
  assert(
    !L.enderecoPublico('http://127.0.0.1/a.pdf') && !L.enderecoPublico('http://192.168.0.1/a')
  );
  assert(!L.enderecoPublico('file:///c:/a.pdf') && L.enderecoPublico('https://www.gov.br/a.pdf'));
  assert.deepStrictEqual(
    L.urlsDoTexto('Disponível em: https://a.org/x_(1).pdf. Acesso em: 1 jan.'),
    ['https://a.org/x_(1).pdf']
  );
  assert.deepStrictEqual(
    L.pdfsDaPagina(
      '<meta name="citation_pdf_url" content="/d/1.pdf"><a href="/x/view/1">PDF</a>',
      'https://r.org/i'
    ),
    ['https://r.org/d/1.pdf', 'https://r.org/x/view/1']
  );
  assert(
    L.mesmaObra(
      { titulo: TITULO, autor: 'SILVA', ano: '2020' },
      { titulo: TITULO, autores: 'Ana Silva', ano: 2020 }
    )
  );
  assert(
    !L.mesmaObra(
      { titulo: TITULO, autor: 'SILVA', ano: '2020' },
      { titulo: 'Soil water', autores: 'Ana Silva', ano: 2020 }
    )
  );
  const lei = { texto: 'BRASIL. Lei nº 13.709, de 14 de agosto de 2018.', titulo: 'Lei nº 13.709' };
  assert.strictEqual(
    L.confereObra('LEI Nº 13.709, DE 14 DE AGOSTO DE 2018 '.repeat(20), lei),
    true
  );
  assert.strictEqual(
    L.confereObra('LEI Nº 12.732, DE 22 DE NOVEMBRO DE 2012 '.repeat(20), lei),
    false
  );

  // Site falso: a primeira fonte entrega outra obra, a segunda uma página com o PDF certo
  const certo = pdf([TITULO, 'Ana Silva', ...corpo]);
  const errado = pdf([
    'Completely unrelated editorial on hospital finance',
    'John Doe',
    ...corpo.map(() => 'Hospital budget text without relation to agriculture.'),
  ]);
  const corpoDe = {
    'https://a.org/errado.pdf': errado,
    'https://b.org/pagina': '<a href="/certo.pdf">PDF</a>',
    'https://b.org/certo.pdf': certo,
  };
  const json = {
    is_oa: true,
    oa_locations: [{ url_for_pdf: 'https://a.org/errado.pdf' }, { url: 'https://b.org/pagina' }],
  };
  const pedidos = [];
  const busca = async (u) => {
    pedidos.push(u);
    if (u.includes('unpaywall')) return new Response(JSON.stringify(json));
    if (corpoDe[u]) return new Response(corpoDe[u]);
    return new Response('{}', { status: 404 });
  };
  const { extrairTextoPdfNoNode } = require('../electron/audit/engines/pdf_snapshot.cjs');
  const opcoes = {
    destino: path.join(raiz, 'x.pdf'),
    extrairTexto: (c) => extrairTextoPdfNoNode(c, { modoRapido: true }),
    busca,
  };
  const dados = { doi: '10.1234/abc', titulo: TITULO, autor: 'SILVA', ano: '2020' };
  const r = await L.localizarOriginal(dados, opcoes);
  assert(r.ok && r.conferido && r.url === 'https://b.org/certo.pdf', JSON.stringify(r.motivo));
  assert(pedidos.includes('https://a.org/errado.pdf'), 'deveria ter tentado e recusado o errado');

  // Base fora do ar não pode virar "não existe versão gratuita"
  const fora = await L.localizarOriginal(dados, {
    ...opcoes,
    busca: async () => new Response('', { status: 503 }),
  });
  assert.strictEqual(fora.motivo, 'base_fora');
  // Verificação antirrobô: informa e entrega o link
  const muro = await L.localizarOriginal(
    { titulo: TITULO, autor: 'SILVA', textoOriginal: 'SILVA, A. https://c.org/p' },
    {
      ...opcoes,
      busca: async (u) =>
        u.includes('c.org') ? new Response('<title>Client Challenge</title>') : new Response('{}'),
    }
  );
  assert(muro.motivo === 'bloqueado' && muro.abrirEm === 'https://c.org/p');
  // Lei sem PDF: a própria página é salva
  const textoLei = {
    titulo: 'Lei nº 13.709',
    autor: 'BRASIL',
    textoOriginal: `${lei.texto} Disponível em: https://p.gov.br/l.htm`,
  };
  const pagina = await L.localizarOriginal(textoLei, {
    ...opcoes,
    busca: async () => new Response('<html>lei</html>'),
    salvarPagina: async (_u, destino) => {
      fs.writeFileSync(destino, 'x');
      return 'LEI Nº 13.709, DE 14 DE AGOSTO DE 2018 '.repeat(20);
    },
  });
  assert(pagina.ok && pagina.url === 'https://p.gov.br/l.htm');
}

async function testarPasta(raiz) {
  const b = new Biblioteca(raiz);
  await b.iniciar();
  const grava = (nome, conteudo) => fs.writeFileSync(b.p('pdfs', nome), conteudo);
  const listar = () =>
    fs
      .readdirSync(b.p('pdfs'))
      .filter((f) => f.endsWith('.pdf'))
      .sort();
  const artigo = [TITULO, 'Ana Silva', 'doi: 10.1234/abc', ...corpo];

  await b.salvar(
    ref('silva-2020', {
      title: TITULO,
      author: [{ family: 'Silva', given: 'Ana' }],
      DOI: '10.1234/abc',
    })
  );

  // Arquivo com nome qualquer é reconhecido pelo conteúdo e ligado, sem referência nova
  grava('download (3).pdf', pdf(artigo));
  let r = await cadastrarPdfsSoltos(b);
  assert.deepStrictEqual([r.religados, r.criados, r.copias.length, b.refs.size], [1, 0, 0, 1]);
  assert.strictEqual(b.refs.get('silva-2020').pdf, 'download (3).pdf');

  // O mesmo artigo salvo outras vezes: idêntico e regravado. Vira cópia apontada, nunca referência
  grava('artigo solo.pdf', pdf(artigo));
  grava('artigo solo final.pdf', pdf(artigo, 'outra gravacao'));
  for (let i = 0; i < 3; i++) {
    r = await cadastrarPdfsSoltos(b);
    assert.deepStrictEqual(
      [r.criados, r.copias.length, b.refs.size],
      [0, 2, 1],
      `abertura ${i + 1}`
    );
  }
  assert.strictEqual(listar().length, 3, 'a varredura não pode apagar nada');

  // Renomear o arquivo ligado: a referência acompanha
  assert.deepStrictEqual(
    await moverCopiasParaLixeira(b, [
      'artigo solo.pdf',
      'artigo solo final.pdf',
      'download (3).pdf',
      '../x.pdf',
    ]),
    { movidos: 2 }
  );
  assert.deepStrictEqual(listar(), ['download (3).pdf'], 'o arquivo em uso fica');
  fs.renameSync(b.p('pdfs', 'download (3).pdf'), b.p('pdfs', 'renomeado.pdf'));
  r = await cadastrarPdfsSoltos(b);
  assert.deepStrictEqual(
    [r.religados, r.criados, b.refs.get('silva-2020').pdf],
    [1, 0, 'renomeado.pdf']
  );

  // Anexar de novo o mesmo arquivo, de dentro ou de fora da pasta, não cria cópia
  await b.anexarPdf('silva-2020', b.p('pdfs', 'renomeado.pdf'));
  const fora = path.join(raiz, 'fora.pdf');
  fs.writeFileSync(fora, pdf(artigo));
  await b.anexarPdf('silva-2020', fora);
  await b.anexarPdf('silva-2020', fora);
  assert.deepStrictEqual(listar(), ['renomeado.pdf']);

  // Sem DOI: título e autor bastam; dois arquivos iguais de obra nova dão uma referência só
  await b.salvar(
    ref('souza-2019', {
      title: 'Leaf area index estimation in coffee crops by imagery',
      author: [{ family: 'Souza' }],
    })
  );
  grava(
    'a.pdf',
    pdf(['Leaf area index estimation in coffee crops by imagery', 'B. Souza', ...corpo])
  );
  const novo = [
    'Groundwater recharge dynamics across karst aquifers',
    'C. Lima',
    ...corpo,
    'Karst specific closing line.',
  ];
  grava('n1.pdf', pdf(novo));
  grava('n2.pdf', pdf(novo, 'b'));
  r = await cadastrarPdfsSoltos(b);
  assert.deepStrictEqual([r.religados, r.criados, r.copias.length], [1, 1, 1]);

  // Errata cita título e autor, mas tem DOI próprio: é outra obra
  grava(
    'errata.pdf',
    pdf([
      `Erratum: ${TITULO}`,
      'Ana Silva',
      'doi: 10.1234/errata.9',
      'Correction of table two only.',
      ...corpo.slice(0, 6),
    ])
  );
  r = await cadastrarPdfsSoltos(b);
  assert.strictEqual(r.criados, 1, 'errata não é cópia do artigo');
  // Duas varreduras simultâneas não cadastram em dobro
  grava(
    'z.pdf',
    pdf([
      'Bird migration timing over the Andes mountain range',
      'D. Rojas',
      ...corpo.map((l) => `Bird ${l}`),
    ])
  );
  const antes = b.refs.size;
  await Promise.all([cadastrarPdfsSoltos(b), cadastrarPdfsSoltos(b)]);
  assert.strictEqual(b.refs.size, antes + 1);
}

/** Duas obras do mesmo autor e ano: o PDF de uma não pode ir para a outra. */
function testarMesmoAutorEAno(raiz) {
  const { localizarPdfNoAcervoLocal } = require('../electron/audit/engines/pdf_snapshot.cjs');
  const pasta = path.join(raiz, 'autor', 'pdfs');
  fs.mkdirSync(pasta, { recursive: true });
  const nome = '2021-zzcardozo-integracao-sistemas.pdf';
  fs.writeFileSync(path.join(pasta, nome), pdf([TITULO, ...corpo]));
  const refDoc = {
    primeiroSobrenome: 'ZZCARDOZO',
    anoBase: '2021',
    tituloBuscado: 'Afinal, quantos sistemas existem',
  };
  const dados = { refBib: { csl: {} }, refDoc, bibliotecaRaiz: path.dirname(pasta) };
  assert(localizarPdfNoAcervoLocal(dados)?.endsWith(nome));
  assert.strictEqual(localizarPdfNoAcervoLocal({ ...dados, emUso: new Set([nome]) }), null);
}

(async () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'bib-varrer-'));
  try {
    await testarBusca(raiz);
    await testarPasta(raiz);
    testarMesmoAutorEAno(raiz);
    // Duas versões do pdf.js no mesmo processo se anulam: só pode haver um leitor
    const { extrairTextoPdfNoNode } = require('../electron/audit/engines/pdf_snapshot.cjs');
    const lido = await extrairTextoPdfNoNode(path.join(raiz, 'fora.pdf'), { modoRapido: true });
    assert(lido.includes(TITULO), 'a varredura não pode inutilizar o leitor da auditoria');
    console.log('test_localizar_e_varrer: OK');
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true });
  }
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
