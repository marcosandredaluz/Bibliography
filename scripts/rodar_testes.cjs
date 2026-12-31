'use strict';

/** Roda tests/*.cjs em paralelo. Uso: npm test [-- filtro] */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const pasta = path.join(__dirname, '..', 'tests');
const filtro = process.argv[2] || '';
const fila = fs
  .readdirSync(pasta)
  .filter((f) => /^test_.*\.cjs$|\.test\.cjs$/.test(f) && f.includes(filtro));
const total = fila.length;
const falhas = [];
const pulados = [];

function rodar(arquivo) {
  return new Promise((resolve) => {
    let saida = '';
    const p = spawn(process.execPath, [path.join(pasta, arquivo)], { cwd: path.dirname(pasta) });
    const limite = setTimeout(() => p.kill(), 180000);
    p.stdout.on('data', (d) => (saida += d));
    p.stderr.on('data', (d) => (saida += d));
    p.on('close', (codigo) => {
      clearTimeout(limite);
      const pulado = codigo === 0 && /^PULADO.*$/m.exec(saida);
      if (codigo !== 0) falhas.push(arquivo);
      if (pulado) pulados.push(`${arquivo}: ${pulado[0]}`);
      console.log(`${codigo !== 0 ? 'FALHOU' : pulado ? 'PULADO' : 'ok    '} ${arquivo}`);
      if (codigo !== 0) console.log(saida.slice(-1500));
      resolve();
    });
  });
}

async function trabalhador() {
  while (fila.length) await rodar(fila.shift());
}

const paralelos = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
Promise.all(Array.from({ length: paralelos }, trabalhador)).then(() => {
  console.log(
    `\n${total - falhas.length - pulados.length} ok, ${pulados.length} pulados, ${falhas.length} falhas`
  );
  pulados.forEach((p) => console.log('  ' + p));
  process.exit(falhas.length || !total ? 1 : 0);
});
