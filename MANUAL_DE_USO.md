# Manual de Uso: Bibliografia Científica (v1.2.1)

Este manual explica o fluxo de trabalho completo dentro do aplicativo, do cadastro de referências à conferência final de manuscritos em `.docx` ou `.pdf`.

> Dica rápida: no painel lateral esquerdo, clique em **Tutorial** para acessar o guia interativo dentro do próprio programa, com checklist de progresso e atalhos diretos.

---

## 1. Visão Geral da Interface (Barra Lateral)

A navegação principal fica fixa na barra lateral esquerda (*Activity Rail*):

- **Biblioteca:** Painel central com coleções e filtros à esquerda, tabela de artigos ao centro (status *A ler*, *Consultada*, *Citada*) e inspetor de metadados, notas PICO e trechos citados à direita.
- **Buscadores:** Pesquisa simultânea e importação direta em bases científicas abertas (PubMed, Europe PMC, Crossref, OpenAlex, ClinicalTrials.gov e Semantic Scholar com resumo TLDR e paginação por cursor) e acesso às bases institucionais.
- **Manuscrito:** Gerenciamento de obras *Consultadas* vs. *Citadas*, vinculação de arquivos `.docx`, seletor rápido (`Ctrl+Shift+B`) e instalação do suplemento `.dotm` para Microsoft Word.
- **Auditoria:** Auditoria reversa de manuscritos `.docx` e `.pdf` (cruzamento de chamadas e referências, verificação em bases científicas, detecção de retratações, plágio e validação semântica offline).
- **PRISMA:** Remoção de duplicatas, triagem de títulos e resumos, diagramação PRISMA 2020 e painel de Risco de Viés (Cochrane RoB 2 / ROBINS-I).
- **Grafo:** Exploração de referências anteriores e posteriores (*backward/forward chaining*) e caderno de síntese.
- **Tutorial:** Guia passo a passo interativo e versão textual do manual.
- **Rodapé da barra lateral:** Alternância de idioma (`PT` / `EN`, com pacotes i18n em `src/locales/` para `pt-BR`, `en`, `es` e `fr`), tema Claro/Escuro e janela de **Versão e Diagnóstico do Sistema**.

---

## 2. Cadastro de Artigos e Download de PDFs

### Opção A — Baixar PDFs gratuitos de artigos já cadastrados
1. Na barra de ferramentas da **Biblioteca**, clique em **Buscar PDFs Gratuitos**.
2. O aplicativo consulta Unpaywall, OpenAlex e Europe PMC, baixa os arquivos em acesso aberto disponíveis e os salva na subpasta `pdfs/` com nome padronizado.
3. Para baixar um único item, clique com o botão direito sobre a linha e escolha **Buscar PDF Gratuito**.

### Opção B — Pesquisar direto nas bases científicas
1. Abra **Buscadores** na barra lateral esquerda.
2. Digite os descritores na barra de busca para consultar as bases abertas.
3. Nos resultados, clique em **+ Biblioteca** para importar os registros selecionados.

### Opção C — Cadastro rápido por DOI, PMID ou ISBN
1. Na barra de ferramentas da Biblioteca, abra **+ Novo Item** e escolha **Colar DOI / PMID / ISBN**.
2. Informe o identificador (ex.: `10.1590/...`, `32109013` ou ISBN) e confirme. Os metadados são preenchidos automaticamente.
3. **Conector opcional `zotero/translation-server`:** Para captura complementar de metadados regionais (como SciELO e BVS), você pode configurar opcionalmente um servidor externo `zotero/translation-server` (desligado por padrão; requer URL própria, ex.: container local). A integração ocorre exclusivamente via HTTP (`POST /web` e `POST /search`), sem empacotar código de tradutores externos, e degrada de forma segura quando o serviço está offline.

### Opção D — Importar PDFs ou arquivos RIS / BibTeX do computador
- **Arquivos soltos:** clique em **+ Novo Item -> Adicionar Arquivos PDF** (ou arraste os arquivos para a janela).
- **Pasta inteira:** use **Importar Pasta de PDFs** para ler os arquivos locais, identificar DOIs e organizar o acervo automaticamente.
- **RIS / BibTeX / Mendeley:** importe coleções existentes em formato `.ris`, `.nbib` ou `.bib`. No Mendeley, exporte a coleção para `.bib` ou `.ris` antes.

