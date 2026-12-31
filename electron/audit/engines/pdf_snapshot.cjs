/**
 * electron/audit/pdf_snapshot.cjs
 * Extração de texto integral de PDFs em ciclo único (Python bridge + PDF.js), snapshot Read-Only,
 * matching de grifos Ground Truth e busca em acervo local.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const pythonBridge = require('../../core/pythonBridge.cjs');
const { carregarPdfjs } = require('../../core/ler_pdf.cjs');

function normalizarChave(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** @param emUso nomes (minúsculos) de PDFs da biblioteca já ligados a outra referência */
function localizarPdfNoAcervoLocal({ refBib, refDoc, bibliotecaRaiz, emUso = new Set() }) {
  const pastasAcervo = [
    path.join(bibliotecaRaiz || '', 'pdfs'),
    path.join(os.homedir(), 'Downloads'),
  ];

  const autNorm = normalizarChave(
    refDoc?.primeiroSobrenome || refBib?.csl?.author?.[0]?.family || ''
  );
  const anoStr = String(refDoc?.anoBase || refBib?.csl?.issued?.['date-parts']?.[0]?.[0] || '');
  const tituloNorm = normalizarChave(refDoc?.tituloBuscado || refBib?.csl?.title || '');
  const palavrasTitulo = tituloNorm.match(/[a-z0-9]{4,}/g) || [];

  const ehAutorGenerico =
    /^(brasil|ministerio|saude|parana|saopaulo|oms|who|cdc|governo|secretaria)$/i.test(autNorm);
  const mAto = (refDoc?.textoOriginal || '').match(
    /\b(?:lei(?:\s+federal|\s+estadual|\s+municipal)?|decreto|portaria(?:\s+gm\/ms|\s+ms)?|nota\s*t[eé]cnica|resolu[cç][aã]o)\s*(?:n[º°.]?\s*)?(\d+(?:\.\d{3})*)/i
  );
  const numAto = mAto ? mAto[1].replace(/\D/g, '') : null;

  let melhorCaminho = null;
  let melhorScore = 0;

  for (const pasta of pastasAcervo) {
    if (!pasta || !fs.existsSync(pasta)) continue;
    try {
      const arquivos = fs.readdirSync(pasta);
      for (const arq of arquivos) {
        if (!arq.toLowerCase().endsWith('.pdf')) continue;
        // Mesmo autor e ano não é a mesma obra: o arquivo de outra referência não serve
        if (pasta === pastasAcervo[0] && emUso.has(arq.toLowerCase())) continue;
        const arqNorm = normalizarChave(arq);
        const arqSemPontoMilhar = arq.toLowerCase().replace(/(\d)\.(\d{3})\b/g, '$1$2');
        const tokensNumArq = new Set(arqSemPontoMilhar.match(/\d+/g) || []);
        const camCompleto = path.join(pasta, arq);

        let score = 0;
        if (numAto) {
          const bateTokenExato = tokensNumArq.has(numAto);
          const bateSubstringLonga = numAto.length >= 4 && arqNorm.includes(numAto);
          if (bateTokenExato || bateSubstringLonga) {
            score += 12;
          } else {
            // Se a obra declara um número de ato específico (ex: Lei 12.732, Lei 13.896, Lei 14.758, Portaria 3.232, NT 13),
            // desqualifica arquivos que não contenham o número integral do ato como token numérico distinto
            score -= 15;
          }
        }
        if (anoStr && tokensNumArq.has(anoStr)) score += ehAutorGenerico ? 2 : 3;
        if (autNorm && autNorm.length >= 3 && arqNorm.includes(autNorm.slice(0, 7))) {
          score += ehAutorGenerico ? 1 : 4;
        }

        let palavrasEncontradas = 0;
        for (const p of palavrasTitulo) {
          if (p.length >= 5 && arqNorm.includes(p)) {
            score += 3;
            palavrasEncontradas++;
          }
        }

        if (refDoc?.doi && arqNorm.includes(normalizarChave(refDoc.doi).slice(-6))) score += 6;

        // Para entes federativos e órgãos genéricos (Brasil, Ministério da Saúde, etc.),
        // exige correspondência do número completo do ato + contexto normativo/autor, ou ao menos 2 palavras do título
        if (ehAutorGenerico) {
          const temContextoNormativoNoNome =
            /(?:lei|decreto|portaria|resolucao|notatecnica|brasil|ministerio|saude|inca|anvisa|conitec|datasus)/.test(
              arqNorm
            );
          if (numAto && !temContextoNormativoNoNome && palavrasEncontradas === 0) {
            continue;
          }
          if (!numAto && palavrasEncontradas < 2) {
            continue;
          }
        }

        const thresholdMinimo = ehAutorGenerico ? 8 : 6;
        if (score >= thresholdMinimo && score > melhorScore) {
          try {
            const st = fs.statSync(camCompleto);
            if (st.size > 1000) {
              melhorScore = score;
              melhorCaminho = camCompleto;
            }
          } catch {
            /* continua */
          }
        }
      }
    } catch {
      /* continua */
    }
  }

  return melhorCaminho;
}

