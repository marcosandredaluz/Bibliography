# PaperMage (`allenai/papermage`)

- **Repositório:** https://github.com/allenai/papermage
- **Licença real verificada:** Apache-2.0 (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** representação unificada de documento científico em camadas indexadas por spans de caracteres e caixas delimitadoras (páginas, blocos, linhas, sentenças, citações, referências, figuras e tabelas), permitindo navegar da afirmação até a página e região exata do PDF.
- **O que pode ser aproveitado:** modelo de dados em camadas (`Document` com camadas `pages`, `paragraphs`, `sentences`, `citations`, `references`, `tables`, `figures`) para substituir arrays soltos no `auditor.cjs` e alimentar a UI de evidência com página e trecho exatos.
- **Forma de integração recomendada:** reimplementação leve em JavaScript/Node (`electron/audit/document_layers.cjs`) inspirada na arquitetura Apache-2.0 do PaperMage, com atribuição em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** M; risco baixo (Apache-2.0, melhora rastreabilidade e reduz retrabalho entre auditores).
