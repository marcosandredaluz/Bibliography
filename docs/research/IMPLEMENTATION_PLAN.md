# Plano de Implementação (Pós-Diagnóstico da Fase 0)

Base de partida: branch `fix/rodada-4` (`d06a411`), com 37/37 testes em `tests/*.test.cjs`, 2.035/2.035 na calibração massiva, 3.135/3.135 no red-team, 8/8 na Lição 01 e 100% no benchmark ouro.

## Princípios de execução

1. Uma fase por vez, em branch própria (`feat/<fase>`), com commits pequenos no padrão Conventional Commits.
2. TDD obrigatório: escrever primeiro os testes unitários e de integração que definem o comportamento esperado, depois implementar.
3. Rodar toda a suíte antes e depois de cada fase, preservando as APIs públicas (`/api/v1/clip`, `/api/v1/citations/resolve`, `/api/v1/citations/bibliography`, porta `23119`, cabeçalho `X-Bibliography-Local-Token`).
4. Nenhuma decisão automática final em triagem, risco de viés ou acusação de fabricação (`pending_human_review` e log SHA-256).
5. Parar ao final de cada fase com Walkthrough completo e aguardar aprovação antes de iniciar a próxima.

---

## Fase 1: Estabilização de Desempenho e Precisão da Auditoria (`feat/fase1-estabilizacao-auditoria`) — CONCLUÍDA

**Motivação medida na Fase 0:** auditoria offline do TCC v18 levou 419,3 s (Etapa 2B sequencial + NLI em janelas de 2 frases) e apresentou 2 falsos positivos residuais (`SISCAN-API` e conflito D-E em `Descritores`).

- **Entregue:**
  - Extração paralela de PDFs locais na Etapa 2A com fallback imediato para PDF.js e cache de indisponibilidade do healthcheck Python (`apenasServidorAtivo`).
  - Inferência ONNX em lote (`nliBatch`) no worker thread, reduzindo round-trips IPC sem alterar benchmark SciFact.
  - Reconhecimento de siglas compostas hifenizadas (`SISCAN-API`, `HL7-FHIR`) e definições por aposto explicativo.
- **Critério de aceite:** redução expressiva do tempo total no TCC v18 sem regressão nos testes existentes nem no benchmark SciFact. ✓ (5/5 casos aprovados)

## Fase 2: Busca Federada, Metadados, Citekeys e CSL (`feat/fase2-metadados-citekeys-csl`) — CONCLUÍDA

**Origens:** `pyalex` (MIT), `habanero` (MIT), `semanticscholar` (MIT), `metapub` (Apache-2.0), `biopython` (BSD-3-Clause), `zotero-better-bibtex` (MIT), `citation-style-language/styles` e `locales` (CC-BY-SA-3.0), `jgm/citeproc` (BSD-2-Clause).

- **Entregue:**
  - Busca federada paginada para Crossref, ClinicalTrials.gov (API v2) e Semantic Scholar (TLDR + chave opcional) em `electron/searchers.cjs` e `SearchHub.jsx`.
  - `resolverIdentificadoresNcbi` (PMID <-> DOI <-> PMCID) via NCBI PMC ID Converter + E-utilities com limitador sequencial de taxa (3 req/s sem chave, 10 req/s com `NCBI_API_KEY`).
  - Gerador determinístico de citekeys estilo Better BibTeX (`auth_year_title`, desambiguação `a`/`b`/`c`, `citekeyFixa`) integrado a `library.bib`, exportação `.bib` e API Pandoc/Quarto.
  - `locales-fr-FR.xml` oficial, mapeamento de códigos curtos de idioma e `scripts/sync_csl.cjs` com preservação obrigatória de `<info>` e `<rights>` CC-BY-SA-3.0.
- **Critério de aceite:** todos os testes TDD passam (4/4 + 3/3), working tree limpo. ✓

## Fase 3: Cross-Encoder NLI e Triagem Forense (`feat/fase3-cross-encoder-nli`) — CONCLUÍDA

**Origens:** `sentence-transformers` (Apache-2.0), `optimum` (Apache-2.0), `custom-forensic-nli-int8` (modelo interno quantizado INT8).

