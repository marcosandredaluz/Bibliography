# semanticscholar (`danielnsilva/semanticscholar`)

- **Repositório:** https://github.com/danielnsilva/semanticscholar
- **Licença real verificada:** MIT (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** busca textual paginada na Semantic Scholar Academic Graph API (`/graph/v1/paper/search`), recuperação de `tldr`, grafo de citações/referências e suporte opcional a `x-api-key` via variável de ambiente. Hoje o Bibliography usa Semantic Scholar apenas em `porSemanticScholar` e `verificarRetratacaoArtigo` (`electron/metadata.cjs`), sem listagem na aba Buscadores.
- **O que pode ser aproveitado:** adicionar Semantic Scholar como fonte completa na aba Buscadores (`electron/searchers.cjs` e `SearchHub.jsx`), exibindo contagem, resultados importáveis, `tldr` e citações, com suporte opcional a `SEMANTIC_SCHOLAR_API_KEY` em `.env`.
- **Forma de integração recomendada:** reimplementação em JavaScript (`electron/searchers.cjs` e `electron/metadata.cjs`), com cache local, backoff para HTTP 429 e atribuição MIT.
- **Esforço estimado e risco:** P; risco baixo (MIT; respeitar limites de taxa da API pública quando sem chave).
