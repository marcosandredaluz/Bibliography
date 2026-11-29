# Motor de Auditoria e Validação

O módulo de auditoria (`electron/auditor.cjs`) executa a verificação determinística de manuscritos `.docx` e `.pdf` em múltiplas camadas.

## Etapas Principais

1. **Extração e Segmentação Estrutural:**
   - Em `.docx`: leitura direta dos parágrafos OpenXML (`w:p`) e campos de citação (`w:instrText`).
   - Em `.pdf`: detecção geométrica de duas colunas, tratamento de legendas/figuras rotacionadas a 90°, remoção de cabeçalhos/rodapés repetidos e deshifenização de quebras de linha.
   - Na auditoria em lote de PDFs locais da biblioteca, a extração ocorre em paralelo na Etapa 2A com modo rápido (`modoRapido`): utiliza o servidor FastAPI Python quando ativo e recorre diretamente ao `PDF.js` quando o servidor auxiliar está offline, evitando subprocessos repetidos por arquivo.
2. **Pareamento Chamada × Referência:**
   - Suporte a estilo Autor-Data (ABNT NBR 10520/6023, incluindo entradas pelo título com reticências) e estilo numérico/Vancouver (colchetes ou sobrescrito colado após texto/pontuação).
   - Sinalização de citações sem referência correspondente e obras listadas nunca citadas no corpo, além de reconciliação intra-documento de siglas simples e compostas hifenizadas.
3. **Autenticação nas Bases e Cache Determinístico:**
   - Consulta DOI, PMID/PMCID e título nas APIs Crossref, PubMed e OpenAlex com cache local em disco (`~/.bibliografia_api_cache.json`) para estabilizar resultados entre execuções.
   - Falhas temporárias de rede ou limite de taxa (HTTP 429 / timeout) são marcadas como `autenticacao_indisponivel` e nunca confundidas com referências inexistentes.
   - Conferência de DOI divergente (título/autores oficiais incompatíveis com a referência declarada) e verificação de retratações via `updated-by` do Crossref, OpenAlex, PubMed e Semantic Scholar.
4. **Conferência de Conteúdo e Similaridade Semântica (PT ↔ EN):**
   - Verificação de citações diretas entre aspas e numeração de página no PDF.
   - Ancoragem quantitativa (percentuais, *p*-valores, intervalos de confiança), comparação lexical e similaridade neural por janelas deslizantes via ONNX offline (`custom-forensic-minilm` INT8 e Cross-Encoder `custom-forensic-nli-int8` em lote no worker dedicado), incluindo avaliação de proposições atômicas.
