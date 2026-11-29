# Hugging Face Optimum (`huggingface/optimum`)

- **Repositório:** https://github.com/huggingface/optimum
- **Licença real verificada:** Apache-2.0 (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** exportação reproduzível de modelos PyTorch/Transformers para ONNX e quantização dinâmica INT8 (`ORTQuantizer`) com validação de paridade numérica antes e depois da quantização.
- **O que pode ser aproveitado:** padronização dos scripts em `training/` para exportar e quantizar `custom-forensic-minilm` e `custom-forensic-nli-int8` com registro automático de SHA-256 e verificação no `calibration_gate/`.
- **Forma de integração recomendada:** dependência opcional apenas em `training/` (ambiente de treino/exportação), sem dependência em runtime no Electron.
- **Esforço estimado e risco:** P; risco baixo (Apache-2.0).
