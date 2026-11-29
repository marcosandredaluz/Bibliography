# MultiVerS (`dwadden/multivers`)

- **Repositório:** https://github.com/dwadden/multivers
- **Licença real verificada:** MIT (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** verificação conjunta em nível de documento (resumo inteiro + seleção de sentenças de justificativa/rationale) em vez de classificar apenas pares isolados sem contexto global do resumo.
- **O que pode ser aproveitado:** arquitetura em dois estágios (seleção de sentenças candidatas + predição conjunta de rótulo e rationale) e protocolo de avaliação no SciFact para evoluir a verificação frase a frase do `auditor.cjs`.
- **Forma de integração recomendada:** reimplementação do fluxo de seleção de evidência e rationale em JavaScript/ONNX (e opcionalmente no pipeline de treino em `training/`), com atribuição MIT em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** G; risco baixo de licença (MIT), risco técnico moderado pelo custo de inferência CPU em Electron (exige pré-filtragem rápida por bi-encoder/BM25 antes do Cross-Encoder).