function formatarLayoutPython(pyLayout, maxChars) {
  if (!pyLayout?.sucesso || !pyLayout?.texto_completo) return '';
  const tabelasTxt = (pyLayout.tabelas || [])
    .map((t) => String(t?.conteudo || '').trim())
    .filter(Boolean)
    .join('\n\n');
  const unido = [pyLayout.texto_completo, tabelasTxt].filter(Boolean).join('\n\n');
  return unido.trim().length > 40 ? unido.slice(0, maxChars) : '';
}

async function extrairTextoPdfNoNode(caminhoOuBytes, maxCharsOrOpts = 150000, opcoesExtra = {}) {
  const opts =
    maxCharsOrOpts && typeof maxCharsOrOpts === 'object'
      ? { ...maxCharsOrOpts, ...opcoesExtra }
      : { maxChars: maxCharsOrOpts, ...opcoesExtra };
  const maxChars =
    Number.isFinite(Number(opts.maxChars)) && Number(opts.maxChars) > 0
      ? Number(opts.maxChars)
      : 150000;
  const modoRapido = Boolean(opts.modoRapido);

  try {
    const ehCaminhoValido = typeof caminhoOuBytes === 'string' && fs.existsSync(caminhoOuBytes);
    if (ehCaminhoValido) {
      // In fast batch mode, use Python only if the persistent FastAPI server is already running
      let pyLayout = null;
      try {
        pyLayout = modoRapido
          ? await pythonBridge.extrairLayoutPdfComBackend(caminhoOuBytes, {
              apenasServidorAtivo: true,
            })
          : await pythonBridge.extrairLayoutPdfComBackend(caminhoOuBytes);
      } catch (_err) {
        pyLayout = null;
      }
      const textoPy = formatarLayoutPython(pyLayout, maxChars);
      if (textoPy) return textoPy;
    }
    const buf = Buffer.isBuffer(caminhoOuBytes)
      ? caminhoOuBytes
      : ehCaminhoValido
        ? await fs.promises.readFile(caminhoOuBytes)
        : null;
    if (!buf || !buf.length) return '';
    const pdfjs = await carregarPdfjs();
    if (!pdfjs || typeof pdfjs.getDocument !== 'function') return '';
    const tarefa = pdfjs.getDocument({
      data: new Uint8Array(buf),
      isEvalSupported: false,
      verbosity: 0,
    });
    const doc = await tarefa.promise;
    let textoPdfjs = '';
    try {
      const partes = [];
      let acumulado = 0;
      for (let i = 1; i <= doc.numPages && acumulado < maxChars; i++) {
        const pag = await doc.getPage(i);
        const txt = await pag.getTextContent();
        const pagStr = (txt.items || [])
          .map((it) => String(it.str || '') + (it.hasEOL ? '\n' : ' '))
          .join('')
          .replace(/[ \t]+/g, ' ')
          .trim();
        if (pagStr) {
          partes.push(pagStr);
          acumulado += pagStr.length + 2;
        }
      }
      textoPdfjs = partes.join('\n\n').slice(0, maxChars);
    } finally {
      try {
        if (typeof doc.destroy === 'function') await doc.destroy();
      } catch (_err) {
        /* ignora falha ao destruir doc do PDF.js */
      }
    }
    if (textoPdfjs.trim().length >= 40 || !modoRapido || !ehCaminhoValido) {
      return textoPdfjs;
    }
    // Secondary fallback to direct Python bridge only if pdfjs yielded almost no text
    try {
      const pyFallback = await pythonBridge.extrairLayoutPdfComBackend(caminhoOuBytes);
      const textoPyFallback = formatarLayoutPython(pyFallback, maxChars);
      if (textoPyFallback) return textoPyFallback;
    } catch (_err) {
      /* ignora falha no fallback Python do PDF */
    }
    return textoPdfjs;
  } catch (_err) {
    /* ignora falha na extração do PDF */
  }
  return '';
}

