# Benchmark de extração de referências de PDF

Compara o pipeline atual do aplicativo com o GROBID nos PDFs da eLife da bancada (`tests/bancada`, variante limpo), com precisão, revocação e F1 por campo.

## Corpus e gabarito

- Documentos: 58; referências no gabarito: 2805.
- SHA-256 da lista de PDFs e gabaritos: `f7229a87fe016c7785e29d2023d450b9cf09ef7ef484deab281f966546e3cae0`.
- Gabarito tirado do JATS original (CC BY 4.0). Só entram as referências que aparecem no PDF e, em cada uma, os campos visíveis no texto renderizado.
- Título conta como certo com similaridade de pelo menos 0,90; os outros campos exigem igualdade depois de normalizar caixa, acentos e pontuação.

## Segmentação

| Extrator | Documentos | Falhas | Precisão | Revocação | F1 | TP | FP | FN |
|---|---|---|---|---|---|---|---|---|
| Pipeline atual do aplicativo | 58 | 0 | 0,781 | 0,009 | 0,018 | 25 | 7 | 2780 |
| GROBID | não executado | | | | | | | |

## Por campo (F1, com precisão e revocação entre parênteses)

| Campo | Pipeline atual do aplicativo |
|---|---|
| primeiroAutor | 0,000 (0,000 / 0,000) |
| ano | 0,007 (0,333 / 0,004) |
| titulo | 0,001 (0,031 / 0,000) |
| periodico | não extrai |
| volume | não extrai |
| paginaInicial | não extrai |
| doi | 0,056 (1,000 / 0,029) |

- Pipeline atual do aplicativo, extrator de texto usado por documento: pdfjs (reserva do benchmark, porque o caminho do aplicativo devolveu texto vazio): 58.
- GROBID: não executado (nenhum serviço informado (--grobid) nem pasta de TEI (--tei-dir)).

## Como reproduzir

```bash
node benchmarks/extracao_referencias/rodar_extracao.cjs
# com GROBID local (servico externo, Apache-2.0):
docker run --rm -p 8070:8070 grobid/grobid:0.8.2
node benchmarks/extracao_referencias/rodar_extracao.cjs --grobid http://localhost:8070
```

## Limitações

- Os PDFs foram gerados a partir do JATS pela bancada, com um único leiaute de referências (estilo eLife, autor e data). Não representam PDFs de editoras nem manuscritos ABNT.
- O pipeline atual não separa periódico, volume e páginas, por isso esses campos aparecem como "não extrai".
- O GROBID roda sem consolidação no Crossref, para medir só a leitura do PDF.

## Fontes

- GROBID (Apache-2.0): https://github.com/kermitt2/grobid
- Artigos da eLife (CC BY 4.0): https://elifesciences.org
