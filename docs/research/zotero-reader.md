# Zotero (`zotero/zotero`) e Zotero Reader (`zotero/reader`)

- **Repositórios:** https://github.com/zotero/zotero e https://github.com/zotero/reader
- **Licenças reais verificadas:** ambos sob **AGPL-3.0** (arquivos `COPYING` na raiz).
- **O que faz melhor que o Bibliography hoje:** experiência de leitura integrada com painel lateral de anotações coloridas, extração de citações com página exata e navegação rápida entre biblioteca, leitor PDF e notas.
- **O que pode ser aproveitado:** apenas estudo de UX e fluxos de trabalho (atalhos de teclado, filtros por cor de grifo, vínculo direto entre grifo no PDF e citação no manuscrito) para aprimorar `src/components/PdfReaderModal.jsx` e `src/components/ReferenceDetail.jsx` em implementação própria.
- **Forma de integração recomendada:** clean-room apenas (nunca copiar código AGPL).
- **Esforço estimado e risco:** M; risco nulo em clean-room.