function criarBibliotecaSnapshotSomenteLeitura(bibOriginal) {
  const refsClone = new Map(
    [...(bibOriginal?.refs?.entries?.() || [])].map(([id, r]) => [
      id,
      JSON.parse(JSON.stringify(r)),
    ])
  );
  const grifosMem = new Map();
  let seq = 1;
  return {
    raiz: bibOriginal?.raiz || '',
    refs: refsClone,
    p: (...partes) => (typeof bibOriginal?.p === 'function' ? bibOriginal.p(...partes) : ''),
    caminhoPdf: (id) => {
      const r = refsClone.get(id);
      if (r?._caminhoPdfTemp && fs.existsSync(r._caminhoPdfTemp)) return r._caminhoPdfTemp;
      if (r?.pdf && typeof bibOriginal?.p === 'function') {
        const cand = bibOriginal.p('pdfs', r.pdf);
        if (fs.existsSync(cand)) return cand;
      }
      return null;
    },
    porDoi: (doi) => {
      if (!doi) return null;
      const d = String(doi).toLowerCase();
      for (const r of refsClone.values()) {
        if (String(r.csl?.DOI || '').toLowerCase() === d) return r;
      }
      return null;
    },
    async criar(dados = {}) {
      const id = `snap-${seq++}`;
      const csl = { type: 'article-journal', title: '', ...(dados.csl || {}), id };
      const ref = {
        status: 'a_ler',
        tags: [],
        colecoes: [],
        notas: '',
        pdf: null,
        ...dados,
        id,
        csl,
      };
      refsClone.set(id, ref);
      return ref;
    },
    async atualizar(id, patch = {}) {
      const atual = refsClone.get(id);
      if (!atual) throw new Error('Referência não encontrada no snapshot');
      const prox = { ...atual, ...patch, id, csl: { ...(patch.csl || atual.csl || {}), id } };
      refsClone.set(id, prox);
      return prox;
    },
    async anexarPdf(id, origem, textoJaExtraido = null) {
      const textoPdf =
        typeof textoJaExtraido === 'string' && textoJaExtraido.length > 0
          ? textoJaExtraido
          : await extrairTextoPdfNoNode(origem);
      return this.atualizar(id, {
        pdf: path.basename(String(origem || `${id}.pdf`)),
        _caminhoPdfTemp: String(origem || ''),
        textoExtraido: textoPdf || undefined,
      });
    },
    async lerGrifos(id) {
      if (grifosMem.has(id)) return [...grifosMem.get(id)];
      if (typeof bibOriginal?.lerGrifos === 'function') {
        try {
          return await bibOriginal.lerGrifos(id);
        } catch {
          /* ignora falha ao ler grifos do PDF */
        }
      }
      return [];
    },
    async salvarGrifos(id, grifos) {
      grifosMem.set(id, [...(grifos || [])]);
      return grifosMem.get(id);
    },
  };
}

