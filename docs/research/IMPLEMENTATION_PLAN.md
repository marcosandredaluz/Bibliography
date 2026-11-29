# Plano de Implementação (Pós-Diagnóstico da Fase 0)

Base de partida: branch `fix/rodada-4` (`d06a411`), com 37/37 testes em `tests/*.test.cjs`, 2.035/2.035 na calibração massiva, 3.135/3.135 no red-team, 8/8 na Lição 01 e 100% no benchmark ouro.

## Princípios de execução

1. Uma fase por vez, em branch própria (`feat/<fase>`), com commits pequenos no padrão Conventional Commits.
2. TDD obrigatório: escrever primeiro os testes unitários e de integração que definem o comportamento esperado, depois implementar.
3. Rodar toda a suíte antes e depois de cada fase, preservando as APIs públicas (`/api/v1/clip`, `/api/v1/citations/resolve`, `/api/v1/citations/bibliography`, porta `23119`, cabeçalho `X-Bibliography-Local-Token`).
4. Nenhuma decisão automática final em triagem, risco de viés ou acusação de fabricação (`pending_human_review` e log SHA-256).
5. Parar ao final de cada fase com Walkthrough completo e aguardar aprovação antes de iniciar a próxima.

---

## Fase 1: Estabilização de Desempenho e Precisão da Auditoria (`feat/fase1-estabilizacao-auditoria`)

**Motivação medida na Fase 0:** auditoria offline do TCC v18 levou 419,3 s (Etapa 2B sequencial + NLI em janelas de 2 frases) e apresentou 2 falsos positivos residuais (`SISCAN-API` e conflito D-E em `Descritores`).

- **Escopo:**
  - Mover extração de texto de PDFs locais sem `textoExtraido` para o pool paralelo da Etapa 2A com emissão de progresso granular e persistência segura do texto extraído (quando não estiver em modo somente leitura).
  - Evitar spawn repetido de processos `python -c` em `pythonBridge.cjs` quando o servidor FastAPI não estiver ativo (cache de indisponibilidade na sessão ou fallback direto para `pdfjs` após primeira falha, mantendo opção explícita).
  - Otimizar cascata NLI em `auditor.cjs` / `semantic_onnx.cjs` (cache de janelas por par, batching no worker ONNX e pré-triagem lexical antes de acionar janelas NLI) sem degradar as métricas do benchmark SciFact.
  - Corrigir reconhecimento de siglas compostas hifenizadas (`SISCAN-API`) em `intra_doc_reconciler.cjs` quando os componentes já foram definidos, e alinhar chave de entrada pelo título (`Descritores...`) em `auditor.cjs`.
- **Critério de aceite:** redução expressiva do tempo total no TCC v18 sem regressão nos 37 testes existentes nem no benchmark SciFact.

## Fase 2: Busca Federada, Metadados, Citekeys e CSL (`feat/fase2-metadados-citekeys-csl`)

**Origens:** `pyalex` (MIT), `habanero` (MIT), `semanticscholar` (MIT), `metapub` (Apache-2.0), `biopython` (BSD-3-Clause), `zotero-better-bibtex` (MIT), `citation-style-language/styles` e `locales` (CC-BY-SA-3.0), `jgm/citeproc` (BSD-2-Clause).

- **Escopo:**
  - Adicionar listagem de resultados em `electron/searchers.cjs` e `SearchHub.jsx` para Crossref, ClinicalTrials.gov e Semantic Scholar, com paginação por cursor no OpenAlex e `mailto` configurável (polite pool).
  - Implementar resolvedor unificado `PMID <-> DOI <-> PMCID` via NCBI ID Converter / Entrez com controle de taxa e suporte opcional a `NCBI_API_KEY` via `.env` (atualizar `.env.example`).
  - Implementar gerador configurável de chaves de citação estáveis estilo Better BibTeX (`electron/citekey.cjs`) integrado a `library.cjs`, `bibtexSync.cjs` e `citationsApiRoute.cjs` (preservando compatibilidade com `ref.id` existente).
  - Criar script de sincronização de estilos e locales CSL com preservação obrigatória de atribuição CC-BY-SA-3.0 e adicionar testes de conformidade CSL.

