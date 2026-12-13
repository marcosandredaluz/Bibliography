# PyAlex (`J535D165/pyalex`)

- **Repositório:** https://github.com/J535D165/pyalex
- **Licença real verificada:** MIT (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** uso sistemático do polite pool do OpenAlex (`mailto`), paginação por cursor (`cursor=*` / `next_cursor`) para resultados além da primeira página, filtros estruturados e reconstrução limpa de resumos invertidos.
- **O que pode ser aproveitado:** padrão de cliente OpenAlex com `mailto` configurável, paginação por cursor em `electron/searchers.cjs` e `electron/metadata.cjs`, e seleção explícita de campos (`select=`) para reduzir tráfego de rede.
- **Forma de integração recomendada:** reimplementação das boas práticas em JavaScript (`electron/searchers.cjs` e `electron/metadata.cjs`), com atribuição MIT em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** P; risco baixo (MIT).
