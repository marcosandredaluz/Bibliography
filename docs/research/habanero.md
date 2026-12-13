# Habanero (`sckott/habanero`)

- **Repositório:** https://github.com/sckott/habanero
- **Licença real verificada:** MIT (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** cliente completo para Crossref REST API com negociação de conteúdo DOI para CSL-JSON/BibTeX, paginação por cursor (`cursor`), filtros por data/tipo e cabeçalho `User-Agent` com `mailto` para o polite pool.
- **O que pode ser aproveitado:** listagem de resultados do Crossref em `electron/searchers.cjs` (hoje Crossref só fornece contagem em `searchers.cjs`, sem listagem de resultados importáveis), paginação por cursor e negociação de conteúdo robusta em `metadata.cjs`.
- **Forma de integração recomendada:** reimplementação em JavaScript (`electron/searchers.cjs` e `electron/metadata.cjs`), com atribuição MIT em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** P; risco baixo (MIT).
