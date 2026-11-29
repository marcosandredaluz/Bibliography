# Diagnóstico da Fase 0 (Estado Atual em `fix/rodada-4`)

Data da atualização: 29/11/2026.
Escopo: leitura integral da documentação, estrutura do repositório, execução da suíte de testes e perfilamento diagnóstico sem alteração de código-fonte.

## 1. Estado do repositório e metadados

| Item | Situação verificada |
|---|---|
| Branch atual | `fix/rodada-4` (commit `d06a411 docs(bench): resultados da rodada 4`) |
| Branch `master` local | `93078ad fix: worker thread ONNX, freeze elimination, false positive suppression (TCC v18)` |
| `origin/master` | `6cac344 Release v1.2.0` |
| Versões declaradas | `package.json`: `1.2.1`; `pyproject.toml`: `1.2.1`; `README.md` / `README_pt.md`: `v1.2.1`; `CITATION.cff`: `1.2.1`; `backend/app/main.py`: `1.2.1` |
| Divergências residuais de versão/docs | `MANUAL_DE_USO.md` ainda exibe `v1.1.0` no título; `src/locales/pt-BR.json` e `en.json` trazem `"version": "v1.1.0"` em `menu.version`; `electron/metadata.cjs` usa `UA = 'Bibliografia/1.1.0 ...'`; `electron/searchers.cjs` usa `UA = 'Bibliografia/1.2 ...'`; não existe `CHANGELOG.md` na raiz |
| Traduções (`src/locales/`) | `pt-BR.json` (45 linhas), `en.json` (71 linhas), `es.json` (33 linhas) e `fr.json` (33 linhas); a maior parte da UI usa `tr('pt', 'en')` inline, deixando `es` e `fr` com cobertura parcial |

## 2. Estrutura verificada do projeto

- `src/`: interface React 19 + Vite (`App.jsx`, `ReverseAuditView.jsx`, `WordAndPrismaView.jsx`, `SearchHub.jsx`, `RiskOfBiasPanel.jsx`, `PdfReaderModal.jsx`, `SystemVersionModal.jsx`, `HelpGuideView.jsx`, `src/lib/prisma2020.mjs`, `triagemDupla.mjs`, `deduplicacao.mjs`, `priorizacao.mjs`, `csl.js`, `pdf.js`, `pdfSearch.js`).
- `electron/`: processo principal Electron (`main.cjs`), servidor HTTP local na porta `23119` (`wordServer.cjs`, `clipperRoute.cjs`, `citationsApiRoute.cjs`), biblioteca atômica (`library.cjs`, `bibtexSync.cjs`, `atomicWrite.cjs`), metadados e busca (`metadata.cjs`, `searchers.cjs`, `importers.cjs`, `scielo_bvs_parser.cjs`), auditores (`auditor.cjs`, `semantic_onnx.cjs`, `semantic_onnx_worker.cjs`, `audit/semantic_hybrid.cjs`, `audit/symbolic_guardian.cjs`, `audit/docx_extractor.cjs`, `audit/pdf_snapshot.cjs`, `audit/decision_memory.cjs`, `intra_doc_reconciler.cjs`, `figuras_tabelas_auditor.cjs`, `abnt_nbr6023_auditor.cjs`, `auditor_metodologico_clinico.cjs`, `statcheck_forense.cjs`, `rede_citacoes_forense.cjs`, `tortured_phrases_detector.cjs`, `estilometria_academica.cjs`, `periodicos_predatorios_detector.cjs`, `corrupcao_biomedica_detector.cjs`, `fomento_afiliacoes_auditor.cjs`, `tfidf_claim_support.cjs`, `bm25_scorer.cjs`, `field_composite_scorer.cjs`, `lener_br_classifier.cjs`, `bibliometric_xray.cjs`, `editorial_preflight.cjs`, `submission_packager.cjs`, `laudo_pericial_generator.cjs`, `rob_assessor.cjs`, `pythonBridge.cjs`).
- `backend/`: pipeline Python (`pdf_layout_pipeline.py`, `citation_regex.py`, `semantic_inference.py`, `chronological_rules.py`, `typographical_norm.py`, `fulltext_scanner.py`), adaptador FastAPI Word (`integration_word/api.py`), extratores regionais (`scielo.py`, `bvs_lilacs.py`), sistema de plugins `pluggy` (`plugin_system/`).
- `resources/`: 45+ estilos CSL (incluindo 18 variantes ABNT), 4 locales CSL, filtro Pandoc/Quarto (`bibliografia_filter.py`), suplemento Word `.dotm`/VBA (`word-vba-integration/`), Web Clipper MV3 (`web-clipper/`).
- `training/` e `calibration_gate/`: scripts Colab de fine-tuning/exportação ONNX INT8, modelos locais `custom-forensic-minilm` e `custom-forensic-nli-int8`, e gate de calibração (`run_calibration.py`, `test_gate.py`).
- `benchmarks/` e `tests/`: 37 arquivos `tests/*.test.cjs`, 4 scripts raiz (`test-calibracao-massiva.mjs`, `test-redteam-bateria-03.mjs`, `test-licao-01.mjs`, `test-exaustivo.mjs`), corpus eLife em `tests/bancada/`, benchmarks SciFact e extração de referências em `benchmarks/`.

