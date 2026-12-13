# JabRef (`JabRef/jabref`)

- **Repositório:** https://github.com/JabRef/jabref
- **Licença real verificada:** MIT (arquivo `LICENSE` na raiz).
- **O que faz melhor que o Bibliography hoje:** verificador abrangente de consistência de arquivos `.bib` (campos obrigatórios por tipo de entrada, caracteres especiais não escapados, chaves duplicadas, DOIs malformados, links quebrados) e fluxos de limpeza em lote da biblioteca. O Bibliography já possui `verificarIntegridade()` básico em `electron/library.cjs`.
- **O que pode ser aproveitado:** expandir `verificarIntegridade()` e `electron/bibtexSync.cjs` com validação completa de consistência `.bib` (chaves duplicadas, campos obrigatórios por tipo BibTeX, escape LaTeX seguro e relatório acionável na UI).
- **Forma de integração recomendada:** reimplementação em JavaScript (`electron/library.cjs` e `electron/bibtexSync.cjs`), com atribuição MIT em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** P; risco baixo (MIT).
