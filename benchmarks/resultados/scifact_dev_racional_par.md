# Benchmark SciFact do NLI ONNX

Mede o Cross-Encoder NLI usado na conferência de afirmações contra o conjunto SciFact, com três rótulos: SUPPORTS (a fonte sustenta), REFUTES (a fonte contradiz) e NEI (a fonte não traz informação suficiente).

## Configuração

| Item | Valor |
|---|---|
| Modelo | `custom-forensic-nli-int8` |
| SHA-256 do modelo | `90f49214d39ff0a460c35987c20d957483c88b9b2b4f2c707a0e17001d3ae062` |
| Partição | dev |
| Modo da premissa | racional oráculo (sentenças anotadas; NEI com sentenças sorteadas) |
| Formato de entrada | par de textos do tokenizador (text, text_pair) |
| Semente | 13 |
| SHA-256 de claims_dev.jsonl | `86f0435d08fdb65d1aa41d1472684f57e6e71930626497bdf4d7a9ec1a632217` |
| SHA-256 de corpus.jsonl | `b8d6c89624cb2ed74dee8938effc4f5d8bd2086887880af8110d64be4ceade62` |
| Pares avaliados | 339 de 339 (falhas: 0) |

## Resultado

- Acurácia: 0,593 (IC 95% de Wilson: 0,540 a 0,644)
- macro-F1: 0,483

| Classe | Precisão | Revocação | F1 | Suporte |
|---|---|---|---|---|
| SUPPORTS | 0,702 | 0,580 | 0,635 | 138 |
| REFUTES | 0,857 | 0,085 | 0,154 | 71 |
| NEI | 0,528 | 0,885 | 0,661 | 130 |

### Matriz de confusão (linhas: gabarito; colunas: previsto)

| | SUPPORTS | REFUTES | NEI |
|---|---|---|---|
| SUPPORTS | 80 | 0 | 58 |
| REFUTES | 20 | 6 | 45 |
| NEI | 14 | 1 | 115 |

## Alerta de contradição

O aplicativo marca contradição quando a probabilidade de contradição é de pelo menos 0,72. Tratando REFUTES como classe positiva, esse alerta teve precisão 1,000, revocação 0,070 e F1 0,132 (5 alertas).

| Limiar | Alertas | Precisão | Revocação | F1 |
|---|---|---|---|---|
| 0,50 | 7 | 0,857 | 0,085 | 0,154 |
| 0,60 | 6 | 0,833 | 0,070 | 0,130 |
| 0,70 | 5 | 1,000 | 0,070 | 0,132 |
| 0,72 | 5 | 1,000 | 0,070 | 0,132 |
| 0,80 | 4 | 1,000 | 0,056 | 0,107 |
| 0,90 | 4 | 1,000 | 0,056 | 0,107 |

## Limitações

- O SciFact está em inglês nos dois lados do par. No aplicativo, a afirmação costuma estar em português e a fonte em inglês, então este número não substitui um teste bilíngue.
- No modo racional, as sentenças que sustentam ou contradizem são dadas (racional oráculo). Isso mede só o classificador, sem a etapa de recuperação de trechos, e tende a dar números mais altos que o uso real.
- As premissas NEI do modo racional são sorteadas do resumo pela semente; outra semente muda um pouco o resultado.
- O resultado serve para comparar versões do modelo e escolher limiares. Ele não autoriza nenhuma decisão automática: o veredito continua sujeito à revisão humana.

## Dados, licenças e citação

- Afirmações e anotações (`claims_*.jsonl`): CC BY 4.0. Resumos (`corpus.jsonl`): ODC-By 1.0, do S2ORC. Os dados não fazem parte do repositório.
- Wadden D, Lin S, Lo K, Wang LL, van Zuylen M, Cohan A, Hajishirzi H. Fact or Fiction: Verifying Scientific Claims. EMNLP 2020. https://aclanthology.org/2020.emnlp-main.609/
- Conjunto: https://github.com/allenai/scifact
