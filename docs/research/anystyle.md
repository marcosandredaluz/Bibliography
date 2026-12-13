# AnyStyle (`inukshuk/anystyle`)

- **Repositório:** https://github.com/inukshuk/anystyle
- **Licença real verificada:** BSD-2-Clause (arquivo `LICENSE` na raiz do repositório).
- **O que faz melhor que o Bibliography hoje:** parsing estruturado de referências bibliográficas em texto livre por campos (autor, título, periódico, volume, número, páginas, ano, editora, local, URL, DOI) usando sequenciamento por CRF e conjunto rico de features lexicais e tipográficas. Hoje o Bibliography extrai principalmente primeiro autor, ano, título e DOI em `electron/auditor.cjs`, sem separar periódico, volume e páginas.
- **O que pode ser aproveitado:** taxonomia de rótulos de sequência, engenharia de features (pontuação, caixa alta, padrões numéricos, preposições, marcadores de edição/volume/página) e criação de um conjunto de treino/teste específico para referências ABNT NBR 6023 e Vancouver em português e inglês.
- **Forma de integração recomendada:** reimplementação em JavaScript/Python (inspirada nas features BSD-2-Clause, com atribuição em `THIRD_PARTY_NOTICES.md`) para parsing de listas coladas e referências extraídas de PDF.
- **Esforço estimado e risco:** G; risco baixo (licença BSD-2-Clause compatível com Apache-2.0; exige cuidado para não introduzir regressões nos testes de calibração ABNT/Vancouver existentes).
