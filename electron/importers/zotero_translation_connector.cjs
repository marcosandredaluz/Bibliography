'use strict';

/**
 * electron/zotero_translation_connector.cjs
 *
 * Conector opcional para o serviço externo zotero/translation-server (AGPL-3.0).
 *
 * REGRAS DE LICENÇA (ver docs/research/zotero-translation-server.md):
 * - NUNCA empacotar, copiar ou importar código dos tradutores do servidor de tradução externo.
 * - Apenas o contrato HTTP público do serviço externo: POST /web e POST /search.
 * - O servidor é iniciado e configurado pelo usuário (ex.: container Docker local).
 * - Este módulo só faz requisições HTTP; não contém nenhum código AGPL.
 *
 * O conector complementa electron/scielo_bvs_parser.cjs para captura de metadados
 * regionais (SciELO, BVS, portais OJS) quando o usuário configura um servidor
 * translation-server próprio. Desligado por padrão.
 */

const http = require('http');
const https = require('https');

const AVISO_LICENCA = 'AGPL-3.0-externo-servico-apenas';

/**
 * Cria a configuração padrão do conector.
 * Desligado por padrão: o usuário deve habilitar explicitamente e informar a URL.
 *
 * @param {object} [opcoes]
 * @returns {{ habilitado: boolean, urlBase: string, timeoutMs: number, codigoLicencaAviso: string }}
 */
function criarConfiguracaoZotero(opcoes = {}) {
  return {
    habilitado: opcoes.habilitado === true,
    urlBase: opcoes.urlBase || '',
    timeoutMs: Number.isFinite(opcoes.timeoutMs) && opcoes.timeoutMs > 0 ? opcoes.timeoutMs : 10000,
    codigoLicencaAviso: AVISO_LICENCA,
  };
}

/**
 * Faz uma requisição HTTP JSON com timeout.
 *
 * @param {string} url
 * @param {object} [dados] - corpo para POST
 * @param {number} [timeoutMs]
 * @returns {{ ok: boolean, status?: number, dados?: any, erro?: string }}
 */
function requisicaoHttpJson(url, dados = null, timeoutMs = 10000) {
  return new Promise((resolve) => {
    let resolvida = false;

    function resolverSeguro(resultado) {
      if (resolvida) return;
      resolvida = true;
      resolve(resultado);
    }

    let urlParsed;
    try {
      urlParsed = new URL(url);
    } catch (erroUrl) {
      return resolverSeguro({ ok: false, erro: erroUrl.message || String(erroUrl) });
    }

    const modulo = urlParsed.protocol === 'https:' ? https : http;
    const corpo = dados ? JSON.stringify(dados) : null;

    const opcoes = {
      method: dados ? 'POST' : 'GET',
      headers: dados
        ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(corpo) }
        : { Accept: 'application/json' },
      timeout: timeoutMs,
    };

    const requisicao = modulo.request(urlParsed, opcoes, (resposta) => {
      let corpoResposta = '';
      resposta.on('data', (fragmento) => {
        corpoResposta += fragmento;
      });
      resposta.on('end', () => {
        let dadosParseados;
        try {
          dadosParseados = corpoResposta.trim() ? JSON.parse(corpoResposta) : {};
        } catch (_) {
          dadosParseados = { texto: corpoResposta };
        }
        resolverSeguro({
          ok: resposta.statusCode >= 200 && resposta.statusCode < 300,
          status: resposta.statusCode,
          dados: dadosParseados,
        });
      });
    });

    requisicao.on('timeout', () => {
      try {
        requisicao.destroy(new Error('timeout'));
      } catch (_) {
        /* ignora falha ao destruir requisição */
      }
      resolverSeguro({ ok: false, erro: 'timeout_servidor' });
    });

    requisicao.on('error', (erro) => {
      resolverSeguro({ ok: false, erro: erro && erro.message ? erro.message : String(erro) });
    });

    if (corpo) {
      requisicao.write(corpo);
    }
    requisicao.end();
  });
}

/**
 * Verifica se o servidor zotero/translation-server está disponível.
 * Degrada elegantemente: nunca lança exceção, retorna { disponivel: false }.
 *
 * @param {object} config - { urlBase, timeoutMs }
 * @returns {{ disponivel: boolean, erro?: string, degradacaoElegante: boolean }}
 */
async function verificarServidorDisponivel(config = {}) {
  try {
    const urlBase = String(config.urlBase || '').replace(/\/$/, '');
    const timeoutMs =
      Number.isFinite(config.timeoutMs) && config.timeoutMs > 0 ? config.timeoutMs : 5000;

    if (!urlBase) {
      return { disponivel: false, erro: 'servidor_nao_configurado', degradacaoElegante: true };
    }

    // O translation-server expõe /web para consulta de metadados; usamos um GET simples
    // para sondar disponibilidade sem consumir tradutor.
    const resposta = await requisicaoHttpJson(`${urlBase}/web`, null, timeoutMs);
    return {
      disponivel: resposta.ok,
      erro: resposta.ok ? undefined : resposta.erro || `HTTP ${resposta.status || 'desconhecido'}`,
      degradacaoElegante: true,
    };
  } catch (erro) {
    return {
      disponivel: false,
      erro: erro && erro.message ? erro.message : String(erro),
      degradacaoElegante: true,
    };
  }
}

/**
 * Consulta o zotero/translation-server por DOI ou busca textual.
 *
 * Contrato público do serviço externo:
 *   POST /web  -> metadados de um identificador (DOI, PMID, etc.)
 *   POST /search -> busca textual por resultados
 *
 * @param {object} config - { urlBase, timeoutMs }
 * @param {string} identificador - DOI, PMID ou termo de busca
 * @param {string} tipo - 'doi' | 'pmid' | 'isbn' | 'busca'
 * @returns {{ sucesso: boolean, motivo?: string, metadados?: object, resultados?: Array, fonte?: string, erro?: string }}
 */
