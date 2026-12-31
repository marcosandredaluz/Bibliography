import React, { useState, useEffect, useCallback } from 'react';
import { Icone, Modal, SeletorIdioma, useAviso } from '../../components/ui.jsx';
import { useI18n } from '../../i18n.jsx';

const HISTORICO_VERSOES = [
  {
    versao: '1.2.1',
    titulo: ['Auditoria mais precisa e artigos em dia', 'Sharper audit, articles up to date'],
    resumo: [
      'Menos falsos alertas, botão “Atualizar artigos”, PRISMA 2020 com dois revisores e alertas de retratação.',
      'Fewer false alerts, “Update articles” button, dual-reviewer PRISMA 2020 and retraction alerts.',
    ],
  },
  {
    versao: '1.2.0',
    titulo: ['Conferência profunda e submissão', 'Deep checking and submission'],
    resumo: [
      'Detecção de contradições e inconsistências no manuscrito e pacote .zip para submissão.',
      'Contradiction and inconsistency detection, plus a .zip submission package.',
    ],
  },
  {
    versao: '1.1.0',
    titulo: ['Auditoria repetível e segura', 'Repeatable and safer audit'],
    resumo: [
      'Análise do PDF inteiro, edição direta do .docx e gravação segura em nuvem.',
      'Whole-PDF analysis, direct .docx editing and safe cloud saving.',
    ],
  },
  {
    versao: '1.0.2',
    titulo: ['Leitura de PDF e risco de viés', 'PDF reading and risk of bias'],
    resumo: [
      'PDFs em duas colunas, modelo semântico offline, RoB 2 / ROBINS-I e Web Clipper.',
      'Two-column PDFs, offline semantic model, RoB 2 / ROBINS-I and Web Clipper.',
    ],
  },
  {
    versao: '1.0.1',
    titulo: ['Integração com o Word', 'Word integration'],
    resumo: [
      'Extensão .dotm, inserção de citações e anexação de fontes pela auditoria.',
      '.dotm add-in, citation insertion and source attachment from the audit.',
    ],
  },
  {
    versao: '1.0.0',
    titulo: ['Lançamento', 'Launch'],
    resumo: [
      'Biblioteca local, inclusão por DOI/PMID/ISBN, leitor de PDF e exportação BibTeX.',
      'Local library, add by DOI/PMID/ISBN, PDF reader and BibTeX export.',
    ],
  },
];

