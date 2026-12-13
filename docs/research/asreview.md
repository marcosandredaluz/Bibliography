# ASReview (`asreview/asreview`)

- **Repositório:** https://github.com/asreview/asreview
- **Licença real verificada:** Apache-2.0 (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** priorização contínua por aprendizado ativo com múltiplos classificadores, simulação retrospectiva de economia de leitura e heurísticas formais de critério de parada. A base TF-IDF + Naive Bayes multinomial em JavaScript já foi implementada na Rodada 2 (`src/lib/priorizacao.mjs`).
- **O que pode ser aproveitado:** métricas de curva de ganho (recall vs registros triados) e registro explícito do critério de parada no protocolo exportado da revisão sistemática.
- **Forma de integração recomendada:** reimplementação em JavaScript (já iniciada em `src/lib/priorizacao.mjs`, com atribuição Apache-2.0 em `THIRD_PARTY_NOTICES.md`), mantendo 100% das decisões sob controle humano.
- **Esforço estimado e risco:** P (para complementar métricas/exportação do critério de parada); risco baixo (Apache-2.0).
