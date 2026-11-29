# Zotero Translation Server (`zotero/translation-server`) e Translators (`zotero/translators`)

- **Repositórios:** https://github.com/zotero/translation-server e https://github.com/zotero/translators
- **Licenças reais verificadas:** `zotero/translation-server` sob **AGPL-3.0** (`COPYING`); `zotero/translators` sem arquivo `LICENSE` na raiz, com orientação explícita em `AGENTS.md` para licenciamento sob **AGPL-3.0+** por arquivo.
- **O que faz melhor que o Bibliography hoje:** cobertura de centenas de portais acadêmicos e repositórios regionais (incluindo SciELO, BVS, portais de periódicos OJS e editoras) por meio de tradutores mantidos pela comunidade.
- **O que pode ser aproveitado:** apenas o contrato HTTP público do `translation-server` (`POST /web` e `POST /search`) como serviço externo opcional configurado pelo usuário (ex.: container Docker local), complementando `electron/scielo_bvs_parser.cjs` sem copiar nenhum código AGPL.
- **Forma de integração recomendada:** serviço externo opcional via HTTP apenas (nunca empacotar nem copiar código dos tradutores).
- **Esforço estimado e risco:** M; risco nulo de licença se mantido estritamente como serviço HTTP externo opcional iniciado pelo usuário.
