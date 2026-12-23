/**
 * tests/test_rodada4_pdf_reserva_pdfjs.test.cjs
 *
 * Rodada 4, correcao B: extrairTextoPdfNoNode (electron/audit/pdf_snapshot.cjs)
 * deve usar o pdfjs quando o backend Python falhar.
 *
 * Achado da rodada 3: no Windows sem Python, extrairLayoutPdfComBackend
 * rejeita com "spawn EPERM"; o erro caia no catch externo e a funcao devolvia
 * texto vazio sem tentar o pdfjs. Os 58 PDFs do benchmark saiam vazios.
 *
 * O backend Python e simulado: o teste troca a funcao exportada por
 * pythonBridge.cjs antes de carregar pdf_snapshot.cjs.
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const bridge = require('../electron/core/pythonBridge.cjs');
let comportamentoPython = async () => null;
bridge.extrairLayoutPdfComBackend = (...args) => comportamentoPython(...args);
const { extrairTextoPdfNoNode } = require('./../electron/audit/engines/pdf_snapshot.cjs');

const PDF = path.join(__dirname, 'bancada', 'corpus', 'reais', 'reais', 'elife-00003_limpo.pdf');

const casos = [];
function caso(nome, fn) {
  casos.push({ nome, fn });
}

caso('1. Python rejeita com spawn EPERM: cai no pdfjs e devolve o texto do PDF', async () => {
  comportamentoPython = async () => {
    const e = new Error('spawn EPERM');
    e.code = 'EPERM';
    throw e;
  };
  const t = await extrairTextoPdfNoNode(PDF);
  assert.ok(t.length > 10000, `texto curto demais: ${t.length}`);
  assert.ok(/\nReferences\s*\n/.test(t), 'o texto deve conter a secao References');
  assert.ok(t.includes('Augusto LA, Decottignies P'));
});

caso('2. Python lanca erro sincrono: tambem cai no pdfjs', async () => {
  comportamentoPython = () => {
    throw new TypeError('falha sincrona simulada');
  };
  const t = await extrairTextoPdfNoNode(PDF);
  assert.ok(t.includes('Augusto LA, Decottignies P'));
});

caso(
  '3. regressao: Python sem sucesso (null ou sucesso=false) continua caindo no pdfjs',
  async () => {
    for (const r of [null, { sucesso: false }, { sucesso: true, texto_completo: '' }]) {
      comportamentoPython = async () => r;
      const t = await extrairTextoPdfNoNode(PDF);
      assert.ok(t.includes('Augusto LA, Decottignies P'), `falhou com ${JSON.stringify(r)}`);
    }
  }
);

caso('4. regressao: Python com texto continua tendo prioridade', async () => {
  comportamentoPython = async () => ({
    sucesso: true,
    texto_completo: 'TEXTO DO BACKEND PYTHON com mais de quarenta caracteres de conteudo.',
    tabelas: [{ conteudo: 'TABELA 1' }],
  });
  const t = await extrairTextoPdfNoNode(PDF);
  assert.ok(t.startsWith('TEXTO DO BACKEND PYTHON'));
  assert.ok(t.includes('TABELA 1'));
});

caso(
  '5. regressao: Buffer sem caminho vai direto ao pdfjs; caminho inexistente devolve vazio',
  async () => {
    let chamou = false;
    comportamentoPython = async () => {
      chamou = true;
      return null;
    };
    const t = await extrairTextoPdfNoNode(fs.readFileSync(PDF));
    assert.ok(t.includes('Augusto LA, Decottignies P'));
    assert.strictEqual(chamou, false, 'Buffer nao passa pelo backend Python');
    assert.strictEqual(await extrairTextoPdfNoNode(path.join(__dirname, 'nao_existe.pdf')), '');
  }
);

caso('6. PDF corrompido continua devolvendo vazio sem lancar erro', async () => {
  comportamentoPython = async () => {
    throw new Error('spawn EPERM');
  };
  assert.strictEqual(await extrairTextoPdfNoNode(Buffer.from('%PDF-1.4 lixo sem estrutura')), '');
});

(async () => {
  console.log('--- RODADA 4: RESERVA DO PDFJS QUANDO O PYTHON FALHA ---');
  if (!fs.existsSync(PDF)) {
    console.log('(aviso: PDF da bancada ausente; nada a testar)');
    process.exit(0);
  }
  let falhas = 0;
  for (const c of casos) {
    try {
      await c.fn();
      console.log(`OK   ${c.nome}`);
    } catch (e) {
      falhas++;
      console.log(`FALHA ${c.nome}\n      ${e.message}`);
    }
  }
  console.log(`${casos.length - falhas}/${casos.length} casos aprovados`);
  process.exit(falhas ? 1 : 0);
})();
