# citeproc-js (`Juris-M/citeproc-js`) e citeproc Haskell (`jgm/citeproc`)

- **Repositórios:** https://github.com/Juris-M/citeproc-js e https://github.com/jgm/citeproc
- **Licenças reais verificadas:** `citeproc-js` sob licença dual **CPAL-1.0** ou **AGPL-3.0** (`LICENSE`); `jgm/citeproc` sob **BSD-2-Clause** (`LICENSE`).
- **O que faz melhor que o Bibliography hoje:** `citeproc-js` já é a dependência usada pelo Bibliography (`citeproc` v2.4.63 em `package.json`), enquanto `jgm/citeproc` oferece uma suíte abrangente de casos de teste de conformidade CSL (desambiguação, et al., ordenação, datas aproximadas, sufixos `a`/`b`).
- **O que pode ser aproveitado:** incorporar casos de teste de conformidade CSL inspirados na suíte oficial CSL / `jgm/citeproc` (BSD-2-Clause) para validar `electron/citations.cjs` em ABNT, Vancouver e APA.
- **Forma de integração recomendada:** manter `citeproc` sob CPAL-1.0 como dependência existente e adaptar casos de teste CSL em `tests/`.
- **Esforço estimado e risco:** P; risco baixo.
