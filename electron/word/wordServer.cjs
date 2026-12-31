// Servidor local (http://127.0.0.1:23119) para comunicação com o Suplemento do Word
// e sincronização em tempo real do status "Citada" vs "Consultada".
const http = require('http');
const fs = require('fs');
const path = require('path');
const citacoes = require('../analysis/citations/citations.cjs');
const auditor = require('../audit/auditores/auditor.cjs');
const metadata = require('../core/metadata.cjs');
const { validarTokenLocal, processarRequisicaoClip } = require('../api/clipperRoute.cjs');
const {
  resolverChavesPandoc,
  construirBibliografiaPandoc,
} = require('../api/citationsApiRoute.cjs');

const PORTA = 23119;
const DIR_ADDIN = require('../core/caminhos.cjs').recurso('word-addin');

const telemetriaWord = {
  iniciadoEm: new Date().toISOString(),
  ultimaAtividadeEm: null,
  ultimoCliente: null,
  requisicoesAtendidas: 0,
  ultimaAuditoriaWord: null,
};

let seletorPendenteResolver = null;

// Ordem das obras no último documento atualizado: a lista numerada segue essa ordem
let ordemNoTexto = [];

function resolverSeletorPendente(resultado) {
  if (typeof seletorPendenteResolver === 'function') {
    const fn = seletorPendenteResolver;
    seletorPendenteResolver = null;
    fn(resultado);
    return true;
  }
  return false;
}

let servidorAtivo = null;

function encerrarServidorWord() {
  const srv = servidorAtivo;
  servidorAtivo = null;
  if (!srv?.listening) return Promise.resolve();
  return new Promise((resolve) => {
    srv.close(() => resolve());
    srv.closeAllConnections?.();
  });
}

function gerarCodigoCampoBibliografia(ids = [], pagina = '') {
  const cleanIds = [...new Set((ids || []).filter(Boolean))];
  const p = String(pagina || '').trim();
  return `BIBLIOGRAFIA_ITEM id=${cleanIds.join(',')}${p ? `|p=${p}` : ''}`;
}

