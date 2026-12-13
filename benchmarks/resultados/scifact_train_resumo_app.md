# Benchmark SciFact do NLI ONNX

Mede o Cross-Encoder NLI usado na conferência de afirmações contra o conjunto SciFact, com três rótulos: SUPPORTS (a fonte sustenta), REFUTES (a fonte contradiz) e NEI (a fonte não traz informação suficiente).

## Configuração

| Item | Valor |
|---|---|
| Modelo | `custom-forensic-nli-int8` |
| SHA-256 do modelo | `90f49214d39ff0a460c35987c20d957483c88b9b2b4f2c707a0e17001d3ae062` |
| Partição | train |
| Modo da premissa | resumo completo (título e resumo) |
| Formato de entrada | igual ao aplicativo: premissa [SEP] hipótese |
| Semente | 13 |
| SHA-256 de claims_train.jsonl | `f4c8fa82d8bd0653a9cc8d61a6ea48c25eacea64e90af5dbf390ebb1b74372f0` |
| SHA-256 de corpus.jsonl | `b8d6c89624cb2ed74dee8938effc4f5d8bd2086887880af8110d64be4ceade62` |
| Pares avaliados | 919 de 919 (falhas: 0) |

## Resultado

- Acurácia: 0,560 (IC 95% de Wilson: 0,528 a 0,592)
- macro-F1: 0,455

| Classe | Precisão | Revocação | F1 | Suporte |
|---|---|---|---|---|
| SUPPORTS | 0,579 | 0,643 | 0,610 | 370 |
| REFUTES | 0,737 | 0,072 | 0,132 | 194 |
| NEI | 0,538 | 0,741 | 0,623 | 355 |

### Matriz de confusão (linhas: gabarito; colunas: previsto)

| | SUPPORTS | REFUTES | NEI |
|---|---|---|---|
| SUPPORTS | 238 | 1 | 131 |
| REFUTES | 85 | 14 | 95 |
| NEI | 88 | 4 | 263 |

## Alerta de contradição

O aplicativo marca contradição quando a probabilidade de contradição é de pelo menos 0,72. Tratando REFUTES como classe positiva, esse alerta teve precisão 0,667, revocação 0,041 e F1 0,078 (12 alertas).

| Limiar | Alertas | Precisão | Revocação | F1 |
|---|---|---|---|---|
| 0,50 | 15 | 0,733 | 0,057 | 0,105 |
| 0,60 | 13 | 0,692 | 0,046 | 0,087 |
| 0,70 | 12 | 0,667 | 0,041 | 0,078 |
| 0,72 | 12 | 0,667 | 0,041 | 0,078 |
| 0,80 | 10 | 0,800 | 0,041 | 0,078 |
| 0,90 | 6 | 0,833 | 0,026 | 0,050 |

## Limitações

- O SciFact está em inglês nos dois lados do par. No aplicativo, a afirmação costuma estar em português e a fonte em inglês, então este número não substitui um teste bilíngue.
- No modo racional, as sentenças que sustentam ou contradizem são dadas (racional oráculo). Isso mede só o classificador, sem a etapa de recuperação de trechos, e tende a dar números mais altos que o uso real.
- As premissas NEI do modo racional são sorteadas do resumo pela semente; outra semente muda um pouco o resultado.
- O resultado serve para comparar versões do modelo e escolher limiares. Ele não autoriza nenhuma decisão automática: o veredito continua sujeito à revisão humana.

## Dados, licenças e citação

- Afirmações e anotações (`claims_*.jsonl`): CC BY 4.0. Resumos (`corpus.jsonl`): ODC-By 1.0, do S2ORC. Os dados não fazem parte do repositório.
- Wadden D, Lin S, Lo K, Wang LL, van Zuylen M, Cohan A, Hajishirzi H. Fact or Fiction: Verifying Scientific Claims. EMNLP 2020. https://aclanthology.org/2020.emnlp-main.609/
- Conjunto: https://github.com/allenai/scifact
