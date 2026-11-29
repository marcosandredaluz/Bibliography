# Matriz de melhorias priorizada

Atualizada em 29/11/2026 sobre a branch `fix/rodada-4` (`d06a411`).
A prioridade combina impacto acadêmico, esforço estimado (`P`, `M`, `G`) e risco de licença.

## Itens já concluídos nas Rodadas 1 a 4

| Item | Melhoria | Origem | Licença | Status |
|---|---|---|---|---|
| R1.1 | Ler `updated-by` no Crossref; separar retratação, expressão de preocupação e correção; guardar `source` e `record-id` | Crossref REST API + Retraction Watch | Dados abertos / CC BY 4.0 | Concluído (`fix/rodada-1`) |
| R1.2 | Fluxograma e contagens PRISMA 2020 (registros vs relatórios, duplicatas removidas, triagem vs texto completo) | `PRISMA2020` | MIT | Concluído (`fix/rodada-1`) |
| R1.3 | Unificação de versão `1.2.1` em `package.json`, `pyproject.toml`, `README`, `CITATION.cff` e `main.py` | Interno | Apache-2.0 | Concluído (`fix/rodada-1`) |
| R2.1 | Triagem por dois revisores independentes, tela de conflitos e kappa de Cohen | `ASReview` / Cochrane | Apache-2.0 | Concluído (`fix/rodada-2`) |
| R2.2 | Desduplicação em dois níveis (exata + similaridade pontuada por campos com revisão par a par) | `ASySD` (clean-room) + `dedupe` | GPL-3.0 (clean-room) / MIT | Concluído (`fix/rodada-2`) |
| R2.3 | Priorização da fila de triagem por aprendizado ativo (TF-IDF + Naive Bayes em JS) e critério de parada | `ASReview` | Apache-2.0 | Concluído (`fix/rodada-2`) |
| R3.1 | Benchmark SciFact no `benchmarks/scifact/` (SUPPORTS, REFUTES, NEI) com relatório reproduzível | `SciFact` + `MultiVerS` | CC BY 4.0 / ODC-By / MIT | Concluído (`fix/rodada-3`) |
| R3.2 | Benchmark de extração de referências de PDF (pipeline atual vs GROBID no corpus eLife) | `GROBID` | Apache-2.0 (externo) | Concluído (`fix/rodada-3`) |
| R4.1 | Reserva `pdfjs` quando backend Python falha, reconhecimento de referências autor-data sem numeração e NLI em janelas de 2 frases | Interno + `SciFact` | Apache-2.0 | Concluído (`fix/rodada-4`) |

## Itens pendentes priorizados (próximas fases)

| Prioridade | Melhoria | Origem da ideia | Licença | Esforço | Risco de licença | Fase sugerida |
|---|---|---|---|---|---|---|
| 1 | Otimização de desempenho da auditoria (extração paralela de PDFs na Etapa 2A, cache de `textoExtraido`, reutilização de processo Python/pdfjs, pré-filtro NLI sem perda de recall) e correção de falsos positivos residuais (`SISCAN-API`, entrada pelo título `Descritores`) | Interno + `PaperMage` | Apache-2.0 | M | Nenhum | Fase 1 (Estabilização) |
| 2 | Listagem de resultados de Crossref, ClinicalTrials.gov e Semantic Scholar na busca federada; polite pool (`mailto`) e paginação por cursor no OpenAlex; resolvedor `PMID <-> DOI <-> PMCID` com rate limit NCBI | `pyalex`, `habanero`, `semanticscholar`, `metapub`, `biopython` | MIT / Apache-2.0 / BSD-3-Clause | M | Baixo | Fase 2 (Metadados e Busca) |
| 3 | Chaves de citação estáveis e configuráveis estilo Better BibTeX (`library.bib` e API Pandoc/Quarto) + script de sincronização de estilos/locales CSL com atribuição CC-BY-SA-3.0 e testes de conformidade CSL | `zotero-better-bibtex`, `styles`, `locales`, `citeproc` | MIT / CC-BY-SA-3.0 / BSD-2-Clause | P | Baixo (atribuição CSL) | Fase 2 (Metadados e Busca) |
| 4 | Parser de referências ABNT em texto livre inspirado no AnyStyle (features estruturadas + dataset de treino ABNT) e extrator de PDF plugável (`pdfplumber` \| `GROBID` \| `Docling`) selecionável nas configurações | `anystyle`, `grobid`, `docling`, `papermage` | BSD-2-Clause / Apache-2.0 / MIT | G | Baixo (GROBID/Docling opcionais) | Fase 3 (Extração de Referências e PDF) |
| 5 | Verificação em nível de documento com recuperação bi-encoder + Cross-Encoder NLI e painel de evidência na UI (trecho recuperado, página no PDF, janela NLI, probabilidades e revisão humana) | `PaperQA2`, `MultiVerS`, `OpenScholar`, `sentence-transformers`, `optimum` | Apache-2.0 / MIT | G | Nenhum | Fase 4 (Evidência Documental e NLI) |
| 6 | Rede de coautoria e cocitação da biblioteca local com visualização interativa e exportação (JSON/CSV/GraphML) | `litstudy`, `bibliometrix` (clean-room), `pybliometrics` | Apache-2.0 / MIT | M | Nenhum (clean-room) | Fase 5 (Bibliometria Local) |
| 7 | Exportação SVG/PNG dos gráficos RoB 2 / ROBINS-I (`robvis`), validação formal do esquema PRISMA 2020, ponte opcional para Zotero Translation Server e conclusão de i18n (`es.json`, `fr.json`), `MANUAL_DE_USO.md` e `CHANGELOG.md` | `robvis`, `PRISMA2020`, `translation-server`, `JabRef`, `hypothesis` | MIT / AGPL-3.0 (externo) / BSD-2-Clause | M | Baixo (Translation Server externo) | Fase 6 (Acabamento, i18n e Integrações Opcionais) |
