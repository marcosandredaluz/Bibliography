/**
 * Corrige, ao abrir a biblioteca, avaliações que versões anteriores gravavam sem base:
 * nível "4" para qualquer obra não reconhecida, nota 6 sem nenhuma citação, "Conforme" em toda
 * obra auditada e endereço no lugar do título. O que a pessoa escolheu ou escreveu não muda.
 */
const {
  NAO_CLASSIFICADO,
  SEM_CITACOES,
  calcularNotaDoArtigo,
  detectarNivelEvidencia,
} = require('../utils/insights.cjs');

const NOMES_SEM_BASE = [
  '4 – Estudo empírico / artigo científico',
  '4 – Dissertação / Tese acadêmica',
];
const RE_TITULO_ENDERECO = /^(?:URL\s*:\s*)?https?:\/\/\S+(?:\s*\[[^\]]*\])?\.?$/i;

/** Nome do programa ou da página, lido da referência original guardada em `note`. */
function tituloDaReferencia(nota) {
  const texto = String(nota || '').replace(/^\s*(?:\[\d{1,3}\]|\d{1,3}\.)\s*/, '');
  const fim = texto.search(/(?:^|\s)(?:URL\s*:|https?:\/\/)/i);
  if (fim <= 0) return '';
  return texto.slice(0, fim).trim().replace(/\.$/, '').split(/\.\s+/).pop().trim();
}

/** Reescreve só os trechos automáticos do resumo e do fichamento. */
function corrigirTextoAutomatico(texto, { nivel, nota }) {
  const s = String(texto || '');
  if (!s.startsWith('📊 [')) return texto;
  let novo = s;
  if (nivel) {
    novo = novo.replace(
      /^(• (?:Nível de Evidência|Delineamento \/ Nível): )4 – (?:Estudo empírico|Dissertação).*$/m,
      `$1${NAO_CLASSIFICADO}`
    );
  }
  if (nota) {
    novo = novo.replace(
      /Nota do Artigo: [\d.]+\/10 (?:·|\|) 0 citações \(0\/ano\)(?: — .*)?/,
      SEM_CITACOES
    );
  }
  return novo;
}

function repararAvaliacoes(ref) {
  const ins = ref.insights;
  if (ins) {
    const nivel = NOMES_SEM_BASE.includes(ins.nivelNome);
    const nota = ins.notaArtigo != null && !(ins.citacoes > 0);
    if (nivel || nota) {
      ref.insights = { ...ins };
      if (nivel) {
        const atual = detectarNivelEvidencia({ type: ref.csl?.type });
        Object.assign(ref.insights, {
          nivelId: '',
          nivelNome: NAO_CLASSIFICADO,
          delineamento: atual.delineamento,
        });
        if (ref.nivelEvidencia === '4') ref.nivelEvidencia = '';
      }
      if (nota) Object.assign(ref.insights, calcularNotaDoArtigo({ citacoes: 0 }));
      if (ref.csl?.abstract) {
        ref.csl = {
          ...ref.csl,
          abstract: corrigirTextoAutomatico(ref.csl.abstract, { nivel, nota }),
        };
      }
      ref.notas = corrigirTextoAutomatico(ref.notas, { nivel, nota });
    }
  }

  // Antes, toda obra auditada recebia "Conforme"; sem o resultado gravado, a etiqueta não vale
  if (!ref.auditoria && ref.tags?.includes('Auditado') && ref.tags.includes('Conforme')) {
    ref.tags = ref.tags.filter((t) => t !== 'Conforme');
  }

  const antigo = String(ref.csl?.title || '').trim();
  if (RE_TITULO_ENDERECO.test(antigo)) {
    const titulo = tituloDaReferencia(ref.csl.note);
    if (titulo) {
      ref.csl = { ...ref.csl, title: titulo };
      if (ref.pico) {
        ref.pico = Object.fromEntries(
          Object.entries(ref.pico).map(([k, v]) => [
            k,
            typeof v === 'string' ? v.split(antigo).join(titulo) : v,
          ])
        );
      }
    }
  }
  return ref;
}

module.exports = { repararAvaliacoes, tituloDaReferencia };