function contemEmOrdem(texto, fragmentos) {
  let pos = 0;
  return fragmentos.every((f) => {
    const i = texto.indexOf(f, pos);
    if (i < 0) return false;
    pos = i + f.length;
    return true;
  });
}

function verificarMatchComGrifoUsuario(oc, grifosGroundTruth = []) {
  if (!grifosGroundTruth?.length) return null;
  const alvoQuote = normalizarChave(oc?.trechoDireto || '');
  // Citação direta com supressão "[...]": cada fragmento deve aparecer, na ordem
  const partesQuote = String(oc?.trechoDireto || '').split(
    /\[\s*(?:\.{3}|…)\s*\]|\(\s*(?:\.{3}|…)\s*\)/
  );
  const fragmentosQuote =
    partesQuote.length > 1
      ? partesQuote.map((p) => normalizarChave(p)).filter((p) => p.length >= 12)
      : [];
  const tokensFrase = new Set(
    String(oc?.fraseContextoSemantico || oc?.fraseContexto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4)
  );

  for (const g of grifosGroundTruth) {
    const gTrecho = String(g?.trecho || '');
    if (gTrecho.length < 15) continue;
    const gNorm = normalizarChave(gTrecho);
    if (alvoQuote.length >= 16 && (gNorm.includes(alvoQuote) || alvoQuote.includes(gNorm))) {
      return g;
    }
    if (fragmentosQuote.length > 0 && contemEmOrdem(gNorm, fragmentosQuote)) {
      return g;
    }
    if (g.fraseWord && normalizarChave(g.fraseWord) === normalizarChave(oc?.fraseContexto || '')) {
      return g;
    }
    const gTokens = gTrecho
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    if (tokensFrase.size >= 4 && gTokens.length >= 4) {
      let comuns = 0;
      const setG = new Set(gTokens);
      for (const t of tokensFrase) if (setG.has(t)) comuns++;
      const taxa = comuns / Math.min(tokensFrase.size, setG.size);
      const mesmaPag =
        oc?.paginaDeclarada && g?.pagina && String(oc.paginaDeclarada) === String(g.pagina);
      if (taxa >= 0.45 || (mesmaPag && taxa >= 0.3)) return g;
    }
  }
  return null;
}

