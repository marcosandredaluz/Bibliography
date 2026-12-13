# SciFact (`allenai/scifact`)

- **Repositório:** https://github.com/allenai/scifact
- **Licença real verificada:** código sob Apache-2.0; afirmações e anotações (`claims_*.jsonl`) sob **CC BY 4.0**; resumos (`corpus.jsonl`, oriundos do S2ORC) sob **ODC-By 1.0** (`LICENSE.md`).
- **O que faz melhor que o Bibliography hoje:** fornece protocolo padronizado de avaliação de verificação de afirmações científicas em três classes (`SUPPORTS`, `REFUTES`, `NOT ENOUGH INFO`) com sentenças de justificativa anotadas (rationales).
- **O que pode ser aproveitado:** dataset externo de benchmark e métricas por classe (já integrado em `benchmarks/scifact/` nas Rodadas 3 e 4, revelando que janelas de 2 frases elevam o macro-F1 de 0,239 para 0,460 no `dev` modo resumo, mas que a revocação de `REFUTES` ainda é baixa em 0,085).
- **Forma de integração recomendada:** benchmark externo apenas (dados baixados pelo usuário em `benchmarks/dados/`, fora do git, com atribuição em `THIRD_PARTY_NOTICES.md`).
- **Esforço estimado e risco:** P (já integrado; falta conectar ao `calibration_gate/` e ampliar avaliação bilíngue); risco baixo (licenças abertas com atribuição).