## 3. Linha de base da suíte de testes (executada em 29/11/2026)

| Suíte / Comando | Resultado | Observações |
|---|---|---|
| `tests/*.test.cjs` (37 arquivos, Node v24.21.0) | **37/37 aprovados** (0 falhas) | Inclui `test_rodada1_*` a `test_rodada4_*`, `test_regressao_v18_*`, `fase2_*`, `fase3_*`, `fase4_*` |
| `npm run test:calibracao` (`test-calibracao-massiva.mjs`) | **2.035/2.035 aprovados** (0,96 s) | 8 suítes combinatórias e DOCX reais |
| `npm run test:calibracao` (`test-redteam-bateria-03.mjs`) | **3.135/3.135 aprovados** | 6 vetores adversariais |
| `npm run test:calibracao` (`test-licao-01.mjs`) | **8/8 aprovados** | Casos de regressão da Lição 01 |
| `npm run test:benchmark` (`tests/run_golden_benchmark.cjs`) | **100% precisão e recall** | 4 cenários multidomínio (0 falsos positivos, 5/5 falhas detectadas) |
| `python tests/test_anti_overfitting.py` (Python 3.15.2) | **0 violações** | Regra de ouro anti-overfitting em `electron/` e `src/` |
| `npm run build` (`vite build`) | **Sucesso em 726 ms** | 47 módulos transformados |
| `pytest` (`backend/tests/test_core_algorithms.py`, `calibration_gate/test_gate.py`) | **Não executado** | `pytest`, `pluggy` e `bs4` não estão instalados no Python 3.15.2 local (`pdfplumber`, `pypdf`, `fastapi`, `uvicorn`, `numpy`, `pydantic`, `requests` estão presentes) |

## 4. O que já foi entregue nas Rodadas 1 a 4 (em `fix/rodada-4`)

1. **Retratações Crossref (`electron/metadata.cjs`):** leitura correta de `updated-by` (em vez de `update-to`), separação entre retratação, expressão de preocupação (`expression_of_concern`) e correção (`correction`), preservação de `source` e `record-id`, e proteção contra falso positivo ao citar o próprio aviso de retratação.
2. **PRISMA 2020 (`src/lib/prisma2020.mjs` e `WordAndPrismaView.jsx`):** separação entre registros e relatórios, contagem de duplicatas removidas, distinção entre exclusão na triagem, não recuperado e exclusão no texto completo, e separação entre estudo incluído na revisão e obra citada no manuscrito.
3. **Triagem por dois revisores (`src/lib/triagemDupla.mjs`):** identificação de revisor, decisões independentes cegas na interface, resolução de conflitos e cálculo de kappa de Cohen.
4. **Desduplicação em dois níveis (`src/lib/deduplicacao.mjs`):** regras exatas seguidas de similaridade aproximada pontuada por campos com revisão par a par e confirmação explícita.
5. **Priorização por aprendizado ativo (`src/lib/priorizacao.mjs`):** TF-IDF + Naive Bayes multinomial local em JS com heurística de critério de parada e sem decisões automáticas.
6. **Benchmarks reproduzíveis (`benchmarks/`):**
   - SciFact NLI (`benchmarks/scifact/`): acurácia 0,546 e macro-F1 0,460 no `dev` modo resumo com janelas de 2 frases (`app`), contra 0,416 e macro-F1 0,239 no bloco inteiro (`par`).
   - Extração de referências (`benchmarks/extracao_referencias/`): 58 PDFs eLife (2.805 referências), segmentação F1 0,817 (P 0,821 / R 0,813), DOI F1 0,971, primeiroAutor F1 0,729, ano F1 0,808, título F1 0,725; reserva `pdfjs` quando o backend Python falha; GROBID ainda não executado por ausência de serviço local na rodada.
7. **Risco de Viés (`electron/rob_assessor.cjs` e `RiskOfBiasPanel.jsx`):** RoB 2 e ROBINS-I com gráficos traffic-light e summary bar SVG, paletas Cochrane e colourblind, revisão humana obrigatória (`pending_human_review`) e trilha SHA-256 append-only.

## 5. Lacunas confirmadas e achados de perfilamento real

