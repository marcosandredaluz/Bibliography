# Changelog

Todas as mudanças relevantes do projeto Bibliography são documentadas neste arquivo.

## [Não lançado]

- **Instalador:** levava uma versão antiga do leitor de PDF, trazida por uma peça usada só nos testes; por isso as letras com acento saíam separadas (“f ü r”) no programa instalado.
- **Seções e parágrafos do PDF:** títulos reconhecidos pelo tamanho da letra, parágrafos pelo espaço ou recuo e itens de lista separados; números de filiação dos autores não viram citações; referências que continuam na outra coluna depois dos agradecimentos não se perdem.
- **Títulos pelo DOI:** obra com DOI conferido e título gravado errado por uma leitura anterior recebe o título oficial; o que a pessoa escolheu fica. Em página da internet, o nome do órgão não é mais usado como título.
- **Menos alarmes falsos:** PDF em outra língua ou página da internet sem os termos da frase pede conferência manual, não “inconformidade”; apud só quando há um dado numérico; repetição de expressões conforme o tamanho do parágrafo; iniciais de autores e códigos de projeto não são siglas; ano da internet e ano do volume impresso são aceitos.
- **Refazer auditoria de PDF:** o texto guardado por uma versão anterior é relido do arquivo antes de auditar; o próprio artigo é reconhecido também pelo DOI e não é apontado como fonte copiada.
- **Avaliações só com base:** “Conforme” vale apenas para a obra confirmada nas bases e sem divergência (as outras recebem “Conferir”); estudo não reconhecido fica “Não classificado”; sem citações registradas não há nota; quartil e Qualis aparecem como estimados; endereço não é mais usado como título. Bibliotecas antigas são corrigidas ao abrir.
- **Manuscrito em PDF:** leitor novo, que não depende do Python: separa colunas e largura inteira, mantém os sobrescritos, usa o recuo da lista para achar cada referência e tira cabeçalhos e números de linha. Antes, páginas de largura inteira eram cortadas ao meio e as referências saíam misturadas.
- **Auditoria de artigo publicado:** abreviaturas, dados editoriais e “Please cite as” não contam como referências; códigos (HL7, Q1, C50) e filiações dos autores não contam como citações; o próprio artigo não é apontado como fonte copiada.
- **Originais das referências:** a auditoria procura o arquivo de qualquer tipo de obra (artigo, livro, tese, lei, relatório), tenta todos os endereços abertos conhecidos, entra na página quando o link não é o PDF e só aceita o arquivo que confere com a obra. Leis e páginas oficiais sem PDF são salvas em PDF.
- **Motivo real no lugar de “Fechado/Paywall”:** sem versão gratuita, site que recusou, link quebrado, arquivo de outra obra ou base fora do ar, com o endereço para abrir.
- **Varredura da pasta:** ao abrir ou trocar de projeto, cada PDF é reconhecido por DOI, título e autores, com qualquer nome; as cópias são apontadas e só vão para a lixeira com confirmação.
- **PDFs duplicados:** anexar um arquivo que já está na pasta não cria outra cópia, e “Baixar PDFs para a pasta” não sobrescreve obras do mesmo autor e ano.
- **Leitura de PDF:** um leitor só; antes, dois leitores se anulavam e a auditoria ou a varredura ficava sem ler os arquivos até reiniciar o app.
- **Auditoria, leitura de citações:** artigo, capítulo, anexo, tabela e `[...]` depois do ano; Vancouver `(1,3)`, Chicago, APA, Harvard, IEEE e ISO 690 em vários idiomas; o ano da obra não é mais trocado pelo da atualização ou revogação.
- **Auditoria, segunda conferência:** “não citada” ou “sem referência” com indício em contrário aparece como “verificar”, com o lugar no texto.
- **Auditoria, selos:** “Confirmado no resumo” e “Autenticada” só dizem o que foi conferido; regras escritas para obras específicas foram retiradas.
- **Auditoria, menos falsos positivos:** cada citação responde só pelo próprio trecho; lista de referências e cabeçalhos repetidos da fonte fora da busca; `Autor et al. (2017, 2023)` e citação direta com `[...]` reconhecidas.
- **Cascata de acesso aberto:** cache negativo (404 por 7 dias; 429/5xx por 10 min), falta de rede tratada como erro temporário, reserva no OpenAlex por PMID ou título/ISSN e leitura correta da 1ª página do PDF.
- **Artigos na pasta:** conferência ao iniciar e antes da auditoria; botão “Atualizar artigos”.
- **Tabela:** botões de PDF simplificados e botão de detalhes só com o ícone; Tutorial atualizado.
- **Busca por título:** sem DOI/PMID, o arquivo só é anexado se o conteúdo confirmar título e autor.
- **Referência duplicada:** autores do PubMed Central deixam de entrar invertidos e a auditoria reencontra obras sem DOI em vez de criar cópia.
- **Autor institucional:** a auditoria não mistura mais obras diferentes do mesmo órgão e ano; arquivo do computador sem DOI só é anexado se trouxer o título ou o número do ato.
- **Caminhos:** estilos de citação, suplemento do Word, captura web e backend Python voltam a ser encontrados.
- **Captura de página:** a referência volta a ser gravada.
- **Segurança:** o atualizador confere o SHA-256 e pede confirmação; a interface só lê PDFs e só abre pastas da biblioteca.
- **Coleções:** remover pede confirmação.
- **Tela Sistema:** versão lida do `package.json` e histórico resumido.
- **Botões que não respondiam:** importar RIS/BibTeX pelo menu, abrir e mostrar o PDF no leitor e resolver conflito entre revisores voltam a funcionar; a entrada “Importar do Mendeley (SQLite)”, que nunca existiu, foi retirada (use o .bib/.ris exportado).
- **Busca:** o texto dos PDFs é preparado uma vez só; digitar deixa de travar em bibliotecas grandes.
- **Teclado:** projetos, tabela, etapas PRISMA e listas de escolha respondem a Tab, Enter e espaço.
- **Idiomas:** espanhol, francês e chinês com a interface traduzida (tradução automática, sujeita a revisão); o chinês passa a ser mantido ao reabrir.
- **Testes:** `npm test` roda tudo; testes sem o conjunto de dados aparecem como pulados.
- **Correções no Word pela auditoria:** “Tirar apenas a citação” retira só a citação pedida; o alerta só é dado como resolvido quando o arquivo foi mesmo alterado; a citação direta sai com um único par de parênteses.
- **Ler citações de .docx:** obras que já estão na biblioteca não são criadas de novo.
- **PRISMA:** a cópia com o nome do autor invertido não é mais sugerida como registro principal; gráficos de risco de viés exportados completos em SVG e PNG.
- **Projetos:** a lista só oferece pastas que já são bibliotecas do app.
- **Artigos parecidos:** se uma base recusa a consulta, o app tenta a seguinte.
- **Falhas visíveis:** consulta recusada aparece como falha, não como lista vazia; ação que falha mostra um aviso; importar RIS/BibTeX informa quantas referências são novas e quantas já existiam.
- **Caderno e estatísticas:** grifos de toda a biblioteca, sem trechos repetidos; autores contados uma vez só; tamanho e data dos PDFs em Downloads.
- **Estilos de citação:** a lista sugerida só traz estilos que existem para baixar.
- **Word, citações:** “Atualizar” troca a citação em vez de repeti-la e conserta as repetidas por versões anteriores; numeração e letras (2020a, 2020b) batem com a lista; Ctrl+Z desfaz a atualização inteira.
- **Word, faixa de opções:** inserir citação, atualizar e auditar funcionam (os pedidos eram recusados); grifos e comentários vão para o parágrafo certo.
- **Word, painel lateral:** a lista é trocada em vez de repetida; falhas aparecem na tela.
- **Auditoria, citação sem referência:** deixa de sumir quando outra obra, de outro ano, tem um autor com o mesmo sobrenome.
- **Exportar .docx:** gera um documento do Word de verdade, com a lista formatada.
- **PDFs soltos:** os que estão na pasta da biblioteca são cadastrados, sem duplicar obra com o mesmo DOI.
- **OneDrive:** mudanças feitas em outro computador aparecem na tela.
- **Fechar o programa:** não trava mais.
- **Segurança da ponte do Word:** recusa pedidos de outros sites; downloads limitados a 200 MB.
- **Atualizador:** a barra mostra o andamento real do download.
- **Instalador menor:** sem os componentes de Linux e macOS.
- **Motor auxiliar em Python (opcional):** dependências completas e palavras dos PDFs separadas corretamente.
- **Aparência:** textos legíveis nos temas claro e escuro, campos no tema escuro, título da tabela legível com os detalhes abertos, janelas sem botões cortados.
- **Limpeza:** seis módulos, a dependência `mammoth` e cerca de mil linhas de estilo sem uso removidos.

