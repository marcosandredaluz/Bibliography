import React, { useEffect, useState } from 'react';
import {
  STATUS,
  TIPOS,
  camposDoTipo,
  autoresParaTexto,
  textoParaAutores,
  dataParaTexto,
  textoParaData,
  autoresResumo,
  ano,
  semHtml,
} from '../../lib/parsers/csl.js';
import { Icone, Campo, useAviso } from '../../components/ui.jsx';
import { useI18n } from '../../i18n.jsx';

/** Versões anteriores gravaram aspas como &quot; em algumas anotações. */
const semEntidade = (texto) => String(texto || '').replace(/&quot;/g, '"');
const NIVEIS_EVIDENCIA = [
  { id: '', nome: '— Não classificado —', nomeEn: '— Not classified —' },
  {
    id: '1a',
    nome: '1A – Revisão sistemática / meta-análise de ECRs',
    nomeEn: '1A – Systematic review / meta-analysis of RCTs',
  },
  {
    id: '1b',
    nome: '1B – Ensaio clínico randomizado (ECR)',
    nomeEn: '1B – Randomized controlled trial (RCT)',
  },
  {
    id: '2a',
    nome: '2A – Revisão sistemática de coortes',
    nomeEn: '2A – Systematic review of cohort studies',
  },
  { id: '2b', nome: '2B – Estudo de coorte', nomeEn: '2B – Cohort study' },
  {
    id: '3a',
    nome: '3A – Revisão sistemática de caso-controle',
    nomeEn: '3A – Systematic review of case-control studies',
  },
  { id: '3b', nome: '3B – Estudo caso-controle', nomeEn: '3B – Case-control study' },
  {
    id: '4',
    nome: '4 – Série de casos / transversal',
    nomeEn: '4 – Case series / cross-sectional',
  },
  {
    id: '5',
    nome: '5 – Opinião de especialista / revisão narrativa',
    nomeEn: '5 – Expert opinion / narrative review',
  },
  { id: 'diretriz', nome: 'Diretriz clínica / consenso', nomeEn: 'Clinical guideline / consensus' },
];

const nomeDoNivel = (id, tr) => {
  const n = NIVEIS_EVIDENCIA.find((x) => x.id === id) || NIVEIS_EVIDENCIA[0];
  return tr(n.nome, n.nomeEn);
};

