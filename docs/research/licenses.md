# Licenças dos projetos de referência

O Bibliography é distribuído sob a licença **Apache-2.0** (arquivo `LICENSE` na raiz).
Em 29/11/2026, todas as licenças abaixo foram verificadas diretamente nos arquivos `LICENSE`, `LICENSE.md`, `LICENSE.rst`, `MODEL_LICENSE`, `COPYING`, `DESCRIPTION`, `COPYRIGHT`, `README.md` ou metadados da API do GitHub dos repositórios originais.

Significado das regras de uso adotadas neste projeto:

- **Adaptar:** código permissivo (MIT, BSD-2-Clause, BSD-3-Clause, Apache-2.0) pode ser adaptado com atribuição em `THIRD_PARTY_NOTICES.md` e cabeçalho no arquivo.
- **Dependência / Benchmark:** uso como biblioteca externa compatível ou conjunto de avaliação sem redistribuição indevida.
- **Clean-room:** projeto copyleft (GPL, AGPL, LPPL) ou sem licença explícita compatível; apenas ideias publicadas, formatos e documentação são estudados, sem copiar código.
- **Externo opcional:** executado apenas como processo ou serviço separado opcional iniciado pelo usuário, nunca vinculado ao binário do Bibliography.

## Tabela consolidada de licenças verificadas

