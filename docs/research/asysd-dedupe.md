# ASySD (`camaradesuk/ASySD`) e dedupe (`dedupeio/dedupe`)

- **Repositórios:** https://github.com/camaradesuk/ASySD e https://github.com/dedupeio/dedupe
- **Licenças reais verificadas:** `ASySD` sob **GPL-3.0** (`LICENSE`); `dedupe` sob **MIT** (`LICENSE`).
- **O que faz melhor que o Bibliography hoje:** desduplicação probabilística e por regras multicampo com bloqueio eficiente para grandes volumes de registros importados de múltiplas bases. A Rodada 2 já implementou o segundo nível aproximado em `src/lib/deduplicacao.mjs` (clean-room para ASySD, inspirado em bloqueio/pontuação do `dedupe`).
- **O que pode ser aproveitado:** calibração adicional de pesos por campo (DOI, PMID, título, autores, ano, páginas, periódico) e exportação de relatório auditável de pares mesclados e rejeitados para o apêndice PRISMA.
- **Forma de integração recomendada:** clean-room para ASySD (GPL-3.0) e adaptação de conceitos de bloqueio do `dedupe` (MIT), já consolidados em `src/lib/deduplicacao.mjs`.
- **Esforço estimado e risco:** P (para relatório auditável de desduplicação); risco nulo em clean-room.
