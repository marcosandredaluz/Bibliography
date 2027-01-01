/* Avaliações exibidas na biblioteca só com base: nível, nota, etiqueta e título. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  NAO_CLASSIFICADO,
  detectarNivelEvidencia,
  calcularNotaDoArtigo,
  gerarInsightsCompletos,
} = require('../electron/utils/insights.cjs');
const { repararAvaliacoes, tituloDaReferencia } = require('../electron/core/reparo_avaliacoes.cjs');

(async () => {
  // 1. Obra sem delineamento reconhecido não recebe nível; a reconhecida continua recebendo
  assert.strictEqual(detectarNivelEvidencia({ type: 'report', title: 'Helm' }).id, '');
  assert.strictEqual(detectarNivelEvidencia({ type: 'thesis', title: 'Gestão' }).id, '');
  assert.strictEqual(detectarNivelEvidencia({ title: 'A cross-sectional survey' }).id, '4');
  assert.strictEqual(detectarNivelEvidencia({ title: 'A cohort of adults' }).id, '2b');

  // 2. Sem citação registrada não há nota
  assert.strictEqual(calcularNotaDoArtigo({ citacoes: 0, anoPub: 2024 }).notaArtigo, null);
  assert.ok(calcularNotaDoArtigo({ citacoes: 50, anoPub: 2020 }).notaArtigo > 8);
  const novo = await gerarInsightsCompletos(
    { csl: { type: 'report', title: 'Helm' } },
    { consultarOnline: false }
  );
  assert.ok(!/Nota do Artigo|null/.test(novo.csl.abstract + novo.notas));

  // 3. Obra gravada por versão anterior
  const antiga = () => ({
    id: 'helm',
    tags: ['Auditado', 'Conforme', 'CitadoNoWord'],
    nivelEvidencia: '4',
    notas: 'minha anotação',
    pico: { p: 'Contexto/Tema central: URL: https://helm.sh/ [accessed 2024-05-06]' },
    insights: {
      nivelId: '4',
      nivelNome: '4 – Estudo empírico / artigo científico',
      notaArtigo: 6,
      citacoes: 0,
    },
    csl: {
      type: 'report',
      title: 'URL: https://helm.sh/ [accessed 2024-05-06]',
      note: '47. Helm. URL: https://helm.sh/ [accessed 2024-05-06]',
      abstract:
        '📊 [INSIGHTS DO ARTIGO & NOTA DA REVISTA]\n• Nível de Evidência: 4 – Estudo empírico / artigo científico (Artigo Científico Original)\n• Avaliação do Artigo: Nota do Artigo: 6/10 · 0 citações (0/ano) — Artigo Recente / Em Indexação\n──────\nTexto',
    },
  });
  const r = repararAvaliacoes(antiga());
  assert.strictEqual(r.nivelEvidencia, '');
  assert.strictEqual(r.insights.nivelNome, NAO_CLASSIFICADO);
  assert.strictEqual(r.insights.notaArtigo, null);
  assert.deepStrictEqual(r.tags, ['Auditado', 'CitadoNoWord']);
  assert.strictEqual(r.csl.title, 'Helm');
  assert.strictEqual(r.pico.p, 'Contexto/Tema central: Helm');
  assert.strictEqual(r.notas, 'minha anotação');
  assert.ok(!/6\/10|Estudo empírico/.test(r.csl.abstract) && r.csl.abstract.endsWith('\nTexto'));
  assert.deepStrictEqual(repararAvaliacoes(structuredClone(r)), r, 'repetir não muda nada');

  // 4. O que tem base, ou foi escolhido pela pessoa, fica como está
  const escolhida = { ...antiga(), nivelEvidencia: '1b' };
  assert.strictEqual(repararAvaliacoes(escolhida).nivelEvidencia, '1b');
  const boa = {
    tags: ['Auditado', 'Conforme'],
    auditoria: { conforme: true },
    nivelEvidencia: '4',
    insights: { nivelId: '4', nivelNome: '4 – Estudo transversal', notaArtigo: 8.3, citacoes: 40 },
    csl: { title: 'Um título' },
  };
  assert.deepStrictEqual(repararAvaliacoes(structuredClone(boa)), boa);

  // 5. Título a partir da referência original
  assert.strictEqual(
    tituloDaReferencia('46. Centro X. onco-analytics-on-fhir. URL: https://github.com/a/b'),
    'onco-analytics-on-fhir'
  );
  assert.strictEqual(
    tituloDaReferencia('20. HL7 FHIR v4.0.1. URL: http://hl7.org'),
    'HL7 FHIR v4.0.1'
  );
  assert.strictEqual(tituloDaReferencia('https://a.org'), '');

  // 6. Abrir a biblioteca corrige o que é mostrado sem regravar os arquivos
  const { Biblioteca } = require('../electron/core/library.cjs');
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'aval-'));
  const bib = new Biblioteca(raiz);
  if (bib.iniciar) await bib.iniciar();
  fs.mkdirSync(path.join(raiz, 'referencias'), { recursive: true });
  const arq = path.join(raiz, 'referencias', 'helm.json');
  const bruto = JSON.stringify(antiga());
  fs.writeFileSync(arq, bruto);
  const { refs } = await bib.carregarTudo();
  assert.strictEqual(refs[0].csl.title, 'Helm');
  assert.strictEqual(refs[0].nivelEvidencia, '');
  assert.strictEqual(fs.readFileSync(arq, 'utf8'), bruto);
  await new Promise((ok) => setTimeout(ok, 300));
  fs.rmSync(raiz, { recursive: true, force: true });
  console.log('✓ avaliações só com base');
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