export default function ReferenceDetail({
  refItem,
  estilo,
  idioma,
  colecoes,
  onAtualizar,
  onExcluir,
  onAnexarPdf,
  onAbrirLeitorPdf,
  onImportarCsl,
  onRecarregar,
  onFechar,
}) {
  const avisar = useAviso();
  const { tr } = useI18n();
  const [aba, setAba] = useState('dados'); // 'dados' | 'fichamento' | 'citacao' | 'rede'
  const [novaTag, setNovaTag] = useState('');
  const [previa, setPrevia] = useState({ citacao: '', bibliografiaHtml: '' });
  const [buscandoDoi, setBuscandoDoi] = useState(false);
  const [buscandoPdfOa, setBuscandoPdfOa] = useState(false);
  const [gerandoInsights, setGerandoInsights] = useState(false);
  const [rede, setRede] = useState(null);
  const [carregandoRede, setCarregandoRede] = useState(false);
  const [grifos, setGrifos] = useState([]);
  const [novoTrecho, setNovoTrecho] = useState('');
  const [novaFraseWord, setNovaFraseWord] = useState('');
  const [novaPag, setNovaPag] = useState('');
  const [ondeCitei, setOndeCitei] = useState('');

  const csl = refItem?.csl || {};
  const pico = refItem?.pico || {};
  const insights = refItem?.insights || {};

  const gerarInsightsEPicoAutomatico = async (consultarOnline = true) => {
    if (!refItem) return;
    try {
      setGerandoInsights(true);
      await window.api.meta.gerarInsights({
        id: refItem.id,
        consultarOnline,
        forcarReescrita: true,
      });
      await onRecarregar?.();
      avisar(
        tr(
          'Insights do artigo, Nota da Revista, Resumo, Notas de Fichamento e PICO atualizados automaticamente!',
          'Article insights, journal rating, abstract, reading notes and PICO updated automatically!'
        ),
        'ok'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    } finally {
      setGerandoInsights(false);
    }
  };

  const abrirBuscaManualPdf = () => {
    if (!refItem) return;
    const q = csl.DOI
      ? csl.DOI
      : `${semHtml(csl.title) || ''} ${autoresResumo(csl) || ''} ${ano(csl) || ''} filetype:pdf`.trim();
    window.api.sistema.abrirLink(
      `https://scholar.google.com.br/scholar?q=${encodeURIComponent(q)}`
    );
    avisar(
      tr(
        'Google Acadêmico aberto! Baixe o PDF no navegador e depois clique em "📎 Anexar PDF do PC".',
        'Google Scholar opened! Download the PDF in the browser, then click "📎 Attach PDF from computer".'
      ),
      'info'
    );
  };

  useEffect(() => {
    setRede(null);
    let ativo = true;
    if (!refItem) return;
    window.api.cit
      .formatar({ ids: [refItem.id], estilo, idioma })
      .then((f) => {
        if (ativo) setPrevia(f);
      })
      .catch(() => {});
    window.api.bib
      .lerGrifos(refItem.id)
      .then((g) => {
        if (ativo) setGrifos(g || []);
      })
      .catch(() => {});
    return () => {
      ativo = false;
    };
  }, [refItem, estilo, idioma]);

  const adicionarTrechoCitado = async (e) => {
    e.preventDefault();
    if (!novoTrecho.trim() && !novaFraseWord.trim()) return;
    const item = {
      id: Date.now().toString(36),
      pagina: Number(novaPag) || 1,
      cor: 'azul',
      trecho: novoTrecho.trim() || novaFraseWord.trim(),
      fraseWord: novaFraseWord.trim(),
      ondeCitei: ondeCitei.trim(),
      citadoNoTexto: true,
      criadoEm: new Date().toISOString(),
    };
    const novaLista = [item, ...grifos];
    setGrifos(novaLista);
    await window.api.bib.salvarGrifos(refItem.id, novaLista);
    await onAtualizar(refItem.id, { status: 'citada' });
    setNovoTrecho('');
    setNovaFraseWord('');
    setNovaPag('');
    setOndeCitei('');
    avisar(
      tr(
        'Localização no Word + Trecho do artigo salvos e referência marcada como Citada!',
        'Word location and article excerpt saved, and reference marked as Cited!'
      ),
      'ok'
    );
  };

  const removerTrecho = async (idGrifo) => {
    const novaLista = grifos.filter((x) => x.id !== idGrifo);
    setGrifos(novaLista);
    await window.api.bib.salvarGrifos(refItem.id, novaLista);
  };

  const buscarPdfGratuito = async () => {
    try {
      setBuscandoPdfOa(true);
      const res = await window.api.meta.buscarPdfAberto(refItem.id);
      await onRecarregar?.();
      if (res.baixado) {
        avisar(
          tr(
            'PDF gratuito encontrado e salvo automaticamente no OneDrive!',
            'Free PDF found and saved automatically to OneDrive!'
          ),
          'ok'
        );
      } else {
        avisar(
          tr(
            'Link de acesso aberto localizado e aberto no navegador!',
            'Open-access link found and opened in the browser!'
          ),
          'info'
        );
      }
    } catch (e) {
      avisar(e.message, 'erro');
    } finally {
      setBuscandoPdfOa(false);
    }
  };

  const carregarRedeCitacoes = async () => {
    try {
      setCarregandoRede(true);
      const r = await window.api.meta.redeCitacoes(refItem.id);
      setRede(r);
      if (r.retratado) await onRecarregar?.();
    } catch (e) {
      avisar(e.message, 'erro');
    } finally {
      setCarregandoRede(false);
    }
  };

  const botaoImportarDaRede = (it, estilo) => (
    <button
      className={`btn pequeno ${estilo}`}
      disabled={!it.doi}
      title={it.doi ? undefined : tr('Sem DOI: adicione manualmente.', 'No DOI: add it manually.')}
      onClick={async () =>
        onImportarCsl(
          await window.api.meta.doi(it.doi),
          'a_ler',
          tr('Artigo importado para a fila "A ler"!', 'Article imported into the "To read" queue!')
        )
      }
    >
      {tr('+ A ler', '+ To read')}
    </button>
  );

  if (!refItem) {
    return (
      <aside className="painel-detalhe vazio-detalhe">
        {onFechar && (
          <div
            style={{
              width: '100%',
              display: 'flex',
              justifyContent: 'flex-end',
              padding: '6px 10px',
            }}
          >
            <button
              type="button"
              className="btn pequeno fantasma"
              onClick={onFechar}
              title={tr('Fechar painel lateral de detalhes', 'Close side details panel')}
              style={{
                fontSize: 12,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {tr('✕ Ocultar Painel', '✕ Hide panel')}
            </button>
          </div>
        )}
        <Icone nome="book" tam={36} />
        <p>
          {tr(
            'Selecione uma referência para ver e editar os detalhes, notas, PICO e formatação ABNT/APA/Vancouver.',
            'Select a reference to view and edit its details, notes, PICO and ABNT/APA/Vancouver formatting.'
          )}
        </p>
      </aside>
    );
  }

  const salvarCsl = (patch) => {
    const novoCsl = { ...csl, ...patch };
    Object.keys(novoCsl).forEach((k) => {
      if (novoCsl[k] === '' || novoCsl[k] === undefined) delete novoCsl[k];
    });
    onAtualizar(refItem.id, { csl: novoCsl, metadadosIncompletos: false });
  };

  const completarPorDoiOuPmid = async () => {
    try {
      setBuscandoDoi(true);
      let novo = null;
      if (csl.DOI) novo = await window.api.meta.doi(csl.DOI);
      else if (csl.PMID) novo = await window.api.meta.pmid(csl.PMID);
      else if (csl.ISBN) novo = await window.api.meta.isbn(csl.ISBN);
      if (!novo) {
        avisar(
          tr(
            'Preencha um DOI, PMID ou ISBN antes de buscar.',
            'Fill in a DOI, PMID or ISBN before searching.'
          ),
          'erro'
        );
        return;
      }
      onAtualizar(refItem.id, {
        csl: { ...csl, ...novo, id: refItem.id },
        metadadosIncompletos: false,
      });
      avisar(tr('Metadados atualizados com sucesso!', 'Metadata updated successfully!'), 'ok');
    } catch (e) {
      avisar(e.message, 'erro');
    } finally {
      setBuscandoDoi(false);
    }
  };

  const copiar = async (tipo) => {
    try {
      await window.api.cit.copiar({ ids: [refItem.id], estilo, idioma, tipo });
      avisar(
        tipo === 'citacao'
          ? tr(
              'Citação copiada! Cole no Word com Ctrl+V.',
              'Citation copied! Paste it into Word with Ctrl+V.'
            )
          : tr(
              'Referência bibliográfica copiada! Cole no Word com Ctrl+V.',
              'Bibliographic reference copied! Paste it into Word with Ctrl+V.'
            ),
        'ok'
      );
    } catch (e) {
      avisar(e.message, 'erro');
    }
  };

  const adicionarTag = (e) => {
    e.preventDefault();
    const t = novaTag.trim();
    if (!t) return;
    if (!(refItem.tags || []).includes(t)) {
      onAtualizar(refItem.id, { tags: [...(refItem.tags || []), t] });
    }
    setNovaTag('');
  };

  const removerTag = (t) => {
    onAtualizar(refItem.id, { tags: (refItem.tags || []).filter((x) => x !== t) });
  };

  const alternarColecao = (colId) => {
    const atual = refItem.colecoes || [];
    const nova = atual.includes(colId) ? atual.filter((x) => x !== colId) : [...atual, colId];
    onAtualizar(refItem.id, { colecoes: nova });
  };

  const campos = camposDoTipo(csl.type || 'article-journal');

  return (
    <aside className="painel-detalhe">
      {/* Cabeçalho com Status (Consultada vs Citada) e Favorito */}
      <div className="detalhe-topo">
        <div
          className="status-pills"
          role="group"
          aria-label={tr('Status da referência', 'Reference status')}
        >
          {STATUS.map((s) => (
            <button
              key={s.id}
              className={`pill-status ${refItem.status === s.id ? 'ativo' : ''}`}
              style={{ '--cor-status': s.cor }}
              onClick={() => onAtualizar(refItem.id, { status: s.id })}
              title={tr('Marcar como "{0}"', 'Mark as "{0}"', [s.nome])}
            >
              <span className="ponto-status" style={{ background: s.cor }} />
              {s.nome}
            </button>
          ))}
        </div>
        <div className="detalhe-acoes-topo">
          <button
            className={`btn-icone ${refItem.favorito ? 'favorito-ativo' : ''}`}
            onClick={() => onAtualizar(refItem.id, { favorito: !refItem.favorito })}
            title={
              refItem.favorito
                ? tr('Remover dos favoritos', 'Remove from favorites')
                : tr('Marcar como favorito', 'Mark as favorite')
            }
          >
            <Icone nome="star" cheio={refItem.favorito} />
          </button>
          <button
            className="btn-icone perigo"
            onClick={() => onExcluir([refItem.id])}
            title={tr('Mover para a lixeira', 'Move to trash')}
          >
            <Icone nome="trash" />
          </button>
          {onFechar && (
            <button
              type="button"
              className="btn-icone"
              onClick={onFechar}
              title={tr(
                'Ocultar painel lateral de detalhes (expandir tabela de artigos)',
                'Hide side details panel (expand the article table)'
              )}
              style={{
                marginLeft: 4,
                fontSize: 13,
                fontWeight: 700,
                color: 'var(--texto-suave)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 26,
                height: 26,
                borderRadius: 4,
                border: '1px solid var(--borda)',
                background: 'var(--bg)',
                cursor: 'pointer',
              }}
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Título resumido */}
      <div className="detalhe-cabecalho">
        {refItem.retratado && (
          <div className="alerta-retratado">
            {tr(
              '⚠ ATENÇÃO: Este artigo consta como RETRATADO nas bases científicas!',
              '⚠ WARNING: this article is listed as RETRACTED in scientific databases!'
            )}
          </div>
        )}
        <h4>{semHtml(csl.title) || tr('(Sem título)', '(Untitled)')}</h4>
        {/* Barra de PDF */}
        <div className="barra-pdf">
          {refItem.pdf ? (
            <>
              <button
                className="btn primario pequeno"
                onClick={() => onAbrirLeitorPdf?.(refItem)}
                title={tr(
                  'Abrir no leitor interno com grifos e anotações',
                  'Open in the built-in reader with highlights and notes'
                )}
              >
                <Icone nome="book" tam={14} /> {tr('Ler e Grifar PDF', 'Read & Highlight PDF')}
              </button>
              <button
                className="btn secundario pequeno"
                onClick={() =>
                  window.api.bib.abrirPdf(refItem.id).catch((e) => avisar(e.message, 'erro'))
                }
                title={tr(
                  'Abrir no navegador externo (Chrome/Edge) ou leitor padrão do Windows',
                  'Open in external browser (Chrome/Edge) or the default Windows reader'
                )}
              >
                <Icone nome="file" tam={14} /> {tr('↗ Abrir no Navegador', '↗ Open in Browser')}
              </button>
              <button
                className="btn fantasma pequeno"
                onClick={() => window.api.bib.mostrarPdf(refItem.id)}
                title={tr(
                  'Mostrar arquivo na pasta do Windows Explorer',
                  'Show file in the Windows Explorer folder'
                )}
              >
                <Icone nome="folder" tam={14} /> {tr('📁 Mostrar na Pasta', '📁 Show in Folder')}
              </button>
              <button
                className="btn fantasma pequeno"
                onClick={() => onAnexarPdf(refItem.id)}
                title={tr(
                  'Substituir o PDF anexado por outro arquivo do computador',
                  'Replace the attached PDF with another file from this computer'
                )}
              >
                <Icone nome="upload" tam={14} /> {tr('Trocar PDF', 'Replace PDF')}
              </button>
            </>
          ) : (
            <>
              <button
                className="btn primario pequeno"
                onClick={() => onAnexarPdf(refItem.id)}
                title={tr(
                  'Escolher um arquivo PDF que você baixou no seu computador para vincular a esta referência',
                  'Choose a PDF file downloaded to your computer to link to this reference'
                )}
              >
                <Icone nome="upload" tam={14} />{' '}
                {tr('📎 Anexar PDF do PC', '📎 Attach PDF from computer')}
              </button>
              {(csl.DOI || csl.PMID) && (
                <button
                  className="btn secundario pequeno"
                  onClick={buscarPdfGratuito}
                  disabled={buscandoPdfOa}
                  title={tr(
                    'Procura e baixa automaticamente o PDF em Acesso Aberto (Unpaywall / OpenAlex / Europe PMC)',
                    'Automatically finds and downloads the open-access PDF (Unpaywall / OpenAlex / Europe PMC)'
                  )}
                >
                  {buscandoPdfOa
                    ? tr('Buscando PDF…', 'Searching for PDF…')
                    : tr('⬇ Baixar Automático', '⬇ Auto Download')}
                </button>
              )}
              <button
                className="btn secundario pequeno"
                onClick={abrirBuscaManualPdf}
                title={tr(
                  'Abre o Google Acadêmico com o título/DOI deste artigo para você baixar o PDF manualmente',
                  'Opens Google Scholar with this article’s title/DOI so you can download the PDF manually'
                )}
              >
                {tr('🌐 Buscar PDF no Google', '🌐 Find PDF on Google')}
              </button>
            </>
          )}
          {csl.DOI && (
            <button
              className="btn fantasma pequeno"
              onClick={() => window.api.sistema.abrirLink(`https://doi.org/${csl.DOI}`)}
              title={tr('Abrir página do DOI no navegador', 'Open the DOI page in the browser')}
            >
              <Icone nome="external" tam={14} /> DOI
            </button>
          )}
          {csl.PMID && (
            <button
              className="btn fantasma pequeno"
              onClick={() =>
                window.api.sistema.abrirLink(`https://pubmed.ncbi.nlm.nih.gov/${csl.PMID}/`)
              }
              title={tr('Abrir no PubMed', 'Open in PubMed')}
            >
              <Icone nome="external" tam={14} /> PubMed
            </button>
          )}
        </div>
      </div>

      {/* Abas do detalhe */}
      <div className="abas-detalhe abas-4">
        <button className={aba === 'dados' ? 'ativa' : ''} onClick={() => setAba('dados')}>
          {tr('Metadados', 'Metadata')}
        </button>
        <button
          className={aba === 'fichamento' ? 'ativa' : ''}
          onClick={() => setAba('fichamento')}
        >
          {tr('Notas & PICO', 'Notes & PICO')}
        </button>
        <button className={aba === 'citacao' ? 'ativa' : ''} onClick={() => setAba('citacao')}>
          {tr('Citar', 'Cite')}
        </button>
        <button
          className={aba === 'rede' ? 'ativa' : ''}
          onClick={() => {
            setAba('rede');
            if (!rede && (csl.DOI || csl.PMID)) carregarRedeCitacoes();
          }}
        >
          {tr('Rede Citações', 'Citation Network')}
        </button>
      </div>

      <div className="detalhe-corpo">
        {aba === 'rede' && (
          <div className="secao-rede">
            <div className="barra-pdf" style={{ marginBottom: 10 }}>
              <button
                className="btn pequeno secundario"
                onClick={carregarRedeCitacoes}
                disabled={carregandoRede}
              >
                <Icone nome="refresh" tam={13} />{' '}
                {carregandoRede
                  ? tr('Consultando OpenAlex…', 'Querying OpenAlex…')
                  : tr('Atualizar Rede de Citações', 'Update Citation Network')}
              </button>
              {rede && (
                <span className="pill-contagem">
                  {tr('Citado por', 'Cited by')} <strong>{rede.totalCitacoes}</strong>{' '}
                  {tr('trabalhos', 'works')}
                </span>
              )}
            </div>

            {!rede && !carregandoRede && (
              <p className="dica-texto">
                {tr(
                  'Descubra quem citou este artigo e quais obras ele referenciou (Snowballing / estilo Research Rabbit). Requer DOI ou PMID.',
                  'Find out who cited this article and which works it referenced (snowballing / Research Rabbit style). Requires a DOI or PMID.'
                )}
              </p>
            )}

            {rede && (
              <>
                <h5>
                  {tr('Artigos que CITAM este trabalho (', 'Articles CITING this work (')}
                  {rede.citantes.length} {tr('principais)', 'main)')}
                </h5>
                {rede.totalCitacoes > 0 && !rede.citantes.length && (
                  <p className="dica-texto" style={{ color: 'var(--txt-vermelho)' }}>
                    {tr('Consulta não concluída: {0}', 'Query not completed: {0}', [
                      tr(
                        'o OpenAlex conta {0} citações, mas não enviou a lista',
                        'OpenAlex counts {0} citations but did not send the list',
                        [rede.totalCitacoes]
                      ),
                    ])}
                  </p>
                )}
                {rede.citantes.map((it) => (
                  <div key={it.idOpenAlex} className="item-resultado-modal">
                    <div>
                      <strong>{it.titulo}</strong>
                      <div className="sub-meta">
                        {[
                          it.autores,
                          it.ano,
                          it.fonte,
                          tr('{0} citações', '{0} citations', [it.citacoes]),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    {botaoImportarDaRede(it, 'primario')}
                  </div>
                ))}

                <h5 style={{ marginTop: 14 }}>
                  {tr(
                    'Referências citadas POR este artigo (',
                    'References cited BY this article ('
                  )}
                  {rede.referenciadas.length})
                </h5>
                {rede.referenciadas.map((it) => (
                  <div key={it.idOpenAlex} className="item-resultado-modal">
                    <div>
                      <strong>{it.titulo}</strong>
                      <div className="sub-meta">
                        {[
                          it.autores,
                          it.ano,
                          it.fonte,
                          tr('{0} citações', '{0} citations', [it.citacoes]),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                    {botaoImportarDaRede(it, 'secundario')}
                  </div>
                ))}
              </>
            )}
          </div>
        )}

        {aba === 'citacao' && (
          <div className="secao-citacao">
            <div className="caixa-previa">
              <div className="caixa-previa-topo">
                <span>{tr('Citação no texto', 'In-text citation')}</span>
                <button className="btn pequeno primario" onClick={() => copiar('citacao')}>
                  <Icone nome="copy" tam={13} /> {tr('Copiar citação', 'Copy citation')}
                </button>
              </div>
              <div
                className="previa-html"
                dangerouslySetInnerHTML={{ __html: previa.citacao || '<em>—</em>' }}
              />
            </div>

            <div className="caixa-previa">
              <div className="caixa-previa-topo">
                <span>{tr('Entrada na lista de referências', 'Reference list entry')}</span>
                <button className="btn pequeno primario" onClick={() => copiar('bibliografia')}>
                  <Icone nome="copy" tam={13} /> {tr('Copiar referência', 'Copy reference')}
                </button>
              </div>
              <div
                className="previa-html"
                dangerouslySetInnerHTML={{ __html: previa.bibliografiaHtml || '<em>—</em>' }}
              />
            </div>

            <p className="dica-texto">
              {tr(
                'Ao copiar e colar no Word (Ctrl+V), o texto já vai com itálico/negrito e espaçamento da norma selecionada no topo.',
                'When you copy and paste into Word (Ctrl+V), the text already carries the italics/bold and spacing of the style selected at the top.'
              )}
            </p>

            {/* Registro de Trechos Citados deste artigo + Parágrafo e Linha no Word */}
            <div className="bloco-pico" style={{ marginTop: 14 }}>
              <h5>
                {tr(
                  '📍 Em qual Parágrafo/Linha você citou no Word e Qual Trecho do Artigo (',
                  '📍 Paragraph/line where you cited it in Word and article excerpt ('
                )}
                {grifos.length})
              </h5>
              <form
                onSubmit={adicionarTrechoCitado}
                style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}
              >
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    style={{ flex: 1 }}
                    value={ondeCitei}
                    onChange={(e) => setOndeCitei(e.target.value)}
                    placeholder={tr(
                      'Onde usou no Word? (ex.: Parágrafo §4 · Linha 18 · Introdução)',
                      'Where was it used in Word? (e.g., Paragraph §4 · Line 18 · Introduction)'
                    )}
                  />
                  <input
                    style={{ width: 92 }}
                    value={novaPag}
                    onChange={(e) => setNovaPag(e.target.value)}
                    placeholder={tr('Pág. PDF (ex: 5)', 'PDF p. (e.g., 5)')}
                  />
                </div>
                <input
                  value={novaFraseWord}
                  onChange={(e) => setNovaFraseWord(e.target.value)}
                  placeholder={tr(
                    'Frase como ficou escrita no seu Word (opcional)…',
                    'Sentence as written in your Word document (optional)…'
                  )}
                />
                <textarea
                  rows={2}
                  value={novoTrecho}
                  onChange={(e) => setNovoTrecho(e.target.value)}
                  placeholder={tr(
                    'Trecho exato do artigo original que fundamentou sua citação…',
                    'Exact excerpt from the original article that supports your citation…'
                  )}
                />
                <button type="submit" className="btn pequeno primario">
                  {tr(
                    '+ Salvar Parágrafo/Linha do Word e Trecho do Artigo',
                    '+ Save Word paragraph/line and article excerpt'
                  )}
                </button>
              </form>

              {grifos.length === 0 ? (
                <p className="dica-texto">
                  {tr(
                    'Nenhum trecho registrado ainda. Ao rodar a',
                    'No excerpts recorded yet. When you run the'
                  )}{' '}
                  <strong>{tr('✔ Auditoria Reversa (.DOCX)', '✔ Reverse Audit (.DOCX)')}</strong>
                  {tr(
                    ', o programa preenche sozinho o',
                    ', the program fills in by itself the'
                  )}{' '}
                  <strong>
                    {tr(
                      'Parágrafo, a Linha, a Frase do seu Word e o Trecho/Página do Artigo',
                      'paragraph, line, sentence from your Word and article excerpt/page'
                    )}
                  </strong>{' '}
                  {tr('aqui!', 'here!')}
                </p>
              ) : (
                <div className="lista-grifos">
                  {grifos.map((g) => (
                    <div
                      key={g.id}
                      className="card-grifo"
                      style={{ borderLeftColor: g.citadoNoTexto ? '#2563eb' : '#fde047' }}
                    >
                      <div className="card-grifo-topo">
                        <strong>
                          📍{' '}
                          {g.ondeCitei ||
                            (g.numParagrafo
                              ? tr('Parágrafo §{0} · Linha {1}', 'Paragraph §{0} · Line {1}', [
                                  g.numParagrafo,
                                  g.numLinha,
                                ])
                              : tr('No trabalho', 'In the manuscript'))}{' '}
                          {tr('· 📄 Pág.', '· 📄 P.')} {g.pagina} {tr('do PDF', 'of the PDF')}{' '}
                          {g.citadoNoTexto ? tr('· ✓ CITADO', '· ✓ CITED') : ''}
                        </strong>
                        <button className="btn-icone perigo" onClick={() => removerTrecho(g.id)}>
                          <Icone nome="trash" tam={12} />
                        </button>
                      </div>
                      {g.fraseWord && (
                        <div style={{ fontSize: 12, marginTop: 4, color: 'var(--texto)' }}>
                          <strong>
                            {tr('📝 Frase no seu Word:', '📝 Sentence in your Word:')}
                          </strong>{' '}
                          <em>&quot;{g.fraseWord}&quot;</em>
                        </div>
                      )}
                      {g.trecho && (
                        <blockquote style={{ marginTop: 4 }}>
                          <strong>
                            {tr('📄 Trecho do Artigo (p.', '📄 Article excerpt (p.')} {g.pagina}):
                          </strong>{' '}
                          {'"'}
                          {g.trecho}
                          {'"'}
                        </blockquote>
                      )}
                      {g.nota &&
                        semEntidade(g.nota) !== `No PDF (p. ${g.pagina}): "${g.trecho}"` && (
                          <p>{semEntidade(g.nota)}</p>
                        )}
                      <div
                        className="acoes-grifo"
                        style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
                      >
                        {refItem.pdf && (
                          <button
                            className="btn pequeno primario"
                            onClick={() => onAbrirLeitorPdf?.(refItem, g.pagina)}
                          >
                            {tr('📖 Abrir PDF na Pág.', '📖 Open PDF on p.')} {g.pagina}
                          </button>
                        )}
                        <button
                          className="btn pequeno secundario"
                          onClick={() => {
                            const aut = (autoresResumo(csl) || 'AUTOR').toUpperCase();
                            const a = ano(csl) || 's.d.';
                            window.api.sistema.copiarTexto(
                              `"${g.trecho}" (${aut}, ${a}, p. ${g.pagina})`
                            );
                            avisar(
                              tr(
                                'Citação direta com página copiada para colar no Word!',
                                'Direct quote with page copied, ready to paste into Word!'
                              ),
                              'ok'
                            );
                          }}
                        >
                          <Icone nome="copy" tam={12} />{' '}
                          {tr('Copiar citação direta c/ pág.', 'Copy direct quote w/ page')}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {aba === 'fichamento' && (
          <div className="secao-fichamento">
            {/* Quadro de Nota e Qualidade da Revista + Nível e Nota do Artigo também visível em Notas & PICO */}
            <div className="quadro-resumo-qualidade">
              <div className="quadro-resumo-topo">
                <span className="quadro-resumo-titulo">
                  {tr(
                    '🏆 NOTA & QUALIDADE DA REVISTA · IMPACTO E NÍVEL DO ARTIGO',
                    '🏆 JOURNAL RATING & QUALITY · ARTICLE IMPACT AND LEVEL'
                  )}
                </span>
                <button
                  className="btn pequeno primario"
                  onClick={() => gerarInsightsEPicoAutomatico(true)}
                  disabled={gerandoInsights}
                >
                  {gerandoInsights
                    ? tr('⏳ Atualizando…', '⏳ Updating…')
                    : tr('✨ Atualizar Nota & PICO', '✨ Update Rating & PICO')}
                </button>
              </div>
              <div className="grade-score-qualidade" style={{ marginBottom: 0 }}>
                <div className="card-score-item revista">
                  <div className="card-score-cabecalho">
                    <span className="card-score-rotulo">
                      {tr(
                        '🏛️ Nota Atual e Qualidade da Revista',
                        '🏛️ Current Journal Rating and Quality'
                      )}
                    </span>
                    <span className="pilula-nota-grande azul">
                      {tr('Nota', 'Rating')}{' '}
                      {insights.notaRevista != null ? `${insights.notaRevista}/10` : '—'}
                      {insights.quartil && insights.quartil !== '—'
                        ? tr(' · {0} (Qualis {1}) estimado', ' · {0} (Qualis {1}) estimated', [
                            insights.quartil,
                            insights.qualisEstimado,
                          ])
                        : ''}
                    </span>
                  </div>
                  <div className="card-score-principal">
                    {semHtml(insights.nomeRevista || csl['container-title'] || '') ||
                      tr('Periódico científico', 'Scientific journal')}
                  </div>
                  <div className="card-score-metricas">
                    <span className="chip-metrica-qualidade">
                      {tr('📈 Fator de Impacto (2 anos):', '📈 Impact Factor (2 years):')}{' '}
                      <strong>{insights.fi2Anos ?? 'N/D'}</strong>
                    </span>
                    <span className="chip-metrica-qualidade">
                      {tr('🏅 H-Index da Revista:', '🏅 Journal H-Index:')}{' '}
                      <strong>{insights.hIndexRevista ?? 'N/D'}</strong>
                    </span>
                    <span className="chip-metrica-qualidade">
                      🎖️ {insights.seloRevista || tr('Periódico Indexado', 'Indexed Journal')}
                    </span>
                  </div>
                </div>

                <div className="card-score-item artigo">
                  <div className="card-score-cabecalho">
                    <span className="card-score-rotulo">
                      {tr(
                        '🌟 Nota Atual e Impacto do Artigo',
                        '🌟 Current Article Rating and Impact'
                      )}
                    </span>
                    <span className="pilula-nota-grande verde">
                      ★ {insights.notaArtigo != null ? `${insights.notaArtigo}/10` : '—'} ·{' '}
                      {insights.citacoes ?? 0} {tr('citações', 'citations')}
                    </span>
                  </div>
                  <div className="card-score-principal">
                    {insights.classificacaoArtigo ||
                      tr('Impacto científico avaliado', 'Assessed scientific impact')}
                  </div>
                  <div className="card-score-metricas">
                    <span className="chip-metrica-qualidade">
                      {tr('📊 Média:', '📊 Average:')}{' '}
                      <strong>
                        {insights.citacoesPorAno ?? 0} {tr('cit./ano', 'cit./year')}
                      </strong>
                    </span>
                    {insights.fwci != null && (
                      <span className="chip-metrica-qualidade">
                        {tr('⚡ FWCI (Impacto Relativo):', '⚡ FWCI (Relative Impact):')}{' '}
                        <strong>{insights.fwci}x</strong>
                      </span>
                    )}
                    {insights.percentil != null && (
                      <span className="chip-metrica-qualidade">
                        {tr('🔝 Top', '🔝 Top')}{' '}
                        <strong>{Math.max(1, Math.round((1 - insights.percentil) * 100))}%</strong>{' '}
                        {tr('da área', 'of the field')}
                      </span>
                    )}
                  </div>
                </div>

                <div className="card-score-item evidencia">
                  <div className="card-score-cabecalho">
                    <span className="card-score-rotulo">
                      {tr(
                        '🩺 Nível do Artigo (Evidência Científica)',
                        '🩺 Article Level (Scientific Evidence)'
                      )}
                    </span>
                    <span className="pilula-nota-grande roxo">
                      {tr('NÍVEL', 'LEVEL')}{' '}
                      {(refItem.nivelEvidencia ?? insights.nivelId ?? '').toUpperCase() || '—'}
                    </span>
                  </div>
                  <div className="card-score-principal">
                    {nomeDoNivel(refItem.nivelEvidencia ?? insights.nivelId, tr)}
                  </div>
                </div>
              </div>
            </div>

            <label className="campo">
              <span className="campo-rotulo">
                {tr(
                  'Nível de evidência / delineamento (Saúde — detectado automaticamente)',
                  'Level of evidence / study design (Health — detected automatically)'
                )}
              </span>
              <select
                value={refItem.nivelEvidencia || ''}
                onChange={(e) => onAtualizar(refItem.id, { nivelEvidencia: e.target.value })}
              >
                {NIVEIS_EVIDENCIA.map((n) => (
                  <option key={n.id} value={n.id}>
                    {tr(n.nome, n.nomeEn)}
                  </option>
                ))}
              </select>
            </label>

            <Campo
              rotulo={tr('Fichamento / anotações de leitura', 'Reading notes / annotations')}
              valor={refItem.notas || ''}
              multilinha
              linhas={7}
              placeholder={tr(
                'Principais achados, citações diretas com página, limitações metodológicas, onde usar na tese/artigo…',
                'Main findings, direct quotes with page, methodological limitations, where to use in the thesis/article…'
              )}
              onSalvar={(v) => onAtualizar(refItem.id, { notas: v })}
            />

            <div className="bloco-pico">
              <h5>
                {tr(
                  'Resumo estruturado PICO (preenchido automaticamente quando aplicável)',
                  'Structured PICO summary (filled in automatically when applicable)'
                )}
              </h5>
              <Campo
                rotulo={tr('P – População / Problema', 'P – Population / Problem')}
                valor={pico.p || ''}
                placeholder={tr(
                  'Ex.: Adultos com diabetes tipo 2',
                  'E.g., Adults with type 2 diabetes'
                )}
                onSalvar={(v) => onAtualizar(refItem.id, { pico: { ...pico, p: v } })}
              />
              <Campo
                rotulo={tr('I – Intervenção / Exposição', 'I – Intervention / Exposure')}
                valor={pico.i || ''}
                placeholder={tr(
                  'Ex.: Exercício aeróbico + resistido 3x/sem',
                  'E.g., Aerobic + resistance exercise 3x/week'
                )}
                onSalvar={(v) => onAtualizar(refItem.id, { pico: { ...pico, i: v } })}
              />
              <Campo
                rotulo={tr('C – Comparador / Controle', 'C – Comparator / Control')}
                valor={pico.c || ''}
                placeholder={tr(
                  'Ex.: Cuidado usual / sem exercício supervisionado',
                  'E.g., Usual care / no supervised exercise'
                )}
                onSalvar={(v) => onAtualizar(refItem.id, { pico: { ...pico, c: v } })}
              />
              <Campo
                rotulo={tr(
                  'O – Desfechos (Outcomes) e resultados principais',
                  'O – Outcomes and main results'
                )}
                valor={pico.o || ''}
                multilinha
                linhas={3}
                placeholder={tr(
                  'Ex.: Redução de HbA1c em -0,6% (IC95% -0,9 a -0,3; p<0,001)',
                  'E.g., HbA1c reduction of -0.6% (95% CI -0.9 to -0.3; p<0.001)'
                )}
                onSalvar={(v) => onAtualizar(refItem.id, { pico: { ...pico, o: v } })}
              />
            </div>

            {/* Coleções */}
            <div className="bloco-tags">
              <span className="campo-rotulo">
                {tr('Coleções / capítulos', 'Collections / chapters')}
              </span>
              {colecoes.length === 0 ? (
                <p className="dica-texto">
                  {tr(
                    'Crie coleções na barra lateral esquerda (ex.: "Cap. 1 – Introdução").',
                    'Create collections in the left sidebar (e.g., "Ch. 1 – Introduction").'
                  )}
                </p>
              ) : (
                <div className="lista-chips">
                  {colecoes.map((c) => {
                    const ativo = (refItem.colecoes || []).includes(c.id);
                    return (
                      <button
                        key={c.id}
                        className={`chip ${ativo ? 'ativo' : ''}`}
                        onClick={() => alternarColecao(c.id)}
                      >
                        <Icone nome="folder" tam={12} /> {c.nome}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Tags */}
            <div className="bloco-tags">
              <span className="campo-rotulo">{tr('Etiquetas (tags)', 'Tags')}</span>
              <div className="lista-chips">
                {(refItem.tags || []).map((t) => (
                  <span key={t} className="chip ativo">
                    #{t}
                    <button onClick={() => removerTag(t)} title={tr('Remover tag', 'Remove tag')}>
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <form onSubmit={adicionarTag} className="linha-form">
                <input
                  value={novaTag}
                  onChange={(e) => setNovaTag(e.target.value)}
                  placeholder={tr('Nova tag (Enter para adicionar)…', 'New tag (Enter to add)…')}
                />
                <button type="submit" className="btn pequeno secundario">
                  {tr('Adicionar', 'Add')}
                </button>
              </form>
            </div>
          </div>
        )}

        {aba === 'dados' && (
          <div className="secao-dados">
            <div className="linha-tipo">
              <label className="campo">
                <span className="campo-rotulo">{tr('Tipo de documento', 'Document type')}</span>
                <select
                  value={csl.type || 'article-journal'}
                  onChange={(e) => salvarCsl({ type: e.target.value })}
                >
                  {TIPOS.map((t) => (
                    <option key={t.id} value={t.id}>
                      {tr(t.nome, t.nomeEn)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="btn pequeno secundario"
                onClick={completarPorDoiOuPmid}
                disabled={buscandoDoi}
                title={tr(
                  'Preenche automaticamente os campos a partir do DOI, PMID ou ISBN',
                  'Automatically fills in the fields from the DOI, PMID or ISBN'
                )}
              >
                <Icone nome="refresh" tam={13} />{' '}
                {buscandoDoi
                  ? tr('Buscando…', 'Searching…')
                  : tr('Completar por DOI/PMID', 'Complete by DOI/PMID')}
              </button>
            </div>

            <Campo
              rotulo={tr('Título', 'Title')}
              valor={csl.title || ''}
              multilinha
              linhas={2}
              onSalvar={(v) => salvarCsl({ title: v })}
            />

            {/* QUADRO UNIFICADO DE RESUMO + NOTA & QUALIDADE DA REVISTA + NOTA & NÍVEL DO ARTIGO */}
            <div className="quadro-resumo-qualidade">
              <div className="quadro-resumo-topo">
                <span className="quadro-resumo-titulo">
                  {tr(
                    '🏆 QUADRO DE RESUMO · NOTA & QUALIDADE DA REVISTA E DO ARTIGO',
                    '🏆 SUMMARY TABLE · JOURNAL AND ARTICLE RATING & QUALITY'
                  )}
                </span>
                <button
                  className="btn pequeno primario"
                  onClick={() => gerarInsightsEPicoAutomatico(true)}
                  disabled={gerandoInsights}
                  title={tr(
                    'Consulta OpenAlex, PubMed e PDF para atualizar a Nota da Revista, Fator de Impacto, Nota do Artigo, Resumo e PICO',
                    'Queries OpenAlex, PubMed and the PDF to update the journal rating, impact factor, article rating, abstract and PICO'
                  )}
                >
                  {gerandoInsights
                    ? tr('⏳ Atualizando…', '⏳ Updating…')
                    : tr('✨ Atualizar Nota & Resumo', '✨ Update Rating & Abstract')}
                </button>
              </div>

              <div className="grade-score-qualidade">
                {/* 1. NOTA E QUALIDADE DA REVISTA */}
                <div className="card-score-item revista">
                  <div className="card-score-cabecalho">
                    <span className="card-score-rotulo">
                      {tr(
                        '🏛️ Nota Atual & Qualidade da Revista',
                        '🏛️ Current Rating & Journal Quality'
                      )}
                    </span>
                    <span className="pilula-nota-grande azul">
                      {tr('Nota', 'Rating')}{' '}
                      {insights.notaRevista != null ? `${insights.notaRevista}/10` : '—'}
                      {insights.quartil && insights.quartil !== '—'
                        ? tr(' · {0} (Qualis {1}) estimado', ' · {0} (Qualis {1}) estimated', [
                            insights.quartil,
                            insights.qualisEstimado,
                          ])
                        : ''}
                    </span>
                  </div>
                  <div className="card-score-principal">
                    {semHtml(insights.nomeRevista || csl['container-title'] || '') ||
                      tr('Periódico científico', 'Scientific journal')}
                  </div>
                  <div className="card-score-metricas">
                    <span className="chip-metrica-qualidade">
                      {tr('📈 Fator de Impacto (2 anos):', '📈 Impact Factor (2 years):')}{' '}
                      <strong>{insights.fi2Anos ?? 'N/D'}</strong>
                    </span>
                    <span className="chip-metrica-qualidade">
                      {tr('🏅 H-Index da Revista:', '🏅 Journal H-Index:')}{' '}
                      <strong>{insights.hIndexRevista ?? 'N/D'}</strong>
                    </span>
                    <span className="chip-metrica-qualidade">
                      🎖️ {insights.seloRevista || tr('Periódico Indexado', 'Indexed Journal')}
                    </span>
                  </div>
                </div>

                {/* 2. NOTA E IMPACTO DO ARTIGO */}
                <div className="card-score-item artigo">
                  <div className="card-score-cabecalho">
                    <span className="card-score-rotulo">
                      {tr(
                        '🌟 Nota Atual & Impacto do Artigo',
                        '🌟 Current Rating & Article Impact'
                      )}
                    </span>
                    <span className="pilula-nota-grande verde">
                      ★ {insights.notaArtigo != null ? `${insights.notaArtigo}/10` : '—'} ·{' '}
                      {insights.citacoes ?? 0} {tr('citações', 'citations')}
                    </span>
                  </div>
                  <div className="card-score-principal">
                    {insights.classificacaoArtigo ||
                      tr('Impacto científico avaliado', 'Assessed scientific impact')}
                  </div>
                  <div className="card-score-metricas">
                    <span className="chip-metrica-qualidade">
                      {tr('📊 Média:', '📊 Average:')}{' '}
                      <strong>
                        {insights.citacoesPorAno ?? 0} {tr('cit./ano', 'cit./year')}
                      </strong>
                    </span>
                    {insights.fwci != null && (
                      <span className="chip-metrica-qualidade">
                        {tr('⚡ FWCI (Impacto Relativo):', '⚡ FWCI (Relative Impact):')}{' '}
                        <strong>{insights.fwci}x</strong>
                      </span>
                    )}
                    {insights.percentil != null && (
                      <span className="chip-metrica-qualidade">
                        {tr('🔝 Top', '🔝 Top')}{' '}
                        <strong>{Math.max(1, Math.round((1 - insights.percentil) * 100))}%</strong>{' '}
                        {tr('da área', 'of the field')}
                      </span>
                    )}
                  </div>
                </div>

                {/* 3. NÍVEL DE EVIDÊNCIA DO ARTIGO */}
                <div className="card-score-item evidencia">
                  <div className="card-score-cabecalho">
                    <span className="card-score-rotulo">
                      {tr(
                        '🩺 Nível do Artigo & Delineamento (Oxford CEBM)',
                        '🩺 Article Level & Study Design (Oxford CEBM)'
                      )}
                    </span>
                    <span className="pilula-nota-grande roxo">
                      {tr('NÍVEL', 'LEVEL')}{' '}
                      {(refItem.nivelEvidencia ?? insights.nivelId ?? '').toUpperCase() || '—'}
                    </span>
                  </div>
                  <div className="card-score-principal">
                    {nomeDoNivel(refItem.nivelEvidencia ?? insights.nivelId, tr)}
                  </div>
                </div>
              </div>

              <Campo
                rotulo={tr(
                  '📄 Resumo Completo do Artigo (Abstract + Síntese da Nota)',
                  '📄 Full Article Abstract (Abstract + Note Synthesis)'
                )}
                valor={csl.abstract || ''}
                multilinha
                linhas={9}
                onSalvar={(v) => salvarCsl({ abstract: v })}
              />
            </div>

            {/* Resumo rápido de onde esta referência foi citada no Word (Parágrafo, Linha e Trecho do Artigo) */}
            {(refItem.ocorrenciasWord?.length > 0 || grifos.length > 0) && (
              <div className="bloco-pico" style={{ marginBottom: 10 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 6,
                  }}
                >
                  <h5 style={{ margin: 0, color: 'var(--txt-vermelho)' }}>
                    {tr('📍 Onde você usou no Word (', '📍 Where you used it in Word (')}
                    {refItem.ocorrenciasWord?.length || grifos.length}
                    {tr('x) & Trecho do Artigo', 'x) & Article Excerpt')}
                  </h5>
                  <button className="btn pequeno fantasma" onClick={() => setAba('citacao')}>
                    {tr('Ver / Editar todos →', 'View / edit all →')}
                  </button>
                </div>
                {(refItem.ocorrenciasWord?.length ? refItem.ocorrenciasWord : grifos).map(
                  (oc, i) => {
                    const pag = oc.paginaPdf || oc.paginaDeclarada || oc.pagina || null;
                    const trechoArtigo = oc.trechoPdf || oc.trechoArtigoResumo || oc.trecho || '';
                    const fraseNoWord = oc.fraseContexto || oc.fraseWord || '';
                    const rotuloLoc = oc.numParagrafo
                      ? tr('Parágrafo §{0} · Linha {1}', 'Paragraph §{0} · Line {1}', [
                          oc.numParagrafo,
                          oc.numLinha,
                        ]) + (oc.secao ? ` (${oc.secao})` : '')
                      : oc.ondeCitei || tr('Ocorrência {0}', 'Occurrence {0}', [i + 1]);
                    return (
                      <div
                        key={i}
                        style={{
                          padding: '6px 9px',
                          borderRadius: 6,
                          background: 'var(--painel)',
                          border: '1px solid var(--borda)',
                          borderLeft: '3px solid #2563eb',
                          marginBottom: 5,
                          fontSize: 11.8,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <strong style={{ color: 'var(--txt-azul)' }}>
                            📍 {rotuloLoc}{' '}
                            {pag ? tr('· 📄 Pág. {0} do PDF', '· 📄 P. {0} of the PDF', [pag]) : ''}
                          </strong>
                          {refItem.pdf && pag && (
                            <button
                              className="btn pequeno primario"
                              style={{ padding: '1px 7px', fontSize: 11 }}
                              onClick={() => onAbrirLeitorPdf?.(refItem, pag)}
                            >
                              {tr('📖 Pág.', '📖 P.')} {pag}
                            </button>
                          )}
                        </div>
                        {fraseNoWord && (
                          <div style={{ marginTop: 3 }}>
                            <strong>{tr('No seu Word:', 'In your Word:')}</strong>{' '}
                            <em>&quot;{fraseNoWord}&quot;</em>
                          </div>
                        )}
                        {trechoArtigo && trechoArtigo !== fraseNoWord && (
                          <div style={{ marginTop: 2, color: 'var(--texto-suave)' }}>
                            <strong>{tr('Trecho no Artigo:', 'Excerpt in the article:')}</strong>{' '}
                            &quot;{trechoArtigo}&quot;
                          </div>
                        )}
                      </div>
                    );
                  }
                )}
              </div>
            )}

            <Campo
              rotulo={tr(
                'Autores (um por linha: Sobrenome, Nome)',
                'Authors (one per line: Last name, First name)'
              )}
              valor={autoresParaTexto(csl.author)}
              multilinha
              linhas={3}
              dica={tr(
                'Para autor institucional, coloque entre chaves: {Ministério da Saúde}',
                'For an institutional author, use braces: {Ministry of Health}'
              )}
              onSalvar={(v) => salvarCsl({ author: textoParaAutores(v) })}
            />

            <div className="grade-2">
              <Campo
                rotulo={tr('Data / Ano (AAAA ou AAAA-MM-DD)', 'Date / Year (YYYY or YYYY-MM-DD)')}
                valor={dataParaTexto(csl.issued)}
                onSalvar={(v) => salvarCsl({ issued: textoParaData(v) })}
              />
              <Campo
                rotulo={tr('PMID (PubMed)', 'PMID (PubMed)')}
                valor={csl.PMID || ''}
                onSalvar={(v) => salvarCsl({ PMID: v.trim() })}
              />
            </div>

            {campos.map(([chave, rotulo, rotuloEn]) => (
              <Campo
                key={chave}
                rotulo={tr(rotulo, rotuloEn)}
                valor={csl[chave] || ''}
                onSalvar={(v) => salvarCsl({ [chave]: v })}
              />
            ))}

            <div
              className="rodape-id"
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 10,
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>
                {tr('Chave de citação:', 'Citekey:')} <code>@{refItem.citekey || refItem.id}</code>
                {refItem.citekeyFixa && (
                  <span style={{ marginLeft: 4, fontSize: 11, opacity: 0.8 }}>
                    ({tr('fixa', 'pinned')})
                  </span>
                )}
                <button
                  type="button"
                  className="btn pequeno fantasma"
                  style={{ marginLeft: 6, padding: '1px 6px', fontSize: 11 }}
                  onClick={() => {
                    window.api.sistema.copiarTexto(`@${refItem.citekey || refItem.id}`);
                    avisar(tr('Chave de citação copiada!', 'Citekey copied!'), 'ok');
                  }}
                  title={tr(
                    'Copiar @citekey para Pandoc / Quarto / LaTeX',
                    'Copy @citekey for Pandoc / Quarto / LaTeX'
                  )}
                >
                  <Icone nome="copy" tam={11} />
                </button>
              </span>
              <span>
                {tr('Arquivo:', 'File:')} <code>{refItem.id}.json</code>
              </span>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
