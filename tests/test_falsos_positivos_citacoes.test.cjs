'use strict';

const assert = require('assert');
const { isolarTrechoDaCitacao } = require('../electron/audit/engines/isolamento_citacao.cjs');
const { limparTextoFonteParaBusca } = require('../electron/audit/engines/texto_fonte.cjs');
const { extrairCitacoesDoCorpo } = require('../electron/audit/auditores/auditor.cjs');
const { verificarMatchComGrifoUsuario } = require('../electron/audit/engines/pdf_snapshot.cjs');

// 1. Cada fonte responde pelo próprio trecho
const frase =
  'A participação social melhora o desenho dos modelos conceituais (AMINPOUR et al., 2021), e os descritores controlados padronizam a indexação das publicações (DESCRITORES, 2026).';
const a = isolarTrechoDaCitacao(frase, { aliases: ['aminpour'], anoBase: '2021' });
const d = isolarTrechoDaCitacao(frase, { aliases: ['descritores'], anoBase: '2026' });
assert.ok(a.includes('modelos conceituais') && !a.includes('indexação'), a);
assert.ok(d.includes('indexação') && !d.includes('modelos conceituais'), d);

const narrativa =
  'Aminpour et al. (2021) demonstraram ganhos na modelagem participativa, enquanto Tomazelli et al. (2023) analisaram o rastreamento mamográfico nacional.';
const n = isolarTrechoDaCitacao(narrativa, { aliases: ['aminpour'], anoBase: '2021' });
assert.ok(n.includes('modelagem') && !n.includes('mamográfico'), n);

// Citação única ou não localizada: frase intacta
const unica = 'O rastreamento reduz a mortalidade na população alvo (SILVA, 2020).';
assert.strictEqual(isolarTrechoDaCitacao(unica, { aliases: ['silva'], anoBase: '2020' }), unica);
assert.strictEqual(isolarTrechoDaCitacao(frase, { aliases: ['outro'], anoBase: '1999' }), frase);

// 2. Múltiplos anos na citação narrativa
const { citacoes } = extrairCitacoesDoCorpo([
  'Tomazelli et al. (2017, 2023) descreveram a evolução do rastreamento no país.',
]);
assert.deepStrictEqual(citacoes.map((c) => c.ano).sort(), ['2017', '2023']);

// 3. Lista de referências e cabeçalhos repetidos saem do texto da fonte
const corpo = 'O estudo analisou a cobertura do rastreamento em vinte municípios.\n'.repeat(1);
const fonte = [
  'Revista de Saúde Pública 2020;54:1',
  corpo,
  'Revista de Saúde Pública 2020;54:2',
  'Os resultados mostram aumento da cobertura no período avaliado.',
  'Revista de Saúde Pública 2020;54:3',
  'REFERÊNCIAS',
  '1. SILVA, A. Título. 2018. doi:10.1000/a',
  '2. SOUZA, B. Outro. 2019. doi:10.1000/b',
].join('\n');
const limpo = limparTextoFonteParaBusca(fonte);
assert.ok(limpo.includes('cobertura do rastreamento'));
assert.ok(!limpo.includes('Revista de Saúde') && !limpo.includes('SOUZA'), limpo);
const semLista = 'Texto curto sem seção final.';
assert.strictEqual(limparTextoFonteParaBusca(semLista), semLista);

// 4. Citação direta com supressão [...]
const grifo = {
  trecho: 'o rastreamento organizado exige convocação ativa da população e seguimento dos casos',
};
assert.strictEqual(
  verificarMatchComGrifoUsuario(
    { trechoDireto: 'o rastreamento organizado [...] seguimento dos casos' },
    [grifo]
  ),
  grifo
);

console.log('OK test_falsos_positivos_citacoes');
