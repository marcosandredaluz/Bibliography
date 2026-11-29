# CSL Styles (`citation-style-language/styles`) e Locales (`citation-style-language/locales`)

- **Repositórios:** https://github.com/citation-style-language/styles e https://github.com/citation-style-language/locales
- **Licenças reais verificadas:** **CC-BY-SA-3.0** (Creative Commons Attribution-ShareAlike 3.0 Unported, conforme seção Licensing dos arquivos `README.md` de ambos os repositórios). Exige menção clara ao projeto CSL, link para `https://citationstyles.org/` e preservação integral dos metadados de autores, contribuidores e tradutores nos arquivos XML.
- **O que faz melhor que o Bibliography hoje:** mantém atualizações contínuas da comunidade para estilos ABNT (incluindo variantes universitárias), Vancouver, APA 7ª edição e arquivos de localização (`locales-pt-BR.xml`, `locales-es-ES.xml`, `locales-fr-FR.xml`, `locales-en-US.xml`). Hoje o Bibliography possui cópias estáticas em `resources/estilos/` e `resources/locales/` (sem `locales-fr-FR.xml` e sem script de sincronização).
- **O que pode ser aproveitado:** script de sincronização controlada para atualizar estilos selecionados e locales (incluindo `locales-fr-FR.xml`), validando XML e preservando cabeçalhos de autoria/licença CC-BY-SA-3.0.
- **Forma de integração recomendada:** redistribuição dos arquivos XML selecionados com atribuição explícita em `THIRD_PARTY_NOTICES.md` e script de manutenção em `scripts/` ou `resources/`.
- **Esforço estimado e risco:** P; risco baixo desde que a atribuição e os metadados XML originais sejam preservados.