## [1.2.1] - 2026-12-12 (`feat/fase6-acabamento-i18n`)

### Fase 6: Acabamento Metodológico, i18n e Integrações Opcionais (`feat/fase6-acabamento-i18n`)
- **Exportação SVG/PNG dos gráficos RoB 2 / ROBINS-I (`src/components/RiskOfBiasPanel.jsx`, `src/lib/exportar_robsvg.cjs`):**
  - Botões "Exportar SVG" e "Exportar PNG" ao lado do Traffic Light Plot, ativos quando há estudos avaliados.
  - Serialização do elemento SVG via `XMLSerializer` e renderização em `<canvas>` para PNG (degradação elegante sem canvas).
  - Suporte a 4 idiomas (PT/EN/ES/FR) nos rótulos dos botões.
- **Conector zotero/translation-server integrado na UI (`electron/main.cjs`, `electron/preload.cjs`, `src/components/SearchHub.jsx`):**
  - Fonte "Zotero Translation Server" na aba Resultados para busca de metadados regionais (SciELO/BVS/OJS).
  - Handlers IPC `zotero:verificar`, `zotero:consultar`, `zotero:traduzir` e `zotero:configurar`.
  - Desligado por padrão; requer URL configurada pelo usuário; degradação elegante quando offline.
- **i18n completo em 4 idiomas (`src/i18n.jsx`, `src/App.jsx`, `src/locales/{pt-BR,en,es,fr}.json`):**
  - Pacotes `es.json` e `fr.json` carregados no `I18nProvider` com seletor PT/EN/ES/FR na barra lateral.
  - `menu.version` alinhado em v1.2.1 em todos os locales.

