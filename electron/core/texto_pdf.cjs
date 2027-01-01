'use strict';

/** Texto de um manuscrito em PDF, na ordem de leitura: colunas, sobrescritos, cabeçalhos e parágrafos. */

const { carregarPdfjs } = require('./ler_pdf.cjs');

const RE_TITULO_REFERENCIAS =
  /^(?:\d+(?:\.\d+)*\.?\s+)?(?:refer[eê]ncias(?:\s+bibliogr[aá]ficas)?|bibliografia(?:\s+consultada)?|references|bibliography|works\s+cited|literature\s+cited|reference\s+list|literatur(?:verzeichnis)?|r[eé]f[eé]rences|bibliographie|bibliograf[ií]a)\s*:?\s*$/i;

/** Seções que vêm depois da lista de referências num artigo publicado. */
const RE_FIM_DAS_REFERENCIAS =
  /^(?:abstract|resumen|resumo|appendix|appendices|(?:list of )?abbreviations|publisher\s?['’]\s?s note|edited by\s\p{Lu}|(?:please )?cite as:)(?=\s|$|:)/iu;

const RE_MARCADOR = /^[•▪●◦■□‣⁃∙·]\s*(?=\S)/;

/** O valor que cobre mais caracteres da linha: o marcador ou o número não decidem o tamanho dela. */
function predominante(itens, campo) {
  const peso = new Map();
  for (const it of itens) peso.set(it[campo], (peso.get(it[campo]) || 0) + it.str.trim().length);
  return [...peso].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function agruparItensEmLinhasVisuaisPdf(itens = [], alturaDominante = 11) {
  const buckets = [];
  // Os sobrescritos ficam mais altos na página: entram depois, na linha a que pertencem
  for (const it of [...itens].sort((a, b) => Number(a.ehSobrescrito) - Number(b.ehSobrescrito))) {
    const tol = it.ehSobrescrito
      ? Math.max(4.5, alturaDominante * 0.65)
      : Math.max(2.5, it.h * 0.35);
    const bucketExist = buckets.find((b) => Math.abs(b.y - it.y) <= tol);
    if (bucketExist) {
      bucketExist.itens.push(it);
      if (!it.ehSobrescrito) {
        bucketExist.y = (bucketExist.y + it.y) / 2;
      }
    } else {
      buckets.push({ y: it.y, h: it.h, itens: [it] });
    }
  }
  buckets.sort((a, b) => b.y - a.y);

  return buckets
    .map((b) => {
      b.itens.sort((a, b2) => a.x - b2.x);
      let linhaTexto = '';
      let prevXEnd = null;
      for (let idx = 0; idx < b.itens.length; idx++) {
        const it = b.itens[idx];
        const sTrim = it.str.trim();
        const sobrescritoInline =
          it.ehSobrescrito &&
          idx > 0 &&
          /^\d{1,3}(?:\s*[,;–—-]\s*\d{1,3})*$/.test(sTrim) &&
          !(linhaTexto.trimEnd().endsWith('Figura') || linhaTexto.trimEnd().endsWith('Tabela'));
        const textoEmitir = sobrescritoInline && !it.ehFiliacao ? `[${sTrim}]` : sTrim;
        const anterior = b.itens[idx - 1];

        if (linhaTexto && prevXEnd !== null) {
          const gap = it.x - prevXEnd;
          // "f" + "ü" + "r": há PDF que entrega a letra acentuada à parte, encostada nas vizinhas
          const encostado =
            Math.abs(gap) < it.h * 0.08 && !/\s$/.test(anterior.str) && !/^\s/.test(it.str);
          if (it.ehFiliacao && Math.abs(gap) < it.h) linhaTexto += '';
          else if (sobrescritoInline) linhaTexto += ' ';
          else if (gap > Math.max(12, b.h * 1.4)) linhaTexto += '   ';
          else
            linhaTexto +=
              encostado && /\p{L}$/u.test(linhaTexto) && /^\p{L}/u.test(sTrim) ? '' : ' ';
        }
        linhaTexto += textoEmitir;
        prevXEnd = it.x + it.largura;
      }
      return {
        y: b.y,
        x: b.itens[0]?.x ?? 0,
        altura: predominante(b.itens, 'h'),
        fonte: predominante(b.itens, 'fonte'),
        umaFonte: new Set(b.itens.map((it) => it.fonte)).size === 1,
        // Número da lista e texto ficam afastados no PDF, mas são a mesma linha
        texto: linhaTexto
          .trim()
          .replace(/^(\[\d{1,3}\]|\d{1,3}\.)\s{2,}/, '$1 ')
          .replace(/^([•▪●◦■□‣⁃∙·])\s{2,}/, '$1 '),
      };
    })
    .filter((l) => l.texto);
}

function agruparItensRotacionadosPdf(itens = [], alturaDominante = 11) {
  if (!itens.length) return [];
  const dirPositiva = itens.filter((it) => (it.rotB || 0) >= 0).length >= itens.length / 2;
  const buckets = [];
  for (const it of itens) {
    const tol = Math.max(3.5, (it.h || alturaDominante) * 0.45);
    const bucketExist = buckets.find((b) => Math.abs(b.x - it.x) <= tol);
    if (bucketExist) {
      bucketExist.itens.push(it);
      bucketExist.x = (bucketExist.x + it.x) / 2;
    } else {
      buckets.push({ x: it.x, h: it.h, itens: [it] });
    }
  }
  buckets.sort((a, b) => (dirPositiva ? a.x - b.x : b.x - a.x));
  return buckets
    .map((b) => {
      b.itens.sort((a, b2) => (dirPositiva ? a.y - b2.y : b2.y - a.y));
      const linhaTexto = b.itens
        .map((it) => it.str.trim())
        .filter(Boolean)
        .join(' ')
        .trim();
      return {
        y: b.itens[0]?.y ?? 0,
        x: b.x,
        altura: b.h,
        texto: linhaTexto,
      };
    })
    .filter((l) => l.texto);
}

/**
 * Corredor vertical entre duas colunas, ou null. Numa página de coluna única as linhas também têm
 * texto dos dois lados do centro; só em duas colunas o lado direito começa sempre no mesmo ponto.
 */
function acharCorredor(linhas, larguraPag) {
  const candidatos = [];
  for (let x = larguraPag * 0.38; x <= larguraPag * 0.62; x += 2) {
    const inicios = new Map();
    let direitas = 0;
    let esquerdas = 0;
    let cruzam = 0;
    for (const linha of linhas) {
      if (linha.some((it) => it.x < x - 1 && it.x + it.largura > x + 1)) {
        cruzam++;
        continue;
      }
      if (linha.some((it) => it.x + it.largura <= x + 1)) esquerdas++;
      const primeiro = linha.filter((it) => it.x >= x - 1).sort((a, b) => a.x - b.x)[0];
      if (!primeiro) continue;
      direitas++;
      const k = Math.round(primeiro.x / 3);
      inicios.set(k, (inicios.get(k) || 0) + 1);
    }
    // Até dois começos: numa lista com recuo, o número fica à esquerda e o texto mais à direita
    const comecos = [];
    let alinhadas = 0;
    for (let vez = 0; vez < 2; vez++) {
      let melhorK = null;
      let n = 0;
      for (const k of inicios.keys()) {
        const soma = (inicios.get(k) || 0) + (inicios.get(k + 1) || 0);
        if (soma > n) {
          n = soma;
          melhorK = k;
        }
      }
      if (melhorK === null) break;
      alinhadas += n;
      comecos.push(melhorK * 3);
      inicios.delete(melhorK);
      inicios.delete(melhorK + 1);
    }
    if (esquerdas < 6 || alinhadas < 6 || alinhadas < direitas * 0.55) continue;
    candidatos.push({ x, comecos, cruzam, nota: alinhadas - cruzam * 0.5 });
  }
  // Entre cortes quase iguais, o que menos linhas atravessam e, no empate, o mais à esquerda: à
  // direita dele pode estar o número da entrada
  const melhorNota = Math.max(...candidatos.map((c) => c.nota));
  const bons = candidatos.filter((c) => c.nota >= melhorNota - Math.abs(melhorNota) * 0.15);
  const menosCruzadas = Math.min(...bons.map((c) => c.cruzam));
  return bons.find((c) => c.cruzam === menosCruzadas) || null;
}

function ordenarItensPorColunas(itens, larguraPag, alturaDominante) {
  const linhas = [];
  const sobrescritos = itens.filter((it) => it.ehSobrescrito);
  for (const it of itens.filter((i) => !i.ehSobrescrito).sort((a, b) => b.y - a.y)) {
    const ultima = linhas[linhas.length - 1];
    const tol = Math.max(2.5, alturaDominante * 0.35);
    if (ultima && Math.abs(ultima[0].y - it.y) <= tol) ultima.push(it);
    else linhas.push([it]);
  }
  for (const it of sobrescritos) {
    const base = linhas.find((l) => Math.abs(l[0].y - it.y) <= alturaDominante * 0.65);
    if (base) base.push(it);
    else linhas.push([it]);
  }
  linhas.sort((a, b) => b[0].y - a[0].y);
  const corredor = acharCorredor(linhas, larguraPag);
  if (!corredor) return agruparItensEmLinhasVisuaisPdf(itens, alturaDominante);

  const resultado = [];
  let esq = [];
  let dir = [];
  let inteiras = [];
  const emitir = (grupo, coluna) => {
    if (!grupo.length) return;
    const feitas = agruparItensEmLinhasVisuaisPdf(grupo, alturaDominante);
    feitas[0].inicioDeColuna = coluna;
    resultado.push(...feitas);
  };
  const emitirColunas = () => {
    emitir(esq, true);
    emitir(dir, true);
    esq = [];
    dir = [];
  };
  const lados = linhas.map((linha) => {
    const doLadoDireito = linha.filter((it) => it.x >= corredor.x - 1).sort((a, b) => a.x - b.x);
    const doLadoEsquerdo = linha.filter((it) => it.x < corredor.x - 1);
    const fimEsquerdo = Math.max(...doLadoEsquerdo.map((it) => it.x + it.largura), 0);
    // Texto corrido que passa pelo centro, mesmo quando o espaço entre palavras cai no corredor
    const inteira =
      fimEsquerdo > corredor.x + 1 ||
      (doLadoDireito.length > 0 &&
        doLadoEsquerdo.length > 0 &&
        corredor.comecos.every((c) => Math.abs(doLadoDireito[0].x - c) > 5) &&
        doLadoDireito[0].x - fimEsquerdo < alturaDominante * 0.8);
    return { linha, doLadoDireito, doLadoEsquerdo, inteira };
  });
  lados.forEach((l, i) => {
    // Título de uma parte em largura inteira: curto, mas vem depois das duas colunas, não da esquerda
    const t = l.linha[0];
    if (
      lados[i + 1]?.inteira &&
      !l.inteira &&
      !l.doLadoDireito.length &&
      t.h >= alturaDominante * 1.08 &&
      t.y - lados[i + 1].linha[0].y < t.h * 2.6
    )
      l.inteira = true;
  });
  for (const { linha, doLadoDireito, doLadoEsquerdo, inteira } of lados) {
    if (inteira) {
      emitirColunas();
      inteiras.push(...linha);
      continue;
    }
    // A última linha de um parágrafo de largura inteira pode terminar antes do centro
    if (inteiras.length) {
      emitir(inteiras, false);
      inteiras = [];
    }
    esq.push(...doLadoEsquerdo);
    dir.push(...doLadoDireito);
  }
  emitir(inteiras, false);
  emitirColunas();
  return resultado;
}

/** Altura do texto corrido: a que cobre mais caracteres, não a que tem mais pedaços. */
function alturaDoCorpo(itens) {
  const porAltura = new Map();
  for (const it of itens) {
    const h = Math.round(it.h * 2) / 2;
    porAltura.set(h, (porAltura.get(h) || 0) + it.str.length);
  }
  return [...porAltura].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;
}

function linhasDaPagina(items, larguraPag) {
  const normais = [];
  const rotacionados = [];
  for (const it of items || []) {
    const str = String(it.str || '');
    if (!str.trim() || !Array.isArray(it.transform)) continue;
    const [, rotB, rotC, escY, x, y] = it.transform.map(Number);
    const h = Number(it.height) || Math.hypot(rotC, escY) || 11;
    const largura = Number(it.width) > 0 ? Number(it.width) : str.length * Math.max(3.5, h * 0.42);
    const item = { str, x, y, h, largura, rotB, fonte: it.fontName };
    (Math.abs(rotB) > 0.25 || Math.abs(rotC) > 0.25 ? rotacionados : normais).push(item);
  }
  const altura = alturaDoCorpo(normais);
  for (const it of normais) {
    it.ehSobrescrito =
      it.h <= altura * 0.8 && /^\d{1,3}(?:\s*[,;–—-]\s*\d{1,3})*$/.test(it.str.trim());
  }
  // Número da filiação colado ao nome do autor, na página em que as notas pequenas são a maioria
  for (const it of normais) {
    if (it.ehSobrescrito || !/^\d{1,2}(?:\s*,\s*\d{1,2})*$/.test(it.str.trim())) continue;
    it.ehFiliacao = normais.some(
      (o) =>
        o.h * 0.75 >= it.h &&
        it.y - o.y > o.h * 0.1 &&
        it.y - o.y < o.h * 0.6 &&
        Math.abs(it.x - (o.x + o.largura)) < o.h * 0.3
    );
    it.ehSobrescrito = it.ehFiliacao;
  }
  return [
    ...ordenarItensPorColunas(normais, larguraPag, altura),
    ...agruparItensRotacionadosPdf(rotacionados, altura),
  ];
}

function ehQuebraDeUrlOuDoi(textoAnterior, textoProximo) {
  const ant = String(textoAnterior || '').trimEnd();
  const prox = String(textoProximo || '').trimStart();
  if (!ant || !prox || /^[[(]/.test(prox)) return false;
  if (/(?:https?:\/\/|www\.)\S+\.$/i.test(ant) && /^(?:html?|pdf|php|aspx?)\b/i.test(prox))
    return true;
  if (/(?:https?:\/\/|www\.|doi\s*:?\s*|10\.\d{4,9}\/)\S*[-/]$/i.test(ant)) return true;
  if (
    /[-\/]$/.test(ant) && // eslint-disable-line no-useless-escape
    /^(?:10\.\d{4,9}\/|\d{3,}-\d{3,}|[a-z0-9._-]+\.(?:html?|pdf|en|pt)\b)/i.test(prox)
  )
    return true;
  return false;
}

function ehLinhaEstruturalNova(linha, emReferencias = false) {
  const s = String(linha || '').trim();
  if (!s) return false;
  if (
    /^(?:refer[eê]ncias(?:\s+bibliogr[aá]ficas)?|bibliografia(?:\s+consultada)?|references|anexo|ap[eê]ndice)\b/i.test(
      s
    )
  )
    return true;
  if (/^\d+(?:\.\d+)*\s+[A-ZÀ-Ú]/.test(s) && !/\b(?:19|20)\d\d\b/.test(s)) return true;
  if (
    /^(?:figura|tabela|quadro|gr[aá]fico|mapa|diagrama|fluxograma|fotografia|organograma|esquema)\s+\d+\s*[:.–—-]/i.test(
      s
    )
  )
    return true;
  if (/^fonte\s*[:–—-]/i.test(s)) return true;
  if (RE_MARCADOR.test(s)) return true;
  if (/\s{3,}/.test(s)) return true; // linha de tabela com múltiplas colunas
  if (emReferencias) {
    // Lista numerada sem ponto ("12 Silva AB...") e seções que vêm depois da lista
    if (/^\d{1,3}\s+\p{Lu}[\p{L}'’-]+[\s,]/u.test(s)) return true;
    if (RE_FIM_DAS_REFERENCIAS.test(s)) return true;
    if (/^(?:\[\d{1,3}\]|\d{1,3}\.)\s+[A-Za-zÀ-ÿ“"']/.test(s) && !/^(?:19|20)\d\d[a-z]?\./.test(s))
      return true;
    if (/^[A-ZÀ-Ú]{2,}[A-ZÀ-Ú\s'’-]*,\s+[A-ZÀ-Ú]/.test(s)) return true;
    if (
      /^(?:[A-ZÀ-Ú]{2,}|(?:O|A|OS|AS|UM|UMA|THE)\s+[A-ZÀ-Ú]{2,})(?:\s+[A-ZÀ-Ú]{2,})?\s+[a-zà-ÿ]{2,}/.test(
        s
      )
    )
      return true;
    if (
      /^(?:[A-ZÀ-Ú]{2,}[A-ZÀ-Ú0-9\s().'-]{2,60})\s*[.:]\s+/.test(s) &&
      !/^(?:Journal|Revista|Dispon[ií]vel|Acesso|Preprint|DOI|URL)\b/i.test(s)
    )
      return true;
  }
  return false;
}

function juntarLinhas(antes, depois) {
  if (/[a-zà-ÿ]{2}-$/.test(antes.trimEnd()) && /^[a-zà-ÿ]{2,}/i.test(depois.trimStart()))
    return antes.trimEnd().slice(0, -1) + depois.trimStart();
  return `${antes} ${depois}`;
}

/** Original submetido com as linhas numeradas na margem (1, 2, 3...): tira os números. */
function semNumeroDeLinha(linhas) {
  const num = (l) => Number(l?.texto.match(/^(\d{1,4})(?=\s|$)/)?.[1] || 0);
  const seguidas = linhas.filter(
    (l, i) => i > 0 && num(l) > 1 && num(l) === num(linhas[i - 1]) + 1
  );
  if (seguidas.length < 8 || seguidas.length < linhas.length * 0.6) return linhas;
  return linhas
    .map((l) => ({ ...l, texto: l.texto.replace(/^\d{1,4}(?=\s|$)\s*/, '') }))
    .filter((l) => l.texto);
}

/** Cabeçalho e rodapé: o mesmo texto, na mesma altura, em várias páginas. */
function semCabecalhosRepetidos(paginas) {
  const chave = (l) =>
    `${l.texto.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()}@${Math.round(l.y / 6)}`;
  const contagem = new Map();
  for (const linhas of paginas) {
    for (const k of new Set(linhas.map(chave))) contagem.set(k, (contagem.get(k) || 0) + 1);
  }
  const limite = Math.max(3, Math.ceil(paginas.length * 0.35));
  return paginas.map((linhas, i) => {
    const ys = linhas.map((l) => l.y);
    const topo = Math.max(...ys);
    const base = Math.min(...ys);
    return linhas.filter((l) => {
      const naBorda = l.y > topo - 40 || l.y < base + 40;
      if (/^\d{1,4}$/.test(l.texto) && (naBorda || Number(l.texto) === i + 1)) return false;
      return !(l.texto.length <= 160 && naBorda && contagem.get(chave(l)) >= limite);
    });
  });
}

/**
 * Lista com recuo pendente (APA, Harvard, numerada): a primeira linha de cada entrada começa na
 * margem e as seguintes, mais à direita. Devolve por linha 'entrada', 'continua' ou null (sem recuo).
 */
function recuoDeLista(pagina) {
  const saida = pagina.map(() => null);
  let ini = 0;
  for (let fim = 1; fim <= pagina.length; fim++) {
    if (fim < pagina.length && pagina[fim].inicioDeColuna === undefined) continue;
    const coluna = pagina.slice(ini, fim);
    // Margem mais repetida entre as linhas que têm outras recuadas logo depois
    const contar = (x, de, ate) => coluna.filter((l) => l.x >= x + de && l.x <= x + ate).length;
    const margem = coluna
      .map((l) => l.x)
      .filter((x) => contar(x, -1.5, 1.5) >= 3 && contar(x, 6, 40) >= 3)
      .sort((a, b) => a - b)[0];
    if (margem !== undefined) {
      coluna.forEach((l, i) => {
        if (l.x <= margem + 5) saida[ini + i] = 'entrada';
        else if (l.x <= margem + 40) saida[ini + i] = 'continua';
      });
    }
    ini = fim;
  }
  return saida;
}

const RE_FIM_DE_FRASE = /[.!?:]["”’)\]]*(?:\s*\[[\d\s,;–—-]+\])*\s*$/;

/** Distância normal entre duas linhas seguidas de texto do mesmo tamanho. */
function medirEntrelinhas(pagina) {
  const mediana = (v) => v.sort((a, b) => a - b)[Math.floor(v.length * 0.45)];
  const todas = [];
  const porAltura = new Map();
  pagina.forEach((l, i) => {
    const d = i > 0 ? pagina[i - 1].y - l.y : 0;
    if (!(d > 4 && d < 45)) return;
    todas.push(d);
    const h = Math.round(l.altura);
    if (Math.round(pagina[i - 1].altura) === h) porAltura.set(h, [...(porAltura.get(h) || []), d]);
  });
  const geral = todas.length ? mediana(todas) : 14;
  return (l) => {
    const v = porAltura.get(Math.round(l.altura)) || [];
    return v.length >= 5 ? mediana(v) : geral;
  };
}

/** Margem de cada linha: o começo mais repetido entre as linhas da mesma coluna. */
function margensDaPagina(pagina) {
  const saida = [];
  let ini = 0;
  for (let fim = 1; fim <= pagina.length; fim++) {
    if (fim < pagina.length && pagina[fim].inicioDeColuna === undefined) continue;
    const conta = new Map();
    for (const l of pagina.slice(ini, fim)) {
      const x = Math.round(l.x);
      conta.set(x, (conta.get(x) || 0) + 1);
    }
    const [x, n] = [...conta].sort((a, b) => b[1] - a[1])[0];
    for (let i = ini; i < fim; i++) saida.push(n >= 4 ? x : null);
    ini = fim;
  }
  return saida;
}

/** Tamanho e fonte que cobrem mais texto no documento inteiro. */
function estiloDoCorpo(paginas) {
  const mais = (valor) => {
    const peso = new Map();
    for (const l of paginas.flat()) peso.set(valor(l), (peso.get(valor(l)) || 0) + l.texto.length);
    return [...peso].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  return { altura: mais((l) => Math.round(l.altura * 2) / 2) || 11 };
}

/** Linha de título: letra maior que a do texto, ou outra fonte (negrito) numa linha curta e isolada. */
function ehTitulo(l, { corpo, fonteDaPagina, distancia, entrelinha, fimDeFrase, emReferencias }) {
  const t = l.texto;
  if (t.length > 160 || !/^[\p{Lu}\d]/u.test(t) || !/\p{L}{4}/u.test(t)) return false;
  if (/\s{3,}/.test(t)) return false;
  if (l.altura >= corpo * 1.08) return true;
  if (emReferencias || l.fonte === undefined || !l.umaFonte || l.fonte === fonteDaPagina)
    return false;
  return (
    l.altura >= corpo * 0.95 &&
    t.length <= 90 &&
    !/[.;,:]$/.test(t) &&
    fimDeFrase &&
    (distancia <= 0 || distancia > entrelinha * 1.15)
  );
}

function montarTexto(paginasBrutas) {
  const linhas = [];
  let emReferencias = false;
  const paginas = semCabecalhosRepetidos(paginasBrutas.map(semNumeroDeLinha));
  const corpo = estiloDoCorpo(paginas).altura;
  for (const pagina of paginas) {
    const entrelinhaDe = medirEntrelinhas(pagina);
    const margens = margensDaPagina(pagina);
    const fonteDaPagina = predominante(
      pagina.map((l) => ({ str: l.texto, fonte: l.fonte })),
      'fonte'
    );
    const recuos = recuoDeLista(pagina);
    pagina.forEach((l, i) => {
      if (RE_TITULO_REFERENCIAS.test(l.texto)) emReferencias = true;
      const recuo = emReferencias ? recuos[i] : null;
      const distancia = i > 0 ? pagina[i - 1].y - l.y : 0;
      const entrelinha = entrelinhaDe(l);
      const fimDeFrase = i === 0 || RE_FIM_DE_FRASE.test(pagina[i - 1].texto);
      const naMargem = (k) =>
        pagina[k] && margens[k] === margens[i] && Math.abs(pagina[k].x - margens[i]) <= 2;
      // Parágrafo sem espaço antes, marcado só pelo recuo da primeira linha
      const recuada =
        margens[i] !== null &&
        l.x - margens[i] > l.altura * 0.6 &&
        l.x - margens[i] < l.altura * 4.5 &&
        naMargem(i - 1) &&
        naMargem(i + 1) &&
        fimDeFrase;
      linhas.push({
        titulo: ehTitulo(l, {
          corpo,
          fonteDaPagina,
          distancia,
          entrelinha,
          fimDeFrase: fimDeFrase || linhas[linhas.length - 1]?.titulo === true,
          emReferencias,
        }),
        altura: l.altura,
        // Título com as letras espaçadas ("R E F E R E N C E S") volta a ser uma palavra
        texto: /^(?:\p{Lu}\s){4,}\p{Lu}$/u.test(l.texto)
          ? l.texto.replace(/\s/g, '')
          : l.texto.replace(/\u00AD/g, ''),
        // Topo de página ou de coluna: só é parágrafo novo se o anterior terminou a frase
        topo: i === 0 || l.inicioDeColuna === true,
        nova:
          recuo === null &&
          ((distancia > entrelinha * (fimDeFrase ? 1.2 : 1.32) && distancia > l.altura * 1.3) ||
            (!emReferencias && recuada)),
        recuo,
        emReferencias,
      });
    });
  }

  const paragrafos = [];
  let buf = '';
  let anterior = null;
  for (const l of linhas) {
    const mudouTitulo =
      anterior &&
      (l.titulo || anterior.titulo) &&
      !(l.titulo && anterior.titulo && Math.abs(l.altura - anterior.altura) < 0.6);
    anterior = l;
    if (!buf) {
      buf = l.texto;
    } else if (
      mudouTitulo ||
      RE_TITULO_REFERENCIAS.test(l.texto) ||
      RE_TITULO_REFERENCIAS.test(buf) ||
      (l.emReferencias && RE_FIM_DAS_REFERENCIAS.test(l.texto))
    ) {
      paragrafos.push(buf.trim());
      buf = l.texto;
    } else if (ehQuebraDeUrlOuDoi(buf, l.texto)) {
      buf = buf.trimEnd() + l.texto.trimStart();
    } else if (l.recuo === 'continua') {
      buf = juntarLinhas(buf, l.texto);
    } else if (
      l.recuo === 'entrada' ||
      ehLinhaEstruturalNova(l.texto, l.emReferencias) ||
      (l.topo ? /[.!?:]\s*$/.test(buf) && /^[A-ZÀ-Ú0-9“"']/.test(l.texto) : l.nova)
    ) {
      paragrafos.push(buf.trim());
      buf = l.texto;
    } else {
      buf = juntarLinhas(buf, l.texto);
    }
  }
  if (buf.trim()) paragrafos.push(buf.trim());
  return paragrafos.join('\n\n');
}

async function lerManuscritoPdf(bytes) {
  const pdfjs = await carregarPdfjs();
  if (!pdfjs) throw new Error('Leitor de PDF indisponível.');
  const tarefa = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    verbosity: 0,
  });
  try {
    const doc = await tarefa.promise;
    const paginas = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const pag = await doc.getPage(i);
      const { items } = await pag.getTextContent();
      const linhas = linhasDaPagina(items, pag.getViewport({ scale: 1 }).width);
      if (linhas.length) paginas.push(linhas);
    }
    return montarTexto(paginas);
  } finally {
    await tarefa.destroy().catch(() => {});
  }
}

/** Suba ao mudar a leitura: o texto guardado de um PDF lido por versão anterior é relido. */
const VERSAO_LEITOR_PDF = 3;

module.exports = { VERSAO_LEITOR_PDF, lerManuscritoPdf, linhasDaPagina, montarTexto };
