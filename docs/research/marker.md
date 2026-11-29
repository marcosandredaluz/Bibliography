# Marker (`VikParuchuri/marker`)

- **Repositório:** https://github.com/VikParuchuri/marker
- **Licença real verificada:** código sob Apache-2.0 (`LICENSE`), porém os pesos dos modelos estão sob **AI Pubs Open Rail-M License (Modified)** (`MODEL_LICENSE`), que impõe teto de US$ 5 milhões em receita/financiamento para uso comercial, cláusula share-alike sobre saídas/derivados e cláusula de não concorrência.
- **O que faz melhor que o Bibliography hoje:** conversão de PDFs científicos com fórmulas, tabelas e múltiplas colunas para Markdown limpo com alta fidelidade visual.
- **O que pode ser aproveitado:** apenas a interface de chamada externa opcional caso o usuário já possua o servidor `marker_server` instalado por conta própria, além de ideias de pós-processamento de blocos Markdown.
- **Forma de integração recomendada:** serviço externo opcional apenas (ou descartar do empacotamento padrão), nunca empacotar os pesos no instalador do Bibliography devido às restrições do `MODEL_LICENSE`.
- **Esforço estimado e risco:** P (se exposto apenas como endpoint externo opcional) ou descartar em favor de Docling (MIT) e GROBID (Apache-2.0); risco alto se os pesos fossem redistribuídos.