### Fase 5: Bibliometria Local (`feat/fase5-bibliometria-local`)
- **Grafo de coautoria, cocitacao e acoplamento bibliografico (`electron/bibliometric_network.cjs`):**
  - Modulo puro (apenas Node.js stdlib) de analise bibliometrica da biblioteca local.
  - Grafo de coautoria: nos = autores (sobrenome normalizado), arestas = coautoria em mesma referencia com peso por ocorrencia e grau de conectividade.
  - Grafo de cocitacao: nos = referencias, arestas = citadas juntas em mesmo grupo de citacao com peso por co-ocorrencia.
  - Grafo de acoplamento bibliografico: referencias que compartilham citacoes, com peso por numero de citacoes compartilhadas.
- **Evolucao temporal de termos/descritores:**
  - Contagem de ocorrencias de termos extraidos de titulos, abstracts e keywords por ano de publicacao, ordenado decrescente.
- **Exportacao JSON, CSV e GraphML:**
  - `exportarJson` com grafos, evolucao temporal e metricas (densidade, grau medio, componentes conectados, grau maximo, autor mais conectado).
  - `exportarCsv` com secoes de nos, arestas e evolucao temporal para analise externa.
  - `exportarGraphMl` no formato padronizado (Gephi, VOSviewer, bibliometrix) com nos, arestas e atributos de peso.

### Fase 4: Memória de Decisão Editorial, Pre-Flight e Pacote de Submissão (`feat/fase4-editorial-submissao-word-com`)
- **Memória de Decisão Editorial (`electron/audit/decision_memory.cjs`):**
  - Assinatura SHA-256 determinística (frase normalizada + ID da referência + código do alerta) persistida em `auditoria_decisoes.json` na pasta do projeto.
  - Supressão automática de alertas já justificados; qualquer alteração de 1 palavra na frase invalida o hash e reativa o alerta imediatamente.
  - Operação atômica com `escreverJsonAtomicoSync` e recarga do disco em `carregarDecisoesEditoriais`.
- **Pre-Flight Editorial (`electron/editorial_preflight.cjs`):**
  - Perfis configuráveis: ICMJE/Vancouver, Saúde Coletiva Brasil (CSP/RSP/C&SC) e Personalizado.
  - Verifica contagem de palavras do Resumo e do corpo, limite máximo de referências e de tabelas/figuras, e presença de declarações éticas (CEP/CAAE, conflito de interesses, financiamento, disponibilidade de dados) reutilizando `auditor_metodologico_clinico.cjs`.
  - Retorna status `ok`/`excedido`/`alerta` por item e resumo geral `aprovado`/`nao aprovado`.
