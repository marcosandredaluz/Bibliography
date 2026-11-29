# PaperQA2 (`Future-House/paper-qa`)

- **Repositório:** https://github.com/Future-House/paper-qa
- **Licença real verificada:** Apache-2.0 (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** rastreabilidade explícita de ponta a ponta entre afirmação, trecho recuperado, página/seção da fonte e escore de evidência, apresentando ao usuário exatamente qual passagem sustenta ou contradiz cada alegação. Hoje o Bibliography calcula escores e NLI internamente, mas exibe na UI principalmente mensagens resumidas de alerta.
- **O que pode ser aproveitado:** modelo de objeto de evidência (`claim`, `excerpt`, `page`, `retrieval_score`, `nli_probs`, `source_id`) e padrão de interface de inspeção de evidências por afirmação em `ReverseAuditView.jsx`.
- **Forma de integração recomendada:** reimplementação do modelo de rastreabilidade e painel de evidência na UI React + `auditor.cjs`, com atribuição Apache-2.0 em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** G; risco baixo (Apache-2.0, preserva controle humano obrigatório).
