# Arquitetura e Armazenamento

## Estrutura Principal

```text
├── electron/             # Processo principal Electron, wordServer (23119) e auditores
├── src/                  # Interface React 19 + Vite, leitor PDF.js e i18n
├── backend/              # Pipeline Python clean-room de layout PDF e adaptadores FastAPI
├── resources/            # Estilos CSL, filtro Pandoc/Quarto, template .dotm e Web Clipper MV3
├── training/             # Notebook e script Colab para fine-tuning e exportação ONNX
├── calibration_gate/     # Verificação anti-overfitting e gates de calibração
└── tests/                # Suítes unitárias, OpenXML, regressão e auditores
```

## Armazenamento Atômico em Disco

Diferente de gerenciadores baseados em arquivo único SQLite (sujeitos a conflitos de sincronização em nuvem), cada registro bibliográfico é gravado como arquivo `.json` individual em `referencias/`:

1. **Isolamento por registro:** alterações em um artigo modificam apenas seu respectivo `.json`.
2. **Escrita atômica:** gravações utilizam arquivo temporário seguido de substituição atômica.
3. **Chaves de citação e sincronização BibTeX:** o módulo `electron/citekey.cjs` gera chaves estáveis (estilo Better BibTeX, com desambiguação `a`/`b`/`c` e suporte a chaves fixas), preservando `ref.id`, e regenera automaticamente o arquivo `library.bib` na raiz da biblioteca para uso em LaTeX, Overleaf e Pandoc/Quarto.
4. **Logs seguros:** dados bibliográficos e respostas de API não registram conteúdo integral de manuscritos em texto claro nos logs do servidor.
5. **Sincronização e auditoria CSL:** o utilitário `scripts/sync_csl.cjs` valida e sincroniza estilos e locales CSL em `resources/`, preservando integralmente os metadados de autoria e a licença CC-BY-SA-3.0.
