'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { OaHttpClient } = require('../electron/search/oa_http_client.cjs');
const { buscarTextoCompletoAberto } = require('../electron/search/oa_cascade.cjs');
const { inventariar, atualizarArtigos } = require('../electron/search/oa_library_update.cjs');

const resposta = (status, json) => ({
  ok: status === 200,
  status,
  headers: { get: () => null },
  json: async () => json,
  arrayBuffer: async () => new ArrayBuffer(0),
  text: async () => '',
});

function bibliotecaFalsa(raiz, refs) {
  for (const d of ['pdfs', 'lixeira']) fs.mkdirSync(path.join(raiz, d));
  const b = {
    refs: new Map(refs.map((r) => [r.id, r])),
    p: (...partes) => path.join(raiz, ...partes),
    atualizar: async (id, patch) => Object.assign(b.refs.get(id), patch),
    mover: async (origem, destino) =>
      fs.renameSync(origem, path.join(destino, path.basename(origem))),
    anexarPdf: async (id, origem) => {
      fs.copyFileSync(origem, b.p('pdfs', `${id}.pdf`));
      return b.atualizar(id, { pdf: `${id}.pdf` });
    },
  };
  return b;
}

async function main() {
  // 1. Cache negativo: 404 não repete a chamada; 503 expira rápido
  let chamadas = 0;
  const http = new OaHttpClient({
    minIntervalMs: 0,
    maxRetries: 0,
    fetchImpl: async (url) => {
      chamadas++;
      return resposta(url.includes('nada') ? 404 : 503);
    },
  });
  await http.request('https://x.org/nada', { cacheKey: 'a' });
  const repetida = await http.request('https://x.org/nada', { cacheKey: 'a' });
  assert.strictEqual(chamadas, 1);
  assert.strictEqual(repetida.status, 404);
  await http.request('https://x.org/instavel', { cacheKey: 'b' });
  const temporaria = http.getCached('b');
  const definitiva = http.getCached('a');
  assert.ok(temporaria.expiraEm < definitiva.expiraEm);
  temporaria.expiraEm = Date.now() - 1;
  await http.request('https://x.org/instavel', { cacheKey: 'b' });
  assert.strictEqual(chamadas, 3);

  // 2. Sem rede é erro temporário, não "fechado"
  const semRede = await buscarTextoCompletoAberto('10.1000/x', {
    httpClient: new OaHttpClient({
      minIntervalMs: 0,
      maxRetries: 0,
      fetchImpl: async () => {
        throw new Error('offline');
      },
    }),
  });
  assert.strictEqual(semRede.status, 'erro_temporario_rede');

  // 3. OpenAlex cai para PMID quando o DOI falha
  const urls = [];
  await buscarTextoCompletoAberto('10.1000/y', {
    pmid: '123',
    ordemFontes: ['openalex'],
    httpClient: new OaHttpClient({
      minIntervalMs: 0,
      maxRetries: 0,
      fetchImpl: async (url) => {
        urls.push(url);
        return resposta(404);
      },
    }),
  });
  assert.ok(
    urls.some((u) => u.includes('/works/pmid:123')),
    urls.join('\n')
  );

  // 4. Pasta: reaproveita o que existe, isola corrompido, respeita espera de rede
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-pasta-'));
  const csl = (n) => ({ DOI: `10.1000/${n}`, title: `Título ${n}` });
  const b = bibliotecaFalsa(raiz, [
    { id: 'tem', pdf: 'tem.pdf', csl: csl(1) },
    { id: 'solto', pdf: null, csl: csl(2) },
    { id: 'ruim', pdf: 'ruim.pdf', csl: csl(3) },
    { id: 'falta', pdf: null, csl: csl(4) },
  ]);
  fs.writeFileSync(b.p('pdfs', 'tem.pdf'), '%PDF-1.4 a');
  fs.writeFileSync(b.p('pdfs', 'solto.pdf'), '%PDF-1.4 b');
  fs.writeFileSync(b.p('pdfs', 'ruim.pdf'), '<html>login</html>');

  const inv = inventariar(b);
  assert.deepStrictEqual(
    [inv.comArquivo, inv.reanexaveis.length, inv.corrompidos, inv.ausentes],
    [1, 1, ['ruim'], ['falta']]
  );

  const pedidos = [];
  const buscar = async (doi) => {
    pedidos.push(doi);
    return doi.endsWith('3')
      ? { status: 'aberto_validado', doi, pdfBuffer: Buffer.from('%PDF-1.4 novo') }
      : { status: 'erro_temporario_rede', doi };
  };
  const r1 = await atualizarArtigos(b, { buscar });
  assert.strictEqual(r1.reutilizados_localmente, 2);
  assert.strictEqual(r1.baixados, 1);
  assert.strictEqual(r1.invalidos_removidos, 1);
  assert.strictEqual(r1.pendentes_rede, 1);
  assert.ok(fs.existsSync(b.p('lixeira', 'ruim.pdf')));
  assert.strictEqual(b.refs.get('solto').pdf, 'solto.pdf');

  // Segunda execução: nenhuma chamada externa
  pedidos.length = 0;
  const r2 = await atualizarArtigos(b, { buscar });
  assert.deepStrictEqual(pedidos, []);
  assert.strictEqual(r2.reutilizados_localmente, 3);

  // Referências excluídas durante a busca (antes ou depois da vez delas) não interrompem o resto
  for (const id of ['x1', 'x2', 'x3']) b.refs.set(id, { id, csl: { DOI: `10.1/${id}` } });
  const r3 = await atualizarArtigos(b, {
    buscar: async (doi) => {
      b.refs.delete('x1');
      b.refs.delete('x2');
      return doi === '10.1/x3'
        ? { status: 'aberto_validado', pdfBuffer: Buffer.from('%PDF-1.4 x') }
        : { status: 'aberto_validado', pdfBuffer: Buffer.from('%PDF-1.4 y') };
    },
  });
  assert.strictEqual(r3.erros, 0);
  assert.strictEqual(r3.baixados, 1);
  assert.strictEqual(b.refs.get('x3').pdf, 'x3.pdf');
  assert.ok(!fs.existsSync(b.p('pdfs', 'x1.pdf')));
  fs.rmSync(raiz, { recursive: true, force: true });

  // 5. Sem DOI, um resultado apenas parecido não é aceito
  const parecido = await buscarTextoCompletoAberto('', {
    titulo: 'Análise de dados em saúde pública',
    primeiroAutor: 'Gaspar',
    httpClient: new OaHttpClient({
      minIntervalMs: 0,
      fetchImpl: async () =>
        resposta(200, {
          message: {
            items: [
              {
                DOI: '10.1/outro',
                title: ['Análise de dados em saúde pública'],
                author: [{ family: 'Mohamed' }],
              },
            ],
          },
        }),
    }),
  });
  assert.strictEqual(parecido.status, 'nao_localizado');

  console.log('OK test_oa_pasta_e_cache');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
