import React, { useEffect, useMemo, useState } from 'react';
import { Icone, Modal, useAviso, porTeclado } from '../ui.jsx';
import { autoresResumo, ano, semHtml, normalizar, rotuloStatus } from '../../lib/parsers/csl.js';
import { useI18n } from '../../i18n.jsx';
import RiskOfBiasPanel from '../audit/RiskOfBiasPanel.jsx';
import {
  calcularFluxoPrisma2020,
  detectarGruposDuplicados,
  gerarRelatorioPrismaTexto,
  gerarTabelaPrismaMarkdown,
  metricasParaSvg,
} from '../../lib/analysis/prisma2020.mjs';
import {
  normalizarRevisor,
  registrarDecisao,
  filaDoRevisor,
  situacaoConsenso,
  aplicarConsenso,
  listarConflitos,
  resolverConflito,
  revisoresDaBiblioteca,
  kappaCohen,
} from '../../lib/analysis/triagemDupla.mjs';
import {
  encontrarCandidatosAproximados,
  marcarNaoDuplicatas,
  planejarMesclaEmLote,
} from '../../lib/analysis/deduplicacao.mjs';
import { priorizarFila, avaliarParada } from '../../lib/analysis/priorizacao.mjs';

const lerPreferencia = (chave, padrao) => {
  try {
    const v = window.localStorage.getItem(chave);
    return v == null ? padrao : JSON.parse(v);
  } catch {
    return padrao;
  }
};
const gravarPreferencia = (chave, valor) => {
  try {
    window.localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    /* ignora */
  }
};
const ROTULO_DECISAO = { incluir: 'Incluir', excluir: 'Excluir', talvez: 'Talvez' };

// O texto em português é o que fica gravado na referência
const MOTIVOS_EXCLUSAO = [
  ['Fora do escopo / PICO', 'Out of scope / PICO'],
  ['População diferente', 'Different population'],
  ['Intervenção/exposição diferente', 'Different intervention/exposure'],
  [
    'Delineamento inadequado (ex.: revisão narrativa / relato de caso)',
    'Inadequate study design (e.g., narrative review / case report)',
  ],
  ['Idioma ou período fora do critério', 'Language or period outside the criteria'],
  ['Texto completo indisponível', 'Full text not available'],
];

