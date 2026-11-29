# pandoc-crossref (`lierdakil/pandoc-crossref`) e Quarto (`quarto-dev/quarto-cli`)

- **Repositórios:** https://github.com/lierdakil/pandoc-crossref e https://github.com/quarto-dev/quarto-cli
- **Licenças reais verificadas:** `pandoc-crossref` sob **GPL-2.0** (`LICENSE`); `quarto-cli` sob **MIT** (`COPYRIGHT`, a partir da v1.4.0; versões anteriores a 1.4 eram GPL-2.0).
- **O que faz melhor que o Bibliography hoje:** convenções padronizadas de referências cruzadas (`@fig:`, `@tbl:`, `@sec:`) e pipeline de renderização acadêmica em Markdown/Quarto. O Bibliography já valida a versão do Quarto (`>= 1.4.0`) em `electron/citationsApiRoute.cjs` e fornece o filtro Panflute em `resources/pandoc/bibliografia_filter.py`.
- **O que pode ser aproveitado:** testes de compatibilidade garantindo que o filtro `bibliografia_filter.py` ignore prefixos de referência cruzada (`fig:`, `tbl:`, `eq:`, `sec:`) sem confundi-los com chaves bibliográficas ausentes, além de compatibilidade com `pandoc-crossref` como filtro externo separado.
- **Forma de integração recomendada:** teste de compatibilidade para Quarto (`>= 1.4.0`, MIT) e uso estritamente externo para `pandoc-crossref` (GPL-2.0).
- **Esforço estimado e risco:** P; risco baixo (sem copiar código GPL).
