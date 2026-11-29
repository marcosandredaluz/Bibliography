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
   - `--modo resumo`: premissa com o resumo inteiro, cortado em 1200 caracteres como no aplicativo. No formato `app`, o aplicativo divide o bloco em janelas de 2 frases e avalia as 3 mais próximas da afirmação (`montarJanelasNli`).
   - `--formato app`: mesma entrada do aplicativo (`premissa [SEP] hipótese`, via `avaliarSustentacaoNliTop3`).
   - `--formato par`: par de sentenças pelo tokenizador, com o bloco inteiro como premissa. Serve de linha de base para as janelas.
   - `--split dev` (padrão) ou `--split train`. O `train` não foi usado em nenhuma escolha de parâmetro e serve de validação.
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

Modelo `custom-forensic-nli-int8` (SHA-256 90f49214...e062), semente 13. SciFact dev: 339 pares (138 SUPPORTS, 71 REFUTES, 130 NEI). SciFact train: 919 pares (370 SUPPORTS, 194 REFUTES, 355 NEI).

| Split e modo | Entrada | Acurácia (IC 95%) | macro-F1 | F1 SUPPORTS | F1 REFUTES | F1 NEI | Alerta de contradição (P / R) |
|---|---|---|---|---|---|---|---|
| dev, racional | `app` (janelas) | 0,587 (0,534 a 0,638) | 0,485 | 0,621 | 0,177 | 0,655 | 1,000 / 0,070 |
| dev, resumo | `par` (bloco inteiro) | 0,416 (0,365 a 0,469) | 0,239 | 0,581 | 0,054 | 0,082 | 0,667 / 0,028 |
| dev, resumo | `app` (janelas) | 0,546 (0,493 a 0,598) | 0,460 | 0,575 | 0,186 | 0,618 | 0,500 / 0,085 |
| train, resumo | `par` (bloco inteiro) | 0,418 (0,386 a 0,450) | 0,241 | 0,577 | 0,030 | 0,115 | 0,500 / 0,005 |
| train, resumo | `app` (janelas) | 0,560 (0,528 a 0,592) | 0,455 | 0,610 | 0,132 | 0,623 | 0,667 / 0,041 |

- Com o resumo inteiro, o modelo marcava SUPPORTS em quase tudo (320 dos 339 pares no dev). Avaliar janelas de 2 frases resolve a maior parte disso, porque o modelo foi treinado com pares curtos.
- O tamanho da janela (2 frases) e o número de janelas (3) foram escolhidos no dev. O train, que não participou da escolha, confirma o ganho (macro-F1 de 0,241 para 0,455).
- O custo sobe cerca de 3 vezes: até 9 inferências por citação em vez de 3. Para voltar ao comportamento anterior, use `granularidade: 'bloco'` em `avaliarSustentacaoNliTop3`.
- O limiar de contradição continua em 0,72. Baixá-lo quase não aumenta a revocação (na rodada anterior, 0,5 dava só 7 alertas no modo racional) e piora a precisão. O alerta segue raro e precisa de revisão humana.
- O modo racional foi rodado no Windows (Node 24); os modos resumo, no Linux (Node 20, mesmas versões de transformers 4.3.2 e onnxruntime-node 1.30.0), porque passam de 120 s por execução no Windows. O campo `meta.ambiente` do JSON registra isso. No modo racional, os dois ambientes diferem em cerca de 0,006 de acurácia (0,587 contra 0,593), pela aritmética int8 de cada CPU.

Extração de referências, 58 PDFs e 2805 referências:

| Versão | Segmentação P / R / F1 | primeiroAutor F1 | ano F1 | título F1 | DOI F1 |
|---|---|---|---|---|---|
| anterior | 0,781 / 0,009 / 0,018 | | | | 0,056 |
| atual | 0,821 / 0,813 / 0,817 | 0,729 | 0,808 | 0,725 | 0,971 |

- A causa da falha anterior era `ehLinhaReferenciaValida` (`electron/auditor.cjs`), que só aceitava linhas numeradas ou iniciadas por SOBRENOME em caixa alta (ABNT). Agora ela também reconhece autor e data no estilo Vancouver sem número ("Augusto LA, ...", "De Lucca AJ, ...") e no estilo APA ("Smith, J. A., & ...").
- A leitura de PDF tenta o pdfjs quando o backend Python falha; os 58 documentos passaram pelo caminho do aplicativo.
- O GROBID não foi executado nesta rodada.

## Limitações

- O SciFact está em inglês nos dois lados do par; o uso real costuma ser afirmação em português e fonte em inglês.
- O modo racional mede só o classificador, sem a recuperação de trechos.
- Os PDFs da bancada têm um único leiaute (eLife, autor e data, sem numeração). Não representam PDFs de editoras nem manuscritos ABNT.
- O pipeline atual não separa periódico, volume e páginas.

## Licenças e citação

- SciFact: afirmações CC BY 4.0, resumos ODC-By 1.0, código Apache-2.0. Os dados não são redistribuídos e nenhum código foi copiado. Wadden D et al., Fact or Fiction: Verifying Scientific Claims, EMNLP 2020, https://aclanthology.org/2020.emnlp-main.609/ ; https://github.com/allenai/scifact
- GROBID: Apache-2.0, usado só como serviço externo. https://github.com/kermitt2/grobid
- Artigos da eLife: CC BY 4.0.
