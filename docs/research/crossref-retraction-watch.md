# Crossref REST API e Retraction Watch (`CrossRef/rest-api-doc`)

- **Repositório:** https://github.com/CrossRef/rest-api-doc
- **Licença real verificada:** documentação sob **CC BY 4.0** (`README.md`); metadados da API REST Crossref e anotações Retraction Watch distribuídas pela Crossref são dados abertos públicos.
- **O que faz melhor que o Bibliography hoje:** especificação oficial de `updated-by` vs `update-to`, tipos de atualização (`retraction`, `expression_of_concern`, `correction`), `source` (`retraction-watch` vs `publisher`), `record-id` e uso de polite pool (`mailto` no `User-Agent` ou parâmetro de consulta).
- **O que pode ser aproveitado:** a leitura de `updated-by` e separação de tipos já foi implementada na Rodada 1 (`electron/metadata.cjs`); ainda falta padronizar o `mailto` configurável (polite pool) e exibir na UI os avisos de `expression_of_concern` e `correction` com `record-id` e data.
- **Forma de integração recomendada:** consumo direto via API REST com cache local em disco (`~/.bibliografia_api_cache.json`) e timeout/retry já existentes.
- **Esforço estimado e risco:** P (para polite pool e exibição detalhada na UI); risco baixo.
