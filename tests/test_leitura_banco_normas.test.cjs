'use strict';
// Placar mínimo da leitura de citações e referências no banco sintético (várias normas e idiomas).
// Usa só o conjunto reservado, que não serve para ajustar regras.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const A = require('../electron/audit/auditores/auditor.cjs');

const PASTA = path.join(__dirname, 'bancada', 'corpus', 'sintetico', 'reservado');
if (!fs.existsSync(PASTA)) {
  console.log('PULADO: banco sintético ausente');
  process.exit(0);
}
const NORMAS = 'abnt ama apa chicago-ad harvard ieee iso690-ad iso690-num vancouver'.split(' ');
const chave = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^\s*(?:\[\d+\]|\d+\.)\s*/, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 45);

(async () => {
  const total = { refs: 0, lidas: 0, falsas: 0, verdadeiras: 0, achadas: 0 };
  for (const arq of fs.readdirSync(PASTA).filter((f) => f.endsWith('.docx'))) {
    if (!NORMAS.includes(arq.split('_')[1])) continue;
    const gabarito = JSON.parse(
      fs.readFileSync(path.join(PASTA, arq.replace('.docx', '.gabarito.json')), 'utf8')
    );
    const partes = A.dividirCorpoEReferencias(await A.extrairTextoDocx(path.join(PASTA, arq)));
    const refs = A.analisarLinhasReferencias(partes.linhasReferencias);
    const { citacoes } = A.extrairCitacoesDoCorpo(partes.paragrafosCorpo, refs);
    const citadas = new Set(citacoes.map((c) => c.chave));
    const porTexto = new Map(refs.map((r) => [chave(r.textoOriginal), r]));
    const comChamada = new Set(gabarito.citacoes.flatMap((c) => c.referencias));
    gabarito.referencias.forEach((r, i) => {
      const lida = porTexto.get(chave(r.texto));
      const semCitacao = lida && !citadas.has(lida.chave);
      total.refs++;
      if (lida) total.lidas++;
      if (comChamada.has(i)) total.falsas += semCitacao ? 1 : 0;
      else {
        total.verdadeiras++;
        total.achadas += semCitacao ? 1 : 0;
      }
    });
  }
  console.log(JSON.stringify(total));
  assert.ok(total.lidas / total.refs >= 0.95, 'referências reconhecidas');
  assert.ok(total.falsas / total.lidas <= 0.025, '"não citada" indevida');
  assert.ok(total.achadas / total.verdadeiras >= 0.95, '"não citada" verdadeira encontrada');
  console.log('✓ banco de normas e idiomas');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
