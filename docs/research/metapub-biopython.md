# metapub (`metapub/metapub`) e Biopython Entrez (`biopython/biopython`)

- **Repositórios:** https://github.com/metapub/metapub e https://github.com/biopython/biopython
- **Licenças reais verificadas:** `metapub` sob Apache-2.0 (`LICENSE`); `biopython` sob licença dual **Biopython License Agreement** ou **BSD-3-Clause** (`LICENSE.rst`).
- **O que faz melhor que o Bibliography hoje:** resolução cruzada determinística entre `PMID`, `DOI` e `PMCID` (via NCBI ID Converter API e E-utilities), envio obrigatório de `tool` e `email` nas requisições NCBI e controle estrito de taxa (máximo 3 req/s sem chave ou 10 req/s com `NCBI_API_KEY`).
- **O que pode ser aproveitado:** fila/limitador de taxa para chamadas NCBI em `electron/metadata.cjs` e `electron/searchers.cjs`, suporte opcional a `NCBI_API_KEY` via `.env` (atualizando `.env.example`) e função dedicada `resolverIdentificadoresNcbi({ doi, pmid, pmcid })`.
- **Forma de integração recomendada:** reimplementação em JavaScript (`electron/metadata.cjs`), com atribuição Apache-2.0 / BSD-3-Clause em `THIRD_PARTY_NOTICES.md`.
- **Esforço estimado e risco:** P; risco baixo.
