/**
 * benchmarks/extracao_referencias/relatorio.cjs
 *
 * Relatorio JSON e Markdown do benchmark de extracao de referencias.
 * Sem carimbo de data: a mesma entrada gera o mesmo arquivo.
 */
'use strict';

const { CAMPOS, LIMIAR_TITULO, metricasDeContagens } = require('./avaliacao.cjs');
const { fmt } = require('../lib/metricas.cjs');

const NOMES = { atual: 'Pipeline atual do aplicativo', grobid: 'GROBID' };

function gerarRelatorioExtracao(entrada) {
  const extratores = {};
  for (const [nome, e] of Object.entries(entrada.extratores || {})) {
    if (e.disponivel) {
      extratores[nome] = {
        disponivel: true,
        documentos: e.documentos,
        falhas: e.falhas || 0,
        camposSuportados: e.camposSuportados || CAMPOS,
        versao: e.versao || null,
        ...(e.extratoresTexto ? { extratoresTexto: e.extratoresTexto } : {}),
        metricas: metricasDeContagens(e.contagens),
      };
    } else {
      extratores[nome] = { disponivel: false, motivo: e.motivo || 'não executado' };
    }
  }
  const corpo = {
    benchmark: 'Extração de referências de PDF (corpus eLife da bancada)',
    corpus: entrada.corpus,
    extratores,
  };
  if (entrada.porDocumento) corpo.porDocumento = entrada.porDocumento;
  const json = JSON.stringify(corpo, null, 2) + '\n';

  const L = [];
  L.push('# Benchmark de extração de referências de PDF');
  L.push('');
  L.push(
    'Compara o pipeline atual do aplicativo com o GROBID nos PDFs da eLife da bancada (`tests/bancada`, variante limpo), com precisão, revocação e F1 por campo.'
  );
  L.push('');
  L.push('## Corpus e gabarito');
  L.push('');
  const c = entrada.corpus || {};
  L.push(`- Documentos: ${c.documentos ?? 0}; referências no gabarito: ${c.referenciasOuro ?? 0}.`);
  if (c.sha256Lista) L.push(`- SHA-256 da lista de PDFs e gabaritos: \`${c.sha256Lista}\`.`);
  L.push(
    '- Gabarito tirado do JATS original (CC BY 4.0). Só entram as referências que aparecem no PDF e, em cada uma, os campos visíveis no texto renderizado.'
  );
  L.push(
    `- Título conta como certo com similaridade de pelo menos ${fmt(LIMIAR_TITULO, 2)}; os outros campos exigem igualdade depois de normalizar caixa, acentos e pontuação.`
  );
  L.push('');
  L.push('## Segmentação');
  L.push('');
  L.push('| Extrator | Documentos | Falhas | Precisão | Revocação | F1 | TP | FP | FN |');
  L.push('|---|---|---|---|---|---|---|---|---|');
  for (const [nome, e] of Object.entries(extratores)) {
    if (!e.disponivel) {
      L.push(`| ${NOMES[nome] || nome} | não executado | | | | | | | |`);
      continue;
    }
    const s = e.metricas.segmentacao;
    L.push(
      `| ${NOMES[nome] || nome} | ${e.documentos} | ${e.falhas} | ${fmt(s.precisao)} | ${fmt(s.revocacao)} | ${fmt(s.f1)} | ${s.tp} | ${s.fp} | ${s.fn} |`
    );
  }
  L.push('');
  L.push('## Por campo (F1, com precisão e revocação entre parênteses)');
  L.push('');
  const ativos = Object.entries(extratores).filter(([, e]) => e.disponivel);
  L.push(`| Campo | ${ativos.map(([n]) => NOMES[n] || n).join(' | ')} |`);
  L.push(`|---|${ativos.map(() => '---').join('|')}|`);
  for (const campo of CAMPOS) {
    const cels = ativos.map(([, e]) => {
      const m = e.metricas.campos[campo];
      return m ? `${fmt(m.f1)} (${fmt(m.precisao)} / ${fmt(m.revocacao)})` : 'não extrai';
    });
    L.push(`| ${campo} | ${cels.join(' | ')} |`);
  }
  L.push('');
  for (const [nome, e] of Object.entries(extratores)) {
    if (!e.disponivel) L.push(`- ${NOMES[nome] || nome}: não executado (${e.motivo}).`);
    else if (e.extratoresTexto) {
      const partes = Object.entries(e.extratoresTexto)
        .sort()
        .map(
          ([k, v]) =>
            `${k === 'pdfjs_reserva' ? 'pdfjs (reserva do benchmark, porque o caminho do aplicativo devolveu texto vazio)' : 'caminho do aplicativo'}: ${v}`
        );
      L.push(
        `- ${NOMES[nome] || nome}, extrator de texto usado por documento: ${partes.join('; ')}.`
      );
    }
  }
  if (Object.values(extratores).some((e) => !e.disponivel || e.extratoresTexto)) L.push('');
  L.push('## Como reproduzir');
  L.push('');
  L.push('```bash');
  L.push('node benchmarks/extracao_referencias/rodar_extracao.cjs');
  L.push('# com GROBID local (servico externo, Apache-2.0):');
  L.push('docker run --rm -p 8070:8070 grobid/grobid:0.8.2');
  L.push('node benchmarks/extracao_referencias/rodar_extracao.cjs --grobid http://localhost:8070');
  L.push('```');
  L.push('');
  L.push('## Limitações');
  L.push('');
  L.push(
    '- Os PDFs foram gerados a partir do JATS pela bancada, com um único leiaute de referências (estilo eLife, autor e data). Não representam PDFs de editoras nem manuscritos ABNT.'
  );
  L.push(
    '- O pipeline atual não separa periódico, volume e páginas, por isso esses campos aparecem como "não extrai".'
  );
  L.push('- O GROBID roda sem consolidação no Crossref, para medir só a leitura do PDF.');
  L.push('');
  L.push('## Fontes');
  L.push('');
  L.push('- GROBID (Apache-2.0): https://github.com/kermitt2/grobid');
  L.push('- Artigos da eLife (CC BY 4.0): https://elifesciences.org');
  L.push('');
  return { json, markdown: L.join('\n') };
}

module.exports = { gerarRelatorioExtracao };
