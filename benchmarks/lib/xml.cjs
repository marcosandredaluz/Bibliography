/**
 * benchmarks/lib/xml.cjs
 *
 * Leitor XML minimo, sem dependencias, suficiente para JATS e TEI bem formados:
 * elementos, atributos, texto misto, entidades, CDATA, comentarios, instrucoes
 * de processamento e DOCTYPE. Prefixos de namespace sao descartados no nome
 * local (tei:title vira title); o nome completo fica em `nomeQualificado`.
 */
'use strict';

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

function decodificarEntidades(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return e in ENTIDADES ? ENTIDADES[e] : m;
  });
}

function nomeLocal(n) {
  const i = n.indexOf(':');
  return i >= 0 ? n.slice(i + 1) : n;
}

function lerAtributos(trecho) {
  const atributos = {};
  const re = /([^\s=\/]+)\s*=\s*("([^"]*)"|'([^']*)')/g; // eslint-disable-line no-useless-escape
  let m;
  while ((m = re.exec(trecho))) {
    const valor = decodificarEntidades(m[3] !== undefined ? m[3] : m[4]);
    atributos[m[1]] = valor;
    const local = nomeLocal(m[1]);
    if (!(local in atributos)) atributos[local] = valor;
  }
  return atributos;
}

function parseXml(fonte) {
  const s = String(fonte || '');
  const raizVirtual = { nome: '#documento', atributos: {}, filhos: [] };
  const pilha = [raizVirtual];
  let i = 0;
  const topo = () => pilha[pilha.length - 1];
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt < 0) {
      const resto = s.slice(i);
      if (resto) topo().filhos.push(decodificarEntidades(resto));
      break;
    }
    if (lt > i) topo().filhos.push(decodificarEntidades(s.slice(i, lt)));
    if (s.startsWith('<!--', lt)) {
      const fim = s.indexOf('-->', lt + 4);
      i = fim < 0 ? s.length : fim + 3;
    } else if (s.startsWith('<![CDATA[', lt)) {
      const fim = s.indexOf(']]>', lt + 9);
      topo().filhos.push(s.slice(lt + 9, fim < 0 ? s.length : fim));
      i = fim < 0 ? s.length : fim + 3;
    } else if (s.startsWith('<?', lt)) {
      const fim = s.indexOf('?>', lt + 2);
      i = fim < 0 ? s.length : fim + 2;
    } else if (s.startsWith('<!', lt)) {
      // DOCTYPE, possivelmente com subconjunto interno entre colchetes
      let j = lt + 2;
      let prof = 0;
      while (j < s.length) {
        const ch = s[j];
        if (ch === '[') prof++;
        else if (ch === ']') prof--;
        else if (ch === '>' && prof <= 0) break;
        j++;
      }
      i = j + 1;
    } else if (s[lt + 1] === '/') {
      const fim = s.indexOf('>', lt);
      const nome = s.slice(lt + 2, fim).trim();
      // fecha ate o elemento correspondente (tolera fechamento fora de ordem)
      for (let k = pilha.length - 1; k > 0; k--) {
        if (pilha[k].nomeQualificado === nome) {
          pilha.length = k;
          break;
        }
      }
      i = fim + 1;
    } else {
      // procura o '>' fora de aspas
      let j = lt + 1;
      let aspas = null;
      while (j < s.length) {
        const ch = s[j];
        if (aspas) {
          if (ch === aspas) aspas = null;
        } else if (ch === '"' || ch === "'") aspas = ch;
        else if (ch === '>') break;
        j++;
      }
      let conteudo = s.slice(lt + 1, j);
      const autoFechado = conteudo.endsWith('/');
      if (autoFechado) conteudo = conteudo.slice(0, -1);
      const m = conteudo.match(/^\s*([^\s\/>]+)/); // eslint-disable-line no-useless-escape
      const nomeQualificado = m ? m[1] : '';
      const elemento = {
        nome: nomeLocal(nomeQualificado),
        nomeQualificado,
        atributos: lerAtributos(conteudo.slice(m ? m[0].length : 0)),
        filhos: [],
      };
      topo().filhos.push(elemento);
      if (!autoFechado) pilha.push(elemento);
      i = j + 1;
    }
  }
  return raizVirtual.filhos.find((f) => typeof f === 'object') || null;
}

function ehElemento(n) {
  return n && typeof n === 'object';
}

/** Filhos diretos com o nome local informado (ou todos os elementos, sem nome). */
function filhos(no, nome) {
  if (!ehElemento(no)) return [];
  return no.filhos.filter((f) => ehElemento(f) && (!nome || f.nome === nome));
}

/** Todos os descendentes com o nome local informado, em ordem de documento. */
function todos(no, nome, saida = []) {
  if (!ehElemento(no)) return saida;
  for (const f of no.filhos) {
    if (!ehElemento(f)) continue;
    if (f.nome === nome) saida.push(f);
    todos(f, nome, saida);
  }
  return saida;
}

/** Primeiro descendente com o nome, opcionalmente filtrado por atributos exatos. */
function primeiro(no, nome, atributos = null) {
  if (!ehElemento(no)) return null;
  for (const f of no.filhos) {
    if (!ehElemento(f)) continue;
    if (
      f.nome === nome &&
      (!atributos || Object.entries(atributos).every(([k, v]) => f.atributos[k] === v))
    )
      return f;
    const achado = primeiro(f, nome, atributos);
    if (achado) return achado;
  }
  return null;
}

/** Texto concatenado do no, com espacos colapsados. */
function texto(no) {
  if (no == null) return '';
  if (typeof no === 'string') return no;
  let s = '';
  const visitar = (n) => {
    if (typeof n === 'string') s += n;
    else if (ehElemento(n)) n.filhos.forEach(visitar);
  };
  visitar(no);
  return s.replace(/\s+/g, ' ').trim();
}

module.exports = { parseXml, filhos, todos, primeiro, texto, decodificarEntidades };
