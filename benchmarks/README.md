# Benchmarks

Medições reproduzíveis de dois componentes do aplicativo. Elas servem para comparar versões e escolher limiares, e não autorizam nenhuma decisão automática: o veredito continua sujeito à revisão humana (`pending_human_review`).

Tudo roda localmente com Node, sem rede, exceto o download único do SciFact e o GROBID opcional.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `lib/` | Métricas (P, R, F1, matriz de confusão, IC de Wilson, sorteio com semente, SHA-256) e um leitor XML mínimo |
| `scifact/` | Benchmark do Cross-Encoder NLI ONNX no SciFact (SUPPORTS, REFUTES, NEI) |
| `extracao_referencias/` | Benchmark da extração de referências de PDF: pipeline atual contra GROBID, no corpus eLife de `tests/bancada` |
| `resultados/` | Relatórios JSON e Markdown gerados (sem carimbo de data, então a mesma entrada gera o mesmo arquivo) |
| `dados/` | Dados baixados pelo usuário. Fica fora do git (`.gitignore`) |

## SciFact (NLI)

1. Baixe e descompacte o conjunto em `benchmarks/dados/scifact/`:

   ```bash
   node -e "fetch('https://scifact.s3-us-west-2.amazonaws.com/release/latest/data.tar.gz').then(r=>r.arrayBuffer()).then(b=>require('fs').writeFileSync('data.tar.gz',Buffer.from(b)))"
   tar -xzf data.tar.gz data/claims_dev.jsonl data/corpus.jsonl
   ```

   SHA-256 conferidos nesta versão: `data.tar.gz` 11c62128...76be, `claims_dev.jsonl` 86f04358...2217, `corpus.jsonl` b8d6c896...de62. Os relatórios gravam os hashes completos.

2. Rode:

   ```bash
   node benchmarks/scifact/rodar_scifact.cjs --dados benchmarks/dados/scifact/data --modo racional --formato app
   ```

   Opções:
   - `--modo racional`: premissa com as sentenças anotadas, ou seja, um racional oráculo. As premissas NEI recebem 2 sentenças sorteadas com a semente.
   - `--modo resumo`: premissa com o resumo inteiro, cortado em 1200 caracteres como no aplicativo.
   - `--formato app`: mesma entrada do aplicativo (`premissa [SEP] hipótese`, via `avaliarSustentacaoNliTop3`).
   - `--formato par`: par de sentenças pelo tokenizador.
   - `--semente`, `--limite`, `--modelo` (padrão `calibration_gate/custom-forensic-nli-int8`) e `--saida`.

O modelo não está no repositório (pasta no `.gitignore`); o relatório registra o SHA-256 dele.

## Extração de referências

```bash
node benchmarks/extracao_referencias/rodar_extracao.cjs
# com GROBID local (serviço externo, Apache-2.0):
docker run --rm -p 8070:8070 grobid/grobid:0.8.2
node benchmarks/extracao_referencias/rodar_extracao.cjs --grobid http://localhost:8070
```

Também aceita `--tei-dir` com arquivos `<id>.tei.xml` já gerados pelo GROBID. Sem serviço e sem TEI, o GROBID aparece como "não executado" e nenhum número é inventado.

O gabarito vem do JATS original da eLife. Entram só as referências que aparecem no PDF e, em cada uma, só os campos visíveis no texto. O alinhamento entre gabarito e previsto é guloso e determinístico: 0,6 × Dice do título + 0,25 × autor + 0,15 × ano, com DOI igual valendo 1 e limiar de 0,5.

Se o caminho de texto do aplicativo (`extrairTextoPdfNoNode`) devolver texto vazio, o benchmark usa a mesma reserva com pdfjs e registra isso no relatório (`extratoresTexto`).

## Resultados desta versão

Modelo `custom-forensic-nli-int8` (SHA-256 90f49214...e062), SciFact dev, 339 pares (138 SUPPORTS, 71 REFUTES, 130 NEI), semente 13.

| Modo | Acurácia (IC 95%) | macro-F1 | F1 SUPPORTS | F1 REFUTES | F1 NEI | Alerta de contradição (P / R) |
|---|---|---|---|---|---|---|
| racional | 0,593 (0,540 a 0,644) | 0,483 | 0,635 | 0,154 | 0,661 | 1,000 / 0,070 |
| resumo | 0,416 (0,365 a 0,469) | 0,239 | 0,581 | 0,054 | 0,082 | 0,667 / 0,028 |

- Os formatos `app` e `par` deram as mesmas previsões nos 339 pares (diferença máxima de probabilidade de 1e-6). O `[SEP]` literal do aplicativo vira o token separador, então não atrapalha.
- O modelo quase não detecta contradição: só 6 dos 71 REFUTES no modo racional. Com o resumo inteiro, ele marca SUPPORTS em 320 dos 339 pares, inclusive em 123 dos 130 NEI.
- O modo racional foi rodado no Windows (Node 24). O modo resumo passou de 120 s por execução nesse ambiente e foi rodado no Linux (Node 20, mesmas versões de transformers 4.3.2 e onnxruntime-node 1.30.0); o campo `meta.ambiente` do JSON registra isso. No modo racional, os dois ambientes diferiram em 0,006 de acurácia (0,593 contra 0,599), pela aritmética int8 de cada CPU.

Extração de referências, 58 PDFs e 2805 referências: o pipeline atual teve segmentação com P 0,781, R 0,009 e F1 0,018, e DOI com F1 0,056. A causa principal é `ehLinhaReferenciaValida` (`electron/auditor.cjs`), que só aceita linhas numeradas ou que começam com SOBRENOME em caixa alta (ABNT); referências como "Augusto LA, ..." são descartadas. O GROBID não foi executado nesta rodada.

## Limitações

- O SciFact está em inglês nos dois lados do par; o uso real costuma ser afirmação em português e fonte em inglês.
- O modo racional mede só o classificador, sem a recuperação de trechos.
- Os PDFs da bancada têm um único leiaute (eLife, autor e data, sem numeração). Não representam PDFs de editoras nem manuscritos ABNT.
- O pipeline atual não separa periódico, volume e páginas.

## Licenças e citação

- SciFact: afirmações CC BY 4.0, resumos ODC-By 1.0, código Apache-2.0. Os dados não são redistribuídos e nenhum código foi copiado. Wadden D et al., Fact or Fiction: Verifying Scientific Claims, EMNLP 2020, https://aclanthology.org/2020.emnlp-main.609/ ; https://github.com/allenai/scifact
- GROBID: Apache-2.0, usado só como serviço externo. https://github.com/kermitt2/grobid
- Artigos da eLife: CC BY 4.0.