async function consultarZoteroTranslationServer(config = {}, identificador = '', tipo = 'doi') {
  const urlBase = String(config.urlBase || '').replace(/\/$/, '');
  const timeoutMs =
    Number.isFinite(config.timeoutMs) && config.timeoutMs > 0 ? config.timeoutMs : 10000;

  // Aceita identificador tanto como segundo parâmetro quanto dentro do objeto config.
  // `config` tem precedência quando o valor do parâmetro está vazio/ausente.
  identificador = config.identificador || identificador || '';
  tipo = config.tipo || tipo || 'doi';

  if (!urlBase) {
    return {
      sucesso: false,
      motivo: 'servidor_nao_configurado',
      metadados: {},
      fonte: 'translation-server',
    };
  }

  if (!identificador) {
    return {
      sucesso: false,
      motivo: 'identificador_ausente',
      metadados: {},
      fonte: 'translation-server',
    };
  }

  try {
    if (tipo === 'busca') {
      const resposta = await requisicaoHttpJson(
        `${urlBase}/search`,
        { q: identificador },
        timeoutMs
      );
      if (!resposta.ok) {
        return {
          sucesso: false,
          motivo: resposta.erro || `HTTP ${resposta.status}`,
          metadados: {},
          fonte: 'translation-server',
        };
      }
      const dadosBusca = resposta.dados || {};
      const resultados = Array.isArray(dadosBusca.resultados)
        ? dadosBusca.resultados
        : Array.isArray(dadosBusca)
          ? dadosBusca
          : [];
      return {
        sucesso: true,
        resultados,
        total: dadosBusca.total || resultados.length || 0,
        fonte: 'translation-server',
      };
    }

    // Consulta de identificador único via /web
    const corpo =
      tipo === 'doi'
        ? { url: `https://doi.org/${identificador}` }
        : { url: `https://pmc.ncbi.nlm.nih.gov/articles/${identificador}/` };

    const resposta = await requisicaoHttpJson(`${urlBase}/web`, corpo, timeoutMs);
    if (!resposta.ok) {
      return {
        sucesso: false,
        motivo: resposta.erro || `HTTP ${resposta.status}`,
        metadados: {},
        fonte: 'translation-server',
      };
    }

    const dadosRaiz = resposta.dados || {};
    // O translation-server pode devolver metadados aninhados sob a chave "metadados"
    // ou direto na raiz da resposta. Aceita ambos os formatos.
    const dados =
      dadosRaiz.metadados &&
      typeof dadosRaiz.metadados === 'object' &&
      !Array.isArray(dadosRaiz.metadados)
        ? { ...dadosRaiz.metadados, ...dadosRaiz }
        : dadosRaiz;
    const metadados = {
      titulo: dados.titulo || dados.title || '',
      autores: Array.isArray(dados.autores)
        ? dados.autores
        : Array.isArray(dados.creators)
          ? dados.creators
          : [],
      periodo: dados.periodo || dados.publication || dados.jornal || '',
      ano: dados.ano || dados.year || dados.date_published || '',
      doi: dados.doi || dados.DOI || '',
      pmid: dados.pmid || dados.PMID || '',
      idioma: dados.idioma || dados.language || '',
      colecao: dados.colecao || dados.collection || '',
    };

    return {
      sucesso: true,
      identificador,
      tipo,
      metadados,
      fonte: 'translation-server',
    };
  } catch (erro) {
    return {
      sucesso: false,
      motivo:
        erro.message && /timeout/i.test(erro.message)
          ? 'timeout_servidor'
          : erro.message || String(erro),
      metadados: {},
      fonte: 'translation-server',
      degradacaoElegante: true,
    };
  }
}

/**
 * Traduz metadados regionais de uma referência usando o conector.
 * Delegada para consultarZoteroTranslationServer, preservando os dados locais.
 *
 * @param {object} config - { urlBase, timeoutMs }
 * @param {object} referencia - { id, csl: { DOI, PMID, ... } }
 * @returns {{ sucesso: boolean, referenciaId?: string, metadadosRegional?: object, motivo?: string, fonte?: string }}
 */
async function traduzirMetadadosRegional(config = {}, referencia = {}) {
  // Aceita referencia tanto como segundo parâmetro quanto dentro do objeto config.
  // O default {} é truthy, então verifica explicitamente se veio vazio.
  if ((!referencia || Object.keys(referencia).length === 0) && config.referencia) {
    referencia = config.referencia;
  }
  const id = referencia.id || referencia.csl?.id || '';
  const doi = referencia.csl?.DOI || '';
  const pmid = referencia.csl?.PMID || '';

  const identificador = doi || pmid || id;
  const tipo = doi ? 'doi' : pmid ? 'pmid' : 'busca';

  const resultado = await consultarZoteroTranslationServer(config, identificador, tipo);

  if (!resultado.sucesso) {
    return {
      sucesso: false,
      referenciaId: id,
      metadadosRegional: {},
      motivo: resultado.motivo,
      fonte: 'translation-server',
      degradacaoElegante: true,
    };
  }

  return {
    sucesso: true,
    referenciaId: id,
    metadadosRegional: resultado.metadados || resultado.resultados || {},
    motivo: undefined,
    fonte: 'translation-server',
  };
}

module.exports = {
  criarConfiguracaoZotero,
  verificarServidorDisponivel,
  consultarZoteroTranslationServer,
  traduzirMetadadosRegional,
  AVISO_LICENCA,
};