| Grupo | Projeto | Repositório | Licença verificada (fonte) | Regra de uso |
|---|---|---|---|---|
| A | GROBID | `kermitt2/grobid` | Apache-2.0 (`LICENSE`) | Externo opcional (serviço HTTP/Docker) e benchmark |
| A | CERMINE | `CeON/CERMINE` | AGPL-3.0 (`LICENSE` / API GitHub) | Clean-room (estudar abordagem apenas) |
| A | AnyStyle | `inukshuk/anystyle` | BSD-2-Clause (`LICENSE`) | Adaptar (features CRF e dataset ABNT em JS/Python) |
| A | Docling | `docling-project/docling` | MIT (`LICENSE` / API GitHub) | Externo opcional ou adaptar |
| A | Marker | `VikParuchuri/marker` | Código Apache-2.0 (`LICENSE`); pesos sob **AI Pubs Open Rail-M (Modified)** (`MODEL_LICENSE`: teto de US$ 5M receita/financiamento, share-alike em saídas e cláusula de não concorrência) | Externo opcional apenas (não empacotar pesos) |
| A | MinerU | `opendatalab/MinerU` | **MinerU Open Source License** (`LICENSE.md`: baseada em Apache-2.0 com limites comerciais de 100M MAU / US$ 20M receita mensal e atribuição obrigatória em serviços web) | Externo opcional apenas |
| A | Nougat | `facebookresearch/nougat` | Código MIT; pesos dos modelos sob **CC-BY-NC** (`README.md`, uso não comercial) | Externo opcional apenas (não empacotar pesos) |
| A | PaperMage | `allenai/papermage` | Apache-2.0 (`LICENSE` / API GitHub) | Adaptar (modelo de documento em camadas) |
| A | Layout Parser | `Layout-Parser/layout-parser` | Apache-2.0 (`LICENSE` / API GitHub) | Adaptar ou externo opcional |
| B | SciFact | `allenai/scifact` | Código Apache-2.0; afirmações/anotações **CC BY 4.0**; resumos S2ORC **ODC-By 1.0** (`LICENSE.md`) | Benchmark externo (dados baixados pelo usuário, fora do git) |
| B | MultiVerS | `dwadden/multivers` | MIT (`LICENSE` / API GitHub) | Adaptar (arquitetura de verificação em nível de documento) |
| B | Sentence-Transformers | `UKPLab/sentence-transformers` | Apache-2.0 (`LICENSE` / API GitHub) | Dependência opcional em `training/` |
| B | Hugging Face Optimum | `huggingface/optimum` | Apache-2.0 (`LICENSE` / API GitHub) | Dependência opcional em `training/` (exportação ONNX INT8) |
| B | PaperQA2 | `Future-House/paper-qa` | Apache-2.0 (`LICENSE` / API GitHub) | Adaptar (rastreabilidade afirmação, trecho, página e score) |
| B | OpenScholar | `AkariAsai/OpenScholar` | MIT (`LICENSE` / API GitHub) | Adaptar (recuperação com citações verificáveis) |
| B | Crossref REST API + Retraction Watch | `CrossRef/rest-api-doc` | Documentação **CC BY 4.0** (`README.md`); metadados públicos abertos | Consumo via API REST com cache local e polite pool |
| C | PyAlex | `J535D165/pyalex` | MIT (`LICENSE` / API GitHub) | Adaptar (boas práticas OpenAlex: `mailto` e paginação por cursor) |
| C | Habanero | `sckott/habanero` | MIT (`LICENSE` / API GitHub) | Adaptar (negociação de conteúdo DOI para CSL-JSON) |
| C | semanticscholar | `danielnsilva/semanticscholar` | MIT (`LICENSE` / API GitHub) | Adaptar (cliente Semantic Scholar Graph API) |
| C | metapub | `metapub/metapub` | Apache-2.0 (`LICENSE` / API GitHub) | Adaptar (resolução PMID, DOI e PMCID e limites NCBI) |
| C | Biopython (Entrez) | `biopython/biopython` | Dual: **Biopython License Agreement** ou **BSD-3-Clause** (`LICENSE.rst`) | Adaptar (respeito a rate limits e `tool`/`email` do NCBI) |
| C | Zotero Translation Server | `zotero/translation-server` | AGPL-3.0 (`COPYING`) | Externo opcional (serviço HTTP separado, sem copiar código) |
| C | Zotero Translators | `zotero/translators` | Sem `LICENSE` na raiz; `AGENTS.md` orienta **AGPL-3.0+** por arquivo | Externo opcional via Translation Server apenas |
| D | ASReview | `asreview/asreview` | Apache-2.0 (`LICENSE` / API GitHub) | Adaptar (aprendizado ativo TF-IDF + Naive Bayes e critério de parada) |
| D | ASySD | `camaradesuk/ASySD` | GPL-3.0 (`LICENSE`) | Clean-room (apenas ideia publicada de pontuação multicampo) |
| D | dedupe | `dedupeio/dedupe` | MIT (`LICENSE`) | Adaptar (bloqueio e revisão par a par) |
| D | PRISMA2020 | `nealhaddaway/PRISMA2020` | MIT (`DESCRIPTION`: `MIT + file LICENSE`) | Adaptar (esquema de caixas e validação do fluxograma) |
| D | robvis | `mcguinlu/robvis` | MIT (`DESCRIPTION`: `MIT + file LICENSE`) | Adaptar (paletas e gráficos traffic-light e summary) |
| D | RobotReviewer | `ijmarshall/robotreviewer` | GPL-3.0 (`LICENSE` / API GitHub) | Clean-room (apenas conceito de sugestão com revisão humana) |
| D | Trialstreamer | `ijmarshall/trialstreamer` | Sem `LICENSE` na raiz; `README.md` remete ao RobotReviewer (**GPL-3.0**) | Clean-room |
| D | metafor | `wviechtb/metafor` | GPL (>= 2) (`DESCRIPTION`) | Clean-room (apenas documentar para módulo futuro) |
| E | CSL Styles | `citation-style-language/styles` | **CC-BY-SA-3.0** (`README.md`: exige menção ao projeto CSL, link para `citationstyles.org` e preservação de autores/contribuidores) | Redistribuir estilos com atribuição e metadados intactos |
| E | CSL Locales | `citation-style-language/locales` | **CC-BY-SA-3.0** (`README.md`: exige menção ao projeto CSL, link e preservação de tradutores) | Redistribuir locales com atribuição e metadados intactos |
| E | citeproc-js | `Juris-M/citeproc-js` | Dual: **CPAL-1.0** ou **AGPL-3.0** (`LICENSE`) | Já é dependência npm (`citeproc`); manter sob CPAL-1.0 |
| E | citeproc (Haskell) | `jgm/citeproc` | BSD-2-Clause (`LICENSE` / API GitHub) | Referência de testes de conformidade CSL |
| E | Better BibTeX | `retorquere/zotero-better-bibtex` | MIT (`LICENSE` / API GitHub) | Adaptar (geração de citekeys estáveis e exportação `.bib`) |
| E | Zotero Word Integration | `zotero/zotero-word-for-windows-integration` | AGPL-3.0 (`COPYING`) | Clean-room (apenas inspiração arquitetural de campos no Word) |
| E | pandoc-crossref | `lierdakil/pandoc-crossref` | GPL-2.0 (`LICENSE`) | Externo opcional (filtro Pandoc separado) |
| E | Quarto CLI | `quarto-dev/quarto-cli` | MIT (`COPYRIGHT`, a partir da v1.4.0; versões < 1.4 eram GPL-2.0) | Teste de compatibilidade (`>= 1.4.0`) |
| E | abnTeX2 | `abntex/abntex2` | LPPL-1.3c (`LICENSE`) | Casos de teste normativos ABNT apenas |
| F | Zotero | `zotero/zotero` | AGPL-3.0 (`COPYING`) | Clean-room (estudo de UX e modelo de dados) |
| F | Zotero Reader | `zotero/reader` | AGPL-3.0 (`COPYING`) | Clean-room (estudo de UX de leitura e anotações) |
| F | JabRef | `JabRef/jabref` | MIT (`LICENSE`) | Adaptar (verificador de integridade `.bib` e UX de biblioteca) |
| F | Better Notes | `windingwind/zotero-better-notes` | AGPL-3.0 (API GitHub) | Clean-room (estudo de notas ligadas a referências) |
| F | Hypothesis | `hypothesis/h` | BSD-2-Clause (`LICENSE`) | Adaptar (modelo W3C Web Annotation para grifos/notas) |
| G | bibliometrix | `massimoaria/bibliometrix` | GPL-3.0 (`DESCRIPTION`) | Clean-room (apenas conceitos bibliométricos) |
| G | litstudy | `NLeSC/litstudy` | Apache-2.0 (`LICENSE`) | Adaptar (redes de coautoria, cocitação e temas locais) |
| G | pybliometrics | `pybliometrics-dev/pybliometrics` | MIT (`LICENSE`) | Adaptar (boas práticas de cache e paginação bibliométrica) |