- **Gerador de Pacote de Submissão (.zip) (`electron/submission_packager.cjs`):**
  - Cópia limpa do `.docx` para revisão cega double-blind: remove `<w:fldChar>`/`<w:instrText>`/`<w:fldSimple>`, anonimiza `docProps/core.xml` e `docProps/app.xml`, remove `word/comments.xml`.
  - Diagramas vetoriais SVG: PRISMA 2020 (fluxograma de identificação de estudos) e Risco de Viés (RoB 2 / ROBINS-I).
  - Resumo técnico de conformidade em Markdown (`Resumo_Conformidade_Auditoria.md`).
  - Escrita atômica do `.zip` via `escreverArquivoAtomicoSync`.

### Fase 3: Cross-Encoder NLI (2o Estagio em Cascata)
- **Classificador NLI quantizado (`electron/semantic_onnx.cjs`, `electron/semantic_onnx_worker.cjs`):**
  - Carregamento singleton pre-warmed do modelo `custom-forensic-nli-int8` via worker thread dedicado, com fallback silencioso quando o modelo opcional nao esta presente.
  - `avaliarSustentacaoNliTop3` recebe a frase do manuscrito (hipotese) e os Top-3 blocos filtrados pelo Bi-Encoder (premissas), avalia cada par com `top_k: null` e retorna veredito ordenado (`entailment` / `neutral` / `contradiction`) com `maxEntailment`, `maxContradiction` e `contradicaoDetectada` (limiar 0,72).
  - `avaliarParesNliBatch` avalia pares em lote no worker, reduzindo round-trips IPC sem alterar o benchmark SciFact.
  - Cache de pares NLI em memória e janelas de 2 frases com sobreposicao controlada por abreviaturas (et al., Fig., etc.).
- **Integracao aditiva na auditoria (`electron/auditor.cjs`):**
  - Emissao de alerta `CONTRADICAO_LOGICA_NLI` em `alertasNliContradicao` e `alertasPrecisao` quando o NLI detecta contradicao entre afirmacao do manuscrito e bloco do artigo de referencia.
  - Operacao deterministica: mesmas entradas produzem exatamente as mesmas saidas.

### Fase 2: Busca Federada, Metadados, Citekeys e CSL (`feat/fase2-metadados-citekeys-csl`)

### Fase 2: Busca Federada, Metadados, Citekeys e CSL
- **Busca federada e paginação (`electron/searchers.cjs`, `src/components/SearchHub.jsx`):**
  - Adicionada listagem de resultados importáveis para Crossref, ClinicalTrials.gov (API v2) e Semantic Scholar (com `TLDR` e suporte opcional a `SEMANTIC_SCHOLAR_API_KEY`).
  - Adicionados paginação por cursor (`resultadosPaginados`, botão "Carregar mais resultados" na UI), `mailto` configurável para polite pool no OpenAlex e Crossref, seleção explícita de campos (`select=`) e reconstrução de resumo invertido no OpenAlex.
- **Resolução de identificadores e controle de taxa NCBI (`electron/metadata.cjs`, `.env.example`):**
  - Implementado `resolverIdentificadoresNcbi` (`PMID <-> DOI <-> PMCID`) via NCBI PMC ID Converter API com reserva em E-utilities e cache local.
  - Adicionado limitador sequencial de taxa NCBI (3 req/s sem chave, 10 req/s com `NCBI_API_KEY`), parâmetros `tool`/`email` e variáveis documentadas em `.env.example`.
- **Chaves de citação estáveis (`electron/citekey.cjs`, `electron/library.cjs`, `electron/bibtexSync.cjs`, `electron/importers.cjs`, `electron/citationsApiRoute.cjs`, `src/components/ReferenceDetail.jsx`):**
  - Gerador determinístico de citekeys estilo Better BibTeX (`auth_year_title`, desambiguação alfabética `a`/`b`/`c`, chaves fixas `citekeyFixa`), preservando compatibilidade com `ref.id`.
  - Integração em `library.bib`, exportação `.bib` e API Pandoc/Quarto (`/api/v1/citations/resolve`, `/api/v1/citations/bibliography`).
