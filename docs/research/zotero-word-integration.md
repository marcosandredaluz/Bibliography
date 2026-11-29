# Zotero Word Integration (`zotero/zotero-word-for-windows-integration`)

- **Repositório:** https://github.com/zotero/zotero-word-for-windows-integration
- **Licença real verificada:** **AGPL-3.0** (arquivo `COPYING` na raiz).
- **O que faz melhor que o Bibliography hoje:** tratamento resiliente de campos `ADDIN` no Microsoft Word em cenários de edição concorrente, desfazer/refazer, notas de rodapé e atualização em lote sem corromper formatação do documento.
- **O que pode ser aproveitado:** apenas o estudo conceitual de robustez de campos `wdFieldAddin` e protocolos de comunicação local, sem copiar código VBA/C++/JS AGPL. O Bibliography já possui implementação própria em `electron/word_dotm_builder.cjs`, `electron/wordServer.cjs` e `resources/word-vba-integration/`.
- **Forma de integração recomendada:** clean-room apenas (já documentado em `THIRD_PARTY_NOTICES.md`).
- **Esforço estimado e risco:** P (melhorias pontuais de robustez no `.dotm` próprio); risco nulo em clean-room.
