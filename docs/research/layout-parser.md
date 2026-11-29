# Layout Parser (`Layout-Parser/layout-parser`)

- **Repositório:** https://github.com/Layout-Parser/layout-parser
- **Licença real verificada:** Apache-2.0 (arquivo `LICENSE` e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** detecção visual de regiões de página (título, texto, lista, tabela, figura) em PDFs com leiaute irregular ou digitalizados.
- **O que pode ser aproveitado:** taxonomia de regiões de página e heurísticas de ordenação espacial de blocos para complementar `backend/app/core/pdf_layout_pipeline.py` sem exigir modelos pesados por padrão.
- **Forma de integração recomendada:** adaptar heurísticas geométricas de regiões ou manter como extensão Python opcional (já que Docling MIT cobre detecção moderna de layout com menor atrito de instalação).
- **Esforço estimado e risco:** M; risco baixo de licença (Apache-2.0), risco técnico moderado por dependências pesadas de visão computacional (Detectron2/Paddle) se usado com modelos neurais.
