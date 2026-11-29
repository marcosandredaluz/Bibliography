# Benchmark SciFact do NLI ONNX

Mede o Cross-Encoder NLI usado na conferência de afirmações contra o conjunto SciFact, com três rótulos: SUPPORTS (a fonte sustenta), REFUTES (a fonte contradiz) e NEI (a fonte não traz informação suficiente).

## Configuração

| Item | Valor |
|---|---|
| Modelo | `custom-forensic-nli-int8` |
| SHA-256 do modelo | `90f49214d39ff0a460c35987c20d957483c88b9b2b4f2c707a0e17001d3ae062` |
| Partição | train |
| Modo da premissa | resumo completo (título e resumo) |
| Formato de entrada | par de textos do tokenizador (text, text_pair) |
| Semente | 13 |
| SHA-256 de claims_train.jsonl | `f4c8fa82d8bd0653a9cc8d61a6ea48c25eacea64e90af5dbf390ebb1b74372f0` |
| SHA-256 de corpus.jsonl | `b8d6c89624cb2ed74dee8938effc4f5d8bd2086887880af8110d64be4ceade62` |
| Pares avaliados | 919 de 919 (falhas: 0) |

## Resultado

- Acurácia: 0,418 (IC 95% de Wilson: 0,386 a 0,450)
- macro-F1: 0,241

| Classe | Precisão | Revocação | F1 | Suporte |
|---|---|---|---|---|
| SUPPORTS | 0,412 | 0,968 | 0,577 | 370 |
| REFUTES | 0,750 | 0,016 | 0,030 | 194 |
| NEI | 0,511 | 0,065 | 0,115 | 355 |

### Matriz de confusão (linhas: gabarito; colunas: previsto)

| | SUPPORTS | REFUTES | NEI |
|---|---|---|---|
| SUPPORTS | 358 | 0 | 12 |
| REFUTES | 181 | 3 | 10 |
| NEI | 331 | 1 | 23 |

## Alerta de contradição

O aplicativo marca contradição quando a probabilidade de contradição é de pelo menos 0,72. Tratando REFUTES como classe positiva, esse alerta teve precisão 0,500, revocação 0,005 e F1 0,010 (2 alertas).

| Limiar | Alertas | Precisão | Revocação | F1 |
|---|---|---|---|---|
| 0,50 | 3 | 0,667 | 0,010 | 0,020 |
| 0,60 | 2 | 0,500 | 0,005 | 0,010 |
| 0,70 | 2 | 0,500 | 0,005 | 0,010 |
| 0,72 | 2 | 0,500 | 0,005 | 0,010 |
| 0,80 | 1 | 0,000 | 0,000 | 0,000 |
| 0,90 | 0 | 0,000 | 0,000 | 0,000 |

## Limitações

- O SciFact está em inglês nos dois lados do par. No aplicativo, a afirmação costuma estar em português e a fonte em inglês, então este número não substitui um teste bilíngue.
- No modo racional, as sentenças que sustentam ou contradizem são dadas (racional oráculo). Isso mede só o classificador, sem a etapa de recuperação de trechos, e tende a dar números mais altos que o uso real.
- As premissas NEI do modo racional são sorteadas do resumo pela semente; outra semente muda um pouco o resultado.
- O resultado serve para comparar versões do modelo e escolher limiares. Ele não autoriza nenhuma decisão automática: o veredito continua sujeito à revisão humana.

## Dados, licenças e citação

- Afirmações e anotações (`claims_*.jsonl`): CC BY 4.0. Resumos (`corpus.jsonl`): ODC-By 1.0, do S2ORC. Os dados não fazem parte do repositório.
- Wadden D, Lin S, Lo K, Wang LL, van Zuylen M, Cohan A, Hajishirzi H. Fact or Fiction: Verifying Scientific Claims. EMNLP 2020. https://aclanthology.org/2020.emnlp-main.609/
- Conjunto: https://github.com/allenai/scifact
