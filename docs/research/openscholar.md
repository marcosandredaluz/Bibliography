# OpenScholar (`AkariAsai/OpenScholar`)

- **Repositório:** https://github.com/AkariAsai/OpenScholar
- **Licença real verificada:** MIT (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** recuperação em dois estágios (recuperação densa + reranking) orientada a citações verificáveis, garantindo que cada afirmação seja ancorada em passagens reais recuperadas do corpus.
- **O que pode ser aproveitado:** estratégia de reranking de passagens candidatas antes da verificação final e métricas de atribuição/suporte de citações para validar a recuperação de trechos no `auditor.cjs`.
- **Forma de integração recomendada:** reimplementação da lógica de recuperação e reranking em dois estágios em JavaScript (`electron/semantic_onnx.cjs` e `electron/audit/semantic_hybrid.cjs`), com atribuição MIT.
- **Esforço estimado e risco:** M; risco baixo (MIT).
