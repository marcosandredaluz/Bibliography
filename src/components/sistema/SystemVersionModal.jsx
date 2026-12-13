import React, { useState, useEffect, useCallback } from 'react';
import { Icone, Modal } from '../../components/ui.jsx';
import { useI18n } from '../../i18n.jsx';

export function SystemVersionModal({ aberto, aoFechar, bib, refs = [] }) {
  const { tr, ehEn, mudarIdioma } = useI18n();
  const avisar = React.useContext(require('./ui.jsx').CtxAviso);
  const [infoSistema, setInfoSistema] = useState(null);
  const [infoWord, setInfoWord] = useState(null);
  const [infoToken, setInfoToken] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const [copiadoClipper, setCopiadoClipper] = useState('');
  const [abaAtiva, setAbaAtiva] = useState('diagnostico'); // 'diagnostico' | 'changelog' | 'atualizacoes'
  const [infoAtualizacao, setInfoAtualizacao] = useState(null);
  const [verificandoAtualizacao, setVerificandoAtualizacao] = useState(false);
  const [baixandoAtualizacao, setBaixandoAtualizacao] = useState(false);
  const [progressoDownload, setProgressoDownload] = useState(0);
  const [erroAtualizacao, setErroAtualizacao] = useState(null);

  useEffect(() => {
    if (!aberto) return;

    // Obtém versões do runtime
    try {
      if (window.api?.versao?.obterInfo) {
        setInfoSistema(window.api.versao.obterInfo());
      } else {
        setInfoSistema({
          app: '1.2.1',
          electron: '44.9.2',
          node: '20.x',
          chrome: '124.x',
          plataforma: 'win32',
          arquitetura: 'x64',
        });
      }
    } catch {
      setInfoSistema({ app: '1.2.1', electron: 'N/D', node: 'N/D' });
    }

    // Consulta status do servidor Word
    if (window.api?.word?.info) {
      window.api.word
        .info()
        .then((dados) => setInfoWord(dados))
        .catch(() => setInfoWord({ erro: 'Servidor Word inativo ou indisponível' }));
    }

    // Obtém token local e caminho do Web Clipper
    if (window.api?.config?.tokenLocal) {
      window.api.config
        .tokenLocal()
        .then((dados) => setInfoToken(dados))
        .catch(() => {});
    }
  }, [aberto]);

  // Verificar atualizações no GitHub
  const verificarAtualizacoes = useCallback(async () => {
    if (!window.api?.updater?.verificar) {
      setErroAtualizacao('Módulo de atualização não disponível');
      return;
    }

    setVerificandoAtualizacao(true);
    setErroAtualizacao(null);
    setInfoAtualizacao(null);

    try {
      const info = await window.api.updater.verificar();
      setInfoAtualizacao(info);
    } catch (err) {
      setErroAtualizacao(err.message || 'Erro ao verificar atualizações');
    } finally {
      setVerificandoAtualizacao(false);
    }
  }, []);

  // Baixar e instalar atualização
  const baixarEInstalarAtualizacao = useCallback(async () => {
    if (!window.api?.updater?.baixarInstalar) {
      setErroAtualizacao('Módulo de atualização não disponível');
      return;
    }

    setBaixandoAtualizacao(true);
    setProgressoDownload(0);
    setErroAtualizacao(null);

    // Para progresso real, precisaríamos de eventos IPC (webContents.send)
    // Por simplicidade, usamos um progresso simulado/indeterminado
    const progressInterval = setInterval(() => {
      setProgressoDownload((p) => (p >= 90 ? 90 : p + 10));
    }, 500);

    try {
      const resultado = await window.api.updater.baixarInstalar();

      clearInterval(progressInterval);
      setProgressoDownload(100);

      if (resultado.sucesso) {
        avisar?.(resultado.mensagem, 'ok');
        setInfoAtualizacao((prev) => (prev ? { ...prev, temAtualizacao: false } : null));
      } else {
        setErroAtualizacao(resultado.mensagem);
        avisar?.(resultado.mensagem, 'erro');
      }
    } catch (err) {
      clearInterval(progressInterval);
      const msg = err.message || 'Erro ao baixar/instalar atualização';
      setErroAtualizacao(msg);
      avisar?.(msg, 'erro');
    } finally {
      setBaixandoAtualizacao(false);
      setProgressoDownload(0);
    }
  }, []);

  if (!aberto) return null;

  const totalComPdf = refs.filter((r) => r.pdf || r.csl?.pdf).length;
  const totalCitadas = refs.filter(
    (r) => r.citadaNoTrabalho || r.tags?.some((t) => t.toLowerCase().includes('citad'))
  ).length;

  const copiarDiagnostico = () => {
    const texto = [
      `=== DIAGNÓSTICO DO SISTEMA BIBLIOGRAFIA (v${infoSistema?.app || '1.2.1'}) ===`,
      `Data/Hora: ${new Date().toLocaleString('pt-BR')}`,
      `Versão do Aplicativo: ${infoSistema?.app || '1.2.1'}`,
      `Runtime Electron: ${infoSistema?.electron || 'N/D'}`,
      `Node.js: ${infoSistema?.node || 'N/D'}`,
      `Chromium: ${infoSistema?.chrome || 'N/D'}`,
      `Plataforma/SO: ${infoSistema?.plataforma || 'win32'} (${infoSistema?.arquitetura || 'x64'})`,
      ``,
      `--- SERVIDOR MICROSOFT WORD ---`,
      `Porta Ativa: ${infoWord?.porta || '23119'}`,
      `Status: ${infoWord?.erro ? 'Inativo' : 'Online / Respondendo'}`,
      `URL do Painel Add-in: ${infoWord?.urlPainel || 'http://127.0.0.1:23119/word-addin/index.html'}`,
      ``,
      `--- BIBLIOTECA ATIVA ---`,
      `Caminho Base: ${bib?.raiz || 'C:\\Users\\Marcos\\OneDrive\\Bibliografia'}`,
      `Total de Obras Indexadas: ${refs.length}`,
      `Obras com PDF Anexado: ${totalComPdf}`,
      `Obras Marcadas como Citadas: ${totalCitadas}`,
      `Total de Coleções / Capítulos: ${bib?.colecoes?.length || 0}`,
      `Motor de Citações: CiteProc-JS v2.4.63 (ABNT NBR 6023, Vancouver, APA 7ª ed)`,
      `==================================================`,
    ].join('\n');

    try {
      if (window.api?.sistema?.copiarTexto) {
        window.api.sistema.copiarTexto(texto);
      } else {
        navigator.clipboard?.writeText(texto);
      }
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    } catch {
      /* ignorado propositalmente */
    }
  };

  return (
    <Modal
      titulo="Bibliografia Científica · Versão e Diagnóstico"
      onFechar={aoFechar}
      largura={820}
    >
      <div style={{ padding: '4px 8px 16px' }}>
        {/* CABEÇALHO DO MODAL COM IDENTIDADE VISUAL */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            paddingBottom: 16,
            borderBottom: '1px solid var(--borda)',
            marginBottom: 16,
            flexWrap: 'wrap',
          }}
        >
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #a81c24, #7f1d1d)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 4px 14px rgba(168, 28, 36, 0.4)',
              flexShrink: 0,
            }}
          >
            <Icone nome="book" tam={28} />
          </div>

          <div style={{ flex: 1, minWidth: 240 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: 'var(--texto)' }}>
                {tr('Bibliografia Científica', 'Bibliography Platform')}
              </h2>
              <span
                style={{
                  background: 'var(--primaria)',
                  color: '#ffffff',
                  fontSize: 11.5,
                  fontWeight: 800,
                  padding: '2px 9px',
                  borderRadius: 99,
                }}
              >
                v{infoSistema?.app || '1.2.1'}
              </span>
              <span
                style={{
                  background: 'rgba(22, 163, 74, 0.15)',
                  color: '#16a34a',
                  border: '1px solid rgba(22, 163, 74, 0.3)',
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 99,
                }}
              >
                ✓ {tr('Sistema Operacional', 'Operational')}
              </span>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: 12.5, color: 'var(--texto-suave)' }}>
              {tr(
                'Gerenciador pessoal de referências científicas, leitura com PDF.js e integração CSL com processadores de texto (.DOCX).',
                'Offline-first scientific reference manager, PDF.js reader, and native CSL/Word (.DOCX) integration.'
              )}
            </p>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className={`chip ${abaAtiva === 'diagnostico' ? 'ativo' : ''}`}
              onClick={() => setAbaAtiva('diagnostico')}
              style={{ fontSize: 12, padding: '5px 12px' }}
            >
              ⚙️ {tr('Diagnóstico do Sistema', 'System Diagnostics')}
            </button>
            <button
              className={`chip ${abaAtiva === 'changelog' ? 'ativo' : ''}`}
              onClick={() => setAbaAtiva('changelog')}
              style={{ fontSize: 12, padding: '5px 12px' }}
            >
              📜 {tr('Histórico de Versões', 'Changelog')}
            </button>
            <button
              className={`chip ${abaAtiva === 'atualizacoes' ? 'ativo' : ''}`}
              onClick={() => setAbaAtiva('atualizacoes')}
              style={{ fontSize: 12, padding: '5px 12px' }}
            >
              🔄 {tr('Atualizações', 'Updates')}
            </button>
          </div>
        </div>

        {/* ABA 1: DIAGNÓSTICO EM TEMPO REAL */}
        {abaAtiva === 'diagnostico' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* SELETOR DE IDIOMA DA INTERFACE (PT-BR PADRÃO / ENGLISH PACK INCLUSO) */}
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: 'var(--painel)',
                border: '1px solid var(--borda)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <strong style={{ fontSize: 13 }}>
                  {tr('🌐 Idioma da Interface (Language Pack)', '🌐 Interface Language Pack')}
                </strong>
                <div style={{ fontSize: 11.5, color: 'var(--texto-suave)' }}>
                  {tr(
                    'Padrão: Português (Brasil). Pacote English incluído nativamente na instalação.',
                    'Default: Português (Brasil). English pack bundled in installation.'
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`btn pequeno ${!ehEn ? 'primario' : 'secundario'}`}
                  onClick={() => mudarIdioma('pt-BR')}
                >
                  🇧🇷 Português (Padrão)
                </button>
                <button
                  type="button"
                  className={`btn pequeno ${ehEn ? 'primario' : 'secundario'}`}
                  onClick={() => mudarIdioma('en')}
                >
                  🇺🇸 English
                </button>
              </div>
            </div>

            {/* QUADRO 1: STATUS DO SERVIDOR MICROSOFT WORD */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'rgba(168, 28, 36, 0.05)',
                border: '1px solid rgba(168, 28, 36, 0.25)',
                borderLeft: '4px solid var(--primaria)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div>
                  <strong style={{ fontSize: 13.5, color: 'var(--texto)' }}>
                    📝{' '}
                    {tr(
                      'Servidor de Citações para Microsoft Word',
                      'Local Word Citation Bridge Server'
                    )}
                  </strong>
                  <div style={{ fontSize: 12, color: 'var(--texto-suave)', marginTop: 2 }}>
                    {tr(
                      'Comunicação local em tempo real entre o Word e o acervo bibliográfico.',
                      'Real-time loopback communication (127.0.0.1) between Microsoft Word and your local library.'
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    style={{
                      background: infoWord?.erro ? '#dc2626' : '#16a34a',
                      color: '#ffffff',
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '3px 9px',
                      borderRadius: 6,
                    }}
                  >
                    {infoWord?.erro
                      ? tr('🔴 INATIVO', '🔴 OFFLINE')
                      : `🟢 ONLINE (${tr('Porta', 'Port')} ${infoWord?.porta || 23119})`}
                  </span>
                  {infoWord?.urlPainel && (
                    <button
                      className="btn pequeno secundario"
                      onClick={() => window.api?.sistema?.abrirLink(infoWord.urlPainel)}
                      title={tr(
                        'Abrir painel web do suplemento do Word no navegador',
                        'Open Word add-in panel in browser'
                      )}
                    >
                      {tr('Testar no Navegador ↗', 'Test in Browser ↗')}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* QUADRO 2: GRID DE MÉTRICAS DO RUNTIME E BIBLIOTECA */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
                gap: 10,
              }}
            >
              {/* Card Runtime */}
              <div
                style={{
                  padding: '12px',
                  borderRadius: 8,
                  background: 'var(--painel)',
                  border: '1px solid var(--borda)',
                }}
              >
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--texto-suave)',
                    textTransform: 'uppercase',
                  }}
                >
                  💻 {tr('Runtime & Plataforma', 'Runtime & Platform')}
                </div>
                <div
                  style={{
                    marginTop: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    fontSize: 12,
                  }}
                >
                  <div>
                    <strong>Electron:</strong>{' '}
                    <span style={{ fontFamily: 'monospace' }}>
                      v{infoSistema?.electron || '44.9.2'}
                    </span>
                  </div>
                  <div>
                    <strong>Node.js:</strong>{' '}
                    <span style={{ fontFamily: 'monospace' }}>v{infoSistema?.node || '20.x'}</span>
                  </div>
                  <div>
                    <strong>Chromium:</strong>{' '}
                    <span style={{ fontFamily: 'monospace' }}>
                      v{infoSistema?.chrome || '124.x'}
                    </span>
                  </div>
                  <div>
                    <strong>{tr('SO', 'OS')}:</strong> Windows ({infoSistema?.arquitetura || 'x64'})
                  </div>
                </div>
              </div>

              {/* Card Biblioteca */}
              <div
                style={{
                  padding: '12px',
                  borderRadius: 8,
                  background: 'var(--painel)',
                  border: '1px solid var(--borda)',
                }}
              >
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--texto-suave)',
                    textTransform: 'uppercase',
                  }}
                >
                  📚 {tr('Acervo da Biblioteca', 'Library Summary')}
                </div>
                <div
                  style={{
                    marginTop: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    fontSize: 12,
                  }}
                >
                  <div>
                    <strong>{tr('Obras Indexadas:', 'Indexed Items:')}</strong>{' '}
                    <span style={{ color: 'var(--primaria)', fontWeight: 700 }}>
                      {refs.length} {tr('referências', 'references')}
                    </span>
                  </div>
                  <div>
                    <strong>{tr('PDFs Anexados:', 'Attached PDFs:')}</strong>{' '}
                    <span style={{ color: '#16a34a', fontWeight: 600 }}>
                      {totalComPdf} {tr('arquivos', 'files')}
                    </span>
                  </div>
                  <div>
                    <strong>{tr('Citadas no Manuscrito:', 'Cited in Manuscript:')}</strong>{' '}
                    <span style={{ color: '#2563eb', fontWeight: 600 }}>
                      {totalCitadas} {tr('obras', 'items')}
                    </span>
                  </div>
                  <div>
                    <strong>{tr('Coleções / Capítulos:', 'Collections / Chapters:')}</strong>{' '}
                    {bib?.colecoes?.length || 0} {tr('pastas', 'folders')}
                  </div>
                </div>
              </div>

              {/* Card Motores & Normas */}
              <div
                style={{
                  padding: '12px',
                  borderRadius: 8,
                  background: 'var(--painel)',
                  border: '1px solid var(--borda)',
                }}
              >
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--texto-suave)',
                    textTransform: 'uppercase',
                  }}
                >
                  📐 {tr('Motores CSL & Visualização', 'CSL & Viewer Engines')}
                </div>
                <div
                  style={{
                    marginTop: 8,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                    fontSize: 12,
                  }}
                >
                  <div>
                    <strong>{tr('Motor CSL:', 'CSL Engine:')}</strong> CiteProc-JS
                  </div>
                  <div>
                    <strong>{tr('Normas Nativas:', 'Native Styles:')}</strong> ABNT NBR 6023, APA
                    7th, Vancouver, Chicago
                  </div>
                  <div>
                    <strong>{tr('Leitor de PDF:', 'PDF Reader:')}</strong> PDF.js Web Worker
                  </div>
                  <div>
                    <strong>{tr('Persistência:', 'Storage:')}</strong>{' '}
                    {tr('JSON Atômico no OneDrive/Drive', 'Atomic JSON per reference')}
                  </div>
                </div>
              </div>
            </div>

            {/* QUADRO 3: CAMINHO DA PASTA DA BIBLIOTECA */}
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--fundo)',
                border: '1px solid var(--borda)',
                fontSize: 12,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: 1, minWidth: 200 }}>
                  <span style={{ color: 'var(--texto-suave)', fontWeight: 600 }}>
                    📁 Pasta da Biblioteca Ativa (Nuvem):
                  </span>
                  <div
                    style={{
                      fontFamily: 'monospace',
                      fontSize: 11.8,
                      marginTop: 2,
                      wordBreak: 'break-all',
                    }}
                  >
                    {bib?.raiz || 'C:\\Users\\Marcos\\OneDrive\\Bibliografia'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    className="btn pequeno secundario"
                    onClick={async () => {
                      try {
                        const infoTok = await window.api?.config?.tokenLocal?.();
                        if (infoTok?.token) {
                          await window.api?.sistema?.copiarTexto?.(infoTok.token);
                        }
                      } catch {
                        /* ignorado propositalmente */
                      }
                    }}
                    title={tr(
                      'Copia X-Bibliography-Local-Token para parear o Web Clipper MV3 e filtros Quarto/Pandoc em 127.0.0.1:23119',
                      'Copy X-Bibliography-Local-Token to pair the MV3 Web Clipper and Quarto/Pandoc filters on 127.0.0.1:23119'
                    )}
                  >
                    🔑{' '}
                    {tr(
                      'Copiar Token Local (Clipper / Pandoc)',
                      'Copy Local Token (Clipper / Pandoc)'
                    )}
                  </button>
                  {bib?.raiz && (
                    <button
                      className="btn pequeno secundario"
                      onClick={() => window.api?.bib?.abrirPasta?.()}
                      title="Abrir esta pasta no Windows Explorer"
                    >
                      Abrir no Explorer ↗
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Assistente Guiado do Web Clipper (Chrome / Edge MV3) */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'var(--fundo)',
                border: '1px solid var(--borda)',
                borderLeft: '4px solid #2563eb',
                fontSize: 12,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  marginBottom: 6,
                }}
              >
                <strong style={{ fontSize: 12.8, color: 'var(--texto)' }}>
                  🧩{' '}
                  {tr(
                    'Web Clipper para Chrome / Edge (Captura em 1 Clique)',
                    'Web Clipper for Chrome / Edge (1-Click Capture)'
                  )}
                </strong>
                <span className="tag-mini" style={{ fontWeight: 600 }}>
                  Manifest V3 · Localhost
                </span>
              </div>
              <div
                style={{
                  fontSize: 11.8,
                  color: 'var(--texto-suave)',
                  lineHeight: 1.5,
                  marginBottom: 8,
                }}
              >
                <strong>1.</strong> Abra <code>chrome://extensions</code> (ou{' '}
                <code>edge://extensions</code>) e ative o <strong>Modo do desenvolvedor</strong>.
                <br />
                <strong>2.</strong> Clique em <strong>Carregar sem compactação</strong> e cole o
                caminho abaixo.
                <br />
                <strong>3.</strong> Abra o popup da extensão e cole o <strong>Token Local</strong>{' '}
                para parear na porta <code>23119</code>.
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                  background: 'var(--painel)',
                  padding: '6px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--borda)',
                }}
              >
                <code style={{ fontSize: 11.2, wordBreak: 'break-all', flex: 1 }}>
                  {infoToken?.caminhoWebClipper || 'resources\\web-clipper'}
                </code>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn pequeno secundario"
                    onClick={async () => {
                      const caminho = infoToken?.caminhoWebClipper || 'resources/web-clipper';
                      try {
                        await window.api?.sistema?.copiarTexto?.(caminho);
                        setCopiadoClipper('caminho');
                        setTimeout(() => setCopiadoClipper(''), 2000);
                      } catch {
                        /* ignorado propositalmente */
                      }
                    }}
                  >
                    {copiadoClipper === 'caminho' ? '✓ Caminho Copiado' : '📋 Copiar Caminho'}
                  </button>
                  <button
                    type="button"
                    className="btn pequeno primario"
                    onClick={async () => {
                      try {
                        const tok = infoToken?.token
                          ? infoToken
                          : await window.api?.config?.tokenLocal?.();
                        if (tok?.token) {
                          await window.api?.sistema?.copiarTexto?.(tok.token);
                          setCopiadoClipper('token');
                          setTimeout(() => setCopiadoClipper(''), 2000);
                        }
                      } catch {
                        /* ignorado propositalmente */
                      }
                    }}
                  >
                    {copiadoClipper === 'token' ? '✓ Token Copiado' : '🔑 Copiar Token Local'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ABA 2: CHANGELOG HISTÓRICO DE VERSÕES */}
        {abaAtiva === 'changelog' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              maxHeight: 380,
              overflowY: 'auto',
              paddingRight: 4,
            }}
          >
            {/* VERSÃO 1.2.1 */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'rgba(168, 28, 36, 0.04)',
                border: '1px solid rgba(168, 28, 36, 0.3)',
                borderLeft: '4px solid var(--primaria)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span
                  style={{
                    background: 'var(--primaria)',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  v1.2.1
                </span>
                <strong style={{ fontSize: 13.5 }}>
                  Novembro de 2026: correções de retratação, PRISMA 2020 e versão
                </strong>
                <span style={{ fontSize: 11, color: 'var(--texto-suave)', marginLeft: 'auto' }}>
                  Versão Atual
                </span>
              </div>
              <ul
                style={{
                  margin: '6px 0 0 18px',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--texto)',
                }}
              >
                <li>
                  <strong>Retratações no Crossref:</strong> leitura correta de{' '}
                  <code>updated-by</code> (o artigo retratado) e de <code>update-to</code> (o aviso
                  de retratação), com origem Retraction Watch ou editora; expressões de preocupação
                  e correções aparecem como alerta, sem marcar o artigo como retratado.
                </li>
                <li>
                  <strong>Fluxograma PRISMA 2020:</strong> caixas de relatórios buscados, não
                  recuperados e avaliados quanto à elegibilidade; duplicatas contadas por registro;
                  estudos incluídos separados das referências citadas no manuscrito.
                </li>
                <li>
                  <strong>Triagem com rigor metodológico:</strong> modo com dois revisores
                  independentes (decisões cegas na interface, conflitos, resolução registrada e
                  kappa de Cohen), desduplicação aproximada com revisão par a par e confirmação na
                  mescla em lote, e priorização local da fila por aprendizado ativo, sem decisões
                  automáticas.
                </li>
                <li>
                  <strong>Versão única:</strong> package.json, README, CITATION.cff, pyproject.toml
                  e backend declaram 1.2.1.
                </li>
              </ul>
            </div>

            {/* VERSÃO 1.2.0 */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'rgba(168, 28, 36, 0.04)',
                border: '1px solid rgba(168, 28, 36, 0.3)',
                borderLeft: '4px solid var(--primaria)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span
                  style={{
                    background: 'var(--primaria)',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  v1.2.0
                </span>
                <strong style={{ fontSize: 13.5 }}>
                  Novembro de 2026 — Guardião Simbólico, Cross-Encoder NLI, Raio-X &amp; Submissão
                </strong>
              </div>
              <ul
                style={{
                  margin: '6px 0 0 18px',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--texto)',
                }}
              >
                <li>
                  <strong>Guardião Simbólico Forense &amp; Retratações:</strong> Detecção de
                  inversão de polaridade (NegEx PT/EN), divergência numérica tipada, <em>apud</em>{' '}
                  oculto na Introdução e artigos retratados (Crossref/OpenAlex).
                </li>
                <li>
                  <strong>
                    Reconciliador Intra-Documento, Citações Múltiplas &amp; Raio-X Bibliométrico:
                  </strong>{' '}
                  Confronto de tabelas XML (<code>&lt;w:tbl&gt;</code>) × texto, Resumo ×
                  Resultados, rastreio de siglas, detecção de obra intrusa em citações compostas e
                  Pirâmide de Evidência em 7 níveis.
                </li>
                <li>
                  <strong>Cross-Encoder NLI em Cascata (2º Estágio):</strong> Inferência opcional
                  com <code>custom-forensic-nli-int8</code> sobre Top-3 blocos do Bi-Encoder para
                  detecção de contradição lógica (<code>CONTRADICAO_LOGICA_NLI</code>) com fallback
                  determinístico seguro.
                </li>
                <li>
                  <strong>Fluxo Editorial Contínuo &amp; Pacote de Submissão (.zip):</strong>{' '}
                  Memória de decisão editorial SHA-256 (<code>auditoria_decisoes.json</code>),
                  Pre-Flight Editorial (ICMJE / Saúde Coletiva Brasil / Personalizado) e exportação{' '}
                  <code>.zip</code> com <code>.docx</code> limpo para revisão cega + SVGs PRISMA
                  2020 e RoB.
                </li>
              </ul>
            </div>

            {/* VERSÃO 1.1.0 */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'var(--fundo)',
                border: '1px solid var(--borda)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span
                  style={{
                    background: '#475569',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  v1.1.0
                </span>
                <strong style={{ fontSize: 13.5 }}>
                  Novembro de 2026 — Determinismo 100%, Cobertura Integral ONNX &amp; Segurança
                </strong>
              </div>
              <ul
                style={{
                  margin: '6px 0 0 18px',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--texto)',
                }}
              >
                <li>
                  <strong>Triagem BM25 + Top-12 ONNX em Todo o PDF:</strong> Cobertura integral de
                  artigos de 30.000+ caracteres com pré-aquecimento singleton do modelo ONNX INT8 e
                  janela de contexto anafórico entre sentenças do Word.
                </li>
                <li>
                  <strong>Auditoria de Ciclo Único, Normas SUS &amp; Ground Truth:</strong>{' '}
                  Reconhecimento direto de CONITEC, Portarias MS, ANVISA, ANS, CFM e HL7 FHIR/RNDS,
                  modo <em>Auditoria Isolada (Somente Leitura)</em> e consulta prioritária a{' '}
                  <em>Trechos Citados</em> da Biblioteca.
                </li>
                <li>
                  <strong>Ponte Python PDF Layout, OpenXML Nativo &amp; Cirurgia .DOCX:</strong>{' '}
                  Extração silenciosa de múltiplas colunas e tabelas via Python com fallback
                  calibrado em PDF.js, leitura de campos CSL/Mendeley/Zotero e editor cirúrgico
                  unificado de comentários.
                </li>
                <li>
                  <strong>UI Modular, Segurança Electron &amp; Escrita Atômica:</strong> Submódulos
                  coesos na auditoria, pontes de 1 clique para Leitor/Biblioteca, CSP sem script
                  inline, <code>sandbox: true</code>, sanitização PowerShell e gravação atômica
                  completa em OneDrive/nuvem.
                </li>
              </ul>
            </div>

            {/* VERSÃO 1.0.2 */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'var(--fundo)',
                border: '1px solid var(--borda)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span
                  style={{
                    background: '#475569',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  v1.0.2
                </span>
                <strong style={{ fontSize: 13.5 }}>
                  Novembro de 2026 — Modelo ONNX Forense, Leitura PDF 2 Colunas &amp; Módulos
                  Clean-Room
                </strong>
              </div>
              <ul
                style={{
                  margin: '6px 0 0 18px',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--texto)',
                }}
              >
                <li>
                  <strong>
                    Modelo Semântico ONNX Fine-Tuned (<code>custom-forensic-minilm</code> INT8):
                  </strong>{' '}
                  Suporte offline embarcado ao modelo ajustado via Colab para validação bilíngue
                  PT↔EN.
                </li>
                <li>
                  <strong>Leitura de PDFs em 2 Colunas &amp; Vancouver:</strong> Segmentação
                  geométrica por calha central, detecção de sobrescritos numéricos e remoção total
                  de dependências AGPL do backend Python (<code>pdfplumber</code> MIT +{' '}
                  <code>pypdf</code> BSD).
                </li>
                <li>
                  <strong>Módulos Clean-Room Integrados:</strong> Web Clipper Manifest V3 (
                  <code>POST /api/v1/clip</code> com token local), Risco de Viés Cochrane RoB 2 /
                  ROBINS-I com revisão humana obrigatória + trilha SHA-256 e API Pandoc/Quarto (
                  <code>&gt;= 1.4.0</code> MIT).
                </li>
              </ul>
            </div>

            {/* VERSÃO 1.0.1 */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'var(--fundo)',
                border: '1px solid var(--borda)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span
                  style={{
                    background: '#475569',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  v1.0.1
                </span>
                <strong style={{ fontSize: 13.5 }}>
                  Novembro de 2026 — Extensão Word (.dotm), Calibração Forense &amp; Manifesto Open
                  Source
                </strong>
              </div>
              <ul
                style={{
                  margin: '6px 0 0 18px',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--texto)',
                }}
              >
                <li>
                  <strong>
                    Extensão Nativa Microsoft Word (<code>.dotm</code> + Ribbon):
                  </strong>{' '}
                  Gerador de template com faixa OOXML (<code>customUI14.xml</code>), seletor rápido{' '}
                  <code>Ctrl+Shift+B</code>, sincronização em lote de campos dinâmicos e leitor
                  reverso <code>w:instrText</code>.
                </li>
                <li>
                  <strong>Calibração Forense Geral:</strong> Disambiguação de coautores no mesmo
                  ano, classificação LeNER-Br de sites institucionais e apostilas, reconstrução PDF
                  multi-página, DeCS/MeSH e estilometria refinada.
                </li>
                <li>
                  <strong>Resolução Direta na Auditoria Reversa:</strong> Botões nos cards para
                  anexar apostila/PDF local ou confirmar site oficial diretamente na Biblioteca.
                </li>
                <li>
                  <strong>Transparência Apache 2.0:</strong> Inclusão de{' '}
                  <code>THIRD_PARTY_NOTICES.md</code> e seção de inspirações open source no README.
                </li>
              </ul>
            </div>

            {/* MARCO INTERNO: ERGONOMIA MENDELEY */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'var(--painel)',
                border: '1px solid var(--borda)',
                borderLeft: '4px solid #64748b',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span
                  style={{
                    background: '#64748b',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  Marco de Ergonomia
                </span>
                <strong style={{ fontSize: 13.5 }}>
                  Novembro de 2026 — Ergonomia Mendeley &amp; Painel Forense
                </strong>
              </div>
              <ul
                style={{
                  margin: '6px 0 0 18px',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--texto)',
                }}
              >
                <li>
                  <strong>Activity Rail Permanente (86px):</strong> Novo menu vertical estilo
                  Mendeley Desktop e Zotero 7 substituindo abas horizontais quebradas.
                </li>
                <li>
                  <strong>Paleta Sóbria Grafite &amp; Carmim Mendeley:</strong> Identidade visual
                  profissional com ardósia neutra e bordas de 1px.
                </li>
                <li>
                  <strong>Modal de Bibliografia Formatada Expandido (1080px):</strong> Seletor de
                  escopo (Citadas, Consultadas, Selecionadas, Todas) com cópia rica para o Word.
                </li>
                <li>
                  <strong>Splash Screen Dinâmica Vetorial:</strong> Tela de abertura animada com
                  livro em perspectiva, órbitas giratórias e temporizador de escape
                  anti-congelamento.
                </li>
                <li>
                  <strong>Auditoria Reversa Agrupada por Intercorrência:</strong> Classificação
                  inteligente em IA/DOIs Falsos, Citações Trocadas, Plágio, Citações Órfãs e
                  Metadados.
                </li>
                <li>
                  <strong>Módulo de Diagnóstico e Versionamento:</strong> Visualização em tempo real
                  de portas, versões do runtime e histórico de lançamentos.
                </li>
              </ul>
            </div>

            {/* MARCO INTERNO: AUDITORIA FORENSE E WORD SERVER */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'var(--painel)',
                border: '1px solid var(--borda)',
                borderLeft: '4px solid #2563eb',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span
                  style={{
                    background: '#2563eb',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  Marco Forense
                </span>
                <strong style={{ fontSize: 13.5 }}>
                  Outubro de 2026 — Auditoria Forense, Word Server &amp; PRISMA 2020
                </strong>
              </div>
              <ul
                style={{
                  margin: '6px 0 0 18px',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--texto)',
                }}
              >
                <li>
                  <strong>Auditoria Reversa Avançada:</strong> Extração cruzada de citações no texto
                  Word (.docx) com checagem anti-alucinação de IA e plágio sem aspas.
                </li>
                <li>
                  <strong>Localizador de Citações no PDF:</strong> Leitura automática página a
                  página do artigo para identificar o parágrafo e a página exata da citação.
                </li>
                <li>
                  <strong>Servidor Local Microsoft Word (Porta 23119):</strong> Inserção dinâmica de
                  citações no documento Word via manifesto XML local.
                </li>
                <li>
                  <strong>Triagem Sistemática PRISMA 2020:</strong> Fluxo com Identificação, Triagem
                  e Incluídos, avaliação do texto completo e geração de fluxograma visual
                  exportável.
                </li>
                <li>
                  <strong>Hub de Buscadores de Saúde:</strong> Conexão direta com PubMed, SciELO,
                  CAPES, Europe PMC e OpenAlex com cofre de senhas criptografado.
                </li>
              </ul>
            </div>

            {/* VERSÃO 1.0.0 */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'var(--painel)',
                border: '1px solid var(--borda)',
                borderLeft: '4px solid #16a34a',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <span
                  style={{
                    background: '#16a34a',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 800,
                    padding: '2px 8px',
                    borderRadius: 4,
                  }}
                >
                  v1.0.0
                </span>
                <strong style={{ fontSize: 13.5 }}>
                  Outubro de 2026 — Lançamento da Plataforma Bibliografia
                </strong>
              </div>
              <ul
                style={{
                  margin: '6px 0 0 18px',
                  padding: 0,
                  fontSize: 12,
                  lineHeight: 1.6,
                  color: 'var(--texto)',
                }}
              >
                <li>
                  <strong>Arquitetura Desacoplada Electron + React 19:</strong> Persistência atômica
                  em arquivos JSON individuais na nuvem (OneDrive / Google Drive).
                </li>
                <li>
                  <strong>Varinha Mágica por Identificador:</strong> Resolução automática
                  instantânea por DOI, PMID e ISBN via Crossref e PubMed.
                </li>
                <li>
                  <strong>Visualizador Nativo PDF.js:</strong> Renderização com marcações coloridas,
                  anotações de fichamento e PICO clínico.
                </li>
                <li>
                  <strong>Catálogo Unificado BibTeX:</strong> Sincronização em tempo real com
                  arquivo `library.bib` para interoperabilidade com LaTeX e Overleaf.
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* ABA 3: ATUALIZAÇÕES VIA GITHUB RELEASES */}
        {abaAtiva === 'atualizacoes' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              maxHeight: 380,
              overflowY: 'auto',
              paddingRight: 4,
            }}
          >
            {/* Status da versão atual */}
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 8,
                background: infoAtualizacao?.temAtualizacao
                  ? 'rgba(22, 163, 74, 0.1)'
                  : 'rgba(168, 28, 36, 0.04)',
                border: infoAtualizacao?.temAtualizacao
                  ? '1px solid rgba(22, 163, 74, 0.3)'
                  : '1px solid rgba(168, 28, 36, 0.3)',
                borderLeft: `4px solid ${infoAtualizacao?.temAtualizacao ? '#16a34a' : 'var(--primaria)'}`,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span
                      style={{
                        background: infoAtualizacao?.temAtualizacao ? '#16a34a' : 'var(--primaria)',
                        color: '#fff',
                        fontSize: 11,
                        fontWeight: 800,
                        padding: '2px 8px',
                        borderRadius: 4,
                      }}
                    >
                      {infoAtualizacao?.temAtualizacao ? 'NOVA VERSÃO' : 'ATUALIZADO'}
                    </span>
                    <strong style={{ fontSize: 13.5 }}>
                      {infoAtualizacao?.temAtualizacao
                        ? tr('Uma nova versão está disponível!', 'A new version is available!')
                        : tr('Você está na versão mais recente.', 'You are on the latest version.')}
                    </strong>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--texto-suave)' }}>
                    {tr('Versão atual:', 'Current version:')}{' '}
                    <code>{infoAtualizacao?.versaoAtual || infoSistema?.app || '1.2.1'}</code>
                    {infoAtualizacao?.versaoNova && (
                      <>
                        {' '}
                        {' → '}{' '}
                        <code style={{ color: '#16a34a' }}>{infoAtualizacao.versaoNova}</code>{' '}
                      </>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    className="btn primario"
                    onClick={verificarAtualizacoes}
                    disabled={verificandoAtualizacao || baixandoAtualizacao}
                    style={{ fontSize: 12, padding: '6px 14px' }}
                  >
                    {verificandoAtualizacao
                      ? tr('⏳ Verificando…', '⏳ Checking…')
                      : tr('🔄 Verificar Agora', '🔄 Check Now')}
                  </button>
                  {infoAtualizacao?.temAtualizacao && !baixandoAtualizacao && (
                    <button
                      className="btn destaque"
                      onClick={baixarEInstalarAtualizacao}
                      style={{ fontSize: 12, padding: '6px 14px' }}
                    >
                      {tr('⬇️ Baixar e Instalar', '⬇️ Download & Install')}
                    </button>
                  )}
                  {baixandoAtualizacao && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        color: 'var(--texto)',
                      }}
                    >
                      <span style={{ fontSize: 12 }}>⏳ {tr('Baixando…', 'Downloading…')}</span>
                      <div
                        style={{
                          width: 120,
                          height: 6,
                          background: 'var(--borda)',
                          borderRadius: 3,
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${progressoDownload}%`,
                            height: '100%',
                            background: 'var(--primaria)',
                            transition: 'width 0.3s',
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--texto-suave)' }}>
                        {progressoDownload}%
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Detalhes da release */}
            {infoAtualizacao?.temAtualizacao && infoAtualizacao?.notas && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  background: 'var(--fundo)',
                  border: '1px solid var(--borda)',
                }}
              >
                <strong style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
                  {tr('Notas da Versão:', 'Release Notes:')}
                </strong>
                <div
                  style={{
                    fontSize: 11.5,
                    lineHeight: 1.6,
                    color: 'var(--texto)',
                    whiteSpace: 'pre-wrap',
                    maxHeight: 200,
                    overflowY: 'auto',
                  }}
                >
                  {infoAtualizacao.notas}
                </div>
              </div>
            )}

            {/* Erro */}
            {erroAtualizacao && (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  background: 'rgba(239, 68, 68, 0.1)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  borderLeft: '4px solid #ef4444',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icone nome="alert" tam={16} style={{ color: '#ef4444' }} />
                  <span style={{ fontSize: 12, color: '#ef4444' }}>{erroAtualizacao}</span>
                </div>
              </div>
            )}

            {/* Informações sobre o mecanismo de atualização */}
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: 'var(--fundo)',
                border: '1px solid var(--borda)',
                fontSize: 11.5,
                lineHeight: 1.6,
                color: 'var(--texto-suave)',
              }}
            >
              <strong style={{ color: 'var(--texto)', display: 'block', marginBottom: 6 }}>
                {tr('Como funciona:', 'How it works:')}
              </strong>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                <li>
                  {tr(
                    'Verifica a API do GitHub Releases (marcosandredaluz/Bibliography)',
                    'Checks GitHub Releases API (marcosandredaluz/Bibliography)'
                  )}
                </li>
                <li>
                  {tr(
                    'Baixa o instalador NSIS (.exe) diretamente do GitHub',
                    'Downloads NSIS installer (.exe) directly from GitHub'
                  )}
                </li>
                <li>
                  {tr(
                    'Executa instalação silenciosa (/S) — fecha o app e reinicia',
                    'Runs silent install (/S) — closes app and restarts'
                  )}
                </li>
                <li>
                  {tr(
                    'Requer conexão com a internet; não usa autoUpdater nativo do Electron (exige código assinado)',
                    'Requires internet; does not use Electron autoUpdater (requires code signing)'
                  )}
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* RODAPÉ COM BOTÕES */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 16,
            paddingTop: 12,
            borderTop: '1px solid var(--borda)',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <button
            className="btn secundario"
            onClick={copiarDiagnostico}
            title={tr(
              'Copia todas as informações técnicas do sistema para colar em suporte ou documentação',
              'Copy technical system info for support or documentation'
            )}
          >
            {copiado
              ? tr('✓ Diagnóstico Copiado!', '✓ Diagnostics Copied!')
              : tr('📋 Copiar Diagnóstico Técnico', '📋 Copy System Diagnostics')}
          </button>

          <button className="btn primario" onClick={aoFechar}>
            {tr('Fechar', 'Close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
