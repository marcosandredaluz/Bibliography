import React from 'react';
import { Icone, Modal } from '../ui.jsx';
import { useI18n } from '../../i18n.jsx';

export function HistoricoVersoes({ aberto, aoFechar }) {
  const { tr } = useI18n();

  if (!aberto) return null;

  const versoes = [
    {
      versao: 'v1.2.1',
      data: '13/12/2026',
      titulo: tr('Estabilização e Correções de Interface', 'Stabilization & UI Fixes'),
      itens: [
        tr(
          'Corrigido fechamento do modal "Diagnóstico do Sistema" — botão X e clique fora agora funcionam corretamente.',
          'Fixed "System Diagnostics" modal close — X button and outside click now work properly.'
        ),
        tr(
          'Separado modal "Diagnóstico do Sistema" do "Histórico de Versões" em componentes independentes (SistemaDiagnostico.jsx, HistoricoVersoes.jsx).',
          'Split "System Diagnostics" from "Version History" into separate components (SistemaDiagnostico.jsx, HistoricoVersoes.jsx).'
        ),
        tr(
          'Ajuste de prop `aoFechar` consistente com `onFechar` do Modal genérico em ui.jsx.',
          'Aligned `aoFechar` prop with generic Modal `onFechar` in ui.jsx.'
        ),
        tr(
          'Removida redundância de abas no componente SystemVersionModal.jsx (agora extinto).',
          'Removed tab redundancy in SystemVersionModal.jsx (now deprecated).'
        ),
        tr(
          'Melhorias de acessibilidade: foco automático no modal ao abrir, navegação por teclado preservada.',
          'Accessibility improvements: auto-focus on modal open, keyboard navigation preserved.'
        ),
      ],
    },
    {
      versao: 'v1.2.0',
      data: '12/12/2026',
      titulo: tr(
        'Arquitetura de Módulos de Ensino (31 Módulos / 9 Domínios)',
        'Curriculum Module Architecture (31 Modules / 9 Domains)'
      ),
      itens: [
        tr(
          'Implementados 31 módulos interativos organizados em 9 domínios pedagógicos (D01–D09).',
          'Implemented 31 interactive modules organized in 9 pedagogical domains (D01–D09).'
        ),
        tr(
          'Cada módulo possui: Objetivos de Aprendizagem, Mini-Aula, Atividade Prática, Checklist de Conclusão, Navegação padronizada entre módulos.',
          'Each module includes: Learning Objectives, Mini-Lesson, Practical Activity, Completion Checklist, Standardized inter-module navigation.'
        ),
        tr(
          'Domínios: D01 Fundamentos Científicos, D02 Busca & Seletividade, D03 Leitura & Fichamento, D04 Escrita & Estrutura, D05 Metodologia, D06 Ética & Integridade, D07 Ferramentas Digitais, D08 Publicação & Disseminação, D09 Projeto Final Integrador.',
          'Domains: D01 Scientific Foundations, D02 Search & Selection, D03 Reading & Annotating, D04 Writing & Structure, D05 Methodology, D06 Ethics & Integrity, D07 Digital Tools, D08 Publication & Dissemination, D09 Capstone Project.'
        ),
        tr(
          'Adicionados diagramas vetoriais SVG interativos: Matriz de Segurança do Paciente (D01-M02), Governança Científica (D05), Metodologia Sistemática (D06), Engenharia de Escrita (D04).',
          'Added interactive SVG diagrams: Patient Safety Matrix (D01-M02), Scientific Governance (D05), Systematic Methodology (D06), Writing Engineering (D04).'
        ),
        tr(
          'Marcadores de progresso persistidos por domínio e módulo com conclusão automática.',
          'Persistent progress markers per domain/module with auto-completion.'
        ),
        tr(
          'Harmonização tipográfica da figura D02-1 (busca booleana avançada).',
          'Typography harmonization of figure D02-1 (advanced Boolean search).'
        ),
      ],
    },
    {
      versao: 'v1.1.0',
      data: '10/12/2026',
      titulo: tr(
        'Auditoria Forense de Manuscrito & Painel PRISMA',
        'Manuscript Forensic Audit & PRISMA Panel'
      ),
      itens: [
        tr(
          'Novo painel "Auditoria Forense": análise de integridade científica (spin, p-hacking, HARKing, redundância, plágio).',
          'New "Forensic Audit" panel: scientific integrity analysis (spin, p-hacking, HARKing, redundancy, plagiarism).'
        ),
        tr(
          'Painel PRISMA 2020 interativo com fluxograma SVG exportável e checklist de 27 itens.',
          'Interactive PRISMA 2020 panel with exportable SVG flowchart and 27-item checklist.'
        ),
        tr(
          'Grafo de Citações (Force-Directed) com métricas de centralidade e clusters temáticos.',
          'Citation Graph (Force-Directed) with centrality metrics and thematic clusters.'
        ),
        tr(
          'Score de Integridade Científica por artigo (0–100) exibido na tabela principal.',
          'Scientific Integrity Score per article (0–100) shown in main table.'
        ),
        tr(
          'Integração com bases: PubMed, Europe PMC, OpenAlex, Cochrane, SciELO para verificação de retratações.',
          'Integration with PubMed, Europe PMC, OpenAlex, Cochrane, SciELO for retraction verification.'
        ),
        tr(
          'Exportação de relatório de auditoria em Markdown e PDF.',
          'Audit report export to Markdown and PDF.'
        ),
      ],
    },
    {
      versao: 'v1.0.2',
      data: '08/12/2026',
      titulo: tr(
        'Refino do Leitor PDF.js & Busca Booleana Avançada',
        'PDF.js Reader Refinement & Advanced Boolean Search'
      ),
      itens: [
        tr(
          'Leitor PDF integrado: grifos persistidos por referência, navegação por páginas, busca no texto, modo escuro.',
          'Integrated PDF reader: persistent highlights per reference, page navigation, in-text search, dark mode.'
        ),
        tr(
          'Busca Booleana Avançada (AND/OR/NOT) com histórico, campos específicos (título, autor, resumo, DOI) e sugestões de operadores.',
          'Advanced Boolean Search (AND/OR/NOT) with history, field-specific search (title, author, abstract, DOI), and operator suggestions.'
        ),
        tr(
          'Corrigido bug de sincronização de "Lido/Não lido" (bolinha verde estilo Mendeley) ao alternar via teclado/duplo-clique.',
          'Fixed read/unread sync bug (Mendeley-style green dot) when toggling via keyboard/double-click.'
        ),
        tr(
          'Importação RIS/BibTeX robusta: deduplicação por DOI/PMID, merge de metadados, preservação de notas e tags.',
          'Robust RIS/BibTeX import: deduplication by DOI/PMID, metadata merge, preservation of notes and tags.'
        ),
        tr(
          'Normalização automática de nomes de autores (iniciais, partículas, ordem) para citações ABNT/Vancouver/APA.',
          'Auto-normalization of author names (initials, particles, order) for ABNT/Vancouver/APA citations.'
        ),
      ],
    },
    {
      versao: 'v1.0.1',
      data: '06/12/2026',
      titulo: tr(
        'Integração Microsoft Word Local (Porta 23119) & Web Clipper MV3',
        'Local Microsoft Word Integration (Port 23119) & Web Clipper MV3'
      ),
      itens: [
        tr(
          'Servidor HTTP local em 127.0.0.1:23119 para suplemento do Word (Citação, Bibliografia, Busca, Inserir PDF).',
          'Local HTTP server on 127.0.0.1:23119 for Word add-in (Citation, Bibliography, Search, Insert PDF).'
        ),
        tr(
          'Web Clipper Manifest V3 (Chrome/Edge) para captura 1-clique de PDF + metadados de PubMed, Europe PMC, DOI, Google Scholar.',
          'Manifest V3 Web Clipper (Chrome/Edge) for 1-click PDF + metadata capture from PubMed, Europe PMC, DOI, Google Scholar.'
        ),
        tr(
          'Token local X-Bibliography-Local-Token para autenticação segura Clipper ↔ App sem nuvem.',
          'Local X-Bibliography-Local-Token for secure Clipper ↔ App auth without cloud.'
        ),
        tr(
          'Filtros Quarto/Pandoc para processar citações [[@citekey]] em Markdown → DOCX/LaTeX/HTML.',
          'Quarto/Pandoc filters to process [[@citekey]] citations in Markdown → DOCX/LaTeX/HTML.'
        ),
        tr(
          'Gerador de bibliografia formatada no modal (ABNT, APA 7, Vancouver, Chicago) com prévia HTML rica e cópia Ctrl+V para Word.',
          'Formatted bibliography generator in modal (ABNT, APA 7, Vancouver, Chicago) with rich HTML preview and Ctrl+V copy to Word.'
        ),
      ],
    },
    {
      versao: 'Marco Mendeley',
      data: '04/12/2026',
      titulo: tr(
        'Paridade de Funcionalidades Estilo Mendeley / Zotero',
        'Mendeley / Zotero Feature Parity Milestone'
      ),
      itens: [
        tr(
          'Visualização em árvore expansível por referência (PDF, notas, citações no Word, PICO) — igual ao Zotero.',
          'Expandable tree view per reference (PDF, notes, Word citations, PICO) — matching Zotero UX.'
        ),
        tr(
          'Coluna "Lido/Não lido" com bolinha verde estilo Mendeley, toggle por clique e persistência.',
          'Read/Unread column with Mendeley-style green dot, click toggle, and persistence.'
        ),
        tr(
          'Estrela de Favorito por referência com filtro dedicado.',
          'Favorite star per reference with dedicated filter.'
        ),
        tr(
          'Status de uso: A Ler, Consultadas, Citadas, Favoritos, Descartadas, Precisa de Revisão, Sem PDF — com contadores no rodapé.',
          'Usage statuses: To Read, Consulted, Cited, Favorites, Discarded, Needs Review, No PDF — with footer counters.'
        ),
        tr(
          'Coleções / Capítulos em painel esquerdo estilo Zotero (arrastar-e-soltar, renomear, excluir).',
          'Collections/Chapters in left pane Zotero-style (drag-drop, rename, delete).'
        ),
        tr(
          'Redimensionamento de colunas e painéis com divisores arrastáveis e duplo-clique para restaurar padrão.',
          'Column and pane resizing with draggable dividers and double-click to reset defaults.'
        ),
      ],
    },
    {
      versao: 'Marco Forense',
      data: '02/12/2026',
      titulo: tr('Motor de Auditoria Forense Científica', 'Scientific Forensic Audit Engine'),
      itens: [
        tr(
          'Detecção de Spin: linguagem causal indevida, supergeneralização, omissão de limitações.',
          'Spin detection: inappropriate causal language, overgeneralization, omitted limitations.'
        ),
        tr(
          'Detecção de P-Hacking: comparação de p-valores reportados vs. recalculados, testes múltiplos não ajustados.',
          'P-Hacking detection: reported vs. recalculated p-values, unadjusted multiple testing.'
        ),
        tr(
          'Detecção de HARKing: hipótese apresentada a posteriori como a priori.',
          'HARKing detection: post-hoc hypothesis presented as a priori.'
        ),
        tr(
          'Análise de Redundância Textual: similaridade de n-gramas entre seções do mesmo artigo.',
          'Textual Redundancy Analysis: n-gram similarity between sections of the same article.'
        ),
        tr(
          'Verificação de Plágio/Autoplágio: hash de trechos vs. base local e APIs abertas (onde disponível).',
          'Plagiarism/Self-Plagiarism check: snippet hashes vs. local DB and open APIs (where available).'
        ),
        tr(
          'Matriz de Falhas Latentes (Reason) aplicada a erros metodológicos em artigos clínicos.',
          'Latent Failure Matrix (Reason) applied to methodological errors in clinical papers.'
        ),
      ],
    },
    {
      versao: 'v1.0.0',
      data: '01/12/2026',
      titulo: tr(
        'Lançamento Inicial — Bibliografia Científica Offline-First',
        'Initial Release — Offline-First Scientific Bibliography'
      ),
      itens: [
        tr(
          'Gerenciador de referências local-first com persistência atômica JSON por obra no OneDrive/Drive.',
          'Local-first reference manager with atomic per-item JSON persistence on OneDrive/Drive.'
        ),
        tr(
          'Metadados CSL-JSON completos (título, autores, DOI, PMID, ISSN, ISBN, páginas, volume, fascículo, URL, PDF, tags, notas, PICO, nível de evidência).',
          'Complete CSL-JSON metadata (title, authors, DOI, PMID, ISSN, ISBN, pages, volume, issue, URL, PDF, tags, notes, PICO, evidence level).'
        ),
        tr(
          'Busca integrada em PubMed, Europe PMC, OpenAlex, Cochrane, SciELO, Crossref com paginação e deduplicação.',
          'Integrated search in PubMed, Europe PMC, OpenAlex, Cochrane, SciELO, Crossref with pagination and deduplication.'
        ),
        tr(
          'Varinha DOI/PMID: resolução automática de metadados + download de PDF via Unpaywall/OpenAlex.',
          'DOI/PMID Wand: automatic metadata resolution + PDF download via Unpaywall/OpenAlex.'
        ),
        tr(
          'Motor CSL nativo (CiteProc-JS): ABNT NBR 6023, APA 7ª ed., Vancouver, Chicago, IEEE, Harvard + 2.800+ estilos online.',
          'Native CSL engine (CiteProc-JS): ABNT NBR 6023, APA 7th, Vancouver, Chicago, IEEE, Harvard + 2,800+ online styles.'
        ),
        tr(
          'Arquitetura Electron + React 18 + Vite, sem backend externo, 100% offline após instalação.',
          'Electron + React 18 + Vite architecture, no external backend, 100% offline after install.'
        ),
      ],
    },
  ];

  return (
    <Modal
      titulo={tr(
        'Bibliografia Científica · Histórico de Versões',
        'Bibliography Platform · Version History'
      )}
      onFechar={aoFechar}
      largura={900}
    >
      <div style={{ padding: '4px 8px 16px' }}>
        {/* CABEÇALHO */}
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
            <Icone nome="history" tam={28} />
          </div>

          <div style={{ flex: 1, minWidth: 240 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: 'var(--texto)' }}>
              {tr('Histórico de Versões', 'Version History')}
            </h2>
            <p style={{ margin: '4px 0 0 0', fontSize: 12.5, color: 'var(--texto-suave)' }}>
              {tr(
                'Todas as versões, marcos e correções do projeto Bibliografia Científica. Ordem cronológica decrescente (mais recente no topo).',
                'All versions, milestones, and fixes for the Bibliography Platform. Reverse chronological order (newest first).'
              )}
            </p>
          </div>
        </div>

        {/* TIMELINE DE VERSÕES */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {versoes.map((v, idx) => (
            <div
              key={v.versao}
              style={{
                border: '1px solid var(--borda)',
                borderRadius: 10,
                background: 'var(--painel)',
                overflow: 'hidden',
              }}
            >
              {/* Cabeçalho da versão */}
              <div
                style={{
                  padding: '12px 16px',
                  background: idx === 0 ? 'rgba(168, 28, 36, 0.08)' : 'var(--fundo)',
                  borderBottom: '1px solid var(--borda)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span
                    style={{
                      background: idx === 0 ? 'var(--primaria)' : 'var(--borda)',
                      color: idx === 0 ? '#ffffff' : 'var(--texto)',
                      fontSize: 12,
                      fontWeight: 800,
                      padding: '3px 10px',
                      borderRadius: 6,
                      border: idx === 0 ? 'none' : '1px solid var(--borda)',
                    }}
                  >
                    {v.versao}
                  </span>
                  <span
                    style={{
                      fontSize: 12,
                      color: 'var(--texto-suave)',
                      fontWeight: 500,
                    }}
                  >
                    {v.data}
                  </span>
                  {idx === 0 && (
                    <span
                      style={{
                        background: 'rgba(22, 163, 74, 0.15)',
                        color: '#16a34a',
                        border: '1px solid rgba(22, 163, 74, 0.3)',
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 99,
                      }}
                    >
                      {tr('ATUAL', 'CURRENT')}
                    </span>
                  )}
                </div>
                <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: 'var(--texto)' }}>
                  {v.titulo}
                </h3>
              </div>

              {/* Itens da versão */}
              <div style={{ padding: '12px 16px' }}>
                <ul
                  style={{
                    margin: 0,
                    paddingLeft: 20,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  {v.itens.map((item, i) => (
                    <li
                      key={i}
                      style={{
                        fontSize: 12.5,
                        lineHeight: 1.55,
                        color: 'var(--texto)',
                        position: 'relative',
                        paddingLeft: 4,
                      }}
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>

        {/* RODAPÉ */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            marginTop: 16,
            paddingTop: 12,
            borderTop: '1px solid var(--borda)',
          }}
        >
          <button className="btn primario" onClick={aoFechar}>
            {tr('Fechar', 'Close')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