export function WordHubView({
  refs,
  documentos = [],
  estilo,
  estilos,
  idioma,
  onMudarEstilo,
  onRecarregar,
}) {
  const avisar = useAviso();
  const { tr } = useI18n();
  const [infoWord, setInfoWord] = useState(null);
  const [sempreNoTopo, setSempreNoTopo] = useState(false);
  const [nomeDoc, setNomeDoc] = useState(documentos[0]?.titulo || 'Tese / Artigo Principal');
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState('');
  const [usarCampoNativo, setUsarCampoNativo] = useState(true);
  const [mostrarPlugIns, setMostrarPlugIns] = useState(false);
  const [selecionadasComposta, setSelecionadasComposta] = useState(new Set());
  const [extracaoDocx, setExtracaoDocx] = useState(null);
  const [extraindoDocx, setExtraindoDocx] = useState(false);
  const [importandoExtracao, setImportandoExtracao] = useState(false);
  const [instalandoExtensao, setInstalandoExtensao] = useState(false);
  const [atualizandoCampos, setAtualizandoCampos] = useState(false);
  const [avisoTrustVba, setAvisoTrustVba] = useState(false);
  const [filtroStatusLista, setFiltroStatusLista] = useState('todas'); // 'todas' | 'citada' | 'consultada'
  const [mostrarPacoteSubmissao, setMostrarPacoteSubmissao] = useState(false);
  const [exportandoPacote, setExportandoPacote] = useState(false);
  const [opcoesPacote, setOpcoesPacote] = useState({
    limparDocxCego: true,
    incluirPrismaRobSvg: true,
    incluirResumoAuditoria: true,
  });

  const exportarPacoteSubmissaoZip = async () => {
    setExportandoPacote(true);
    try {
      let historico = [];
      try {
        historico = (await window.api.busc?.historico?.()) || [];
      } catch {
        historico = [];
      }
      const totalIdentificadosBases = historico.reduce(
        (acc, h) =>
          acc + Object.values(h.resultados || {}).reduce((s, n) => s + (Number(n) || 0), 0),
        0
      );
      const metricasPrisma = metricasParaSvg(
        calcularFluxoPrisma2020({ refs, totalIdentificadosBases })
      );
      const res = await window.api.word.exportarPacoteSubmissao({
        ...opcoesPacote,
        nomeBase: nomeDoc || 'Manuscrito_Submissao',
        metricasPrisma,
      });
      if (res?.cancelado) return;
      avisar(
        tr(
          '✓ Pacote de submissão gerado ({0} arquivo(s) em .zip)!',
          '✓ Submission package generated ({0} file(s) in .zip)!',
          [res.arquivosIncluidos?.length || 0]
        ),
        'ok'
      );
      setMostrarPacoteSubmissao(false);
    } catch (e) {
      avisar(
        e.message ||
          tr('Erro ao exportar pacote de submissão.', 'Error exporting the submission package.'),
        'erro'
      );
    } finally {
      setExportandoPacote(false);
    }
  };

  const carregarInfoWord = () =>
    window.api.word
      .info()
      .then(setInfoWord)
      .catch(() => {});

  useEffect(() => {
    carregarInfoWord();
  }, []);

  const alternarTopo = async () => {
    const novo = await window.api.word.modoTopo(!sempreNoTopo);
    setSempreNoTopo(novo);
    avisar(
      novo
        ? tr(
            'Janela fixada sempre no topo! Abra o Word ao lado e clique em "Citar no Word".',
            'Window pinned on top! Open Word beside it and click "Cite in Word".'
          )
        : tr('Janela desafixada do topo.', 'Window unpinned.'),
      'info'
    );
  };

  const refsFiltradas = useMemo(() => {
    const q = normalizar(busca);
    return refs
      .filter((r) => r.status !== 'descartada')
      .filter((r) => filtroStatusLista === 'todas' || r.status === filtroStatusLista)
      .filter(
        (r) =>
          !q ||
          normalizar(`${r.csl?.title || ''} ${autoresResumo(r.csl)} ${ano(r.csl)}`).includes(q)
      );
  }, [refs, busca, filtroStatusLista]);

  const toggleSelecaoComposta = (id) => {
    setSelecionadasComposta((ant) => {
      const prox = new Set(ant);
      if (prox.has(id)) prox.delete(id);
      else prox.add(id);
      return prox;
    });
  };

  const citarIdsNoWord = async (ids) => {
    try {
      const docAtual = documentos.find((d) => d.titulo === nomeDoc);
      const idsSync = [...new Set([...(docAtual?.citadasIds || []), ...ids])];
      const res = await window.api.word.inserirCitacaoWordAtivo({
        ids,
        estilo,
        idioma,
        pagina,
        comCampoNativo: usarCampoNativo,
        docId: nomeDoc,
        tituloDoc: nomeDoc,
      });
      await window.api.bib.sincronizarWord({
        docId: nomeDoc,
        titulo: nomeDoc,
        estilo,
        citadasIds: idsSync,
      });
      onRecarregar?.();
      if (res?.injetadoDireto) {
        avisar(
          tr(
            '✓ {0} injetada direto no Word ({1}) {2} + copiada!',
            '✓ {0} inserted straight into Word ({1}) {2} + copied!',
            [
              res.citacaoTexto,
              res.documentoAtivoNome,
              usarCampoNativo ? 'como Campo protegido' : 'no cursor',
            ]
          ),
          'ok'
        );
      } else {
        avisar(
          tr(
            'Copiado: {0} — cole no Word (Ctrl+V). Marcada(s) como Citada!',
            'Copied: {0} — paste into Word (Ctrl+V). Marked as Cited!',
            [res?.citacaoTexto || '']
          ),
          'ok'
        );
      }
      if (ids.length > 1) setSelecionadasComposta(new Set());
    } catch (e) {
      avisar(e.message, 'erro');
    }
  };

  const inserirOuCopiarListaWord = async (escopo) => {
    try {
      const res = await window.api.word.inserirBibliografiaWordAtivo({ escopo, estilo, idioma });
      if (res?.injetadoDireto) {
        avisar(
          tr(
            '✓ {0} ({1} obras) inserida/atualizada direto no Word ({2})!',
            '✓ {0} ({1} works) inserted/updated straight in Word ({2})!',
            [
              escopo === 'citadas' ? 'REFERÊNCIAS' : 'BIBLIOGRAFIA CONSULTADA',
              res.total,
              res.documentoAtivoNome,
            ]
          ),
          'ok'
        );
      } else {
        avisar(
          escopo === 'citadas'
            ? tr(
                'Lista de REFERÊNCIAS ({0} obras citadas) copiada! Cole no fim do Word (Ctrl+V).',
                'REFERENCES list ({0} cited works) copied! Paste it at the end of Word (Ctrl+V).',
                [res.total]
              )
            : tr(
                'Lista de BIBLIOGRAFIA CONSULTADA ({0} obras) copiada! Cole no Word (Ctrl+V).',
                'CONSULTED BIBLIOGRAPHY list ({0} works) copied! Paste it into Word (Ctrl+V).',
                [res.total]
              ),
          'ok'
        );
      }
    } catch (e) {
      avisar(e.message, 'info');
    }
  };

  const abrirExtratorDocx = async () => {
    setExtraindoDocx(true);
    try {
      const res = await window.api.word.extrairReferenciasDocx();
      if (!res) return;
      setExtracaoDocx(res);
      avisar(
        tr(
          'Extraídas {0} obra(s) de "{1}" ({2} nova(s) p/ importar).',
          'Extracted {0} work(s) from "{1}" ({2} new to import).',
          [res.resumo.totalObrasUnicas, res.nomeArquivo, res.resumo.novasParaImportar]
        ),
        'ok'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    } finally {
      setExtraindoDocx(false);
    }
  };

  const importarExtraidasParaBiblioteca = async () => {
    if (!extracaoDocx?.itens?.length) return;
    setImportandoExtracao(true);
    try {
      const res = await window.api.word.importarExtraidas({
        itens: extracaoDocx.itens,
        marcarComoCitada: true,
      });
      await onRecarregar?.();
      const atualizada = await window.api.word.extrairReferenciasDocx(extracaoDocx.caminhoDocx);
      if (atualizada) setExtracaoDocx(atualizada);
      avisar(
        tr(
          '✓ Importação concluída: {0} obra(s) adicionada(s), {1} atualizada(s) como Citada ({2} já estavam na biblioteca).',
          '✓ Import finished: {0} work(s) added, {1} updated to Cited ({2} already in the library).',
          [res.adicionadas, res.atualizadasCitada, res.jaExistentes]
        ),
        'ok'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    } finally {
      setImportandoExtracao(false);
    }
  };

  const instalarExtensaoWord = async () => {
    setInstalandoExtensao(true);
    setAvisoTrustVba(false);
    try {
      const res = await window.api.word.compilarEInstalarDotm();
      await carregarInfoWord();
      if (res?.ok) {
        avisar(
          tr(
            '✓ Extensão "Bibliografia Forense" (.dotm) instalada na pasta STARTUP do Word! Reinicie o Word para ver a aba.',
            '✓ "Bibliografia Forense" add-in (.dotm) installed in Word’s STARTUP folder! Restart Word to see the tab.'
          ),
          'ok'
        );
      } else if (res?.precisaConfiarVba) {
        setAvisoTrustVba(true);
        avisar(res.mensagem, 'info');
      } else {
        avisar(
          res?.mensagem ||
            tr(
              'Não foi possível gerar o .dotm automaticamente.',
              'Could not generate the .dotm automatically.'
            ),
          'erro'
        );
      }
    } catch (e) {
      avisar(e.message, 'erro');
    } finally {
      setInstalandoExtensao(false);
    }
  };

  const importarDotmPronto = async () => {
    try {
      const res = await window.api.word.escolherEInstalarDotm();
      if (!res) return;
      await carregarInfoWord();
      setAvisoTrustVba(false);
      avisar(
        tr(
          '✓ Arquivo .dotm instalado no STARTUP do Word com sucesso!',
          '✓ .dotm file installed in Word’s STARTUP folder!'
        ),
        'ok'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    }
  };

  const removerExtensaoDoWord = async () => {
    try {
      await window.api.word.removerExtensaoWord();
      await carregarInfoWord();
      avisar(
        tr(
          'Extensão removida da pasta STARTUP do Word.',
          'Add-in removed from Word’s STARTUP folder.'
        ),
        'info'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    }
  };

  const atualizarCamposWordAberto = async () => {
    setAtualizandoCampos(true);
    try {
      const res = await window.api.word.atualizarCamposWordAtivo({ estilo, idioma });
      await onRecarregar?.();
      avisar(
        tr(
          '✓ {0} citação(ões) dinâmica(s) e {1} referência(s) atualizadas no Word ({2})!',
          '✓ {0} dynamic citation(s) and {1} reference(s) updated in Word ({2})!',
          [res.totalCamposAtualizados, res.totalReferencias, res.documentoAtivoNome]
        ),
        'ok'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    } finally {
      setAtualizandoCampos(false);
    }
  };

  const alternarAtalhoZotero = async () => {
    try {
      const res = await window.api.word.alternarAtalhoGlobal(!infoWord?.atalhoAtivo);
      await carregarInfoWord();
      avisar(
        res.atalhoAtivo
          ? tr(
              '⌨️ Atalho Zotero Ctrl+Shift+B ativado! Pressione Ctrl+Shift+B dentro do Word para abrir o seletor rápido.',
              '⌨️ Zotero shortcut Ctrl+Shift+B enabled! Press Ctrl+Shift+B inside Word to open the quick picker.'
            )
          : tr('Atalho global Ctrl+Shift+B desativado.', 'Global shortcut Ctrl+Shift+B disabled.'),
        'info'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    }
  };

  const citadasCount = refs.filter((r) => r.status === 'citada').length;
  const consultadasCount = refs.filter((r) => r.status === 'consultada').length;
  const dotmInstalado = Boolean(infoWord?.extensaoDotm?.instaladoNoWord);

  return (
    <div className="central-buscadores">
      <div className="topo-buscadores">
        <div>
          <h2>{tr('Escrever & Citar no Word', 'Write & Cite in Word')}</h2>
          <p className="subtitulo">
            {tr(
              'Enquanto escreve no Word, envie citações para o cursor e gere suas listas finais já formatadas.',
              'While writing in Word, send citations to your cursor and generate formatted reference lists.'
            )}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            className="btn pequeno primario"
            onClick={() => window.api.word.abrirSeletorRapido()}
            title={tr(
              'Abre o Seletor Rápido flutuante sobre o Word (Ctrl+Shift+B)',
              'Open Quick Citation Picker over Word (Ctrl+Shift+B)'
            )}
          >
            {tr('Seletor Rápido', 'Quick Picker')} ({infoWord?.atalhoGlobal || 'Ctrl+Shift+B'})
          </button>
          <button
            className={`btn pequeno ${sempreNoTopo ? 'primario' : 'secundario'}`}
            onClick={alternarTopo}
          >
            <Icone nome="external" tam={13} />{' '}
            {sempreNoTopo
              ? tr('Fixada no Topo', 'Pinned on Top')
              : tr('Fixar ao lado do Word', 'Pin Next to Word')}
          </button>
          <button
            className={`btn pequeno ${mostrarPacoteSubmissao ? 'primario' : 'secundario'}`}
            onClick={() => setMostrarPacoteSubmissao((v) => !v)}
            title={tr(
              'Empacota cópia limpa para revisão cega (.docx), diagramas PRISMA/RoB em SVG e resumo técnico em .zip',
              'Packages blind-review clean .docx, PRISMA/RoB SVG diagrams, and compliance summary in .zip'
            )}
          >
            📦 {tr('Exportar Pacote de Submissão (.zip)', 'Export Submission Package (.zip)')}
          </button>
          <button className="btn pequeno fantasma" onClick={() => setMostrarPlugIns((v) => !v)}>
            {mostrarPlugIns
              ? tr('Ocultar opções', 'Hide options')
              : dotmInstalado
                ? tr('⚙ Extensão Word (Ativa)', '⚙ Word Add-in (Active)')
                : tr('⚙ Configurar Word (.dotm)', '⚙ Word Setup (.dotm)')}
          </button>
        </div>
      </div>

      {/* Resumo visual de 3 passos para entender na hora como usar */}
      <div className="word-passos-inline">
        <span>
          <strong>1.</strong>{' '}
          {tr(
            'Clique em "Citar" em qualquer artigo abaixo (ou use Ctrl+Shift+B) para colar no Word.',
            'Click "Cite" below (or press Ctrl+Shift+B) to insert at Word cursor.'
          )}
        </span>
        <span>
          <strong>2.</strong>{' '}
          {tr(
            'No fim do texto, gere a lista de Referências (Citadas) ou Consultadas.',
            'At the end, insert or copy your Cited References or Consulted Bibliography.'
          )}
        </span>
        <span>
          <strong>3.</strong>{' '}
          {tr(
            'Se trocar de revista, mude a Norma e clique em Atualizar no Word — ou exporte o Pacote de Submissão (.zip) para revisão cega.',
            'Changing journals? Pick a style and click Update Open Word — or export the blind-review Submission Package (.zip).'
          )}
        </span>
      </div>

      {mostrarPacoteSubmissao && (
        <div
          className="bloco-proxy"
          style={{ borderLeft: '4px solid var(--primaria)', marginBottom: 10 }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div>
              <strong>
                📦{' '}
                {tr(
                  'Exportar Pacote de Submissão Editorial (.zip)',
                  'Export Editorial Submission Package (.zip)'
                )}
              </strong>
              <div
                style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8, fontSize: 12.2 }}
              >
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={opcoesPacote.limparDocxCego}
                    onChange={(e) =>
                      setOpcoesPacote((p) => ({ ...p, limparDocxCego: e.target.checked }))
                    }
                  />
                  <span>
                    {tr(
                      'Limpar .docx para revisão cega (texto plano + remover autor)',
                      'Blind-review clean .docx (flatten fields + strip author metadata)'
                    )}
                  </span>
                </label>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={opcoesPacote.incluirPrismaRobSvg}
                    onChange={(e) =>
                      setOpcoesPacote((p) => ({ ...p, incluirPrismaRobSvg: e.target.checked }))
                    }
                  />
                  <span>
                    {tr(
                      'Incluir PRISMA 2020 e RoB 2 / ROBINS-I (SVG)',
                      'Include PRISMA 2020 & RoB 2 / ROBINS-I (SVG)'
                    )}
                  </span>
                </label>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={opcoesPacote.incluirResumoAuditoria}
                    onChange={(e) =>
                      setOpcoesPacote((p) => ({ ...p, incluirResumoAuditoria: e.target.checked }))
                    }
                  />
                  <span>
                    {tr(
                      'Incluir resumo técnico de conformidade',
                      'Include audit compliance summary'
                    )}
                  </span>
                </label>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn pequeno primario"
                onClick={exportarPacoteSubmissaoZip}
                disabled={
                  exportandoPacote ||
                  (!opcoesPacote.limparDocxCego &&
                    !opcoesPacote.incluirPrismaRobSvg &&
                    !opcoesPacote.incluirResumoAuditoria)
                }
              >
                {exportandoPacote
                  ? tr('Gerando .zip…', 'Generating .zip…')
                  : tr('Gerar Pacote (.zip)', 'Generate Package (.zip)')}
              </button>
              <button
                type="button"
                className="btn pequeno fantasma"
                onClick={() => setMostrarPacoteSubmissao(false)}
              >
                {tr('Fechar', 'Close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {mostrarPlugIns && infoWord && (
        <div
          className="bloco-proxy"
          style={{ borderLeft: `4px solid ${dotmInstalado ? '#16a34a' : '#2563eb'}` }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ flex: 1, minWidth: 280 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>
                  {tr(
                    'Extensão Nativa no Word (.dotm) e Opções do Documento',
                    'Native Word Extension (.dotm) & Document Options'
                  )}
                </strong>
                <span
                  className="pill-contagem"
                  style={{
                    background: dotmInstalado ? '#dcfce7' : '#fef3c7',
                    color: dotmInstalado ? '#166534' : '#92400e',
                  }}
                >
                  {dotmInstalado
                    ? tr('✓ Instalada', '✓ Installed')
                    : tr('Não instalada', 'Not installed')}
                </span>
                <span className="pill-contagem" style={{ background: '#f1f5f9', color: '#475569' }}>
                  {tr('Porta local', 'Local port')}: {infoWord?.porta || 23119}
                </span>
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: 'var(--texto-suave)',
                  marginTop: 6,
                  lineHeight: 1.45,
                }}
              >
                • <strong>{tr('Aba no Word:', 'Word Ribbon:')}</strong> {tr('Instala', 'Installs')}{' '}
                <code>Bibliografia.dotm</code> {tr('em', 'in')}{' '}
                <code>{infoWord.pastaStartupWord || '%APPDATA%\\Microsoft\\Word\\STARTUP'}</code>.
                <br />•{' '}
                <strong>
                  {tr('Atalho sem macro', 'Macro-free hotkey')} (
                  <code>{infoWord.atalhoGlobal || 'Ctrl+Shift+B'}</code>):
                </strong>{' '}
                <button
                  type="button"
                  onClick={alternarAtalhoZotero}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--txt-azul)',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                    textDecoration: 'underline',
                  }}
                >
                  {infoWord.atalhoAtivo
                    ? tr('Ativo (clique p/ desativar)', 'Active (click to disable)')
                    : tr('Desativado (clique p/ ativar)', 'Disabled (click to enable)')}
                </button>
              </div>
              <div
                style={{
                  display: 'flex',
                  gap: 12,
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  marginTop: 8,
                }}
              >
                <label className="campo-inline" style={{ fontSize: 12 }}>
                  <span>{tr('Nome do documento:', 'Document name:')}</span>
                  <input
                    value={nomeDoc}
                    onChange={(e) => setNomeDoc(e.target.value)}
                    style={{ padding: '4px 8px' }}
                  />
                </label>
                <label className="campo-inline" style={{ fontSize: 12, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={usarCampoNativo}
                    onChange={(e) => setUsarCampoNativo(e.target.checked)}
                  />
                  <span>
                    {tr(
                      'Inserir como campo dinâmico atualizável no Word',
                      'Insert as dynamic updatable Word field'
                    )}
                  </span>
                </label>
              </div>

              {avisoTrustVba && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '8px 10px',
                    borderRadius: 6,
                    background: '#fffbeb',
                    border: '1px solid #f59e0b',
                    fontSize: 12,
                    color: '#78350f',
                  }}
                >
                  <strong>
                    {tr('Permissão necessária no Word:', 'Permission needed in Word:')}
                  </strong>{' '}
                  {tr(
                    'Acesse Arquivo → Opções → Central de Confiabilidade → Configurações de Macro e marque "Confiar no acesso ao modelo de objeto do projeto do VBA".',
                    'Go to File → Options → Trust Center → Macro Settings and check "Trust access to the VBA project object model".'
                  )}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                className="btn pequeno primario"
                onClick={instalarExtensaoWord}
                disabled={instalandoExtensao}
              >
                {instalandoExtensao
                  ? tr('Gerando .dotm…', 'Generating .dotm…')
                  : dotmInstalado
                    ? tr('Atualizar .dotm', 'Update .dotm')
                    : tr('Instalar no Word (.dotm)', 'Install in Word (.dotm)')}
              </button>
              <button className="btn pequeno secundario" onClick={importarDotmPronto}>
                {tr('Selecionar .dotm pronto', 'Select ready .dotm')}
              </button>
              {dotmInstalado && (
                <button
                  className="btn pequeno fantasma"
                  onClick={removerExtensaoDoWord}
                  style={{ color: 'var(--txt-vermelho)' }}
                >
                  {tr('Remover', 'Remove')}
                </button>
              )}
              <button
                className="btn pequeno fantasma"
                onClick={() => window.api.word.abrirPastaVba()}
              >
                <Icone nome="folder" tam={12} /> VBA
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Barra compacta de norma + ações no Word */}
      <div className="bloco-proxy word-actions-bar">
        <div className="word-controls-grid">
          <label className="campo">
            <span className="campo-rotulo">{tr('Norma das referências', 'Citation style')}</span>
            <select value={estilo} onChange={(e) => onMudarEstilo(e.target.value)}>
              {estilos.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </label>
          <label className="campo">
            <span className="campo-rotulo">
              {tr('Página (para citação direta)', 'Page (optional)')}
            </span>
            <input
              value={pagina}
              onChange={(e) => setPagina(e.target.value)}
              placeholder={tr('Ex.: 45 → (SILVA, 2023, p. 45)', 'e.g. 45')}
            />
          </label>
          <div className="word-action-buttons">
            <button className="btn primario" onClick={() => inserirOuCopiarListaWord('citadas')}>
              <Icone nome="copy" tam={14} /> {tr('Referências Citadas', 'Cited References')} (
              {citadasCount})
            </button>
            <button
              className="btn secundario"
              onClick={() => inserirOuCopiarListaWord('consultadas')}
            >
              <Icone nome="copy" tam={14} /> {tr('Consultadas', 'Consulted')} ({consultadasCount})
            </button>
            <button
              className="btn secundario"
              onClick={atualizarCamposWordAberto}
              disabled={atualizandoCampos}
            >
              {atualizandoCampos
                ? tr('Atualizando…', 'Updating…')
                : tr('Atualizar Word Aberto', 'Update Open Word')}
            </button>
            <button
              className="btn fantasma"
              onClick={abrirExtratorDocx}
              disabled={extraindoDocx}
              title={tr(
                'Importar citações existentes de um arquivo .DOCX',
                'Extract citations from a .DOCX file'
              )}
            >
              {extraindoDocx
                ? tr('Lendo .DOCX…', 'Reading .DOCX…')
                : tr('Ler citações de .DOCX', 'Extract from .DOCX')}
            </button>
          </div>
        </div>
      </div>

      {/* Resultado do Ref-Extractor (Zotero / Mendeley / EndNote / ABNT de qualquer .DOCX) */}
      {extracaoDocx && (
        <div className="bloco-cofre" style={{ borderLeft: '4px solid #0d9488' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 10,
            }}
          >
            <div>
              <strong>
                🔍 {tr('Extrator Reverso de Citações', 'Reverse Citation Extractor')} (
                {extracaoDocx.nomeArquivo})
              </strong>
              <div style={{ fontSize: 12, color: 'var(--texto-suave)', marginTop: 2 }}>
                {tr('Modo:', 'Mode:')}{' '}
                <strong>
                  {extracaoDocx.origemModo === 'campos_dinamicos'
                    ? tr(
                        'Campos Dinâmicos XML (Zotero / Mendeley / EndNote / Bibliografia)',
                        'Dynamic XML Fields (Zotero / Mendeley / EndNote / Bibliografia)'
                      )
                    : tr(
                        'Referências Estáticas (ABNT/Vancouver)',
                        'Static References (ABNT/Vancouver)'
                      )}
                </strong>{' '}
                {tr('· Total:', '· Total:')} <strong>{extracaoDocx.resumo.totalObrasUnicas}</strong>{' '}
                {tr('obra(s)', 'work(s)')} · {tr('Já na biblioteca:', 'Already in library:')}{' '}
                <strong>{extracaoDocx.resumo.jaNaBiblioteca}</strong> · {tr('Novas:', 'New:')}{' '}
                <strong>{extracaoDocx.resumo.novasParaImportar}</strong>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn pequeno primario"
                onClick={importarExtraidasParaBiblioteca}
                disabled={importandoExtracao || !extracaoDocx.itens.length}
              >
                {importandoExtracao
                  ? tr('Importando…', 'Importing…')
                  : `📥 ${tr('Importar / Sincronizar', 'Import / Sync')} (${extracaoDocx.resumo.totalObrasUnicas}) ${tr('como Citadas', 'as Cited')}`}
              </button>
              <button className="btn pequeno fantasma" onClick={() => setExtracaoDocx(null)}>
                {tr('Fechar', 'Close')}
              </button>
            </div>
          </div>

          <div style={{ maxHeight: 230, overflowY: 'auto', display: 'grid', gap: 6 }}>
            {extracaoDocx.itens.map((it) => (
              <div
                key={it.chaveUnica}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '6px 10px',
                  borderRadius: 6,
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: 12.5 }}>
                  <strong>{it.csl?.title || it.textoOriginal}</strong>
                  <div style={{ fontSize: 11.5, color: '#64748b' }}>
                    {it.csl?.author?.[0]?.family ||
                      it.csl?.author?.[0]?.literal ||
                      tr('Autor n/d', 'Author n/a')}{' '}
                    · {it.csl?.issued?.['date-parts']?.[0]?.[0] || tr('s.d.', 'n.d.')} ·{' '}
                    {it.csl?.DOI ? `DOI: ${it.csl.DOI} · ` : ''}
                    {tr('Citada', 'Cited')} {it.ocorrencias}x ({it.origens.join(', ')})
                  </div>
                </div>
                <span
                  className="pill-contagem"
                  style={{
                    background: it.naBiblioteca ? '#dcfce7' : '#fef3c7',
                    color: it.naBiblioteca ? '#166534' : '#92400e',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {it.naBiblioteca
                    ? tr('✓ Na Biblioteca', '✓ In Library')
                    : tr('+ Nova p/ Importar', '+ New to Import')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Lista rápida para citar em 1 clique */}
      <div className="bloco-cofre">
        <div className="barra-lista" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 8 }}>
          <div className="chips-categorias">
            {[
              {
                id: 'todas',
                label: `${tr('Todas', 'All')} (${refs.filter((r) => r.status !== 'descartada').length})`,
              },
              { id: 'citada', label: `${tr('Citadas', 'Cited')} (${citadasCount})` },
              {
                id: 'consultada',
                label: `${tr('Consultadas', 'Consulted')} (${consultadasCount})`,
              },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                className={`chip ${filtroStatusLista === f.id ? 'ativo' : ''}`}
                onClick={() => setFiltroStatusLista(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {selecionadasComposta.size >= 2 && (
              <button
                className="btn pequeno primario"
                onClick={() => citarIdsNoWord([...selecionadasComposta])}
              >
                {tr('Citar', 'Cite')} {selecionadasComposta.size} {tr('juntas', 'together')}
              </button>
            )}
            <input
              style={{
                width: 260,
                padding: '5px 10px',
                borderRadius: 6,
                border: '1px solid var(--borda)',
                background: 'var(--painel)',
                color: 'var(--texto)',
              }}
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={tr(
                'Filtrar por autor, título ou ano…',
                'Filter by author, title, or year…'
              )}
            />
          </div>
        </div>

        <div className="lista-artigos-inline lista-compacta-word">
          {refsFiltradas.map((r) => (
            <div key={r.id} className="item-artigo-inline item-word-compacto">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                <input
                  type="checkbox"
                  checked={selecionadasComposta.has(r.id)}
                  onChange={() => toggleSelecaoComposta(r.id)}
                  title={tr(
                    'Marque 2+ artigos para gerar citação composta única',
                    'Select 2+ items for a combined citation'
                  )}
                />
                <div className="item-artigo-info">
                  <h4>{semHtml(r.csl?.title)}</h4>
                  <div className="sub-meta">
                    <strong>{[autoresResumo(r.csl), ano(r.csl)].filter(Boolean).join(', ')}</strong>
                    {r.csl?.['container-title'] ? ` · ${r.csl['container-title']}` : ''}
                  </div>
                </div>
              </div>
              <div className="item-artigo-acoes">
                <span
                  className="pill-contagem"
                  style={{
                    background:
                      r.status === 'citada'
                        ? '#dcfce7'
                        : r.status === 'consultada'
                          ? '#dbeafe'
                          : '#f1f5f9',
                    color:
                      r.status === 'citada'
                        ? '#166534'
                        : r.status === 'consultada'
                          ? '#1e40af'
                          : '#475569',
                  }}
                >
                  {r.status === 'citada'
                    ? tr('✓ Citada', '✓ Cited')
                    : r.status === 'consultada'
                      ? tr('Consultada', 'Consulted')
                      : tr('A ler', 'To Read')}
                </span>
                <button className="btn pequeno primario" onClick={() => citarIdsNoWord([r.id])}>
                  <Icone nome="copy" tam={12} /> {tr('Citar no Word', 'Cite')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function PrismaAndScreeningView({ refs, onAtualizarRef, onRecarregar }) {
  const avisar = useAviso();
  const { tr, fmtNum } = useI18n();
  const [aba, setAba] = useState('duplicatas'); // 'duplicatas' | 'triagem' | 'prisma'
  const [historicoBuscas, setHistoricoBuscas] = useState([]);
  const [conflitoAberto, setConflitoAberto] = useState(null); // { ref, decisao }
  const [justificativa, setJustificativa] = useState('');
  const [motivoPadrao, setMotivoPadrao] = useState(MOTIVOS_EXCLUSAO[0][0]);
  const [buscaTriagem, setBuscaTriagem] = useState('');
  const [buscaDuplicatas, setBuscaDuplicatas] = useState('');
  const [processandoMescla, setProcessandoMescla] = useState(false);
  const [resumosAbertos, setResumosAbertos] = useState(new Set());
  const [mostrarExplicacaoSeguranca, setMostrarExplicacaoSeguranca] = useState(false);
  // Triagem por dois revisores e priorização (rodada 2)
  const [modoTriagem, setModoTriagemEstado] = useState(() =>
    lerPreferencia('bibliografia.triagem.modo', 'individual')
  );
  const [revisorAtual, setRevisorAtualEstado] = useState(() =>
    lerPreferencia('bibliografia.triagem.revisor', '')
  );
  const [priorizar, setPriorizarEstado] = useState(() =>
    lerPreferencia('bibliografia.triagem.priorizar', true)
  );
  const setModoTriagem = (v) => {
    setModoTriagemEstado(v);
    gravarPreferencia('bibliografia.triagem.modo', v);
  };
  const setRevisorAtual = (v) => {
    setRevisorAtualEstado(v);
    gravarPreferencia('bibliografia.triagem.revisor', v);
  };
  const setPriorizar = (v) => {
    setPriorizarEstado(v);
    gravarPreferencia('bibliografia.triagem.priorizar', v);
  };

  useEffect(() => {
    window.api.busc
      .historico()
      .then(setHistoricoBuscas)
      .catch(() => {});
  }, []);

  // Detector de duplicatas (DOI, PMID ou título idêntico), com grupos sobrepostos unidos
  const gruposDuplicados = useMemo(() => detectarGruposDuplicados(refs), [refs]);

  const mesclarGrupo = async (grupo, principalPersonalizado = null) => {
    try {
      const principal = principalPersonalizado || grupo.principalSugerido || grupo.itens[0];
      const dups = grupo.itens.filter((x) => x.id !== principal.id);
      if (!dups.length) return;

      await window.api.bib.mesclar(
        principal.id,
        dups.map((d) => d.id)
      );
      await onRecarregar();
      avisar(
        tr(
          'Duplicata mesclada! Todos os PDFs, anotações e tags foram transferidos para o registro principal mantido.',
          'Duplicate merged! All PDFs, notes and tags were moved to the main record that was kept.'
        ),
        'ok'
      );
    } catch (e) {
      avisar(tr('Falha ao mesclar grupo: {0}', 'Failed to merge group: {0}', [e.message]), 'erro');
    }
  };

  const mesclarTodasDuplicatas = async () => {
    if (!gruposDuplicados.length) return;
    const plano = planejarMesclaEmLote(gruposDuplicados);
    if (!window.confirm(plano.mensagemConfirmacao)) return;
    setProcessandoMescla(true);
    try {
      let totalMescladas = 0;
      for (const grupo of gruposDuplicados) {
        const principal = grupo.principalSugerido || grupo.itens[0];
        const dups = grupo.itens.filter((x) => x.id !== principal.id);
        if (dups.length > 0) {
          await window.api.bib.mesclar(
            principal.id,
            dups.map((d) => d.id)
          );
          totalMescladas += dups.length;
        }
      }
      await onRecarregar();
      avisar(
        tr(
          'Concluído com sucesso! {0} registros duplicados foram unificados sem nenhuma perda de dados.',
          'Done! {0} duplicate records were merged with no data loss.',
          [totalMescladas]
        ),
        'ok'
      );
    } catch (e) {
      avisar(
        tr('Erro na deduplicação em lote: {0}', 'Batch deduplication error: {0}', [e.message]),
        'erro'
      );
    } finally {
      setProcessandoMescla(false);
    }
  };

  const toggleResumo = (id) => {
    setResumosAbertos((ant) => {
      const n = new Set(ant);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const pendentesTriagem = useMemo(() => {
    const q = normalizar(buscaTriagem);
    return refs
      .filter((r) => r.status === 'a_ler')
      .filter((r) => {
        if (!q) return true;
        const texto = normalizar(
          `${r.csl?.title || ''} ${autoresResumo(r.csl)} ${ano(r.csl)} ${r.csl?.abstract || ''}`
        );
        return texto.includes(q);
      });
  }, [refs, buscaTriagem]);

  const revisorId = useMemo(() => {
    try {
      return normalizarRevisor(revisorAtual);
    } catch {
      return null;
    }
  }, [revisorAtual]);
  const modoDuplo = modoTriagem === 'dupla';

  // Fila do revisor: no modo duplo, esconde registros que ele já decidiu (cegamento)
  const filaTriagem = useMemo(() => {
    if (!modoDuplo) return pendentesTriagem.filter((r) => !r.triagem?.resolucao);
    if (!revisorId) return [];
    const minha = new Set(filaDoRevisor(refs, revisorId).map((r) => r.id));
    return pendentesTriagem.filter((r) => minha.has(r.id));
  }, [modoDuplo, revisorId, refs, pendentesTriagem]);

  const priorizacao = useMemo(
    () => priorizarFila({ refs, revisor: modoDuplo ? revisorId : null, fila: filaTriagem }),
    [refs, modoDuplo, revisorId, filaTriagem]
  );
  const filaOrdenada =
    priorizar && priorizacao.modeloAtivo
      ? priorizacao.ordenados
      : filaTriagem.map((ref) => ({ ref, pontuacao: null, termos: [] }));
  const parada = useMemo(() => avaliarParada({ refs }), [refs]);
  const conflitos = useMemo(() => listarConflitos(refs), [refs]);
  const revisores = useMemo(() => revisoresDaBiblioteca(refs), [refs]);
  const concordancia = useMemo(
    () =>
      revisores.length >= 2
        ? { a: revisores[0], b: revisores[1], ...kappaCohen(refs, revisores[0], revisores[1]) }
        : null,
    [refs, revisores]
  );
  const aguardandoSegundo = useMemo(
    () =>
      refs.filter((r) => r.status === 'a_ler' && situacaoConsenso(r) === 'aguardando_segundo')
        .length,
    [refs]
  );
  const candidatosAproximados = useMemo(() => encontrarCandidatosAproximados(refs), [refs]);

  const decidirTriagem = async (r, decisao, { citar = false } = {}) => {
    const agora = new Date().toISOString();
    const motivo = decisao === 'excluir' ? motivoPadrao : undefined;
    let triagem;
    try {
      if (modoDuplo && !revisorId) throw new Error('Informe o nome do revisor antes de triar.');
      triagem = registrarDecisao(r.triagem, {
        revisor: revisorId || 'revisor-principal',
        decisao,
        motivo,
        em: agora,
      });
    } catch (e) {
      avisar(e.message, 'erro');
      return;
    }
    if (!modoDuplo) {
      const patch = { triagem, triadoEm: agora };
      if (decisao === 'incluir') patch.status = citar ? 'citada' : 'consultada';
      if (decisao === 'excluir')
        Object.assign(patch, {
          status: 'descartada',
          motivoExclusao: motivo,
          faseExclusao: 'triagem',
        });
      await onAtualizarRef(r.id, patch);
      if (decisao === 'excluir')
        avisar(
          `${tr('Artigo excluído:', 'Article excluded:')} "${tr(...(MOTIVOS_EXCLUSAO.find(([m]) => m === motivo) || [motivo]))}"`,
          'info'
        );
      else
        avisar(
          citar
            ? tr('Artigo marcado para citação direta!', 'Article marked for direct citation!')
            : tr(
                'Artigo incluído para leitura do texto completo.',
                'Article included for full-text reading.'
              ),
          'ok'
        );
      return;
    }
    const consenso = aplicarConsenso({ ...r, triagem });
    await onAtualizarRef(r.id, { triagem, ...(consenso || {}) });
    const situacao = situacaoConsenso({ ...r, triagem });
    if (situacao === 'aguardando_segundo')
      avisar(
        tr(
          'Decisão registrada. Aguardando o segundo revisor.',
          'Decision recorded. Waiting for the second reviewer.'
        ),
        'ok'
      );
    else if (situacao === 'conflito')
      avisar(
        tr(
          'Decisões divergentes: o registro foi para a lista de conflitos.',
          'Diverging decisions: the record moved to the conflict list.'
        ),
        'info'
      );
    else
      avisar(
        tr(
          'Os revisores concordaram; a decisão foi aplicada.',
          'Reviewers agreed; the decision was applied.'
        ),
        'ok'
      );
  };

  const abrirConflito = (ref, decisao) => {
    setJustificativa('');
    setConflitoAberto({ ref, decisao });
  };

  const resolverConflitoUi = async () => {
    const { ref: r, decisao } = conflitoAberto;
    setConflitoAberto(null);
    try {
      const patch = resolverConflito(r, {
        decisao,
        motivo: decisao === 'excluir' ? motivoPadrao : undefined,
        por: revisorId || 'revisor-principal',
        justificativa,
      });
      await onAtualizarRef(r.id, patch);
      avisar(tr('Conflito resolvido e registrado.', 'Conflict resolved and recorded.'), 'ok');
    } catch (e) {
      avisar(e.message, 'erro');
    }
  };

  const mesclarPar = async (principal, copia) => {
    try {
      await window.api.bib.mesclar(principal.id, [copia.id]);
      await onRecarregar();
      avisar(
        tr('Par mesclado no registro escolhido.', 'Pair merged into the chosen record.'),
        'ok'
      );
    } catch (e) {
      avisar(tr('Falha ao mesclar: {0}', 'Failed to merge: {0}', [e.message]), 'erro');
    }
  };

  const marcarParDistinto = async (a, b) => {
    try {
      const patches = marcarNaoDuplicatas(a, b);
      await onAtualizarRef(a.id, patches[a.id]);
      await onAtualizarRef(b.id, patches[b.id]);
      avisar(
        tr(
          'Registrado: estes dois registros não são duplicatas.',
          'Recorded: these two records are not duplicates.'
        ),
        'ok'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    }
  };

  // Números do PRISMA 2020 (Page et al., 2021), calculados em src/lib/prisma2020.mjs
  const totalIdentificadosBases = historicoBuscas.reduce(
    (acc, h) => acc + Object.values(h.resultados || {}).reduce((s, n) => s + (Number(n) || 0), 0),
    0
  );
  const fluxoPrisma = useMemo(
    () => calcularFluxoPrisma2020({ refs, totalIdentificadosBases, gruposDuplicados }),
    [refs, totalIdentificadosBases, gruposDuplicados]
  );
  // Relatórios lidos no texto completo que ainda aguardam decisão de inclusão
  const aguardandoElegibilidade = useMemo(
    () =>
      refs.filter(
        (r) =>
          ['consultada', 'citada'].includes(r.status) &&
          !(
            r.incluidaRevisao === true ||
            (r.incluidaRevisao === undefined && r.status === 'citada')
          )
      ),
    [refs]
  );

  const decidirElegibilidade = async (r, decisao) => {
    try {
      if (decisao === 'incluir') {
        await onAtualizarRef(r.id, { incluidaRevisao: true });
      } else if (decisao === 'excluir') {
        await onAtualizarRef(r.id, {
          status: 'descartada',
          faseExclusao: 'texto_completo',
          motivoExclusao: motivoPadrao,
          incluidaRevisao: false,
        });
      } else if (decisao === 'nao_recuperado') {
        await onAtualizarRef(r.id, {
          status: 'descartada',
          faseExclusao: 'nao_recuperado',
          motivoExclusao: 'Texto completo indisponível',
          incluidaRevisao: false,
        });
      }
    } catch (e) {
      avisar(
        tr('Falha ao registrar a decisão: {0}', 'Failed to record the decision: {0}', [e.message]),
        'erro'
      );
    }
  };

  const copiarRelatorioPrisma = () => {
    window.api.sistema.copiarTexto(gerarRelatorioPrismaTexto(fluxoPrisma));
    avisar(
      tr(
        'Resumo PRISMA 2020 copiado para colar no Word!',
        'PRISMA 2020 summary copied, ready to paste into Word!'
      ),
      'ok'
    );
  };

  const copiarTabelaMarkdown = () => {
    window.api.sistema.copiarTexto(gerarTabelaPrismaMarkdown(fluxoPrisma));
    avisar(
      tr('Tabela Markdown do PRISMA 2020 copiada!', 'PRISMA 2020 Markdown table copied!'),
      'ok'
    );
  };

  const gruposFiltrados = useMemo(() => {
    const q = normalizar(buscaDuplicatas);
    if (!q) return gruposDuplicados;
    return gruposDuplicados.filter((g) => {
      const txt = normalizar(
        g.itens
          .map((x) => `${x.csl?.title || ''} ${autoresResumo(x.csl)} ${x.csl?.DOI || ''}`)
          .join(' ')
      );
      return txt.includes(q);
    });
  }, [gruposDuplicados, buscaDuplicatas]);

  return (
    <div className="central-buscadores">
      {/* Topo informativo */}
      <div className="topo-buscadores">
        <div>
          <h2>{tr('Triagem e Fluxo PRISMA 2020', 'PRISMA 2020 Screening & Flow')}</h2>
          <p className="subtitulo">
            {tr(
              'Remova duplicatas sem perder PDFs, faça a triagem de resumos e exporte o fluxograma oficial.',
              'Deduplicate safely, screen abstracts, and export the PRISMA 2020 flowchart.'
            )}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn primario" onClick={copiarRelatorioPrisma}>
            <Icone nome="copy" tam={14} /> {tr('Copiar Relatório (.DOCX)', 'Copy Report (.DOCX)')}
          </button>
          <button className="btn secundario" onClick={copiarTabelaMarkdown}>
            <Icone nome="copy" tam={14} /> {tr('Copiar Tabela Markdown', 'Copy Markdown Table')}
          </button>
        </div>
      </div>

      {/* Stepper visual do fluxo PRISMA */}
      <div className="prisma-passos-banner">
        <div
          className={`prisma-passo-card ${aba === 'duplicatas' ? 'ativo' : ''}`}
          role="button"
          aria-pressed={aba === 'duplicatas'}
          onClick={() => setAba('duplicatas')}
          {...porTeclado(() => setAba('duplicatas'))}
        >
          <strong>1. {tr('Desduplicação Segura', 'Safe Deduplication')}</strong>
          <span>
            {tr(
              'Une cópias sem perder PDFs, anotações ou tags',
              'Merges copies without losing PDFs, notes, or tags'
            )}
          </span>
          <div
            className="prisma-passo-badge"
            style={{
              background: gruposDuplicados.length > 0 ? '#fef3c7' : '#dcfce7',
              color: gruposDuplicados.length > 0 ? '#92400e' : '#166534',
            }}
          >
            {gruposDuplicados.length > 0
              ? `${gruposDuplicados.length} ${tr('grupos duplicados', 'duplicate groups')}`
              : tr('✓ 0 duplicatas exatas', '✓ 0 exact duplicates')}
            {candidatosAproximados.length
              ? ` · ${candidatosAproximados.length} ${tr('semelhantes', 'similar')}`
              : ''}
          </div>
        </div>

        <div
          className={`prisma-passo-card ${aba === 'triagem' ? 'ativo' : ''}`}
          role="button"
          aria-pressed={aba === 'triagem'}
          onClick={() => setAba('triagem')}
          {...porTeclado(() => setAba('triagem'))}
        >
          <strong>2. {tr('Triagem de Títulos e Resumos', 'Title & Abstract Screening')}</strong>
          <span>
            {modoDuplo
              ? tr(
                  'Dois revisores independentes, decisões cegas e kappa de Cohen',
                  "Two independent reviewers, blinded decisions and Cohen's kappa"
                )
              : tr(
                  'Revisor único: inclua ou exclua com motivo',
                  'Single reviewer: include or exclude with reason'
                )}
          </span>
          <div
            className="prisma-passo-badge"
            style={{
              background: pendentesTriagem.length > 0 ? '#dbeafe' : '#f1f5f9',
              color: pendentesTriagem.length > 0 ? '#1e40af' : '#64748b',
            }}
          >
            {pendentesTriagem.length} {tr('pendentes na fila', 'pending in queue')}
            {conflitos.length ? ` · ${conflitos.length} ${tr('conflitos', 'conflicts')}` : ''}
          </div>
        </div>

        <div
          className={`prisma-passo-card ${aba === 'prisma' ? 'ativo' : ''}`}
          role="button"
          aria-pressed={aba === 'prisma'}
          onClick={() => setAba('prisma')}
          {...porTeclado(() => setAba('prisma'))}
        >
          <strong>3. {tr('Fluxograma PRISMA 2020', 'PRISMA 2020 Flowchart')}</strong>
          <span>
            {tr(
              'Diagrama oficial com números consolidados para o artigo',
              'Official diagram with consolidated figures for the paper'
            )}
          </span>
          <div
            className="prisma-passo-badge"
            style={{
              background: '#dcfce7',
              color: '#166534',
            }}
          >
            {fluxoPrisma.incluidos.estudos} {tr('incluídos', 'included')} ·{' '}
            {fluxoPrisma.relatorios.aguardandoDecisao} {tr('aguardando', 'pending')}
          </div>
        </div>

        <div
          className={`prisma-passo-card ${aba === 'rob' ? 'ativo' : ''}`}
          role="button"
          aria-pressed={aba === 'rob'}
          onClick={() => setAba('rob')}
          {...porTeclado(() => setAba('rob'))}
        >
          <strong>
            4. {tr('Risco de Viés (RoB 2 / ROBINS-I)', 'Risk of Bias (RoB 2 / ROBINS-I)')}
          </strong>
          <span>
            {tr(
              'Avaliação Cochrane com revisão humana obrigatória',
              'Cochrane assessment with mandatory human sign-off'
            )}
          </span>
          <div
            className="prisma-passo-badge"
            style={{
              background: '#dbeafe',
              color: '#1e40af',
            }}
          >
            {refs.filter((r) => r.robAssessment).length} {tr('avaliados', 'assessed')}
          </div>
        </div>
      </div>

      {/* ABA 1: DETECTOR DE DUPLICATAS */}
      {aba === 'duplicatas' && (
        <div>
          {/* Banner explicativo sobre o que acontece na mescla */}
          <div className="banner-didatico-prisma">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h4 style={{ margin: 0 }}>
                {tr(
                  'Como funciona a Deduplicação e o que acontece ao Mesclar',
                  'How Deduplication works and what happens when you Merge'
                )}
              </h4>
              <button
                className="btn fantasma pequeno"
                onClick={() => setMostrarExplicacaoSeguranca((v) => !v)}
                style={{ padding: '2px 8px', fontSize: 11 }}
              >
                {mostrarExplicacaoSeguranca
                  ? tr('Recolher explicação', 'Collapse explanation')
                  : tr('Entender o que acontece', 'See what happens')}
              </button>
            </div>

            {mostrarExplicacaoSeguranca && (
              <div style={{ marginTop: 8 }}>
                <p style={{ margin: '0 0 6px' }}>
                  <strong>
                    {tr(
                      'Por que o sistema sugere mesclar?',
                      'Why does the system suggest merging?'
                    )}
                  </strong>{' '}
                  {tr(
                    'Artigos importados de diferentes bases (ex.: PubMed, SciELO, Crossref) frequentemente possuem o mesmo identificador digital (DOI), código PubMed (PMID) ou título idêntico. O sistema detecta essas repetições automaticamente.',
                    'Articles imported from different databases (e.g., PubMed, SciELO, Crossref) often share the same DOI, PubMed ID (PMID), or identical title. The system detects these duplicates automatically.'
                  )}
                </p>
                <strong>
                  {tr(
                    'O que acontece ao clicar em "Mesclar":',
                    'What happens when clicking "Merge":'
                  )}
                </strong>
                <ul>
                  <li>
                    <strong>{tr('Zero perda de PDFs:', 'Zero PDF loss:')}</strong>{' '}
                    {tr(
                      'Se qualquer um dos registros possuir PDF anexo, ele é preservado e associado à obra definitiva mantida.',
                      'If any record has an attached PDF, it is preserved and linked to the retained master work.'
                    )}
                  </li>
                  <li>
                    <strong>
                      {tr('Unificação de Notas e Etiquetas:', 'Unified Notes & Tags:')}
                    </strong>{' '}
                    {tr(
                      'Suas anotações de leitura e tags de ambos os registros são unidas e concatenadas, nunca apagadas.',
                      'Your reading notes and tags from both records are merged and concatenated, never deleted.'
                    )}
                  </li>
                  <li>
                    <strong>
                      {tr('Preservação do Status Mais Avançado:', 'Highest Status Preserved:')}
                    </strong>{' '}
                    {tr(
                      'Se uma cópia estava como "A ler" e a outra já foi marcada como "Consultada" ou "Citada", o status ativo é mantido.',
                      'If one copy was "To Read" and another was "Consulted" or "Cited", the active status is preserved.'
                    )}
                  </li>
                  <li>
                    <strong>{tr('Enriquecimento de Metadados:', 'Metadata Enrichment:')}</strong>{' '}
                    {tr(
                      'Campos vazios em um registro (resumo, volume, páginas, periódico) são completados a partir do outro.',
                      'Missing fields in one record (abstract, volume, pages, journal) are filled from the other.'
                    )}
                  </li>
                  <li>
                    <strong>{tr('Exclusão limpa:', 'Clean removal:')}</strong>{' '}
                    {tr(
                      'Apenas o arquivo JSON redundante é removido do disco, mantendo seu catálogo limpo e exato.',
                      'Only the redundant JSON file is removed from disk, keeping your catalog clean and accurate.'
                    )}
                  </li>
                </ul>
              </div>
            )}
          </div>

          {gruposDuplicados.length === 0 ? (
            <div className="bloco-painel" style={{ textAlign: 'center', padding: '36px 20px' }}>
              <div
                style={{
                  fontSize: 24,
                  fontWeight: 700,
                  color: 'var(--txt-verde)',
                  marginBottom: 8,
                }}
              >
                ✓
              </div>
              <h3 style={{ margin: '0 0 6px', color: 'var(--txt-verde)' }}>
                {tr('Nenhuma duplicata detectada', 'No duplicates detected')}
              </h3>
              <p
                style={{
                  color: 'var(--texto-suave)',
                  maxWidth: 520,
                  margin: '0 auto',
                  fontSize: 13,
                }}
              >
                {tr(
                  'Todos os registros da sua biblioteca possuem DOIs, PMIDs e títulos únicos. Você pode prosseguir com segurança para a fase de Triagem Rápida ou consultar o Fluxograma PRISMA 2020.',
                  'All records in your library have unique DOIs, PMIDs, and titles. You can safely proceed to Abstract Screening or inspect the PRISMA 2020 Flowchart.'
                )}
              </p>
            </div>
          ) : (
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 10,
                  marginBottom: 14,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <input
                    style={{
                      width: 320,
                      padding: '6px 12px',
                      borderRadius: 6,
                      border: '1px solid var(--borda)',
                    }}
                    value={buscaDuplicatas}
                    onChange={(e) => setBuscaDuplicatas(e.target.value)}
                    placeholder={tr(
                      'Filtrar duplicatas por título, autor ou DOI…',
                      'Filter duplicates by title, author, or DOI…'
                    )}
                  />
                  <span style={{ fontSize: 12.5, color: 'var(--texto-suave)' }}>
                    {tr('Exibindo', 'Showing')} {gruposFiltrados.length} {tr('de', 'of')}{' '}
                    {gruposDuplicados.length} {tr('grupos', 'groups')}
                  </span>
                </div>

                <button
                  className="btn primario"
                  onClick={mesclarTodasDuplicatas}
                  disabled={processandoMescla}
                >
                  ⚡{' '}
                  {processandoMescla
                    ? tr('Mesclando...', 'Merging...')
                    : `${tr('Mesclar os', 'Merge all')} ${gruposDuplicados.length} ${tr('grupos exatos (pede confirmação)', 'exact groups (asks for confirmation)')}`}
                </button>
              </div>

              {gruposFiltrados.map((g, i) => {
                const principal = g.principalSugerido;
                const criterioBadge =
                  g.criterioTipo === 'doi'
                    ? `🎯 ${tr('DOI Idêntico:', 'Identical DOI:')} ${g.criterioValor}`
                    : g.criterioTipo === 'pmid'
                      ? `🧬 ${tr('PMID Idêntico:', 'Identical PMID:')} ${g.criterioValor}`
                      : `🔤 ${tr('Título Praticamente Idêntico', 'Nearly Identical Title')}`;

                return (
                  <div key={g.id} className="card-duplicata-grupo">
                    <div className="card-duplicata-cabecalho">
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
                      >
                        <span className="badge-criterio">{criterioBadge}</span>
                        <strong style={{ fontSize: 13.5 }}>
                          {tr('Grupo', 'Group')} #{i + 1}: {semHtml(principal.csl?.title)}
                        </strong>
                      </div>
                      <button
                        className="btn pequeno primario"
                        onClick={() => mesclarGrupo(g, principal)}
                        disabled={processandoMescla}
                      >
                        ✓ {tr('Mesclar', 'Merge')} {g.itens.length}{' '}
                        {tr('cópias (Manter o mais completo)', 'copies (Keep most complete)')}
                      </button>
                    </div>

                    <div className="card-duplicata-lista">
                      {g.itens.map((r, idx) => {
                        const ehPrincipal = r.id === principal.id;
                        return (
                          <div
                            key={r.id}
                            className={`card-duplicata-item ${ehPrincipal ? 'principal' : ''}`}
                          >
                            <div style={{ flex: 1 }}>
                              <div
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  marginBottom: 4,
                                  flexWrap: 'wrap',
                                }}
                              >
                                <span
                                  className="pill-contagem"
                                  style={{
                                    background: ehPrincipal ? '#dcfce7' : '#f1f5f9',
                                    color: ehPrincipal ? '#166534' : '#64748b',
                                    fontWeight: ehPrincipal ? 700 : 500,
                                  }}
                                >
                                  {ehPrincipal
                                    ? tr(
                                        '⭐ Principal Recomendado (Mais Completo)',
                                        '⭐ Recommended Primary (Most Complete)'
                                      )
                                    : `${tr('Cópia redundante', 'Redundant copy')} #${idx}`}
                                </span>
                                <code style={{ fontSize: 11, color: '#64748b' }}>{r.id}.json</code>
                                <span
                                  className="pill-contagem"
                                  style={{
                                    background:
                                      r.status === 'citada'
                                        ? '#dcfce7'
                                        : r.status === 'consultada'
                                          ? '#dbeafe'
                                          : '#f1f5f9',
                                    color:
                                      r.status === 'citada'
                                        ? '#166534'
                                        : r.status === 'consultada'
                                          ? '#1e40af'
                                          : '#475569',
                                  }}
                                >
                                  {tr('Status:', 'Status:')}{' '}
                                  {r.status === 'citada'
                                    ? tr('✓ Citada', '✓ Cited')
                                    : r.status === 'consultada'
                                      ? tr('Consultada', 'Consulted')
                                      : tr('A ler', 'To Read')}
                                </span>
                                {r.pdf ? (
                                  <span
                                    className="pill-contagem"
                                    style={{ background: '#e0f2fe', color: '#0369a1' }}
                                  >
                                    📄 {tr('PDF Anexo', 'Attached PDF')}
                                  </span>
                                ) : (
                                  <span
                                    className="pill-contagem"
                                    style={{ background: 'var(--bg)', color: 'var(--texto-suave)' }}
                                  >
                                    {tr('Sem PDF', 'No PDF')}
                                  </span>
                                )}
                                {r.notas && (
                                  <span
                                    className="pill-contagem"
                                    style={{ background: '#fef3c7', color: '#92400e' }}
                                  >
                                    📝 {tr('Com Anotações', 'With Notes')}
                                  </span>
                                )}
                              </div>

                              <div style={{ fontSize: 13, fontWeight: 600 }}>
                                {semHtml(r.csl?.title)}
                              </div>
                              <div
                                style={{
                                  fontSize: 11.5,
                                  color: 'var(--texto-suave)',
                                  marginTop: 2,
                                }}
                              >
                                {[
                                  autoresResumo(r.csl),
                                  ano(r.csl),
                                  r.csl?.['container-title'],
                                  r.csl?.DOI ? `DOI: ${r.csl.DOI}` : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </div>

                            {!ehPrincipal && (
                              <button
                                className="btn fantasma pequeno"
                                onClick={() => mesclarGrupo(g, r)}
                                title={tr(
                                  'Define este registro como o principal a ser mantido em vez do sugerido automaticamente',
                                  'Set this record as the primary record to retain instead of the auto-suggested one'
                                )}
                                style={{ fontSize: 11, whiteSpace: 'nowrap' }}
                              >
                                {tr('Manter este em vez do outro', 'Keep this one instead')}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Nível 2: possíveis duplicatas por similaridade, sempre com revisão humana */}
          <div className="bloco-painel" style={{ marginTop: 18 }}>
            <h4 style={{ margin: '0 0 4px' }}>
              {tr('Possíveis duplicatas por similaridade', 'Possible duplicates by similarity')} (
              {candidatosAproximados.length})
            </h4>
            <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--texto-suave)' }}>
              {tr(
                'Pares sem DOI, PMID ou título idênticos, mas com título, primeiro autor, ano, páginas e periódico parecidos. Nada é mesclado sem a sua decisão, e estes pares nunca entram na mescla em lote.',
                'Pairs without identical DOI, PMID or title, but with similar title, first author, year, pages and journal. Nothing is merged without your decision, and these pairs never enter the batch merge.'
              )}
            </p>
            {candidatosAproximados.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--txt-verde)' }}>
                ✓ {tr('Nenhum par semelhante encontrado.', 'No similar pairs found.')}
              </div>
            ) : (
              candidatosAproximados.slice(0, 50).map((par) => (
                <div key={`${par.a.id}|${par.b.id}`} className="card-duplicata-grupo">
                  <div className="card-duplicata-cabecalho">
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
                    >
                      <span className="badge-criterio">
                        {tr('Similaridade', 'Similarity')} {Math.round(par.score * 100)}%
                      </span>
                      <span style={{ fontSize: 11.5, color: 'var(--texto-suave)' }}>
                        {Object.entries(par.componentes)
                          .map(([k, v]) => `${k} ${Math.round(v * 100)}%`)
                          .join(' · ')}
                        {par.alertas.length
                          ? ` · ${tr('alertas', 'warnings')}: ${par.alertas.join(', ')}`
                          : ''}
                      </span>
                    </div>
                  </div>
                  <div className="card-duplicata-lista">
                    {[par.a, par.b].map((r) => (
                      <div key={r.id} className="card-duplicata-item">
                        <div style={{ flex: 1 }}>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>
                            {semHtml(r.csl?.title)}
                          </div>
                          <div
                            style={{ fontSize: 11.5, color: 'var(--texto-suave)', marginTop: 2 }}
                          >
                            {[
                              autoresResumo(r.csl),
                              ano(r.csl),
                              r.csl?.['container-title'],
                              r.csl?.page ? `p. ${r.csl.page}` : '',
                              r.csl?.DOI ? `DOI: ${r.csl.DOI}` : '',
                              r.pdf ? 'PDF' : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    <button
                      className="btn pequeno primario"
                      onClick={() => mesclarPar(par.a, par.b)}
                    >
                      {tr('Mesclar mantendo o 1º', 'Merge keeping 1st')}
                    </button>
                    <button
                      className="btn pequeno secundario"
                      onClick={() => mesclarPar(par.b, par.a)}
                    >
                      {tr('Mesclar mantendo o 2º', 'Merge keeping 2nd')}
                    </button>
                    <button
                      className="btn pequeno fantasma"
                      onClick={() => marcarParDistinto(par.a, par.b)}
                    >
                      {tr('Não são duplicatas', 'Not duplicates')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ABA 2: TRIAGEM DE TÍTULOS E RESUMOS */}
      {aba === 'triagem' && (
        <div>
          <div className="banner-didatico-prisma">
            <h4 style={{ margin: '0 0 4px' }}>
              📋 {tr('Triagem de título e resumo', 'Title and abstract screening')}
            </h4>
            <p style={{ margin: 0 }}>
              {modoDuplo
                ? tr(
                    'Modo com dois revisores: cada pessoa informa o próprio nome e decide sem ver a decisão da outra. Quando as duas concordam, a decisão é aplicada; divergências e "Talvez" vão para a lista de conflitos, resolvida por consenso ou por um terceiro revisor. O cegamento vale na interface: quem abre os arquivos da biblioteca consegue ler as decisões gravadas.',
                    'Two-reviewer mode: each person enters their own name and decides without seeing the other decision. When both agree, the decision is applied; disagreements and "Maybe" go to the conflict list, resolved by consensus or a third reviewer. Blinding applies in the interface: anyone opening the library files can read the stored decisions.'
                  )
                : tr(
                    'Modo de revisor único. Clique em "Incluir" para aprovar para leitura do texto completo, "Incluir e citar" se já for usar na escrita, ou "Excluir" com o motivo selecionado. Para uma revisão sistemática com dois revisores independentes, ative o modo com dois revisores abaixo.',
                    'Single-reviewer mode. Click "Include" to approve for full-text reading, "Include & cite" if you will cite it, or "Exclude" with the selected reason. For a systematic review with two independent reviewers, enable two-reviewer mode below.'
                  )}
            </p>
          </div>

          <div
            className="bloco-painel"
            style={{
              display: 'flex',
              gap: 16,
              flexWrap: 'wrap',
              alignItems: 'center',
              marginBottom: 12,
            }}
          >
            <label className="campo-inline" style={{ margin: 0 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{tr('Modo:', 'Mode:')}</span>
              <select
                value={modoTriagem}
                onChange={(e) => setModoTriagem(e.target.value)}
                style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--borda)' }}
              >
                <option value="individual">{tr('Revisor único', 'Single reviewer')}</option>
                <option value="dupla">
                  {tr('Dois revisores independentes', 'Two independent reviewers')}
                </option>
              </select>
            </label>
            <label className="campo-inline" style={{ margin: 0 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>{tr('Revisor:', 'Reviewer:')}</span>
              <input
                value={revisorAtual}
                onChange={(e) => setRevisorAtual(e.target.value)}
                placeholder={tr('Seu nome', 'Your name')}
                style={{
                  width: 160,
                  padding: '4px 8px',
                  borderRadius: 6,
                  border: `1px solid ${modoDuplo && !revisorId ? '#dc2626' : 'var(--borda)'}`,
                }}
              />
            </label>
            <label className="campo-inline" style={{ margin: 0, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={priorizar}
                onChange={(e) => setPriorizar(e.target.checked)}
              />
              <span style={{ fontSize: 12 }}>
                {tr(
                  'Ordenar por relevância provável (aprendizado ativo local)',
                  'Sort by likely relevance (local active learning)'
                )}
              </span>
            </label>
            <span style={{ fontSize: 11.5, color: 'var(--texto-suave)', flexBasis: '100%' }}>
              {priorizar
                ? priorizacao.motivo
                : tr('Ordem original da biblioteca.', 'Original library order.')}{' '}
              {tr(
                'A ordenação nunca inclui nem exclui registros sozinha.',
                'Sorting never includes or excludes records by itself.'
              )}
            </span>
            {modoDuplo && aguardandoSegundo > 0 && (
              <span style={{ fontSize: 11.5, color: 'var(--txt-azul)', flexBasis: '100%' }}>
                {aguardandoSegundo}{' '}
                {tr(
                  'registro(s) aguardando o segundo revisor.',
                  'record(s) waiting for the second reviewer.'
                )}
              </span>
            )}
          </div>

          {parada.atingido && (
            <div
              className="bloco-painel"
              style={{ borderLeft: '4px solid #d97706', marginBottom: 12, fontSize: 12.5 }}
            >
              <strong>{tr('Critério de parada sugerido', 'Suggested stopping criterion')}:</strong>{' '}
              {parada.mensagem}
            </div>
          )}

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <input
                style={{
                  width: 340,
                  padding: '6px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--borda)',
                }}
                value={buscaTriagem}
                onChange={(e) => setBuscaTriagem(e.target.value)}
                placeholder={tr(
                  'Buscar por termo no título, autor ou resumo…',
                  'Search by term in title, author, or abstract…'
                )}
              />
              <span style={{ fontSize: 12.5, color: 'var(--texto-suave)' }}>
                {pendentesTriagem.length}{' '}
                {tr('artigos aguardando triagem', 'papers awaiting screening')}
              </span>
            </div>

            <label className="campo-inline" style={{ margin: 0 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                {tr('Motivo padrão ao Excluir:', 'Default Exclusion Reason:')}
              </span>
              <select
                value={motivoPadrao}
                onChange={(e) => setMotivoPadrao(e.target.value)}
                style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--borda)' }}
              >
                {MOTIVOS_EXCLUSAO.map(([m, en]) => (
                  <option key={m} value={m}>
                    {tr(m, en)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {modoDuplo && !revisorId ? (
            <div
              className="bloco-painel"
              style={{
                textAlign: 'center',
                padding: '28px 20px',
                color: 'var(--txt-vermelho)',
                fontSize: 13,
              }}
            >
              {tr(
                'Informe o nome do revisor para abrir a sua fila de triagem.',
                'Enter the reviewer name to open your screening queue.'
              )}
            </div>
          ) : filaOrdenada.length === 0 ? (
            <div className="bloco-painel" style={{ textAlign: 'center', padding: '36px 20px' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
              <h3 style={{ margin: '0 0 6px', color: 'var(--txt-verde)' }}>
                {tr('Fila de triagem vazia', 'Screening queue empty')}
              </h3>
              <p
                style={{
                  color: 'var(--texto-suave)',
                  maxWidth: 500,
                  margin: '0 auto',
                  fontSize: 13,
                }}
              >
                {modoDuplo
                  ? tr(
                      'Você já decidiu todos os registros pendentes. Confira abaixo os conflitos e a concordância entre revisores.',
                      'You have decided all pending records. Check conflicts and inter-rater agreement below.'
                    )
                  : tr(
                      'Todos os registros da biblioteca já foram triados.',
                      'All library records have been screened.'
                    )}
              </p>
            </div>
          ) : (
            <div className="lista-artigos-inline">
              {filaOrdenada.map(({ ref: r, pontuacao, termos }) => {
                const temResumo = Boolean(r.csl?.abstract);
                const aberto = resumosAbertos.has(r.id);
                return (
                  <div key={r.id} className="card-historico">
                    <div className="card-historico-topo">
                      <div style={{ flex: 1, paddingRight: 10 }}>
                        <h4 style={{ margin: '0 0 4px 0', fontSize: 14 }}>
                          {semHtml(r.csl?.title)}
                        </h4>
                        <div className="sub-meta">
                          {[
                            autoresResumo(r.csl),
                            ano(r.csl),
                            r.csl?.['container-title'],
                            r.csl?.DOI ? `DOI: ${r.csl.DOI}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                        {pontuacao != null && (
                          <div
                            style={{ fontSize: 11, color: 'var(--txt-azul)', marginTop: 3 }}
                            title={tr(
                              'Estimativa do modelo local; não é decisão.',
                              'Local model estimate; not a decision.'
                            )}
                          >
                            {tr('Relevância estimada', 'Estimated relevance')}:{' '}
                            {Math.round(pontuacao * 100)}%
                            {termos.length
                              ? ` · ${tr('termos', 'terms')}: ${termos.join(', ')}`
                              : ''}
                          </div>
                        )}
                      </div>
                      <div
                        className="item-artigo-acoes"
                        style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
                      >
                        <button
                          className="btn pequeno primario"
                          onClick={() => decidirTriagem(r, 'incluir')}
                        >
                          ✓ {tr('Incluir', 'Include')}
                        </button>
                        {modoDuplo ? (
                          <button
                            className="btn pequeno secundario"
                            onClick={() => decidirTriagem(r, 'talvez')}
                          >
                            ? {tr('Talvez', 'Maybe')}
                          </button>
                        ) : (
                          <button
                            className="btn pequeno secundario"
                            onClick={() => decidirTriagem(r, 'incluir', { citar: true })}
                          >
                            ★ {tr('Incluir e citar', 'Include & cite')}
                          </button>
                        )}
                        <button
                          className="btn pequeno perigo"
                          onClick={() => decidirTriagem(r, 'excluir')}
                          title={`${tr('Exclui registrando o motivo:', 'Exclude recording reason:')} "${motivoPadrao}"`}
                        >
                          ✕ {tr('Excluir', 'Exclude')} ({motivoPadrao.split(' ')[0]}…)
                        </button>
                      </div>
                    </div>
                    {temResumo && (
                      <div style={{ marginTop: 8 }}>
                        <p
                          style={{
                            margin: 0,
                            fontSize: 12.5,
                            lineHeight: 1.5,
                            color: 'var(--texto)',
                            display: aberto ? 'block' : '-webkit-box',
                            WebkitLineClamp: aberto ? 'unset' : 3,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {r.csl.abstract}
                        </p>
                        <button
                          className="btn fantasma pequeno"
                          onClick={() => toggleResumo(r.id)}
                          style={{
                            padding: '2px 0',
                            fontSize: 11,
                            color: 'var(--txt-azul)',
                            marginTop: 3,
                          }}
                        >
                          {aberto
                            ? tr('▲ Recolher Resumo', '▲ Collapse Abstract')
                            : tr('▼ Ler Resumo Completo', '▼ Read Full Abstract')}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Conflitos entre revisores e concordância (kappa de Cohen) */}
          {(modoDuplo || conflitos.length > 0 || concordancia) && (
            <div className="bloco-painel" style={{ marginTop: 18 }}>
              <h4 style={{ margin: '0 0 4px' }}>
                {tr('Conflitos entre revisores', 'Reviewer conflicts')} ({conflitos.length})
              </h4>
              {concordancia && (
                <p style={{ margin: '0 0 10px', fontSize: 12.5 }}>
                  {tr('Concordância', 'Agreement')} {concordancia.a} × {concordancia.b}: n ={' '}
                  {concordancia.n}
                  {concordancia.n > 0 && (
                    <>
                      {' · '}
                      {tr('observada', 'observed')}{' '}
                      {Math.round(concordancia.concordanciaObservada * 100)}%{' · '}
                      {tr('kappa de Cohen =', 'Cohen’s kappa =')}{' '}
                      {concordancia.kappa == null
                        ? tr('indefinido', 'undefined')
                        : concordancia.kappa.toFixed(2)}{' '}
                      ({concordancia.interpretacao})
                    </>
                  )}
                  {revisores.length > 2
                    ? ` · ${tr('mostrando os dois primeiros revisores', 'showing the first two reviewers')}`
                    : ''}
                </p>
              )}
              {conflitos.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--txt-verde)' }}>
                  ✓ {tr('Nenhum conflito pendente.', 'No pending conflicts.')}
                </div>
              ) : (
                <div className="lista-artigos-inline">
                  {conflitos.map((r) => (
                    <div key={r.id} className="card-historico">
                      <div className="card-historico-topo">
                        <div style={{ flex: 1, paddingRight: 10 }}>
                          <h4 style={{ margin: '0 0 4px 0', fontSize: 14 }}>
                            {semHtml(r.csl?.title)}
                          </h4>
                          <div className="sub-meta">
                            {Object.entries(r.triagem?.decisoes || {})
                              .map(
                                ([rev, d]) =>
                                  `${rev}: ${ROTULO_DECISAO[d.decisao] || d.decisao}${d.motivo ? ` (${d.motivo})` : ''}`
                              )
                              .join(' · ')}
                          </div>
                        </div>
                        <div
                          className="item-artigo-acoes"
                          style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
                        >
                          <button
                            className="btn pequeno primario"
                            onClick={() => abrirConflito(r, 'incluir')}
                          >
                            {tr('Resolver: incluir', 'Resolve: include')}
                          </button>
                          <button
                            className="btn pequeno perigo"
                            onClick={() => abrirConflito(r, 'excluir')}
                          >
                            {tr('Resolver: excluir', 'Resolve: exclude')} (
                            {motivoPadrao.split(' ')[0]}…)
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Elegibilidade: decisão sobre o texto completo (PRISMA 2020) */}
          <div className="bloco-painel" style={{ marginTop: 18 }}>
            <h4 style={{ margin: '0 0 4px' }}>
              {tr('Avaliação do texto completo', 'Full-text assessment')} (
              {aguardandoElegibilidade.length})
            </h4>
            <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--texto-suave)' }}>
              {tr(
                'Registros aprovados na triagem que ainda aguardam decisão. Inclua o estudo na revisão, exclua com o motivo selecionado acima ou registre que o texto completo não foi recuperado. Citar no manuscrito não equivale a incluir na revisão.',
                'Records that passed screening and still await a decision. Include the study in the review, exclude it with the reason selected above, or record that the full text could not be retrieved. Citing in the manuscript is not the same as including in the review.'
              )}
            </p>
            {aguardandoElegibilidade.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--txt-verde)' }}>
                ✓ {tr('Nenhum relatório aguardando decisão.', 'No reports awaiting a decision.')}
              </div>
            ) : (
              <div className="lista-artigos-inline">
                {aguardandoElegibilidade.map((r) => (
                  <div key={r.id} className="card-historico">
                    <div className="card-historico-topo">
                      <div style={{ flex: 1, paddingRight: 10 }}>
                        <h4 style={{ margin: '0 0 4px 0', fontSize: 14 }}>
                          {semHtml(r.csl?.title)}
                        </h4>
                        <div className="sub-meta">
                          {[
                            autoresResumo(r.csl),
                            ano(r.csl),
                            rotuloStatus(r.status, tr),
                            r.pdf ? 'PDF' : tr('sem PDF', 'no PDF'),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </div>
                      <div
                        className="item-artigo-acoes"
                        style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
                      >
                        <button
                          className="btn pequeno primario"
                          onClick={() => decidirElegibilidade(r, 'incluir')}
                        >
                          ✓ {tr('Incluir na revisão', 'Include in review')}
                        </button>
                        <button
                          className="btn pequeno perigo"
                          onClick={() => decidirElegibilidade(r, 'excluir')}
                          title={`${tr('Exclui registrando o motivo:', 'Exclude recording reason:')} "${motivoPadrao}"`}
                        >
                          ✕ {tr('Excluir (texto completo)', 'Exclude (full text)')}
                        </button>
                        <button
                          className="btn pequeno secundario"
                          onClick={() => decidirElegibilidade(r, 'nao_recuperado')}
                        >
                          {tr('Não recuperado', 'Not retrieved')}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 3: FLUXOGRAMA PRISMA 2020 */}
      {aba === 'prisma' && (
        <div>
          <div className="banner-didatico-prisma">
            <h4 style={{ margin: '0 0 4px' }}>
              📊{' '}
              {tr(
                'Fluxograma PRISMA 2020 (Page et al., 2021)',
                'PRISMA 2020 Flow Diagram (Page et al., 2021)'
              )}
            </h4>
            <p style={{ margin: 0 }}>
              {tr(
                'Modelo para revisões novas com buscas em bases e registros: Identificação, Triagem e Incluídos. Use os botões no topo para copiar o relatório quantitativo para o Word ou Markdown.',
                'Template for new reviews searching databases and registers: Identification, Screening and Included. Use the top buttons to copy the quantitative report into Word or Markdown.'
              )}
            </p>
          </div>

          {fluxoPrisma.avisos.length > 0 && (
            <div
              className="bloco-painel"
              style={{ borderLeft: '4px solid #d97706', marginBottom: 12 }}
            >
              <strong style={{ fontSize: 13 }}>
                {tr('Pendências que afetam os números', 'Pending items affecting the counts')}
              </strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12.5 }}>
                {fluxoPrisma.avisos.map((a) => (
                  <li key={a.codigo}>{a.mensagem}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="prisma-diagrama">
            {/* IDENTIFICAÇÃO */}
            <div
              style={{
                width: '100%',
                textAlign: 'center',
                fontWeight: 700,
                fontSize: 13,
                color: 'var(--txt-azul)',
                textTransform: 'uppercase',
                letterSpacing: 0.5,
              }}
            >
              {tr('Identificação', 'Identification')}
            </div>
            <div className="prisma-etapa-linha">
              <div className="prisma-caixa">
                <h5>
                  {tr(
                    'Registros identificados em bases e registros',
                    'Records identified from databases and registers'
                  )}
                </h5>
                <div className="prisma-numero">
                  {fmtNum(fluxoPrisma.identificacao.registrosIdentificados)}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--texto-suave)', marginTop: 4 }}>
                  {fluxoPrisma.identificacao.fonteContagem === 'historico'
                    ? tr('Soma do histórico de buscas', 'Sum of search history')
                    : tr(
                        'Biblioteca + duplicatas removidas (sem histórico de buscas)',
                        'Library + removed duplicates (no search history)'
                      )}
                </div>
              </div>
              <div className="prisma-seta-lado">➔</div>
              <div className="prisma-caixa exclusao">
                <h5>
                  {tr(
                    'Registros removidos antes da triagem: duplicatas',
                    'Records removed before screening: duplicates'
                  )}
                </h5>
                <div className="prisma-numero">{fluxoPrisma.identificacao.duplicatasRemovidas}</div>
                <div style={{ fontSize: 11.5, color: 'var(--texto-suave)', marginTop: 4 }}>
                  {fluxoPrisma.identificacao.duplicatasPendentes === 0
                    ? tr('✓ Nenhuma duplicata pendente', '✓ No pending duplicates')
                    : `${fluxoPrisma.identificacao.duplicatasPendentes} ${tr('registro(s) aguardando mescla na Aba 1', 'record(s) awaiting merge in Tab 1')}`}
                </div>
              </div>
            </div>

            <div className="prisma-seta-baixo">↓</div>

            {/* TRIAGEM */}
            <div
              style={{
                width: '100%',
                textAlign: 'center',
                fontWeight: 700,
                fontSize: 13,
                color: 'var(--txt-azul)',
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                marginTop: 10,
              }}
            >
              {tr('Triagem', 'Screening')}
            </div>
            <div className="prisma-etapa-linha">
              <div className="prisma-caixa">
                <h5>{tr('Registros triados', 'Records screened')}</h5>
                <div className="prisma-numero">{fmtNum(fluxoPrisma.triagem.registrosTriados)}</div>
                <div style={{ fontSize: 11.5, color: 'var(--texto-suave)', marginTop: 4 }}>
                  {fluxoPrisma.triagem.pendentes > 0
                    ? `(${fluxoPrisma.triagem.pendentes} ${tr('pendentes na fila de triagem', 'pending in screening queue')})`
                    : tr(
                        '✓ Triagem de títulos e resumos concluída',
                        '✓ Title and abstract screening completed'
                      )}
                </div>
              </div>
              <div className="prisma-seta-lado">➔</div>
              <div className="prisma-caixa exclusao">
                <h5>{tr('Registros excluídos', 'Records excluded')}</h5>
                <div className="prisma-numero">{fluxoPrisma.triagem.registrosExcluidos}</div>
                <div style={{ marginTop: 6, fontSize: 11.5 }}>
                  {Object.entries(fluxoPrisma.triagem.motivos).map(([mot, n]) => (
                    <div key={mot} style={{ marginBottom: 2 }}>
                      • {mot}: <strong>{n}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="prisma-seta-baixo">↓</div>

            <div className="prisma-etapa-linha">
              <div className="prisma-caixa">
                <h5>
                  {tr('Relatórios buscados para recuperação', 'Reports sought for retrieval')}
                </h5>
                <div className="prisma-numero">{fmtNum(fluxoPrisma.relatorios.buscados)}</div>
              </div>
              <div className="prisma-seta-lado">➔</div>
              <div className="prisma-caixa exclusao">
                <h5>{tr('Relatórios não recuperados', 'Reports not retrieved')}</h5>
                <div className="prisma-numero">{fluxoPrisma.relatorios.naoRecuperados}</div>
              </div>
            </div>

            <div className="prisma-seta-baixo">↓</div>

            <div className="prisma-etapa-linha">
              <div className="prisma-caixa">
                <h5>
                  {tr(
                    'Relatórios avaliados quanto à elegibilidade',
                    'Reports assessed for eligibility'
                  )}
                </h5>
                <div className="prisma-numero">{fmtNum(fluxoPrisma.relatorios.avaliados)}</div>
                {fluxoPrisma.relatorios.aguardandoDecisao > 0 && (
                  <div style={{ fontSize: 11.5, color: 'var(--txt-ambar)', marginTop: 4 }}>
                    {fluxoPrisma.relatorios.aguardandoDecisao}{' '}
                    {tr('aguardando decisão (Aba 2)', 'awaiting decision (Tab 2)')}
                  </div>
                )}
              </div>
              <div className="prisma-seta-lado">➔</div>
              <div className="prisma-caixa exclusao">
                <h5>{tr('Relatórios excluídos, com motivos', 'Reports excluded, with reasons')}</h5>
                <div className="prisma-numero">{fluxoPrisma.relatorios.excluidos}</div>
                <div style={{ marginTop: 6, fontSize: 11.5 }}>
                  {Object.entries(fluxoPrisma.relatorios.motivos).map(([mot, n]) => (
                    <div key={mot} style={{ marginBottom: 2 }}>
                      • {mot}: <strong>{n}</strong>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="prisma-seta-baixo">↓</div>

            {/* INCLUÍDOS */}
            <div
              style={{
                width: '100%',
                textAlign: 'center',
                fontWeight: 700,
                fontSize: 13,
                color: '#059669',
                textTransform: 'uppercase',
                letterSpacing: 0.5,
                marginTop: 10,
              }}
            >
              {tr('Incluídos', 'Included')}
            </div>
            <div className="prisma-caixa inclusao" style={{ width: '100%', maxWidth: 520 }}>
              <h5 style={{ color: 'var(--txt-verde)', fontSize: 14 }}>
                🏆 {tr('Estudos incluídos na revisão', 'Studies included in review')}
              </h5>
              <div className="prisma-numero">{fluxoPrisma.incluidos.estudos}</div>
              <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--txt-verde)' }}>
                {tr(
                  'Referências citadas no manuscrito (informação complementar, fora do fluxograma): {0}.',
                  'References cited in the manuscript (supplementary, outside the diagram): {0}.',
                  [fluxoPrisma.citadosNoManuscrito]
                )}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ABA 4: RISCO DE VIÉS (RoB 2 / ROBINS-I + REVISÃO HUMANA OBRIGATÓRIA) */}
      {aba === 'rob' && <RiskOfBiasPanel refs={refs} onRecarregar={onRecarregar} />}

      {conflitoAberto && (
        <Modal
          titulo={tr('Resolver conflito entre revisores', 'Resolve reviewer conflict')}
          onFechar={() => setConflitoAberto(null)}
          rodape={
            <>
              <button className="btn secundario" onClick={() => setConflitoAberto(null)}>
                {tr('Cancelar', 'Cancel')}
              </button>
              <button className="btn primario" onClick={resolverConflitoUi}>
                {conflitoAberto.decisao === 'incluir'
                  ? tr('Confirmar inclusão', 'Confirm inclusion')
                  : tr('Confirmar exclusão', 'Confirm exclusion')}
              </button>
            </>
          }
        >
          <label htmlFor="justificativa-conflito">
            {tr(
              'Justificativa da resolução (consenso ou terceiro revisor):',
              'Resolution rationale (consensus or third reviewer):'
            )}
          </label>
          <textarea
            id="justificativa-conflito"
            autoFocus
            rows={3}
            style={{ width: '100%', marginTop: 8 }}
            value={justificativa}
            onChange={(e) => setJustificativa(e.target.value)}
          />
        </Modal>
      )}
    </div>
  );
}