function validarConteudoPdfPertenceAReferencia(
  textoPdf,
  { refDoc = null, refBib = null, csl = null } = {}
) {
  const bruto = String(textoPdf || '').trim();
  if (bruto.length < 80) return { valido: true, motivo: null };

  const doi = normalizarChave(csl?.DOI || refBib?.csl?.DOI || refDoc?.doi || '');
  const textoRef = String(refDoc?.textoOriginal || refBib?.csl?.title || csl?.title || '');
  const mAto = textoRef.match(
    /\b(?:lei(?:\s+federal|\s+estadual|\s+municipal)?|decreto|portaria(?:\s+gm\/ms|\s+ms)?|nota\s*t[eé]cnica|resolu[cç][aã]o)\s*(?:n[º°.]?\s*)?(\d+(?:\.\d{3})*)/i
  );

  // Trechos curtos (< 600 chars, comuns em resumos sinteticos ou benchmarks) so sao rejeitados se declararem explicitamente outro DOI
  if (bruto.length < 600) {
    const mDoiPdf = bruto.match(/\b(10\.\d{4,9}\/[^\s"'<>]+)/i);
    if (doi.length >= 8 && mDoiPdf) {
      const doiPdfNorm = normalizarChave(mDoiPdf[1].replace(/[.,;:)\]}]+$/, ''));
      if (doiPdfNorm.length >= 8 && doiPdfNorm !== doi) {
        return {
          valido: false,
          motivo: `O PDF anexado declara outro DOI (${mDoiPdf[1]}) diferente da referência.`,
        };
      }
    }
    return { valido: true, motivo: null };
  }

  const textoSemMilhar = bruto.toLowerCase().replace(/(\d)\.(\d{3})\b/g, '$1$2');
  const textoNorm = normalizarChave(bruto.slice(0, 40000));
  const cabecalhoBruto = bruto.slice(0, 8000);
  const cabecalhoNorm = normalizarChave(cabecalhoBruto);

  if (mAto) {
    const numAto = mAto[1].replace(/\D/g, '');
    if (numAto.length >= 2) {
      const reNum = new RegExp(`(?<!\\d)${numAto}(?!\\d)`);
      if (!reNum.test(textoSemMilhar) && !textoNorm.includes(numAto)) {
        return {
          valido: false,
          motivo: `O PDF anexado não contém o número do ato normativo declarado (${mAto[0]}).`,
        };
      }
      return { valido: true, motivo: null };
    }
  }

  if (doi.length >= 8 && textoNorm.includes(doi)) {
    return { valido: true, motivo: null };
  }

  const tituloRef = String(csl?.title || refBib?.csl?.title || refDoc?.tituloBuscado || '').trim();
  const palavrasTitulo = (
    tituloRef
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .match(/[a-z0-9]{5,}/g) || []
  ).filter((w, idx, arr) => arr.indexOf(w) === idx);

  const contemPalavraOuCognato = (alvoNorm, w) =>
    alvoNorm.includes(w) || (w.length >= 6 && alvoNorm.includes(w.slice(0, 5)));

  const palavrasNoCabecalho = palavrasTitulo.filter((w) =>
    contemPalavraOuCognato(cabecalhoNorm, w)
  ).length;
  const palavrasNoTexto = palavrasTitulo.filter((w) => contemPalavraOuCognato(textoNorm, w)).length;

  const autoresCandidatos = new Set();
  for (const al of refDoc?.chavesAutorAlias || []) {
    if (al && al.length >= 4 && !/^refnum/.test(al)) autoresCandidatos.add(al);
  }
  for (const a of csl?.author || refBib?.csl?.author || []) {
    const fam = normalizarChave(a?.family || a?.literal || '');
    if (fam.length >= 4) autoresCandidatos.add(fam);
  }
  const GENERICOS = new Set([
    'brasil',
    'ministerio',
    'saude',
    'ministeriodasaude',
    'brasilministeriodasaude',
    'instituto',
    'nacional',
    'cancer',
    'secretaria',
    'governo',
    'parana',
    'curitiba',
    'saopaulo',
    'oms',
    'who',
    'cdc',
    'inca',
    'anvisa',
    'conitec',
    'datasus',
  ]);
  const autoresEspecificos = [...autoresCandidatos].filter((a) => !GENERICOS.has(a));
  const autorNoCabecalho = autoresEspecificos.some((a) => cabecalhoNorm.includes(a));
  const anoStr = String(
    refDoc?.anoBase ||
      csl?.issued?.['date-parts']?.[0]?.[0] ||
      refBib?.csl?.issued?.['date-parts']?.[0]?.[0] ||
      ''
  );
  const anoNoCabecalho = anoStr.length === 4 && cabecalhoBruto.includes(anoStr);

  if (palavrasTitulo.length >= 3) {
    if (palavrasNoCabecalho >= 2) return { valido: true, motivo: null };
    if (autorNoCabecalho && (palavrasNoTexto >= 2 || anoNoCabecalho))
      return { valido: true, motivo: null };
    if (palavrasNoTexto >= Math.ceil(palavrasTitulo.length * 0.6))
      return { valido: true, motivo: null };
    return {
      valido: false,
      motivo: `O conteúdo do PDF anexado não corresponde ao título/autor da referência ("${tituloRef.slice(0, 70)}").`,
    };
  }

  if (autoresEspecificos.length > 0 && !autorNoCabecalho && palavrasNoTexto === 0) {
    return {
      valido: false,
      motivo: 'O conteúdo do PDF anexado não menciona o autor nem termos da referência.',
    };
  }

  return { valido: true, motivo: null };
}

module.exports = {
  localizarPdfNoAcervoLocal,
  extrairTextoPdfNoNode,
  criarBibliotecaSnapshotSomenteLeitura,
  verificarMatchComGrifoUsuario,
  validarConteudoPdfPertenceAReferencia,
};
