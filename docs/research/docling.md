# Docling (`docling-project/docling`)

- **Repositório:** https://github.com/docling-project/docling
- **Licença real verificada:** MIT (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** reconstrução estruturada de documentos PDF complexos (múltiplas colunas, tabelas com células mescladas, ordem de leitura, cabeçalhos e exportação em JSON/Markdown estruturado).
- **O que pode ser aproveitado:** esquema de representação estruturada de documento e integração como extrator alternativo opcional no backend Python (`backend/app/core/pdf_layout_pipeline.py` já prevê gancho opcional `_extrair_docling_opcional`).
- **Forma de integração recomendada:** serviço/dependência Python opcional selecionável nas configurações do aplicativo, mantendo `pdfplumber`/`pypdf` e `pdfjs` como padrão leve offline-first.
- **Esforço estimado e risco:** M; risco baixo de licença (MIT), risco técnico moderado pelo peso das dependências de runtime Python caso o usuário opte por instalá-lo.
