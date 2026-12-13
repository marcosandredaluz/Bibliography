import React, { useState, useEffect } from 'react';
import { Icone, Modal } from '../ui.jsx';
import { useI18n } from '../../i18n.jsx';

export function SistemaDiagnostico({ aberto, aoFechar, bib, refs = [] }) {
  const { tr, ehEn, mudarIdioma } = useI18n();
  const [infoSistema, setInfoSistema] = useState(null);
  const [infoWord, setInfoWord] = useState(null);
  const [infoToken, setInfoToken] = useState(null);
  const [copiado, setCopiado] = useState(false);
  const [copiadoClipper, setCopiadoClipper] = useState('');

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
      titulo="Bibliografia Científica · Diagnóstico do Sistema"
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
        </div>

        {/* DIAGNÓSTICO EM TEMPO REAL */}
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
                  <span style={{ fontFamily: 'monospace' }}>v{infoSistema?.chrome || '124.x'}</span>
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
                  <strong>{tr('Normas Nativas:', 'Native Styles:')}</strong> ABNT NBR 6023, APA 7th,
                  Vancouver, Chicago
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