## Fase 3: Extração de Referências ABNT e Extrator Plugável (`feat/fase3-extracao-plugavel`)

**Origens:** `anystyle` (BSD-2-Clause), `grobid` (Apache-2.0, externo), `docling` (MIT, externo/adaptar), `papermage` (Apache-2.0).

- **Escopo:**
  - Criar parser de referências ABNT em texto livre inspirado nas features estruturadas do AnyStyle (autor pessoal/corporativo, entrada pelo título, título, periódico/evento, volume, número, páginas, ano, DOI, URL, data de acesso) com conjunto de testes ABNT (incluindo casos inspirados no `abntex2`).
  - Definir representação interna em camadas do documento auditado (páginas, blocos, frases, citações, ilustrações/tabelas) inspirada no PaperMage.
  - Implementar interface de extrator de PDF plugável (`pdfplumber` | `grobid` | `docling`) selecionável nas configurações do aplicativo, com degradação elegante para `pdfplumber`/`pdfjs` quando serviços externos estiverem offline.
  - Reexecutar `benchmarks/extracao_referencias/rodar_extracao.cjs` comparando os extratores disponíveis.

## Fase 4: Verificação em Nível de Documento e UI de Evidência (`feat/fase4-evidencia-documental`)

**Origens:** `PaperQA2` (Apache-2.0), `MultiVerS` (MIT), `OpenScholar` (MIT), `sentence-transformers` (Apache-2.0), `optimum` (Apache-2.0).

- **Escopo:**
  - Evoluir a verificação de afirmações para recuperação em dois estágios (bi-encoder + Cross-Encoder NLI) retornando os Top-K trechos com página no PDF, janela avaliada, escore de recuperação e probabilidades NLI (`entailment`, `neutral`, `contradiction`).
  - Exibir na UI (`ReverseAuditView.jsx`) o painel rastreável de evidência por afirmação (afirmação no manuscrito, trecho literal da fonte, página, escore e ação humana de confirmação/rejeição registrada na memória editorial SHA-256).
  - Padronizar exportação/quantização ONNX INT8 em `training/` com `optimum` e documentar protocolo de avaliação no `calibration_gate/` e `benchmarks/scifact/`.

## Fase 5: Bibliometria Local (`feat/fase5-bibliometria-local`)

**Origens:** `litstudy` (Apache-2.0), `bibliometrix` (GPL-3.0, clean-room), `pybliometrics` (MIT).

- **Escopo:**
  - Construir módulo puro de análise bibliométrica da biblioteca local (`electron/bibliometric_network.cjs`): grafo de coautoria, grafo de cocitação/acoplamento bibliográfico por referências compartilhadas e evolução temporal de termos/descritores.
  - Exibir visualização interativa na UI com exportação em JSON, CSV e GraphML para análise externa.

## Fase 6: Acabamento Metodológico, i18n e Integrações Opcionais (`feat/fase6-acabamento-i18n`)

**Origens:** `robvis` (MIT), `PRISMA2020` (MIT), `JabRef` (MIT), `hypothesis` (BSD-2-Clause), `zotero/translation-server` (AGPL-3.0, externo opcional).

- **Escopo:**
  - Adicionar exportação SVG/PNG dos gráficos RoB 2 / ROBINS-I e validação formal do fluxograma PRISMA 2020 contra o esquema oficial.
  - Adicionar conector opcional para `zotero/translation-server` externo (URL configurável, timeout, sem copiar código AGPL) para captura de metadados regionais (SciELO/BVS).
  - Completar traduções `src/locales/es.json` e `src/locales/fr.json`, alinhar `menu.version` em `pt-BR.json`/`en.json`, atualizar `UA` em `metadata.cjs`/`searchers.cjs`, atualizar `MANUAL_DE_USO.md` e criar `CHANGELOG.md`.
