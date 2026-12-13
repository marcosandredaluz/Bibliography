# Sentence-Transformers (`UKPLab/sentence-transformers`)

- **Repositório:** https://github.com/UKPLab/sentence-transformers
- **Licença real verificada:** Apache-2.0 (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** pipeline maduro de treinamento e ajuste fino de bi-encoders multilíngues (para pré-recuperação densa de trechos) e Cross-Encoders NLI (para reclassificação e detecção de contradição), com perdas contrastivas e avaliação padronizada.
- **O que pode ser aproveitado:** scripts de treino em `training/` para ajustar o bi-encoder (`custom-forensic-minilm`) e o Cross-Encoder NLI (`custom-forensic-nli-int8`) com pares bilíngues PT/EN e exemplos de contradição numérica/polaridade, melhorando a revocação de `REFUTES`.
- **Forma de integração recomendada:** dependência opcional apenas no ambiente de treino (`training/` e `pyproject.toml` extra `ai-heavy`), mantendo o runtime do aplicativo 100% em ONNX via `@huggingface/transformers`.
- **Esforço estimado e risco:** M; risco baixo (Apache-2.0, sem impacto no tamanho do instalador desktop).
