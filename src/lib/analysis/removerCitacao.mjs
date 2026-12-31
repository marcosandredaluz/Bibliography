// Tira de um trecho só a citação pedida, preservando as outras do mesmo parêntese.

const ANO = /\b(?:19|20)\d{2}[a-z]?\b/gi;

const simplificar = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

const anosDe = (s) => s.replace(/\bp+\.\s*[\d\s–-]+/gi, '').match(ANO) || [];

// "SILVA; SOUZA, 2020; COSTA, 2021" são duas citações: cada uma termina na parte que traz o ano
function separarCitacoes(conteudo) {
  const citacoes = [];
  let pendente = '';
  for (const parte of conteudo.split(';')) {
    pendente = pendente ? `${pendente};${parte}` : parte;
    if (anosDe(parte).length) {
      citacoes.push(pendente);
      pendente = '';
    }
  }
  if (pendente) citacoes.push(pendente);
  return citacoes;
}

/**
 * @param {string} texto trecho do manuscrito
 * @param {string} chave citação a tirar, como "SILVA (2020)" ou só "SILVA"; vazia = a única do trecho
 * @returns {string} o trecho sem a citação, ou o mesmo texto se ela não estiver entre parênteses
 */
export function removerCitacao(texto, chave = '') {
  const ano = (anosDe(chave)[0] || '').toLowerCase();
  const autor = simplificar(chave)
    .split(/\(|,|;|&|\bET AL\b|\bE\b|\bAND\b|\d/)[0]
    .trim();

  if (!autor) {
    const total = [...texto.matchAll(/\(([^()]*)\)/g)]
      .flatMap((m) => separarCitacoes(m[1]))
      .filter((c) => anosDe(c).length && /^\s*[A-ZÀ-Ú]/.test(c));
    if (total.length !== 1) return texto;
  }

  const ehAPedida = (c) => {
    const anos = anosDe(c).map((a) => a.toLowerCase());
    if (!anos.length) return false;
    if (!autor) return /^\s*[A-ZÀ-Ú]/.test(c);
    return simplificar(c).includes(autor) && (!ano || anos.includes(ano));
  };

  const novo = texto.replace(/\s*\(([^()]*)\)/g, (bloco, conteudo) => {
    const citacoes = separarCitacoes(conteudo);
    const ficam = citacoes
      .map((c) => {
        if (!ehAPedida(c)) return c;
        // "SILVA, 2019, 2020": sai só o ano pedido
        if (ano && anosDe(c).length > 1)
          return c.replace(new RegExp(`,?\\s*\\b${ano}\\b`, 'i'), '');
        return null;
      })
      .filter((c) => c !== null);
    if (ficam.length === citacoes.length && ficam.every((c, i) => c === citacoes[i])) return bloco;
    return ficam.length ? ` (${ficam.map((c) => c.trim()).join('; ')})` : '';
  });
  if (novo === texto) return texto;

  return novo
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/,\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