- **Entregue:**
  - Fallback silencioso e determinístico quando modelo NLI indisponível (sem falha de auditoria).
  - Triagem determinística Top-3 com limiar >= 0,72 e ordenação de sustentação.
  - Inferência real com `custom-forensic-nli-int8` (entail=0,97413, contra=0,983337).
  - Integração aditiva em `auditarManuscrito` (`CONTRADICAO_LOGICA_NLI`).
- **Critério de aceite:** todos os 4 testes TDD passam, integração aditiva sem alterar resultados do benchmark SciFact. ✓

## Fase 4: Memória Editorial, Pre-Flight e Pacote de Submissão Word (`feat/fase4-editorial-submissao-word-com`) — CONCLUÍDA

**Origens:** ICMJE, Saúde Coletiva Brasil, Pandoc/Quarto, PRISMA, RoB.

- **Entregue:**
  - Memória de decisão editorial SHA-256 com supressão e reativação ao editar 1 palavra.
  - Pre-flight editorial ICMJE/Vancouver + Saúde Coletiva Brasil (limites + declarações éticas).
  - Gerador de pacote .zip para submissão (limpeza double-blind .docx, SVGs PRISMA/RoB, resumo).
- **Critério de aceite:** todos os 3 testes TDD passam. ✓

## Fase 5: Bibliometria Local (`feat/fase5-bibliometria-local`) — CONCLUÍDA

**Origens:** `litstudy` (Apache-2.0), `bibliometrix` (GPL-3.0, clean-room), `pybliometrics` (MIT).

- **Entregue:**
  - `electron/bibliometric_network.cjs`: módulo puro (apenas Node.js stdlib) de análise bibliométrica da biblioteca local.
  - Grafo de coautoria (nos = autores, arestas = coautoria com peso por ocorrência).
  - Grafo de cocitação (nos = referências, arestas = citadas juntas) e grafo de acoplamento bibliográfico.
  - Evolução temporal de termos/descritores por ano.
  - Exportação JSON, CSV e GraphML para análise externa (Gephi, VOSviewer, bibliometrix).
  - Métricas de grafo (densidade, grau médio, componentes conectados, grau máximo, autor mais conectado).
- **Critério de aceite:** todos os 8 testes TDD passam + regressão completa das fases 1-4 e calibração especialista verde. ✓

## Fase 6: Acabamento Metodológico, i18n e Integrações Opcionais (`feat/fase6-acabamento-i18n`) — CONCLUÍDA

**Origens:** `robvis` (MIT), `PRISMA2020` (MIT), `JabRef` (MIT), `hypothesis` (BSD-2-Clause), `zotero/translation-server` (AGPL-3.0, externo opcional).

- **Entregue:**
  - Exportação SVG/PNG dos gráficos RoB 2 / ROBINS-I (`src/components/RiskOfBiasPanel.jsx`, `src/lib/exportar_robsvg.cjs`): botões "Exportar SVG"/"Exportar PNG" ativos quando há estudos avaliados; serialização via `XMLSerializer`; renderização em `<canvas>` para PNG com degradação elegante.
  - Validador formal do fluxograma PRISMA 2020 (`electron/prisma_validator.cjs`, `tests/fase6_prisma_schema.test.cjs`): rejeita fases do PRISMA 2009, verifica consistência interna das contagens, valida métricas para SVG, gera relatório de conformidade JSON.
  - Conector `zotero/translation-server` integrado na UI (`electron/main.cjs`, `electron/preload.cjs`, `src/components/SearchHub.jsx`): fonte "Zotero Translation Server" na aba Resultados, handlers IPC `zotero:verificar`/`consultar`/`traduzir`/`configurar`, desligado por padrão, degradação elegante quando offline.
  - i18n em 4 idiomas PT/EN/ES/FR (`src/i18n.jsx`, `src/App.jsx`, `src/locales/{pt-BR,en,es,fr}.json`): pacotes es/fr carregados no `I18nProvider`, seletor de idioma na barra lateral, `menu.version` alinhado em v1.2.1.
  - `MANUAL_DE_USO.md` atualizado com seções da Fase 6; `CHANGELOG.md` com entrada da Fase 6.
- **Critério de aceite:** todos os 4 testes TDD da Fase 6 passam (PRISMA, Zotero, i18n/Manual, Exportação RoB), build Vite verde, benchmark ouro 100%, calibração 8/8. ✓