function parsearCodigoCampoBibliografia(codigo = '') {
  const s = String(codigo || '').trim();
  const mId = s.match(/BIBLIOGRAFIA_ITEM\s+id=([^\s|]+)/i);
  if (mId) {
    const ids = mId[1]
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    const mPag = s.match(/\|p=([^\s"]+)/i);
    return { ids, pagina: mPag ? mPag[1].trim() : '' };
  }
  const mJson = s.match(/BIBLIOGRAFIA_ITEM\s+(\{[\s\S]*\})/);
  if (mJson) {
    try {
      const obj = JSON.parse(mJson[1]);
      return { ids: Array.isArray(obj.ids) ? obj.ids : [], pagina: obj.pagina || '' };
    } catch {
      /* ignora falha ao parsear JSON do campo Word */
    }
  }
  return { ids: [], pagina: '' };
}

/** Formata juntas todas as citações de um documento, para a numeração e as letras baterem. */
function formatarGrupos(bib, grupos, opcoes) {
  const validos = grupos
    .map((g) => ({ ...g, ids: (g.ids || []).filter((id) => bib.refs.has(id)) }))
    .filter((g) => g.ids.length);
  ordemNoTexto = [...new Set(validos.flatMap((g) => g.ids))];
  const outras = [...bib.refs.values()].filter(
    (r) => r.status === 'citada' && !ordemNoTexto.includes(r.id)
  );
  const f = citacoes.formatar({
    itens: [...ordemNoTexto.map((id) => bib.refs.get(id)), ...outras].map((r) => r.csl),
    grupos: validos.map((g) => g.ids),
    raizBiblioteca: bib.raiz,
    ...opcoes,
  });
  return validos.map((g, i) => ({ ...g, ...f.porGrupo[i] }));
}

/**
 * O auditor junta linhas e pula títulos; o Word conta cada marca de parágrafo. Reencontra a frase
 * no texto enviado e devolve o número do parágrafo no Word (0 se não achar).
 */
function localizadorDeParagrafos(texto) {
  const chave = (s) =>
    String(s || '')
      .normalize('NFD')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
  let tudo = '';
  const fins = String(texto || '')
    .split('\n')
    .map((p) => (tudo += chave(p)).length);
  return (frase, citacao = '') => {
    let f = chave(frase);
    const c = chave(citacao);
    // Até a citação: depois dela o auditor pode ter emendado uma tabela sem os números
    if (c && f.includes(c)) f = f.slice(0, f.indexOf(c) + c.length);
    const inicio = f ? tudo.indexOf(f) : -1;
    return inicio < 0 ? 0 : fins.findIndex((fim) => inicio + f.length <= fim) + 1;
  };
}

function normalizarBusca(s = '') {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function resumoAutorAno(csl) {
  const a = csl?.author?.[0] || csl?.editor?.[0];
  const nome = a?.family || a?.literal || 'Anônimo';
  const ano = csl?.issued?.['date-parts']?.[0]?.[0] || 's.d.';
  return `${nome}, ${ano}`;
}

function formatarEntradasParaWord(entradas) {
  return (entradas || [])
    .map((e) =>
      e
        .replace(/^\s*<div class="csl-entry">/, '<p style="margin:0 0 12pt 0;text-align:left">')
        .replace(/<\/div>\s*$/, '</p>')
        .replace(
          /<div class="csl-left-margin">(.*?)<\/div><div class="csl-right-inline">(.*?)<\/div>/g,
          '$1 $2'
        )
    )
    .join('');
}

function escaparHtml(str = '') {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function ehHostLocalPermitido(host = '') {
  return /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/i.test(String(host || '').trim());
}

function ehOrigemLocalPermitida(origin = '', pathname = '', porta = PORTA) {
  const o = String(origin || '').trim();
  if (!o) return true; // Clientes nativos sem cabeçalho Origin (ex.: Word VBA COM, desktop local)
  // Só o painel servido por este próprio servidor; outras páginas em localhost, não
  if ([`http://127.0.0.1:${porta}`, `http://localhost:${porta}`].includes(o.toLowerCase()))
    return true;
  if (pathname === '/api/v1/clip' && /^(?:chrome|moz|edge)-extension:\/\/[a-z0-9-]+$/i.test(o))
    return true;
  return false;
}

const MAX_BODY_BYTES = 15 * 1024 * 1024; // Limite de 15 MB por requisição local

function iniciarServidorWord({
  obterBiblioteca,
  obterConfig,
  aoAtualizarBiblioteca,
  aoSolicitarSeletorCitacao,
  porta = PORTA,
}) {
  const srv = http.createServer(async (req, res) => {
    const reqUrlPreview = new URL(req.url, `http://127.0.0.1:${PORTA}`);
    const hostHeader = req.headers.host;
    if (hostHeader && !ehHostLocalPermitido(hostHeader)) {
      res.writeHead(403, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(JSON.stringify({ erro: 'Host não autorizado' }));
    }

    const originHeader = req.headers.origin;
    // Navegadores informam Sec-Fetch-Site: recusa o que outro site disparar, mesmo os GET que
    // chegam sem Origin (imagem, script). Abrir o painel digitando o endereço continua valendo.
    const deOutroSite =
      !originHeader &&
      /^(?:cross-site|same-site)$/.test(req.headers['sec-fetch-site'] || '') &&
      req.headers['sec-fetch-mode'] !== 'navigate';
    const origemRecusada =
      originHeader &&
      !ehOrigemLocalPermitida(originHeader, reqUrlPreview.pathname, srv.address()?.port);
    if (deOutroSite || origemRecusada) {
      res.writeHead(403, {
        'Content-Type': 'application/json; charset=utf-8',
        Vary: 'Origin',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(JSON.stringify({ erro: 'Origem CORS não autorizada' }));
    }

    if (originHeader) {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Bibliography-Local-Token');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const url = new URL(req.url, `http://127.0.0.1:${PORTA}`);
    telemetriaWord.ultimaAtividadeEm = new Date().toISOString();
    telemetriaWord.ultimoCliente = req.headers['user-agent'] || 'word-client';
    telemetriaWord.requisicoesAtendidas += 1;

    const enviarJson = (codigo, obj) => {
      res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };
    const enviarTexto = (codigo, txt) => {
      res.writeHead(codigo, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(String(txt || ''));
    };

    try {
      if (url.pathname === '/word-addin/' || url.pathname === '/word-addin/index.html') {
        const html = fs.readFileSync(path.join(DIR_ADDIN, 'index.html'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(html);
      }
      if (url.pathname === '/word-addin/manifest.xml') {
        const xml = fs.readFileSync(path.join(DIR_ADDIN, 'manifest.xml'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
        return res.end(xml);
      }

      const bib = obterBiblioteca();
      const cfg = obterConfig();

      if (url.pathname === '/api/word/ping') {
        return enviarJson(200, {
          ok: true,
          engine: 'Bibliografia Word Integration Engine',
          version: '2.0.0',
          status: 'online',
          port: PORTA,
          bibliotecaAtiva: Boolean(bib),
          estiloAtivo: cfg?.estilo || 'abnt',
          totalObras: bib ? bib.refs.size : 0,
          suporte_formatos: [
            'campos_word_zotero',
            'bookmarks_mendeley',
            'content_control_officejs',
          ],
        });
      }

      if (url.pathname === '/api/status') {
        if (!bib)
          return enviarJson(200, {
            ativo: false,
            estilos: [],
            refs: [],
            telemetria: telemetriaWord,
          });
        const estilos = citacoes.listarEstilos(bib.raiz).map(({ id, nome }) => ({ id, nome }));
        const refs = [...bib.refs.values()].map((r) => ({
          id: r.id,
          titulo: String(r.csl?.title || '(Sem título)').replace(/<[^>]+>/g, ''),
          autorAno: resumoAutorAno(r.csl),
          status: r.status,
          busca:
            `${r.csl?.title || ''} ${resumoAutorAno(r.csl)} ${(r.tags || []).join(' ')}`.toLowerCase(),
        }));
        return enviarJson(200, {
          ativo: true,
          estiloAtivo: cfg.estilo,
          estilos,
          refs,
          telemetria: telemetriaWord,
        });
      }

      if (url.pathname === '/api/word/gerar-bibliografia' && req.method === 'GET') {
        if (!bib) throw new Error('Nenhuma biblioteca ativa no Bibliografia.');
        const posicao = (r) => ordemNoTexto.indexOf(r.id) + 1 || Infinity;
        const itens = [...bib.refs.values()]
          .filter((r) => r.status === 'citada' && r.csl)
          .sort((a, b) => (posicao(a) === posicao(b) ? 0 : posicao(a) - posicao(b)))
          .map((r) => r.csl);
        if (!itens.length) return enviarTexto(200, '');
        const f = citacoes.formatar({
          itens,
          estiloId: cfg.estilo,
          idioma: cfg.idioma,
          raizBiblioteca: bib.raiz,
        });
        return enviarTexto(200, f.bibliografiaTexto.replace(/\n/g, '\r\n\r\n'));
      }

      // Lê corpo JSON de requisições POST com limite de tamanho
      const lerCorpo = () =>
        new Promise((resolve, reject) => {
          const partes = [];
          let bytes = 0;
          req.on('data', (c) => {
            bytes += c.length;
            if (bytes > MAX_BODY_BYTES) {
              req.destroy();
              return reject(new Error('Corpo da requisição excede o limite máximo permitido.'));
            }
            partes.push(c);
          });
          req.on('end', () => {
            try {
              // Macros já instaladas mandam o BOM e os caracteres de controle do Word, inválidos em JSON
              const dados = Buffer.concat(partes)
                .toString('utf8')
                .replace(/^\uFEFF/, '')
                .replace(/\p{Cc}/gu, ' ');
              resolve(dados.trim() ? JSON.parse(dados) : {});
            } catch (e) {
              reject(e);
            }
          });
          req.on('error', reject);
        });

      if (url.pathname === '/api/citar' && req.method === 'POST') {
        if (!bib) throw new Error('Nenhuma biblioteca aberta.');
        const { ids = [], estilo, pagina } = await lerCorpo();
        const itens = ids.map((id) => bib.refs.get(id)?.csl).filter(Boolean);
        const f = citacoes.formatar({
          itens,
          estiloId: estilo || cfg.estilo,
          idioma: cfg.idioma,
          raizBiblioteca: bib.raiz,
        });
        const citacaoTexto = citacoes.comPagina(f.citacaoTexto, pagina);
        const citacaoHtml = citacoes.comPagina(f.citacao, pagina);
        // Marca automaticamente como "citada" e atualiza a janela principal
        for (const id of ids) {
          if (bib.refs.has(id)) await bib.atualizar(id, { status: 'citada' });
        }
        aoAtualizarBiblioteca?.();
        return enviarJson(200, { citacaoTexto, citacaoHtml });
      }

      if (url.pathname === '/api/sincronizar-word' && req.method === 'POST') {
        if (!bib) throw new Error('Nenhuma biblioteca aberta.');
        const {
          docId,
          titulo,
          estilo,
          citadasIds = [],
          incluirConsultadas = false,
        } = await lerCorpo();
        // Se o documento não tinha contentControls ainda, usa as referências já marcadas como 'citada'
        const idsCitadas =
          citadasIds.length > 0
            ? [...new Set(citadasIds)]
            : [...bib.refs.values()].filter((r) => r.status === 'citada').map((r) => r.id);

        await bib.sincronizarDocumentoWord({
          docId: docId || 'documento-word',
          titulo: titulo || 'Documento Word',
          estilo: estilo || cfg.estilo,
          citadasIds: idsCitadas,
        });
        aoAtualizarBiblioteca?.();

        const itensCitados = idsCitadas.map((id) => bib.refs.get(id)?.csl).filter(Boolean);
        const fCit = citacoes.formatar({
          itens: itensCitados,
          estiloId: estilo || cfg.estilo,
          idioma: cfg.idioma,
          raizBiblioteca: bib.raiz,
        });

        let htmlCompleto = `<h2>REFERÊNCIAS</h2>${formatarEntradasParaWord(fCit.entradas)}`;

        if (incluirConsultadas) {
          const itensCons = [...bib.refs.values()]
            .filter((r) => r.status === 'consultada' && !idsCitadas.includes(r.id))
            .map((r) => r.csl)
            .filter(Boolean);
          if (itensCons.length) {
            const fCons = citacoes.formatar({
              itens: itensCons,
              estiloId: estilo || cfg.estilo,
              idioma: cfg.idioma,
              raizBiblioteca: bib.raiz,
            });
            htmlCompleto += `<h2>BIBLIOGRAFIA CONSULTADA</h2>${formatarEntradasParaWord(fCons.entradas)}`;
          }
        }

        return enviarJson(200, {
          totalCitadas: itensCitados.length,
          htmlCompleto,
        });
      }

      if (url.pathname === '/api/campos-atualizar' && req.method === 'POST') {
        if (!bib) throw new Error('Nenhuma biblioteca aberta.');
        const { grupos = [], estilo } = await lerCorpo();
        const estiloAlvo = estilo || cfg.estilo;
        const citacoesAtualizadas = {};
        const opcoes = { estiloId: estiloAlvo, idioma: cfg.idioma };
        for (const g of formatarGrupos(bib, grupos, opcoes)) {
          citacoesAtualizadas[g.chave || g.ids.join(',')] = {
            citacaoTexto: citacoes.comPagina(g.citacaoTexto, g.pagina),
            citacaoHtml: citacoes.comPagina(g.citacao, g.pagina),
          };
        }

        const itensCit = ordemNoTexto.map((id) => bib.refs.get(id).csl);
        const fBib = itensCit.length
          ? citacoes.formatar({
              itens: itensCit,
              estiloId: estiloAlvo,
              idioma: cfg.idioma,
              raizBiblioteca: bib.raiz,
            })
          : { entradas: [] };
        return enviarJson(200, {
          estilo: estiloAlvo,
          citacoesAtualizadas,
          htmlCompleto: `<h2>REFERÊNCIAS</h2>${formatarEntradasParaWord(fBib.entradas)}`,
          totalAtualizadas: Object.keys(citacoesAtualizadas).length,
        });
      }

      if (url.pathname === '/api/word/seletor-citacao' && req.method === 'POST') {
        if (!bib) throw new Error('Nenhuma biblioteca aberta.');
        const { termo = '', pagina = '' } = await lerCorpo();
        const q = normalizarBusca(termo).trim();
        const todas = [...bib.refs.values()].filter((r) => r.status !== 'descartada');
        const escolhida = q
          ? todas.find((r) =>
              normalizarBusca(
                `${r.csl?.title || ''} ${resumoAutorAno(r.csl)} ${(r.tags || []).join(' ')}`
              ).includes(q)
            ) || todas[0]
          : todas.find((r) => r.status === 'citada') || todas[0];
        if (!escolhida) return enviarTexto(404, '');

        const f = citacoes.formatar({
          itens: [escolhida.csl],
          estiloId: cfg.estilo,
          idioma: cfg.idioma,
          raizBiblioteca: bib.raiz,
        });
        let citTxt = f.citacaoTexto;
        if (pagina) {
          citTxt = citTxt.replace(/\)\s*$/, `, p. ${String(pagina).replace(/^p\.?\s*/i, '')})`);
        }
        await bib.atualizar(escolhida.id, { status: 'citada' });
        aoAtualizarBiblioteca?.();
        return enviarTexto(200, citTxt);
      }

      if (url.pathname === '/api/word/seletor-citacao-interativo' && req.method === 'POST') {
        if (!bib) throw new Error('Nenhuma biblioteca aberta.');
        const { termo = '', modo = 'campos' } = await lerCorpo();
        if (typeof aoSolicitarSeletorCitacao === 'function') {
          if (seletorPendenteResolver) {
            seletorPendenteResolver({ cancelado: true });
          }
          const escolha = await new Promise((resolve) => {
            const timer = setTimeout(() => {
              if (seletorPendenteResolver === resolve) seletorPendenteResolver = null;
              resolve({ cancelado: true });
            }, 90000);
            seletorPendenteResolver = (resEscolha) => {
              clearTimeout(timer);
              resolve(resEscolha || { cancelado: true });
            };
            aoSolicitarSeletorCitacao({ termo, modo });
          });

          if (escolha?.cancelado || !escolha?.ids?.length) {
            res.writeHead(204);
            return res.end();
          }
          const itens = escolha.ids.map((id) => bib.refs.get(id)?.csl).filter(Boolean);
          if (!itens.length) {
            res.writeHead(204);
            return res.end();
          }
          const estilo = escolha.estilo || cfg.estilo;
          const f = citacoes.formatar({
            itens,
            estiloId: estilo,
            idioma: cfg.idioma,
            raizBiblioteca: bib.raiz,
          });
          const pagStr = String(escolha.pagina || '')
            .trim()
            .replace(/^p\.?\s*/i, '');
          for (const id of escolha.ids) {
            if (bib.refs.has(id)) await bib.atualizar(id, { status: 'citada' });
          }
          aoAtualizarBiblioteca?.();
          return enviarJson(200, {
            ok: true,
            citacaoTexto: citacoes.comPagina(f.citacaoTexto, pagStr),
            estilo,
            codigoCampo: gerarCodigoCampoBibliografia(escolha.ids, pagStr),
            ids: escolha.ids,
            pagina: pagStr,
          });
        }

        // Fallback automático caso não haja UI interativa acoplada
        const fallback = [...bib.refs.values()].filter((r) => r.status !== 'descartada')[0];
        if (!fallback) {
          res.writeHead(204);
          return res.end();
        }
        const f = citacoes.formatar({
          itens: [fallback.csl],
          estiloId: cfg.estilo,
          idioma: cfg.idioma,
          raizBiblioteca: bib.raiz,
        });
        return enviarJson(200, {
          ok: true,
          citacaoTexto: f.citacaoTexto,
          codigoCampo: gerarCodigoCampoBibliografia([fallback.id], ''),
          ids: [fallback.id],
          pagina: '',
        });
      }

      if (url.pathname === '/api/word/atualizar-lote-campos' && req.method === 'POST') {
        if (!bib) throw new Error('Nenhuma biblioteca aberta.');
        const { campos = [], estilo } = await lerCorpo();
        const estiloAlvo = estilo || cfg.estilo;
        const grupos = campos.map((cp) => ({
          idx: cp.idx,
          ...parsearCodigoCampoBibliografia(cp.codigo || ''),
        }));
        const atualizados = formatarGrupos(bib, grupos, {
          estiloId: estiloAlvo,
          idioma: cfg.idioma,
        }).map((g) => ({
          idx: g.idx,
          citacaoTexto: citacoes.comPagina(g.citacaoTexto, g.pagina),
        }));
        for (const id of ordemNoTexto) {
          if (bib.refs.get(id).status !== 'citada') await bib.atualizar(id, { status: 'citada' });
        }
        aoAtualizarBiblioteca?.();
        return enviarJson(200, { ok: true, estilo: estiloAlvo, atualizados });
      }

      if (url.pathname === '/api/word/auditar' && req.method === 'POST') {
        if (!bib) throw new Error('Nenhuma biblioteca aberta.');
        const { texto: enviado = '', modulo = 'todos' } = await lerCorpo();
        const texto = String(enviado).replace(/\r\n?/g, '\n'); // o Word separa parágrafos com CR
        const resAudit = await auditor.auditarManuscrito({
          texto,
          biblioteca: bib,
          buscarEBaixar: false,
          modulo,
        });
        const alertas = [];
        const paragrafoNoWord = localizadorDeParagrafos(texto);
        for (const rm of resAudit.refsMapeadas || []) {
          if (
            ['ia_doi_inexistente', 'ia_doi_trocado', 'suspeita_ia_fantasma'].includes(
              rm.statusAutenticidade
            )
          ) {
            const occ = rm.ocorrenciasNoTexto?.[0];
            alertas.push({
              tipo: rm.statusAutenticidade,
              paragrafo: paragrafoNoWord(occ?.fraseContexto || rm.textoOriginal, occ?.bruto),
              trecho: occ?.fraseContexto?.slice(0, 75) || rm.textoOriginal?.slice(0, 75) || '',
              mensagem: rm.alertaAutenticidade || 'Fonte não confirmada nas bases.',
              gravidade: 'critica',
            });
          }
        }
        for (const cOrfa of resAudit.citacoesSemReferencia || []) {
          const occ = cOrfa.ocorrencias?.[0];
          alertas.push({
            tipo: 'citacao_orfa',
            paragrafo: paragrafoNoWord(occ?.fraseContexto, occ?.bruto),
            trecho: occ?.fraseContexto?.slice(0, 75) || `${cOrfa.autor} (${cOrfa.ano})`,
            mensagem: `Citação (${cOrfa.autor}, ${cOrfa.ano}) ausente na lista final de Referências.`,
            gravidade: 'media',
          });
        }
        for (const aEst of resAudit.alertasEstiloIa || []) {
          alertas.push({
            tipo: 'estilo_ia',
            paragrafo: paragrafoNoWord(aEst.trecho || aEst.fraseWord),
            trecho: (aEst.trecho || aEst.fraseWord || '').slice(0, 75),
            mensagem: aEst.mensagem || 'Cadência sintética detectada.',
            gravidade: 'estilo_ia',
          });
        }
        telemetriaWord.ultimaAuditoriaWord = {
          data: new Date().toISOString(),
          total_palavras: String(texto).trim().split(/\s+/).filter(Boolean).length,
          total_citacoes: resAudit.totalCitacoesOcorrencias || 0,
          alertas,
        };
        return enviarJson(200, {
          status: 'concluido',
          total_palavras: telemetriaWord.ultimaAuditoriaWord.total_palavras,
          total_citacoes: telemetriaWord.ultimaAuditoriaWord.total_citacoes,
          alertas,
          resumo: {
            referenciasLista: resAudit.totalReferenciasListaFinal || 0,
            orfas: (resAudit.citacoesSemReferencia || []).length,
          },
        });
      }

      if (url.pathname === '/api/v1/clip' && req.method === 'POST') {
        const tokenEsperado = cfg?.localApiToken || process.env.BIBLIOGRAPHY_LOCAL_TOKEN || '';
        if (!validarTokenLocal(req, tokenEsperado)) {
          return enviarJson(403, {
            erro: 'Token local inválido ou ausente (X-Bibliography-Local-Token).',
          });
        }
        const payload = await lerCorpo();
        const resClip = await processarRequisicaoClip(payload, {
          bib,
          metadata,
          aoAtualizarBiblioteca,
        });
        return enviarJson(200, resClip);
      }

      if (url.pathname === '/api/v1/citations/resolve' && req.method === 'POST') {
        const tokenEsperado = cfg?.localApiToken || process.env.BIBLIOGRAPHY_LOCAL_TOKEN || '';
        if (tokenEsperado && !validarTokenLocal(req, tokenEsperado)) {
          return enviarJson(403, {
            erro: 'Token local inválido ou ausente (X-Bibliography-Local-Token).',
          });
        }
        const { keys = [], page = '', style } = await lerCorpo();
        const out = resolverChavesPandoc({
          keys,
          page,
          estiloId: style || cfg?.estilo,
          idioma: cfg?.idioma,
          bib,
          citacoes,
        });
        return enviarJson(out.statusCode, out.body);
      }

      if (url.pathname === '/api/v1/citations/bibliography' && req.method === 'POST') {
        const tokenEsperado = cfg?.localApiToken || process.env.BIBLIOGRAPHY_LOCAL_TOKEN || '';
        if (tokenEsperado && !validarTokenLocal(req, tokenEsperado)) {
          return enviarJson(403, {
            erro: 'Token local inválido ou ausente (X-Bibliography-Local-Token).',
          });
        }
        const { keys = [], style } = await lerCorpo();
        const out = construirBibliografiaPandoc({
          keys,
          style: style || cfg?.estilo,
          idioma: cfg?.idioma,
          bib,
          citacoes,
        });
        return enviarJson(out.statusCode, out.body);
      }

      if (url.pathname === '/painel-auditoria') {
        const ult = telemetriaWord.ultimaAuditoriaWord;
        const linhas = (ult?.alertas || [])
          .map(
            (a) =>
              `<li><strong>[§${escaparHtml(a.paragrafo)}] ${escaparHtml(a.tipo)}</strong> — ${escaparHtml(a.mensagem)}</li>`
          )
          .join('');
        const htmlPainel = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Diagnóstico Word — Bibliografia</title><style>body{font-family:Segoe UI,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#0f172a}h1{color:#991b1b}li{margin:8px 0;padding:8px 12px;background:#f8fafc;border-left:4px solid #b91c1c;border-radius:4px}</style></head><body><h1>Diagnóstico Word · Bibliografia Forense</h1><p>${ult ? `${ult.total_citacoes} citações verificadas · ${(ult.alertas || []).length} ocorrência(s)` : 'Nenhuma auditoria executada pelo Word ainda.'}</p><ul>${linhas || '<li>Nenhuma inconformidade pendente.</li>'}</ul></body></html>`;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(htmlPainel);
      }

      enviarJson(404, { erro: 'Rota não encontrada' });
    } catch (e) {
      enviarJson(500, { erro: e.message });
    }
  });

  srv.on('error', (err) => {
    console.warn(`Servidor local Word (porta ${porta}):`, err.message);
  });
  srv.listen(porta, '127.0.0.1');
  servidorAtivo = srv;

  return {
    porta,
    srv,
    encerrarServidorWord,
    caminhoManifesto: path.join(DIR_ADDIN, 'manifest.xml'),
    telemetriaWord,
  };
}

module.exports = {
  iniciarServidorWord,
  PORTA,
  telemetriaWord,
  resolverSeletorPendente,
  gerarCodigoCampoBibliografia,
  parsearCodigoCampoBibliografia,
  localizadorDeParagrafos,
  encerrarServidorWord,
};