---

## 3. Organização: `A ler`, `Consultada` e `Citada`

Na coluna **Uso / Status** da Biblioteca:
- **A ler:** Artigos salvos para leitura futura.
- **Consultada:** Artigos efetivamente estudados para fundamentação (listados em *Bibliografia Consultada*).
- **Citada:** Obras referenciadas nos parágrafos do manuscrito (listadas obrigatoriamente em *Referências*).

Na coluna de marcação rápida, você pode alternar entre não lido e lido, favoritar registros e distribuir artigos em **Coleções / Capítulos** na barra esquerda.

---

## 4. Leitura de PDFs, Grifos e Trechos Citados

1. Dê **duplo-clique** sobre um artigo com PDF anexado para abri-lo em uma aba dedicada na parte superior da tela. Você pode manter vários artigos abertos simultaneamente.
2. Selecione qualquer trecho no PDF e aplique uma das cores de marca-texto da barra superior.
3. Para guardar uma citação, selecione a frase: ela aparece no formulário à direita. Com **✔ Trecho citado** marcado, clique em **+ Salvar trecho da pág.**. O sistema grava a citação com o número exato da página e altera o status da obra para **Citada**.
4. Na aba **Citar** do inspetor direito da Biblioteca, copie a chamada formatada com página (ex.: `(SILVA, 2023, p. 14)`).

---

## 5. Formatação CSL e Integração com Word, Navegador e Pandoc

### Formatação na Biblioteca e no Word
1. Escolha o estilo na barra superior (`ABNT NBR 6023/10520`, `ABNT Numérico`, `Vancouver`, `APA 7ª ed.`) ou instale outros estilos CSL em **+ Estilos**.
2. Clique em **Citar** para copiar a chamada no texto ou em **Criar Bibliografia** para copiar a lista final já formatada (com itálico e recuo).
3. Na tela **Manuscrito**, você pode instalar o suplemento `.dotm` na pasta `STARTUP` do Microsoft Word, usar o seletor rápido `Ctrl+Shift+B` e atualizar campos dinâmicos diretamente pela porta local `23119`.

### Web Clipper, Citekeys (`@chave`) e Pandoc / Quarto
- Cada referência recebe automaticamente uma **chave de citação estável** (ex.: `@silva2024rastreamento`), visível no rodapé do painel **Metadados**, sincronizada em `library.bib` e suportada nos endpoints `/api/v1/citations/resolve` e `/api/v1/citations/bibliography` (mantendo compatibilidade com o `id` legado).
- Na janela de **Versão e Diagnóstico**, copie o **Token Local** caso utilize a extensão Web Clipper (`POST /api/v1/clip`) no navegador.
- Para fluxos em Markdown acadêmico, utilize o filtro em `resources/pandoc/bibliografia_filter.py` com Pandoc ou Quarto (`>= 1.4.0`).
- Para auditar ou atualizar estilos e locales CSL (inclusive `locales-fr-FR.xml`) preservando a licença CC-BY-SA-3.0, utilize `npm run csl:check` ou `npm run csl:sync`.

---

## 6. Auditoria Reversa de Manuscritos (`.DOCX` e `.PDF`)

A aba **Auditoria** confere trabalhos prontos antes da submissão ou defesa:

1. Selecione um arquivo `.docx`, `.pdf` ou cole o texto na área indicada.
2. Execute a auditoria completa (ou um nível específico) para verificar:
   - **Chamadas × Referências:** identifica citações autor-data e numéricas/Vancouver no corpo (inclusive sobrescritos pós-pontuação) e cruza com a lista final.
   - **Autenticidade nas bases:** consulta Crossref, PubMed e OpenAlex por DOI, PMID/PMCID ou título para detectar referências inexistentes, DOIs trocados e artigos retratados.
   - **Conferência de PDFs e semântica PT↔EN:** localiza citações diretas e valida a compatibilidade temática entre a afirmação no texto e o artigo citado usando comparação lexical, extração paralela de PDFs locais e os modelos neurais ONNX offline embarcados (`custom-forensic-minilm` e `custom-forensic-nli-int8` em worker dedicado).
   - **Consistência adicional:** verificação estatística (statcheck), similaridade literal e normas ABNT NBR 6023 / Vancouver.
