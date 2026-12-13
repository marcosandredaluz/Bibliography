/**
 * benchmarks/extracao_referencias/grobid.cjs
 *
 * Cliente minimo do GROBID (https://github.com/kermitt2/grobid, Apache-2.0),
 * usado so como servico externo, por exemplo:
 *   docker run --rm -p 8070:8070 grobid/grobid:0.8.2
 * Nenhum codigo do GROBID faz parte do repositorio.
 *
 * Usa /api/processReferences sem consolidacao (consolidateCitations=0), para
 * medir so a extracao do PDF, sem consultar o Crossref.
 */
'use strict';

const fs = require('fs');
const { lerReferenciasTei } = require('./tei.cjs');

function baseUrl(url) {
  return String(url || 'http://localhost:8070').replace(/\/+$/, '');
}

async function verificarGrobid(url, fetchImpl = globalThis.fetch) {
  try {
    const r = await fetchImpl(`${baseUrl(url)}/api/isalive`, { method: 'GET' });
    return Boolean(r && r.ok);
  } catch {
    return false;
  }
}

async function extrairComGrobid(pdf, opcoes = {}) {
  const fetchImpl = opcoes.fetchImpl || globalThis.fetch;
  const url = `${baseUrl(opcoes.url)}/api/processReferences`;
  try {
    const bytes = Buffer.isBuffer(pdf) ? pdf : fs.readFileSync(pdf);
    const form = new FormData();
    form.append('input', new Blob([bytes], { type: 'application/pdf' }), 'documento.pdf');
    form.append('consolidateCitations', '0');
    form.append('includeRawCitations', '1');
    const controle = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controle ? setTimeout(() => controle.abort(), opcoes.timeoutMs || 120000) : null;
    let resposta;
    try {
      resposta = await fetchImpl(url, {
        method: 'POST',
        body: form,
        headers: { Accept: 'application/xml' },
        signal: controle ? controle.signal : undefined,
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!resposta.ok)
      return { disponivel: false, erro: `HTTP ${resposta.status}`, referencias: [] };
    const tei = await resposta.text();
    return { disponivel: true, tei, referencias: lerReferenciasTei(tei) };
  } catch (e) {
    return { disponivel: false, erro: String(e?.message || e), referencias: [] };
  }
}

module.exports = { verificarGrobid, extrairComGrobid };
