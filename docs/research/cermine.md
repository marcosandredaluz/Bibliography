# CERMINE (`CeON/CERMINE`)

- **Repositório:** https://github.com/CeON/CERMINE
- **Licença real verificada:** AGPL-3.0 (arquivo `LICENSE` na raiz e metadados da API do GitHub).
- **O que faz melhor que o Bibliography hoje:** extração heurística e por aprendizado de máquina de metadados de cabeçalho (título, autores, afiliações, resumo) e referências a partir de PDFs científicos sem depender de APIs externas.
- **O que pode ser aproveitado:** apenas o estudo conceitual da arquitetura em etapas (segmentação geométrica de zonas, classificação de blocos de cabeçalho vs corpo vs referências e extração de metadados) descrita na documentação pública e artigos publicados.
- **Forma de integração recomendada:** clean-room apenas (estudar abordagem sem copiar código Java/AGPL) ou descartar como dependência direta, priorizando GROBID (Apache-2.0) e Docling (MIT) para extração externa.
- **Esforço estimado e risco:** P (estudo conceitual); risco alto se houvesse vinculação de código por causa da licença AGPL-3.0, risco nulo em abordagem clean-room.