export function SystemVersionModal({ aberto, aoFechar, bib, refs = [] }) {
  const { tr } = useI18n();
  const avisar = useAviso();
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
        .catch(() =>
          setInfoWord({
            erro: tr(
              'Servidor Word inativo ou indisponível',
              'Word server inactive or unavailable'
            ),
          })
        );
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
      setErroAtualizacao(tr('Módulo de atualização não disponível', 'Update module not available'));
      return;
    }

    setVerificandoAtualizacao(true);
    setErroAtualizacao(null);
    setInfoAtualizacao(null);

    try {
      const info = await window.api.updater.verificar();
      setInfoAtualizacao(info);
    } catch (err) {
      setErroAtualizacao(
        err.message || tr('Erro ao verificar atualizações', 'Error checking for updates')
      );
    } finally {
      setVerificandoAtualizacao(false);
    }
  }, []);

  // Baixar e instalar atualização
  const baixarEInstalarAtualizacao = useCallback(async () => {
    if (!window.api?.updater?.baixarInstalar) {
      setErroAtualizacao(tr('Módulo de atualização não disponível', 'Update module not available'));
      return;
    }

    setBaixandoAtualizacao(true);
    setProgressoDownload(0);
    setErroAtualizacao(null);

    const pararDeOuvir = window.api.updater.aoProgresso(({ progresso }) =>
      setProgressoDownload(progresso)
    );

    try {
      const resultado = await window.api.updater.baixarInstalar();

      if (resultado.sucesso) {
        avisar?.(resultado.mensagem, 'ok');
        setInfoAtualizacao((prev) => (prev ? { ...prev, temAtualizacao: false } : null));
      } else {
        setErroAtualizacao(resultado.mensagem);
        avisar?.(resultado.mensagem, 'erro');
      }
    } catch (err) {
      const msg =
        err.message ||
        tr('Erro ao baixar/instalar atualização', 'Error downloading/installing update');
      setErroAtualizacao(msg);
      avisar?.(msg, 'erro');
    } finally {
      pararDeOuvir();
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
      `Caminho Base: ${bib?.raiz || '—'}`,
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
      titulo={tr(
        'Bibliografia Científica · Versão e Diagnóstico',
        'Bibliografia Científica · Version and Diagnostics'
      )}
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
                  color: 'var(--txt-verde)',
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
                  🌐 {tr('Idioma da interface', 'Interface language')}
                </strong>
                <div style={{ fontSize: 11.5, color: 'var(--texto-suave)' }}>
                  {tr(
                    'Todos os idiomas já vêm instalados; a troca vale na hora.',
                    'All languages are built in; the change takes effect immediately.'
                  )}
                </div>
              </div>
              <SeletorIdioma />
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
                    <span style={{ color: 'var(--txt-azul)', fontWeight: 600 }}>
                      {totalCitadas} {tr('obras', 'items')}
                    </span>
                  </div>
                  <div>
                    <strong>{tr('Coleções / Capítulos:', 'Collections / Chapters:')}</strong>{' '}
                    {bib?.colecoes?.length || 0}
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
                    <strong>{tr('Leitor de PDF:', 'PDF Reader:')}</strong>{' '}
                    {tr('PDF.js Web Worker', 'PDF.js Web Worker')}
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
                background: 'var(--bg)',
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
                    {tr(
                      '📁 Pasta da Biblioteca Ativa (Nuvem):',
                      '📁 Active Library Folder (Cloud):'
                    )}
                  </span>
                  <div
                    style={{
                      fontFamily: 'monospace',
                      fontSize: 11.8,
                      marginTop: 2,
                      wordBreak: 'break-all',
                    }}
                  >
                    {bib?.raiz || '—'}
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
                      title={tr(
                        'Abrir esta pasta no Windows Explorer',
                        'Open this folder in Windows Explorer'
                      )}
                    >
                      {tr('Abrir no Explorer ↗', 'Open in Explorer ↗')}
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
                background: 'var(--bg)',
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
                <strong>1.</strong> {tr('Abra', 'Open')} <code>chrome://extensions</code>{' '}
                {tr('(ou', '(or')} <code>edge://extensions</code>
                {tr(') e ative o', ') and turn on')}{' '}
                <strong>{tr('Modo do desenvolvedor', 'Developer mode')}</strong>.
                <br />
                <strong>2.</strong> {tr('Clique em', 'Click')}{' '}
                <strong>{tr('Carregar sem compactação', 'Load unpacked')}</strong>{' '}
                {tr('e cole o caminho abaixo.', 'and paste the path below.')}
                <br />
                <strong>3.</strong>{' '}
                {tr('Abra o popup da extensão e cole o', 'Open the extension popup and paste the')}{' '}
                <strong>{tr('Token Local', 'Local Token')}</strong>{' '}
                {tr('para parear na porta', 'to pair on port')} <code>23119</code>.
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
                    {copiadoClipper === 'caminho'
                      ? tr('✓ Caminho Copiado', '✓ Path copied')
                      : tr('📋 Copiar Caminho', '📋 Copy path')}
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
                    {copiadoClipper === 'token'
                      ? tr('✓ Token Copiado', '✓ Token copied')
                      : tr('🔑 Copiar Token Local', '🔑 Copy local token')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ABA 2: HISTÓRICO DE VERSÕES (resumo; detalhes no CHANGELOG.md) */}
        {abaAtiva === 'changelog' && (
          <div style={{ maxHeight: 380, overflowY: 'auto', paddingRight: 4 }}>
            {HISTORICO_VERSOES.map((v, i) => (
              <div
                key={v.versao}
                style={{
                  display: 'flex',
                  gap: 12,
                  padding: '10px 2px',
                  borderBottom: '1px solid var(--borda)',
                }}
              >
                <strong
                  style={{
                    minWidth: 52,
                    fontSize: 12.5,
                    color: i === 0 ? 'var(--primaria)' : 'var(--texto-suave)',
                  }}
                >
                  v{v.versao}
                </strong>
                <div style={{ fontSize: 12.5, lineHeight: 1.5 }}>
                  <strong>{tr(...v.titulo)}</strong>
                  <div style={{ color: 'var(--texto-suave)' }}>{tr(...v.resumo)}</div>
                </div>
              </div>
            ))}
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
                      {infoAtualizacao?.temAtualizacao
                        ? tr('NOVA VERSÃO', 'NEW VERSION')
                        : tr('ATUALIZADO', 'UP TO DATE')}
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
                  background: 'var(--bg)',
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
                background: 'var(--bg)',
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
