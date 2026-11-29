# Better BibTeX (`retorquere/zotero-better-bibtex`)

- **Repositório:** https://github.com/retorquere/zotero-better-bibtex
- **Licença real verificada:** MIT (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** geração determinística e configurável de chaves de citação estáveis (citekeys, ex.: `silva2024rastreamento` ou `auth.lower + year + shorttitle(1,0)`), desambiguação automática com sufixos (`a`, `b`, `c`), fixação de chave por registro e exportação automática contínua de `.bib` limpo para LaTeX/Overleaf/Pandoc. Hoje `electron/bibtexSync.cjs` usa `ref.id` bruto como chave BibTeX.
- **O que pode ser aproveitado:** motor de geração de citekeys configurável por padrão, desambiguação determinística na biblioteca, campo opcional `citekey` fixável no JSON da referência e resolução por `citekey` em `electron/citationsApiRoute.cjs`.
- **Forma de integração recomendada:** reimplementação em JavaScript (`electron/citekey.cjs` integrado a `library.cjs`, `bibtexSync.cjs` e `citationsApiRoute.cjs`), com atribuição MIT em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** P; risco baixo (MIT; manter `ref.id` como fallback para não quebrar documentos Pandoc/Word existentes).
