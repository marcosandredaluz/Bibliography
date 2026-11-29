# abnTeX2 (`abntex/abntex2`)

- **Repositório:** https://github.com/abntex/abntex2
- **Licença real verificada:** **LPPL-1.3c** (LaTeX Project Public License v1.3c, arquivo `LICENSE`).
- **O que faz melhor que o Bibliography hoje:** conjunto consolidado de exemplos normativos ABNT (NBR 6023, NBR 10520, NBR 14724) cobrindo casos de borda brasileiros: entidades governamentais com jurisdição, entrada pelo título, múltiplos autores, `et al.`, `apud`, documentos eletrônicos, legislação e notas.
- **O que pode ser aproveitado:** derivar casos de teste normativos ABNT em `tests/` para validar o parser de referências (AnyStyle ABNT), o auditor `abnt_nbr6023_auditor.cjs` e o pareamento chamada-referência em `auditor.cjs`.
- **Forma de integração recomendada:** casos de teste normativos apenas (sem copiar código LaTeX/LPPL).
- **Esforço estimado e risco:** P; risco nulo.
