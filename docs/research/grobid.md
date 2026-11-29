# GROBID (`kermitt2/grobid`)

- **Repositório:** https://github.com/kermitt2/grobid
- **Licença real verificada:** Apache-2.0 (arquivo `LICENSE` na raiz do repositório).
- **O que faz melhor que o Bibliography hoje:** segmentação estruturada de cabeçalhos, seções e referências bibliográficas em XML TEI com separação granular de periódico, volume, fascículo, páginas, autores e DOI, inclusive em PDFs de editoras com leiautes variados. No benchmark atual (`benchmarks/extracao_referencias/`), o pipeline do Bibliography ainda não separa periódico, volume e página inicial.
- **O que pode ser aproveitado:** formato TEI XML de saída (`/api/processReferences` e `/api/processFulltextDocument`), protocolo de benchmark comparativo no corpus eLife (`tests/bancada`) e uso como extrator alternativo opcional quando o usuário executar o serviço localmente via Docker.
- **Forma de integração recomendada:** serviço externo opcional via HTTP (Docker local) e linha de base de benchmark (já iniciado em `benchmarks/extracao_referencias/grobid.cjs`).
- **Esforço estimado e risco:** M (para integrar como extrator plugável nas configurações); risco baixo (Apache-2.0, sem acoplamento ao binário Electron e com fallback automático para `pdfplumber`/`pdfjs` quando offline).
