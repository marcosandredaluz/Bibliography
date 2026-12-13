# Hypothesis (`hypothesis/h`)

- **Repositório:** https://github.com/hypothesis/h
- **Licença real verificada:** **BSD-2-Clause** (arquivo `LICENSE` na raiz).
- **O que faz melhor que o Bibliography hoje:** adoção rigorosa do modelo de dados **W3C Web Annotation** (`target`, `selector` com `TextQuoteSelector` e `TextPositionSelector`, `body`, `motivation`) para ancorar grifos e comentários de forma resiliente a pequenas variações de extração de texto.
- **O que pode ser aproveitado:** enriquecer o formato JSON dos arquivos em `grifos/` (`electron/library.cjs` e `PdfReaderModal.jsx`) com seletores compatíveis com W3C Web Annotation (`exact`, `prefix`, `suffix`, `page`), mantendo retrocompatibilidade com os grifos atuais e permitindo exportação padronizada.
- **Forma de integração recomendada:** adaptação do esquema de dados em JavaScript, com atribuição BSD-2-Clause em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** P; risco baixo (BSD-2-Clause).
