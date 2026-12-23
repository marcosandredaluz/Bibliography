'use strict';

/**
 * Fase 6: Conector opcional para zotero/translation-server (serviço HTTP externo, AGPL-3.0).
 *
 * Requisitos críticos (do docs/research/zotero-translation-server.md):
 * - Nunca empacotar nem copiar código dos tradutores (AGPL-3.0+).
 * - Apenas contrato HTTP público: POST /web e POST /search.
 * - URL configurável, timeout, opcional (desligado por padrão).
 * - Complementa electron/scielo_bvs_parser.cjs para captura de metadados regionais (SciELO/BVS).
 * - Deve degradar elegantemente quando o servidor externo está offline.
 */

const assert = require('assert');
const http = require('http');

async function runTests() {
  console.log('=== Fase 6 Tests: Zotero Translation Server Connector ===');

  // ------------------------------------------------------------------
  // 1. Módulo de conector existe e exporta a API esperada
  // ------------------------------------------------------------------
  let zoteroConnector;
  try {
    zoteroConnector = require('../electron/importers/zotero_translation_connector.cjs');
  } catch (e) {
    console.error(
      'Módulo electron/zotero_translation_connector.cjs ainda não implementado:',
      e.message
    );
    process.exit(1);
  }

  assert.strictEqual(
    typeof zoteroConnector.consultarZoteroTranslationServer,
    'function',
    'consultarZoteroTranslationServer deve ser uma função'
  );
  assert.strictEqual(
    typeof zoteroConnector.traduzirMetadadosRegional,
    'function',
    'traduzirMetadadosRegional deve ser uma função'
  );
  assert.strictEqual(
    typeof zoteroConnector.verificarServidorDisponivel,
    'function',
    'verificarServidorDisponivel deve ser uma função'
  );
  assert.strictEqual(
    typeof zoteroConnector.criarConfiguracaoZotero,
    'function',
    'criarConfiguracaoZotero deve ser uma função'
  );
  console.log('✓ 1. API do conector zotero/translation-server exposta');

  // ------------------------------------------------------------------
  // 2. Configuração padrão: desligado, sem URL, timeout razoável
  // ------------------------------------------------------------------
  const configPadrao = zoteroConnector.criarConfiguracaoZotero();
  assert.strictEqual(
    configPadrao.habilitado,
    false,
    'Conector deve estar desligado por padrão (opcional)'
  );
  assert.strictEqual(configPadrao.urlBase, '', 'Sem URL configurada por padrão');
  assert(
    Number.isFinite(configPadrao.timeoutMs) && configPadrao.timeoutMs > 0,
    'Timeout deve ser um número positivo'
  );
  assert.strictEqual(
    configPadrao.codigoLicencaAviso,
    'AGPL-3.0-externo-servico-apenas',
    'Deve conter aviso de licença do serviço externo'
  );
  console.log('✓ 2. Configuração padrão: desligado, sem URL, timeout definido');

  // ------------------------------------------------------------------
  // 3. Servidor indisponível → degrada elegante, não lança exceção
  // ------------------------------------------------------------------
  const resultadoOffline = await zoteroConnector.verificarServidorDisponivel({
    urlBase: 'http://localhost:19999',
    timeoutMs: 500,
  });
  assert.strictEqual(
    resultadoOffline.disponivel,
    false,
    'Servidor inexistente deve reportar indisponível'
  );
  assert(
    typeof resultadoOffline.erro === 'string',
    'Erro deve ser uma string quando o servidor está offline'
  );
  assert.strictEqual(
    resultadoOffline.degradacaoElegante,
    true,
    'Deve degradar elegantemente sem quebrar o fluxo'
  );
  console.log('✓ 3. Servidor offline → degradação elegante, sem exceção');

  // ------------------------------------------------------------------
  // 4. Consulta com servidor desligado (não configurado) → resultado vazio, não exceção
  // ------------------------------------------------------------------
  const consultaDesligado = await zoteroConnector.consultarZoteroTranslationServer({
    urlBase: '',
    identificador: '10.1590/teste.2023.001',
    tipo: 'doi',
  });
  assert.strictEqual(
    consultaDesligado.sucesso,
    false,
    'Sem servidor configurado, consulta não deve ter sucesso'
  );
  assert.strictEqual(
    consultaDesligado.motivo,
    'servidor_nao_configurado',
    'Motivo deve indicar servidor não configurado'
  );
  assert.deepStrictEqual(
    consultaDesligado.metadados,
    {},
    'Metadados devem estar vazios quando desligado'
  );
  console.log('✓ 4. Servidor não configurado → resultado vazio sem exceção');

  // ------------------------------------------------------------------
  // 5. Consulta com servidor simulado (HTTP local) → metadados regionais
  // ------------------------------------------------------------------
  const servidorSimulado = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (c) => {
      corpo += c;
    });
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/web') {
        res.end(
          JSON.stringify({
            sucesso: true,
            identificador: '10.1590/teste.2023.001',
            metadados: {
              titulo: 'Artigo de Exemplo SciELO',
              autores: [{ sobrenome: 'Silva', nome: 'Maria' }],
              periodo: 'Revista Saúde Coletiva',
              ano: 2023,
              doi: '10.1590/teste.2023.001',
              idioma: 'pt-BR',
              colecao: 'SciELO',
            },
            fonte: 'translation-server',
          })
        );
      } else if (req.url === '/search') {
        res.end(
          JSON.stringify({
            sucesso: true,
            resultados: [
              {
                identificador: '10.1590/teste.2023.001',
                titulo: 'Artigo de Exemplo SciELO',
                ano: 2023,
              },
            ],
            total: 1,
          })
        );
      } else {
        res.writeHead(404);
        res.end(JSON.stringify({ erro: 'rota não encontrada' }));
      }
    });
  });

  await new Promise((resolve) => servidorSimulado.listen(0, resolve));
  const porta = servidorSimulado.address().port;
  const urlBase = `http://localhost:${porta}`;

  const disponivel = await zoteroConnector.verificarServidorDisponivel({
    urlBase,
    timeoutMs: 1000,
  });
  assert.strictEqual(disponivel.disponivel, true, 'Servidor simulado deve reportar disponível');
  console.log('✓ 5a. Servidor simulado disponível detectado');

  const consultaOk = await zoteroConnector.consultarZoteroTranslationServer({
    urlBase,
    identificador: '10.1590/teste.2023.001',
    tipo: 'doi',
  });
  assert.strictEqual(consultaOk.sucesso, true, 'Consulta com servidor disponível deve ter sucesso');
  assert.strictEqual(
    consultaOk.metadados.titulo,
    'Artigo de Exemplo SciELO',
    'Título deve vir do servidor'
  );
  assert.strictEqual(
    consultaOk.metadados.colecao,
    'SciELO',
    'Coleção regional deve ser identificada'
  );
  assert.strictEqual(
    consultaOk.fonte,
    'translation-server',
    'Fonte deve indicar translation-server'
  );
  console.log('✓ 5b. Consulta DOI via translation-server retorna metadados regionais');

  // Busca por texto
  const buscaOk = await zoteroConnector.consultarZoteroTranslationServer({
    urlBase,
    identificador: 'hipertensão',
    tipo: 'busca',
  });
  assert.strictEqual(buscaOk.sucesso, true, 'Busca por texto deve funcionar');
  assert(Array.isArray(buscaOk.resultados), 'Resultados devem ser um array');
  console.log('✓ 5c. Busca por texto via /search funciona');

  console.log('✓ 5. Servidor simulado: disponibilidade, consulta DOI e busca funcionam');

  // ------------------------------------------------------------------
  // 6. Timeout do servidor → erro tratado, não trava
  // ------------------------------------------------------------------
  const servidorLento = http.createServer((req, res) => {
    // Nunca responde → dispara timeout
  });
  await new Promise((resolve) => servidorLento.listen(0, resolve));
  const portaLenta = servidorLento.address().port;

  const inicio = Date.now();
  const resultadoTimeout = await zoteroConnector.consultarZoteroTranslationServer({
    urlBase: `http://localhost:${portaLenta}`,
    identificador: '10.1590/teste.2023.001',
    tipo: 'doi',
    timeoutMs: 800,
  });
  const duracao = Date.now() - inicio;
  assert.strictEqual(resultadoTimeout.sucesso, false, 'Timeout deve ser reportado como falha');
  assert(duracao < 5000, `Timeout não deve demorar excessivamente (levou ${duracao}ms)`);
  assert(
    /timeout|tempo|excedido/i.test(resultadoTimeout.erro || resultadoTimeout.motivo || ''),
    'Erro deve mencionar timeout'
  );
  servidorLento.close();
  console.log('✓ 6. Timeout do servidor é tratado corretamente');

  // ------------------------------------------------------------------
  // 7. traduzirMetadadosRegional: delega para conector, preserva dados locais
  // ------------------------------------------------------------------
  const traduzido = await zoteroConnector.traduzirMetadadosRegional({
    urlBase,
    referencia: { id: 'ref-1', csl: { DOI: '10.1590/teste.2023.001' } },
  });
  console.log('DEBUG traduzido:', JSON.stringify(traduzido));
  assert.strictEqual(
    traduzido.sucesso,
    true,
    'traduzirMetadadosRegional deve ter sucesso com servidor disponível'
  );
  assert(traduzido.metadadosRegional, 'Deve conter metadados regionais');
  console.log('✓ 7. traduzirMetadadosRegional delega corretamente ao conector');

  // ------------------------------------------------------------------
  // 8. Não há código AGPL copiado: verifica que não importa tradutores locais
  // ------------------------------------------------------------------
  const fonteModulo = require('fs').readFileSync(
    require.resolve('../electron/importers/zotero_translation_connector.cjs'),
    'utf8'
  );
  assert(
    !/require\(['"].*translator['"]\)/i.test(fonteModulo),
    'Não deve importar módulos de tradutor locais (AGPL)'
  );
  assert(
    !/zotero\/translators/i.test(fonteModulo),
    'Não deve referenciar código dos translators zotero'
  );
  console.log('✓ 8. Nenhum código AGPL (translators) é copiado — apenas HTTP externo');

  servidorSimulado.close();
  servidorSimulado.closeAllConnections?.();
  servidorLento.closeAllConnections?.();
  console.log('TODOS OS TESTES DO CONECTOR ZOTERO TRANSLATION SERVER PASSARAM!');
}

runTests().catch((err) => {
  console.error('FALHOU:', err);
  process.exit(1);
});
