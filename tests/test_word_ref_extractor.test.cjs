/**
 * tests/test_word_ref_extractor.test.cjs
 *
 * Testes Unitários para o Extrator Reverso de Campos do Word (.DOCX)
 * (Zotero, Mendeley, EndNote e Content Controls/Campos Nativos do Bibliografia).
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const {
  extrairReferenciasDeXml,
  extrairIdsNativosBibliografia,
  extrairReferenciasDeDocx,
  importarReferenciasExtraidas,
} = require('../electron/word/word_ref_extractor.cjs');

console.log('--- TESTANDO EXTRATOR REVERSO DE CAMPOS DO WORD (REF-EXTRACTOR) ---');

async function executar() {
  // 1. Extração de blocos CSL (Zotero/Mendeley) + EndNote + IDs nativos em XML bruto
  const zoteroPayload = JSON.stringify({
    citationItems: [
      {
        itemData: {
          type: 'article-journal',
          title: 'Structured Clinical Registries in Primary Care',
          author: [{ family: 'Mendonça', given: 'Fernando' }],
          issued: { 'date-parts': [[2023]] },
          'container-title': 'Journal of Health Informatics',
          DOI: '10.1234/jhi.2023.001',
        },
      },
    ],
  });

  const endnoteXmlSnippet =
    'ADDIN EN.CITE <EndNote><Cite><Record><titles><title>Telemetry Follow-Up Models</title></titles>' +
    '<contributors><authors><author>Carvalho, Tiago</author></authors></contributors>' +
    '<dates><year>2022</year></dates><electronic-resource-num>10.5555/tlm.2022.09</electronic-resource-num>' +
    '</Record></Cite></EndNote>';

  const docXmlSimulado = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p>
          <w:r><w:instrText>ADDIN ZOTERO_ITEM CSL_CITATION ${zoteroPayload.slice(0, 60)}</w:instrText></w:r>
          <w:r><w:instrText>${zoteroPayload.slice(60).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}</w:instrText></w:r>
        </w:p>
        <w:p>
          <w:r><w:instrText>${endnoteXmlSnippet.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</w:instrText></w:r>
        </w:p>
        <w:p>
          <w:sdt><w:sdtPr><w:tag w:val="BIB_REF:mendonca-2023"/></w:sdtPr><w:sdtContent><w:r><w:t>(MENDONÇA, 2023)</w:t></w:r></w:sdtContent></w:sdt>
          <w:r><w:instrText>ADDIN BIBLIOGRAFIA_ITEM id=mendonca-2023</w:instrText></w:r>
        </w:p>
      </w:body>
    </w:document>`;

  const extracaoXml = extrairReferenciasDeXml(docXmlSimulado);
  assert.strictEqual(extracaoXml.zoteroCount, 1, 'Deve detectar 1 bloco Zotero');
  assert.strictEqual(extracaoXml.endnoteCount, 1, 'Deve detectar 1 registro EndNote');
  assert.strictEqual(
    extracaoXml.itens.length,
    2,
    'Deve extrair 2 obras distintas (Zotero + EndNote)'
  );

  const idsNativos = extrairIdsNativosBibliografia(docXmlSimulado);
  assert.strictEqual(
    idsNativos.get('mendonca-2023'),
    2,
    'Deve contabilizar BIB_REF e BIBLIOGRAFIA_ITEM para o mesmo ID'
  );
  console.log(
    '✓ 1. Parsing de campos Zotero (fragmentados em instrText), EndNote e BIB_REF validado.'
  );

  // 2. Empacotamento .DOCX real temporário e confronto com biblioteca simulada
  const tmpDocx = path.join(os.tmpdir(), `teste_ref_extractor_${Date.now()}.docx`);
  const zip = new JSZip();
  zip.file('word/document.xml', docXmlSimulado);
  await fs.promises.writeFile(tmpDocx, await zip.generateAsync({ type: 'nodebuffer' }));

  const bibSimulada = {
    refs: new Map([
      [
        'mendonca-2023',
        {
          id: 'mendonca-2023',
          status: 'consultada',
          csl: {
            type: 'article-journal',
            title: 'Structured Clinical Registries in Primary Care',
            author: [{ family: 'Mendonça' }],
            issued: { 'date-parts': [[2023]] },
            DOI: '10.1234/jhi.2023.001',
          },
        },
      ],
    ]),
  };

  try {
    const resDocx = await extrairReferenciasDeDocx(tmpDocx, bibSimulada);
    assert.strictEqual(resDocx.origemModo, 'campos_dinamicos');
    assert.strictEqual(resDocx.resumo.totalObrasUnicas, 2);
    assert.strictEqual(
      resDocx.resumo.jaNaBiblioteca,
      1,
      'Mendonça deve bater pelo DOI com a biblioteca'
    );
    assert.strictEqual(
      resDocx.resumo.novasParaImportar,
      1,
      'Carvalho (EndNote) deve aparecer como nova para importar'
    );
    console.log('✓ 2. Extração de .DOCX via JSZip e conciliação com biblioteca local validada.');
  } finally {
    await fs.promises.unlink(tmpDocx).catch(() => {});
  }

  await testarListaEmTextoComum();

  console.log('\n🎉 TODOS OS TESTES DO REF-EXTRACTOR WORD PASSARAM COM 100% DE SUCESSO!\n');
}

/** Referências digitadas como texto: importar não pode duplicar o que já está na biblioteca. */
async function testarListaEmTextoComum() {
  const linhas = [
    'INTRODUÇÃO',
    'O rastreamento depende de sistemas integrados (Souza; Lima, 2019; Brasil, 2018).',
    'REFERÊNCIAS',
    'BRASIL. Lei nº 13.709, de 14 de agosto de 2018. Lei Geral de Proteção de Dados. Brasília, DF, 2018.',
    'BRASIL. Lei nº 13.787, de 27 de dezembro de 2018. Dispõe sobre o prontuário. Brasília, DF, 2018.',
    'BRASIL. Ministério da Saúde. Portaria nº 3.394, de 30 de dezembro de 2013. Institui o SISCAN. Brasília, DF: Ministério da Saúde, 2013.',
    'MOURA, D. W. dos. Inteligência artificial na pesquisa em saúde. São Luís, MA: UFMA, 2026. 19 p.',
    'SOUZA, A. B.; LIMA, C. Registros eletrônicos na atenção primária: revisão. Revista de Saúde, v. 5, n. 2, p. 1-9, 2019.',
  ];
  const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${linhas
    .map((l) => `<w:p><w:r><w:t xml:space="preserve">${l}</w:t></w:r></w:p>`)
    .join('')}</w:body></w:document>`;
  const zip = new JSZip();
  zip.file('word/document.xml', xml);
  const docx = path.join(os.tmpdir(), `teste_lista_texto_${Date.now()}.docx`);
  await fs.promises.writeFile(docx, await zip.generateAsync({ type: 'nodebuffer' }));

  const ref = (id, title, family, ano) => [
    id,
    {
      id,
      status: 'a_ler',
      csl: { title, author: [{ family }], issued: { 'date-parts': [[ano]] } },
    },
  ];
  const b = {
    refs: new Map([
      ref('lgpd', 'Lei nº 13.709, de 14 de agosto de 2018', 'BRASIL', 2018),
      ref('souza', 'Registros eletrônicos na atenção primária: revisão', 'Souza', 2019),
    ]),
    criar: async (r) => b.refs.set(`novo${b.refs.size}`, { id: `novo${b.refs.size}`, ...r }),
    atualizar: async (id, dados) => Object.assign(b.refs.get(id), dados),
  };

  try {
    const primeira = await extrairReferenciasDeDocx(docx, b);
    assert.strictEqual(primeira.origemModo, 'texto_plano_referencias');
    assert.strictEqual(
      primeira.resumo.novasParaImportar,
      3,
      'duas leis do mesmo ano são distintas'
    );
    assert.deepStrictEqual(
      await importarReferenciasExtraidas(b, primeira.itens),
      { adicionadas: 3, jaExistentes: 2, atualizadasCitada: 2 },
      'a importação segue o mesmo critério da extração'
    );
    const novas = [...b.refs.values()].filter((r) => r.id.startsWith('novo'));
    assert.deepStrictEqual(
      novas.map((r) => r.csl.title),
      [
        'Lei nº 13.787, de 27 de dezembro de 2018',
        'Portaria nº 3.394, de 30 de dezembro de 2013',
        'Inteligência artificial na pesquisa em saúde',
      ],
      'o título não leva autor nem órgão junto'
    );
    assert.deepStrictEqual(novas[2].csl.author, [{ family: 'Moura', given: 'D. W. dos' }]);

    const segunda = await extrairReferenciasDeDocx(docx, b);
    assert.strictEqual(segunda.resumo.novasParaImportar, 0);
    const repetida = await importarReferenciasExtraidas(b, segunda.itens);
    assert.strictEqual(repetida.adicionadas, 0, 'importar de novo não duplica');
    console.log('✓ 3. Lista em texto comum: importa só o que falta, com título e autores certos.');
  } finally {
    await fs.promises.unlink(docx).catch(() => {});
  }
}

executar().catch((err) => {
  console.error(err);
  process.exit(1);
});