- **Estilos e locales CSL (`scripts/sync_csl.cjs`, `resources/locales/locales-fr-FR.xml`, `electron/citations.cjs`):**
  - Adicionado `locales-fr-FR.xml` oficial (CC-BY-SA-3.0) e mapeamento de códigos curtos de idioma (`pt`, `en`, `es`, `fr`).
  - Criado script de sincronização e auditoria `scripts/sync_csl.cjs` (`npm run csl:check`, `npm run csl:sync`) com preservação obrigatória de `<info>` e `<rights>` CC-BY-SA-3.0, além de testes de conformidade CSL para ABNT, Vancouver e APA.

### Fase 1: Estabilização de Desempenho e Precisão da Auditoria (`feat/fase1-estabilizacao-auditoria`)
- **Extração paralela e rápida de PDFs (`electron/pythonBridge.cjs`, `electron/audit/pdf_snapshot.cjs`, `electron/auditor.cjs`):**
  - Adicionado cache de indisponibilidade do healthcheck Python e opção `apenasServidorAtivo` para evitar subprocessos `python -c` repetidos por PDF quando o servidor FastAPI está offline.
  - Adicionado `modoRapido` em `extrairTextoPdfNoNode` com fallback imediato para `PDF.js` e extração paralela de PDFs locais na Etapa 2A da auditoria, eliminando o gargalo sequencial da Etapa 2B.
- **Inferência ONNX em lote (`electron/semantic_onnx_worker.cjs`, `electron/semantic_onnx.cjs`):**
  - Adicionado handler `nliBatch` no worker thread ONNX e função `avaliarParesNliBatch`, reduzindo round-trips IPC em `avaliarSustentacaoNliTop3` sem alterar os resultados do benchmark SciFact.
  - Adicionados parâmetros configuráveis (`topN`, `maxBlocosRefino`, `pularRefinoSeBlocoAlto`) em `calcularSimilaridadeSemanticaOnnx`.
- **Redução de falsos positivos (`electron/intra_doc_reconciler.cjs`, `electron/auditor.cjs`):**
  - Reconhecimento de siglas compostas hifenizadas cujos componentes já foram definidos (ex.: `SISCAN-API`, `HL7-FHIR`) e definições por aposto explicativo.
  - Pareamento de citações ABNT de entrada pelo título com reticências (ex.: `Descritores..., 2026`) sem gerar conflito D-E.

### Rodadas 1 a 4 (base `fix/rodada-4`)
- **Retratações Crossref (`electron/metadata.cjs`):** leitura de `updated-by`, distinção entre retratação, expressão de preocupação e correção, registro de `source` e `record-id`, e proteção contra falso positivo ao citar o próprio aviso de retratação.
- **Revisão sistemática (`src/lib/`, `src/components/WordAndPrismaView.jsx`):** fluxograma e contagens PRISMA 2020, triagem por dois revisores independentes com resolução de conflitos e kappa de Cohen, desduplicação em dois níveis com revisão par a par e priorização local TF-IDF + Naive Bayes.
- **Benchmarks (`benchmarks/`):** benchmark SciFact para o Cross-Encoder NLI ONNX (janelas de 2 frases elevando macro-F1 de 0,239 para 0,460 no `dev` modo resumo) e benchmark de extração de referências de PDF contra GROBID no corpus eLife.
- **Extração e referências (`electron/audit/pdf_snapshot.cjs`, `electron/auditor.cjs`):** reserva `PDF.js` quando o backend Python falha e reconhecimento de referências autor-data sem numeração.
- **Metadados:** unificação da versão `1.2.1` em `package.json`, `pyproject.toml`, `README.md`, `README_pt.md`, `CITATION.cff`, `backend/app/main.py` e `SystemVersionModal.jsx`.

## [1.2.0] - 2026-11-18
- Auditoria simbólica (`symbolic_guardian.cjs`), Cross-Encoder NLI multidomínio, reconciliação intra-documento, benchmark ouro e pacote de submissão.

## [1.0.2] - 2026-11-14
- Captura de citações pós-pontuação e layout PDF em 2 colunas com texto rotacionado.

## [1.0.1] - 2026-11-10
- Empacotamento inicial, avisos de terceiros (`THIRD_PARTY_NOTICES.md`) e integração Word `.dotm`.
