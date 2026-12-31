/**
 * Modelo de contagem do fluxograma PRISMA 2020 (revisões novas, bases e registros).
 *
 * Referências:
 * - Page MJ et al. The PRISMA 2020 statement. BMJ 2021;372:n71. https://www.bmj.com/content/372/bmj.n71
 * - https://www.prisma-statement.org/prisma-2020-flow-diagram
 *
 * Campos de cada referência usados aqui:
 * - status: 'a_ler' | 'consultada' | 'citada' | 'descartada'
 * - faseExclusao (quando descartada): 'triagem' | 'nao_recuperado' | 'texto_completo'
 *   Exclusões antigas, sem o campo, contam como exclusão na triagem.
 * - incluidaRevisao: true quando o estudo foi incluído na revisão após o texto completo.
 *   Referências 'citada' sem o campo são tratadas como incluídas (compatibilidade).
 * - duplicatasMescladas: número de registros duplicados já mesclados nesta referência.
 *
 * Módulo puro (sem React, sem Electron) para permitir testes em Node.
 */

const FASES_EXCLUSAO = ['triagem', 'nao_recuperado', 'texto_completo'];

function semHtml(s) {
  return String(s || '').replace(/<[^>]+>/g, '');
}

function normalizarTexto(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function faseDaExclusao(ref) {
  return FASES_EXCLUSAO.includes(ref?.faseExclusao) ? ref.faseExclusao : 'triagem';
}

function estaIncluida(ref) {
  if (!ref || !['consultada', 'citada'].includes(ref.status)) return false;
  if (ref.incluidaRevisao === true) return true;
  return ref.incluidaRevisao === undefined && ref.status === 'citada';
}

function contarMotivos(lista, padrao) {
  const m = {};
  for (const r of lista) {
    const mot = r.motivoExclusao || padrao;
    m[mot] = (m[mot] || 0) + 1;
  }
  return m;
}

/** Iniciais no lugar do sobrenome ("F, Aminpour"): cadastro com o nome invertido. */
const nomeInvertido = (a) =>
  /^[A-Z]{1,3}$/.test(a?.family || '') && /[a-zà-ÿ]{2}/.test(a?.given || '');

/** Pontuação de completude usada para sugerir o registro principal de um grupo. */
export function pontuarCompletude(ref) {
  let pts = 0;
  if (ref.pdf) pts += 20;
  if (ref.status === 'citada') pts += 12;
  else if (ref.status === 'consultada') pts += 8;
  else if (ref.status === 'a_ler') pts += 3;
  if (ref.notas && String(ref.notas).trim()) pts += 6;
  if (ref.tags && ref.tags.length > 0) pts += ref.tags.length * 2;
  if (ref.csl?.abstract) pts += 5;
  if (ref.csl?.DOI) pts += 4;
  if (ref.csl?.PMID) pts += 3;
  pts += Object.keys(ref.csl || {}).length;
  // PDF, notas e tags passam para o registro mantido; o autor, não: fica o de nome certo
  if ((ref.csl?.author || []).some(nomeInvertido)) pts -= 40;
  return pts;
}

/**
 * Agrupa duplicatas por DOI, PMID ou título normalizado idêntico.
 * Grupos que compartilham registros são unidos (union-find), para que um
 * mesmo registro não apareça em dois grupos.
 */
export function detectarGruposDuplicados(refs = []) {
  const pai = new Map();
  const achar = (x) => {
    while (pai.get(x) !== x) {
      pai.set(x, pai.get(pai.get(x)));
      x = pai.get(x);
    }
    return x;
  };
  const unir = (a, b) => {
    const ra = achar(a);
    const rb = achar(b);
    if (ra !== rb) pai.set(ra, rb);
  };
  const porId = new Map();
  const primeiroPorChave = new Map();
  const criteriosPorId = new Map();

  for (const r of refs) {
    if (!r?.id) continue;
    porId.set(r.id, r);
    pai.set(r.id, r.id);
  }
  const registrar = (chave, ref, tipo, valor) => {
    if (!chave) return;
    const lista = criteriosPorId.get(ref.id) || [];
    lista.push({ chave, tipo, valor });
    criteriosPorId.set(ref.id, lista);
    if (primeiroPorChave.has(chave)) unir(primeiroPorChave.get(chave), ref.id);
    else primeiroPorChave.set(chave, ref.id);
  };
  for (const r of porId.values()) {
    const doi = r.csl?.DOI ? String(r.csl.DOI).trim() : '';
    if (doi) registrar(`doi:${doi.toLowerCase()}`, r, 'doi', doi);
    const pmid = r.csl?.PMID ? String(r.csl.PMID).trim() : '';
    if (pmid) registrar(`pmid:${pmid}`, r, 'pmid', pmid);
    const tit = normalizarTexto(semHtml(r.csl?.title || '')).replace(/[^a-z0-9]/g, '');
    if (tit.length > 18) registrar(`tit:${tit}`, r, 'titulo', semHtml(r.csl?.title || ''));
  }

  const clusters = new Map();
  for (const id of porId.keys()) {
    const raiz = achar(id);
    if (!clusters.has(raiz)) clusters.set(raiz, []);
    clusters.get(raiz).push(porId.get(id));
  }

  const grupos = [];
  for (const itens of clusters.values()) {
    if (itens.length < 2) continue;
    // Critério mais forte compartilhado por pelo menos dois itens do grupo
    const contagem = new Map();
    for (const it of itens) {
      for (const c of criteriosPorId.get(it.id) || []) {
        const e = contagem.get(c.chave) || { ...c, n: 0 };
        e.n += 1;
        contagem.set(c.chave, e);
      }
    }
    const ordemTipo = { doi: 0, pmid: 1, titulo: 2 };
    const criterio = [...contagem.values()]
      .filter((c) => c.n > 1)
      .sort((a, b) => ordemTipo[a.tipo] - ordemTipo[b.tipo])[0] || { tipo: 'titulo', valor: '' };
    const ordenados = [...itens].sort((a, b) => pontuarCompletude(b) - pontuarCompletude(a));
    grupos.push({
      id: ordenados
        .map((x) => x.id)
        .sort()
        .join('|'),
      criterioTipo: criterio.tipo,
      criterioValor: criterio.valor,
      itens: ordenados,
      principalSugerido: ordenados[0],
      copias: ordenados.slice(1),
    });
  }
  return grupos;
}

/**
 * Calcula todas as caixas do fluxograma PRISMA 2020 a partir da biblioteca.
 * @param {{ refs: object[], totalIdentificadosBases?: number, gruposDuplicados?: object[] }} entrada
 */
export function calcularFluxoPrisma2020({
  refs = [],
  totalIdentificadosBases = 0,
  gruposDuplicados = null,
} = {}) {
  const lista = Array.isArray(refs) ? refs : [];
  const grupos = Array.isArray(gruposDuplicados)
    ? gruposDuplicados
    : detectarGruposDuplicados(lista);

  const duplicatasRemovidas = lista.reduce((s, r) => s + (Number(r.duplicatasMescladas) || 0), 0);
  const duplicatasPendentes = grupos.reduce(
    (s, g) => s + (g.copias?.length || Math.max(0, (g.itens?.length || 0) - 1)),
    0
  );
  const totalHist = Number(totalIdentificadosBases) || 0;
  const baseBiblioteca = lista.length + duplicatasRemovidas;
  const registrosIdentificados = totalHist > 0 ? totalHist : baseBiblioteca;

  const pendentesTriagem = lista.filter((r) => r.status === 'a_ler');
  const descartadas = lista.filter((r) => r.status === 'descartada');
  const excluidosTriagem = descartadas.filter((r) => faseDaExclusao(r) === 'triagem');
  const naoRecuperados = descartadas.filter((r) => faseDaExclusao(r) === 'nao_recuperado');
  const excluidosTexto = descartadas.filter((r) => faseDaExclusao(r) === 'texto_completo');
  const emLeitura = lista.filter((r) => ['consultada', 'citada'].includes(r.status));
  const incluidos = emLeitura.filter(estaIncluida);
  const aguardando = emLeitura.filter((r) => !estaIncluida(r));

  const registrosTriados = lista.length - pendentesTriagem.length;
  const buscados = registrosTriados - excluidosTriagem.length;
  const avaliados = buscados - naoRecuperados.length;

  const avisos = [];
  if (duplicatasPendentes > 0) {
    avisos.push({
      codigo: 'DUPLICATAS_PENDENTES',
      mensagem: `${duplicatasPendentes} registro(s) duplicado(s) ainda não mesclado(s); eles estão sendo contados como registros distintos.`,
    });
  }
  if (pendentesTriagem.length > 0) {
    avisos.push({
      codigo: 'TRIAGEM_PENDENTE',
      mensagem: `${pendentesTriagem.length} registro(s) aguardam triagem de título e resumo.`,
    });
  }
  if (aguardando.length > 0) {
    avisos.push({
      codigo: 'ELEGIBILIDADE_PENDENTE',
      mensagem: `${aguardando.length} relatório(s) avaliado(s) no texto completo ainda sem decisão de inclusão.`,
    });
  }
  if (totalHist > 0 && totalHist < baseBiblioteca) {
    avisos.push({
      codigo: 'HISTORICO_INCONSISTENTE',
      mensagem: `O histórico de buscas soma ${totalHist} registro(s), menos que os ${baseBiblioteca} da biblioteca (incluindo duplicatas removidas). Confira se todas as buscas foram registradas.`,
    });
  }

  return {
    identificacao: {
      registrosIdentificados,
      fonteContagem: totalHist > 0 ? 'historico' : 'biblioteca',
      registrosNaBiblioteca: lista.length,
      duplicatasRemovidas,
      duplicatasPendentes,
      gruposDuplicadosPendentes: grupos.length,
    },
    triagem: {
      registrosTriados,
      pendentes: pendentesTriagem.length,
      registrosExcluidos: excluidosTriagem.length,
      motivos: contarMotivos(excluidosTriagem, 'Fora do escopo / PICO'),
    },
    relatorios: {
      buscados,
      naoRecuperados: naoRecuperados.length,
      avaliados,
      excluidos: excluidosTexto.length,
      motivos: contarMotivos(excluidosTexto, 'Motivo não informado'),
      aguardandoDecisao: aguardando.length,
    },
    incluidos: {
      estudos: incluidos.length,
    },
    citadosNoManuscrito: lista.filter((r) => r.status === 'citada').length,
    avisos,
  };
}

const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');

function linhasMotivos(motivos, prefixo = '      - ') {
  const e = Object.entries(motivos || {});
  return e.length
    ? e.map(([k, v]) => `${prefixo}${k}: ${v}`)
    : [`${prefixo}(nenhum motivo registrado)`];
}

/** Resumo em texto puro, para colar no Word. */
export function gerarRelatorioPrismaTexto(f) {
  const fonte =
    f.identificacao.fonteContagem === 'historico'
      ? 'histórico de buscas'
      : 'biblioteca + duplicatas removidas';
  const linhas = [
    'FLUXOGRAMA PRISMA 2020 (PAGE et al., 2021): RESUMO QUANTITATIVO',
    '================================================================',
    '1. IDENTIFICAÇÃO',
    `   • Registros identificados em bases e registros: ${fmt(f.identificacao.registrosIdentificados)} (fonte: ${fonte})`,
    `   • Registros removidos antes da triagem (duplicatas): ${fmt(f.identificacao.duplicatasRemovidas)}`,
    '',
    '2. TRIAGEM',
    `   • Registros triados (título e resumo): ${fmt(f.triagem.registrosTriados)}`,
    `   • Registros excluídos: ${fmt(f.triagem.registrosExcluidos)}`,
    ...linhasMotivos(f.triagem.motivos),
    `   • Relatórios buscados para recuperação: ${fmt(f.relatorios.buscados)}`,
    `   • Relatórios não recuperados: ${fmt(f.relatorios.naoRecuperados)}`,
    `   • Relatórios avaliados quanto à elegibilidade: ${fmt(f.relatorios.avaliados)}`,
    `   • Relatórios excluídos, com motivos: ${fmt(f.relatorios.excluidos)}`,
    ...linhasMotivos(f.relatorios.motivos),
    '',
    '3. INCLUÍDOS',
    `   • Estudos incluídos na revisão: ${fmt(f.incluidos.estudos)}`,
    '',
    'Informações complementares (fora do fluxograma):',
    `   • Referências citadas no manuscrito: ${fmt(f.citadosNoManuscrito)}`,
  ];
  if (f.avisos.length) {
    linhas.push('', 'Pendências:');
    for (const a of f.avisos) linhas.push(`   • ${a.mensagem}`);
  }
  return linhas.join('\n');
}

/** Tabela Markdown com as caixas do fluxograma. */
export function gerarTabelaPrismaMarkdown(f) {
  const mot = (motivos) =>
    Object.entries(motivos || {}).map(([m, n]) => `| ↳ Motivo | ${n} | ${m} |`);
  return [
    '| Fase PRISMA 2020 | n | Caixa do fluxograma |',
    '| :--- | :---: | :--- |',
    `| **Identificação** | ${f.identificacao.registrosIdentificados} | Registros identificados em bases e registros |`,
    `| Identificação | ${f.identificacao.duplicatasRemovidas} | Registros removidos antes da triagem: duplicatas |`,
    `| **Triagem** | ${f.triagem.registrosTriados} | Registros triados |`,
    `| Triagem | ${f.triagem.registrosExcluidos} | Registros excluídos |`,
    ...mot(f.triagem.motivos),
    `| Triagem | ${f.relatorios.buscados} | Relatórios buscados para recuperação |`,
    `| Triagem | ${f.relatorios.naoRecuperados} | Relatórios não recuperados |`,
    `| Triagem | ${f.relatorios.avaliados} | Relatórios avaliados quanto à elegibilidade |`,
    `| Triagem | ${f.relatorios.excluidos} | Relatórios excluídos, com motivos |`,
    ...mot(f.relatorios.motivos),
    `| **Incluídos** | **${f.incluidos.estudos}** | **Estudos incluídos na revisão** |`,
  ].join('\n');
}

/** Converte o fluxo nas métricas esperadas por gerarSvgPrisma2020 (submission_packager). */
export function metricasParaSvg(f) {
  return {
    identificados: f.identificacao.registrosIdentificados,
    duplicatasRemovidas: f.identificacao.duplicatasRemovidas,
    triados: f.triagem.registrosTriados,
    excluidos: f.triagem.registrosExcluidos,
    buscados: f.relatorios.buscados,
    naoRecuperados: f.relatorios.naoRecuperados,
    avaliados: f.relatorios.avaliados,
    excluidosTextoCompleto: f.relatorios.excluidos,
    motivosTextoCompleto: f.relatorios.motivos,
    incluidos: f.incluidos.estudos,
  };
}