### L1. Gargalos de desempenho e falsos positivos residuais na auditoria (medidos em `TCC_Etapa1_Marcos_Andre_da_Luz_v18.docx`)
Em execução diagnóstica offline na branch `fix/rodada-4` (64 referências, 94 citações, biblioteca `REFERENCIAL` com 65 obras e 30 PDFs sem `textoExtraido` pré-salvo):
- **Tempo total:** 419,3 s (quase 7 minutos offline).
- **Etapa 2B (~82 s a 287 s dependendo do cache de texto):** `extrairTextoPdfNoNode` roda sequencialmente na Etapa 2B e, quando o servidor FastAPI Python não está ativo, `pythonBridge.cjs` aguarda timeout de healthcheck e dispara um processo `python -c` por PDF; além disso, a Etapa 2B não emite progresso granular entre referências.
- **Etapa 5/6 (~324 s):** a avaliação NLI em janelas de 2 frases (`3ddb257`) elevou o custo para até 9 inferências Cross-Encoder por citação, executadas sequencialmente no loop de ocorrências.
- **Falso positivo residual de sigla (`intra_doc_reconciler.cjs`):** `SISCAN-API` no §87 foi sinalizada como sigla sem definição, embora `SISCAN` e `API` já constem na Lista de Siglas e em `SIGLAS_UNIVERSAIS`.
- **Conflito D-E em entrada pelo título (`auditor.cjs`):** `Descritores (2026)` gerou chave `descritores:2026` no texto e `descritoresem:2026` na lista de referências (`DESCRITORES em Ciências da Saúde: DeCS...`), disparando 1 conflito de pareamento D-E.

### L2. Lacunas funcionais do plano de evolução ainda não implementadas
1. **Extração de PDF e referências (Fase 3):**
   - Não há parser de referências ABNT em texto livre por CRF/features estruturadas inspirado no AnyStyle.
   - Não há seletor configurável de extrator plugável (`pdfplumber` | `GROBID` | `Docling`) nas configurações do aplicativo.
   - Não há representação interna em camadas (páginas, blocos, frases, citações, figuras) inspirada no PaperMage.
2. **Busca federada e metadados (Fase 5):**
   - `electron/searchers.cjs` lista resultados apenas para `pubmed`, `europepmc` e `openalex`; `crossref` e `ctgov` só retornam contagens, e `semanticscholar` não aparece na listagem de resultados nem no catálogo de busca federada.
   - `resultadosOpenAlex` não usa paginação por cursor nem `mailto` explícito na query string (polite pool).
   - Não há resolvedor unificado `PMID <-> DOI <-> PMCID` via NCBI ID Converter / Entrez com controle de taxa (3 req/s sem chave, 10 req/s com `NCBI_API_KEY` em `.env`).
   - `electron/bibtexSync.cjs` usa `ref.id` bruto como chave BibTeX, sem gerador configurável de citekeys estáveis estilo Better BibTeX.
   - Não há script de sincronização/atualização de estilos e locales CSL com preservação de atribuição CC-BY-SA-3.0, nem execução da suíte oficial de testes CSL.
3. **Verificação em nível de documento e UI de evidência (Fase 6):**
   - A UI de auditoria (`ReverseAuditView.jsx`) ainda não exibe um painel estruturado de evidência por afirmação com os Top-K trechos recuperados (bi-encoder + Cross-Encoder NLI), número de página no PDF, janela avaliada e probabilidades (`entailment`, `neutral`, `contradiction`) no estilo PaperQA2 / MultiVerS.
   - O modelo NLI atual (`custom-forensic-nli-int8`) tem baixa revocação em `REFUTES` no SciFact (0,085 no modo resumo `app`), exigindo melhoria de recuperação de trechos e calibração/treino documentado em `training/`.
4. **Bibliometria local (Fase 7):**
   - `electron/bibliometric_xray.cjs` gera métricas descritivas básicas (autocitação, idade mediana, concentração), mas não constrói nem exporta redes de coautoria e cocitação da biblioteca local (estilo `litstudy` / `bibliometrix` clean-room).
5. **Revisão sistemática (ajustes finos da Fase 4):**
   - `RiskOfBiasPanel.jsx` já possui gráficos traffic-light e summary bar SVG, mas falta exportação direta dos gráficos SVG/PNG e validação formal do JSON/SVG do fluxograma PRISMA 2020 contra o esquema do `PRISMA2020`.
6. **Documentação, i18n e higiene de versão:**
   - Completar `src/locales/es.json` e `src/locales/fr.json`, alinhar `menu.version` em `pt-BR.json`/`en.json`, atualizar `MANUAL_DE_USO.md` para `v1.2.1`, atualizar `UA` em `metadata.cjs`/`searchers.cjs` e criar `CHANGELOG.md`.