3. No caso de PDFs publicados em 2 colunas ou com figuras rotacionadas, a segmentação geométrica preserva a ordem correta das referências sem misturar colunas.

---

## 7. Triagem Sistemática (PRISMA 2020) e Risco de Viés

Na aba **PRISMA**:
1. **Duplicatas:** o primeiro nível agrupa registros com DOI, PMID ou título idênticos. A mescla em lote vale só para esses grupos e pede confirmação, pois não pode ser desfeita pela interface. O segundo nível lista **possíveis duplicatas por similaridade** (título, primeiro autor, ano, páginas e periódico), com a pontuação de cada campo. Para cada par, escolha qual registro manter ou marque **Não são duplicatas**; essa decisão fica gravada e o par não volta a aparecer. Pares com DOIs diferentes nunca são sugeridos.
2. **Triagem (Screening):** avalie títulos e resumos marcando inclusão ou motivo de exclusão.
   - **Modo:** escolha **Revisor único** ou **Dois revisores independentes**. No modo com dois revisores, cada pessoa informa o próprio nome e vê apenas a própria fila, sem a decisão da outra. Quando as duas concordam, a decisão é aplicada; divergências e respostas **Talvez** vão para **Conflitos entre revisores**, resolvidos por consenso ou por um terceiro revisor, com justificativa registrada. O painel mostra a concordância observada e o kappa de Cohen. O cegamento vale na interface: quem abre os arquivos da biblioteca consegue ler as decisões gravadas.
   - **Priorização:** com ao menos um registro incluído e um excluído, um modelo local (TF-IDF com Naive Bayes, inspirado no ASReview) ordena a fila pela relevância provável e mostra os termos que pesaram. O modelo só reordena a fila, nunca inclui nem exclui registros.
   - **Critério de parada:** o sistema avisa quando há muitos irrelevantes seguidos (padrão: 50 ou 5% da biblioteca, o que for maior). É apenas uma sugestão; a regra de parada precisa estar descrita no protocolo da revisão. Logo abaixo da fila, a seção **Avaliação do texto completo** lista os registros aprovados na triagem: escolha **Incluir na revisão**, **Excluir (texto completo)** com o motivo selecionado ou **Não recuperado** quando o texto completo não puder ser obtido.
3. **Diagrama PRISMA 2020:** visualize, valide contra o esquema oficial (verificando caixas obrigatórias e consistência interna em `electron/prisma_validator.cjs`) e exporte o fluxograma (Page et al., 2021) com as fases Identificação, Triagem e Incluídos. As caixas mostram registros identificados, duplicatas removidas, registros triados e excluídos, relatórios buscados, não recuperados, avaliados quanto à elegibilidade e excluídos com motivos, e estudos incluídos na revisão. Referências citadas no manuscrito aparecem como informação complementar, pois citar não equivale a incluir na revisão. Pendências (duplicatas não mescladas, triagem ou decisões de texto completo em aberto) são exibidas como avisos.
   - Registros descartados antes desta versão, sem fase registrada, são contados como excluídos na triagem. Referências com status Citada sem decisão explícita são contadas como incluídas, para manter a compatibilidade.
4. **Risco de Viés (RoB 2 / ROBINS-I) e Exportação Gráfica (SVG / PNG):** gere avaliações iniciais estruturadas por domínio com âncoras de evidência, que permanecem obrigatoriamente em `pending_human_review` até confirmação manual de um revisor e registro em log encadeado por SHA-256. Os gráficos de **Risco de Viés (RoB 2 / ROBINS-I)** e do fluxograma **PRISMA 2020** são gerados em formato vetorial `SVG` (incluídos também no Pacote de Submissão `.zip` para preparação de figuras `SVG`/`PNG` de publicação).

---

## 8. Colaboração em Nuvem e LaTeX / Overleaf

- Em vez de um banco SQLite monolítico sujeito a corrupção por sincronização simultânea, cada referência é salva como um arquivo `.json` independente em `referencias/`.
- Para trabalhar em equipe, compartilhe a pasta da biblioteca pelo OneDrive, Google Drive ou Dropbox (marcando a opção *"Sempre manter neste dispositivo"* no Windows).
- O arquivo `library.bib` na raiz da pasta é atualizado automaticamente após cada edição para sincronização direta com LaTeX ou Overleaf.
