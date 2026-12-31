'use strict';

/**
 * Cruza as referências da biblioteca com a pasta "pdfs": primeiro o que já
 * existe no disco, e só depois a cascata de acesso aberto para o que falta.
 */

const fs = require('fs');
const path = require('path');
const {
  normalizarDoi,
  indexarPastaArtigos,
  executarComTravaPasta,
} = require('./oa_folder_index.cjs');
const { OaHttpClient } = require('./oa_http_client.cjs');
const { buscarTextoCompletoAberto } = require('./oa_cascade.cjs');
const { escreverJsonAtomicoSync } = require('../core/atomicWrite.cjs');

const ESPERA_ERRO_REDE_MS = 10 * 60 * 1000;

/** 'ok' | 'ausente' | 'corrompido' | 'ilegivel' (ex.: arquivo só na nuvem: não mexer) */
function situacaoArquivo(caminho) {
  if (!fs.existsSync(caminho)) return 'ausente';
  let fd = null;
  try {
    fd = fs.openSync(caminho, 'r');
    const buf = Buffer.alloc(1024);
    const lidos = fs.readSync(fd, buf, 0, 1024, 0);
    return buf.slice(0, lidos).includes('%PDF') ? 'ok' : 'corrompido';
  } catch {
    return 'ilegivel';
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function caminhoManifesto(biblioteca) {
  return biblioteca.p('manifesto_artigos.json');
}

function lerManifesto(biblioteca) {
  try {
    return JSON.parse(fs.readFileSync(caminhoManifesto(biblioteca), 'utf8'));
  } catch {
    return {};
  }
}

function inventariar(biblioteca) {
  const indice = indexarPastaArtigos(biblioteca.p('pdfs'), {
    calcularHash: false,
    tamanhoMinimoBytes: 0,
  });
  const manifesto = lerManifesto(biblioteca);
  const usados = new Set();
  const inventario = {
    total: biblioteca.refs.size,
    comArquivo: 0,
    ausentes: [],
    corrompidos: [],
    reanexaveis: [],
    pendentesRede: 0,
  };
  for (const ref of biblioteca.refs.values()) {
    if (ref.pdf) {
      usados.add(ref.pdf);
      const situacao = situacaoArquivo(biblioteca.p('pdfs', ref.pdf));
      if (situacao === 'ok' || situacao === 'ilegivel') {
        inventario.comArquivo++;
        continue;
      }
      if (situacao === 'corrompido') {
        inventario.corrompidos.push(ref.id);
        continue;
      }
    }
    // Arquivo que já está na pasta mas não está ligado à referência
    const doi = normalizarDoi(ref.csl?.DOI);
    const nome = [`${ref.id}.pdf`, indice.porDoi.get(doi)?.arquivo].find(
      (n) => n && !usados.has(n) && situacaoArquivo(biblioteca.p('pdfs', n)) === 'ok'
    );
    if (nome) {
      usados.add(nome);
      inventario.reanexaveis.push({ id: ref.id, arquivo: nome });
      continue;
    }
    inventario.ausentes.push(ref.id);
    if (manifesto[ref.id]?.status === 'erro_temporario_rede') inventario.pendentesRede++;
  }
  return inventario;
}

/** Sem rede e sem apagar nada: apenas religa às referências os PDFs já presentes. */
async function reconciliarLocal(biblioteca) {
  const inventario = inventariar(biblioteca);
  for (const { id, arquivo } of inventario.reanexaveis) {
    await biblioteca.atualizar(id, { pdf: arquivo });
  }
  return inventario;
}

function dadosDaReferencia(ref) {
  const csl = ref.csl || {};
  const autor = csl.author?.[0];
  return {
    doi: normalizarDoi(csl.DOI),
    pmid: csl.PMID || ref.pmid || '',
    issn: Array.isArray(csl.ISSN) ? csl.ISSN[0] : csl.ISSN || '',
    titulo: Array.isArray(csl.title) ? csl.title[0] : csl.title || '',
    primeiroAutor: autor?.family || autor?.literal || '',
    ano: csl.issued?.['date-parts']?.[0]?.[0] || '',
  };
}

async function salvarResultado(biblioteca, id, resultado) {
  if (resultado.pdfBuffer) {
    const temp = path.join(biblioteca.p('pdfs'), `.baixando-${process.pid}.tmp`);
    fs.writeFileSync(temp, resultado.pdfBuffer);
    try {
      await biblioteca.anexarPdf(id, temp);
    } finally {
      fs.rmSync(temp, { force: true });
    }
    return;
  }
  // Texto completo em XML (PMC): não há PDF, guarda o XML e o texto para a auditoria
  fs.writeFileSync(biblioteca.p('pdfs', `${id}.xml`), resultado.xmlText, 'utf8');
  await biblioteca.atualizar(id, {
    textoExtraido: resultado.xmlText
      .replace(/<ref-list[\s\S]*?<\/ref-list>/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  });
}

async function atualizarArtigos(
  biblioteca,
  { email = '', buscar = buscarTextoCompletoAberto, localizar = null, onProgresso = null } = {}
) {
  return executarComTravaPasta(async () => {
    const inventario = await reconciliarLocal(biblioteca);
    const resumo = {
      reutilizados_localmente: inventario.comArquivo + inventario.reanexaveis.length,
      baixados: 0,
      invalidos_removidos: 0,
      pendentes_rede: 0,
      sem_acesso_aberto: 0,
      sem_identificador: 0,
      erros: 0,
    };

    // Corrompidos vão para a lixeira da biblioteca (recuperáveis), nunca são apagados
    for (const id of inventario.corrompidos) {
      const ref = biblioteca.refs.get(id);
      if (!ref) continue;
      await biblioteca.mover(biblioteca.p('pdfs', ref.pdf), biblioteca.p('lixeira'));
      await biblioteca.atualizar(id, { pdf: null });
      resumo.invalidos_removidos++;
    }

    const manifesto = lerManifesto(biblioteca);
    const cacheDir = biblioteca.p('.cache_oa');
    const httpClient = new OaHttpClient({ email, cacheDir });
    const fila = [...inventario.corrompidos, ...inventario.ausentes];

    for (let i = 0; i < fila.length; i++) {
      const id = fila[i];
      const ref = biblioteca.refs.get(id);
      if (!ref) continue; // excluída enquanto a busca rodava
      const dados = dadosDaReferencia(ref);
      if (onProgresso) onProgresso({ atual: i + 1, total: fila.length, id });
      if (localizar) {
        const achado = await localizar(ref).catch(() => null);
        if (achado?.ok) {
          try {
            if (biblioteca.refs.has(id)) {
              await biblioteca.anexarPdf(id, achado.caminho);
              resumo.baixados++;
            }
          } catch {
            resumo.erros++;
          } finally {
            fs.rmSync(achado.caminho, { force: true });
          }
          continue;
        }
      }
      // Sem DOI/PMID a cascata não garante que é o mesmo documento: anexar à mão
      if (!dados.doi && !dados.pmid) {
        resumo.sem_identificador++;
        continue;
      }
      const anterior = manifesto[id];
      if (anterior?.proximaTentativaEm > Date.now()) {
        resumo.pendentes_rede++;
        continue;
      }
      if (fs.existsSync(biblioteca.p('pdfs', `${id}.xml`))) {
        resumo.reutilizados_localmente++;
        continue;
      }
      try {
        const r = await buscar(dados.doi, { ...dados, email, cacheDir, httpClient });
        if (!biblioteca.refs.has(id)) continue;
        const registro = {
          doi: r.doi || dados.doi,
          status: r.status,
          fonte: r.fonte || null,
          versao: r.versao || null,
          nivelConferencia: r.nivelConferencia,
          sha256: r.hashSha256 || null,
          tentativaEm: new Date().toISOString(),
        };
        if (r.status === 'aberto_validado') {
          await salvarResultado(biblioteca, id, r);
          resumo.baixados++;
        } else if (r.status === 'erro_temporario_rede') {
          registro.proximaTentativaEm = Date.now() + ESPERA_ERRO_REDE_MS;
          resumo.pendentes_rede++;
        } else {
          resumo.sem_acesso_aberto++;
        }
        manifesto[id] = registro;
        escreverJsonAtomicoSync(caminhoManifesto(biblioteca), manifesto);
      } catch {
        resumo.erros++;
      }
    }
    return resumo;
  });
}

module.exports = { inventariar, reconciliarLocal, atualizarArtigos, situacaoArquivo };
