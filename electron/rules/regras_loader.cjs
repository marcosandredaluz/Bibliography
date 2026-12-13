'use strict';

/**
 * Regras Loader — Carrega regras externas de auditoria forense de electron/rules/regras.json
 *
 * Permite adicionar/remover siglas protegidas, ajustar limiares ML por módulo,
 * mapear preposições da NBR 6023 e configurar fontes cinzas padrão SEM alterar
 * código-fonte do auditor.
 */

const fs = require('fs');
const path = require('path');

const CAMINHO_REGRAS = path.join(__dirname, 'regras.json');

let regrasCache = null;
let regrasCacheMtime = null;

function carregarRegras(forcarRecarregamento = false) {
  try {
    const stat = fs.statSync(CAMINHO_REGRAS);
    if (!forcarRecarregamento && regrasCache && regrasCacheMtime === stat.mtimeMs) {
      return regrasCache;
    }
    const conteudo = fs.readFileSync(CAMINHO_REGRAS, 'utf8');
    regrasCache = JSON.parse(conteudo);
    regrasCacheMtime = stat.mtimeMs;
    return regrasCache;
  } catch (err) {
    // Regras padrão se o arquivo não existir ou estiver corrompido
    return {
      versao: '1.0.0-fallback',
      siglasProtegidas: [],
      nomesPropriosProtegidos: [],
      padroesRegex: {},
      limiaresML: {
        integridade: 0.72,
        logica: 0.71,
        normas: 0.7,
        rastreabilidade: 0.75,
        estiloIA: 0.8,
      },
      mapeamentoPreposicoesNBR6023: [],
      fontesCinzasPadrao: [],
      acoesAlerta: {
        sempreAlertar: [],
        suprimirSeBaixaConfianca: [],
        revisaoHumanaObrigatoria: [],
      },
    };
  }
}

/**
 * Verifica se uma sigla está na lista protegida (não gera alerta).
 */
function ehSiglaProtegida(sigla, regras = null) {
  const r = regras || carregarRegras();
  if (!sigla) return false;
  const s = String(sigla).toUpperCase().trim();
  return Array.isArray(r.siglasProtegidas) && r.siglasProtegidas.includes(s);
}

/**
 * Verifica se um nome próprio está na lista protegida.
 */
function ehNomeProprioProtegido(nome, regras = null) {
  const r = regras || carregarRegras();
  if (!nome) return false;
  const n = String(nome).toLowerCase().trim();
  return (
    Array.isArray(r.nomesPropriosProtegidos) &&
    r.nomesPropriosProtegidos.some(
      (np) => np.toLowerCase().includes(n) || n.includes(np.toLowerCase())
    )
  );
}

/**
 * Retorna o limiar ML configurado para um módulo específico.
 */
function limiarML(modulo, regras = null) {
  const r = regras || carregarRegras();
  const limiares = r.limiaresML || {};
  const valor = limiares[modulo];
  return Number.isFinite(Number(valor)) ? Number(valor) : 0.72;
}

/**
 * Retorna o mapeamento de preposições NBR 6023.
 */
function preposicoesNBR6023(regras = null) {
  const r = regras || carregarRegras();
  return Array.isArray(r.mapeamentoPreposicoesNBR6023) ? r.mapeamentoPreposicoesNBR6023 : [];
}

/**
 * Retorna a lista de fontes cinzas padrão.
 */
function fontesCinzasPadrao(regras = null) {
  const r = regras || carregarRegras();
  return Array.isArray(r.fontesCinzasPadrao) ? r.fontesCinzasPadrao : [];
}

/**
 * Retorna as ações de alerta configuradas.
 */
function acoesAlerta(regras = null) {
  const r = regras || carregarRegras();
  return (
    r.acoesAlerta || {
      sempreAlertar: [],
      suprimirSeBaixaConfianca: [],
      revisaoHumanaObrigatoria: [],
    }
  );
}

/**
 * Normaliza um autor para pareamento fuzzy de chaves de citação:
 * remove acentos, caixa baixa, preposições (de, da, dos, van, der etc.),
 * sufixos (et al., jr, filho, neto), e colapsa espaços.
 */
function normalizarAutor(nome) {
  if (!nome) return '';
  return String(nome)
    .toLowerCase()
    .replace(/[àáâãäå]/g, 'a')
    .replace(/[èéêë]/g, 'e')
    .replace(/[ìíîï]/g, 'i')
    .replace(/[òóôõö]/g, 'o')
    .replace(/[ùúûü]/g, 'u')
    .replace(/[ç]/g, 'c')
    .replace(/[ñ]/g, 'n')
    .replace(/[^\w\s]/g, ' ')
    .replace(
      /\b(de|da|do|dos|das|van|der|di|del|la|le|ben|ibn|et\s+al|jr|filho|neto|sobrinho|neto)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ');
}

/**
 * Extrai o ano-base de uma string de citação (aceita sufixos [2012-a], (2019) etc.)
 */
function extrairAnoBase(str) {
  if (!str) return null;
  const m = String(str).match(/(19|20)\d{2}(?:[a-z])?/);
  return m ? m[0] : null;
}

/**
 * Compara duas chaves de citação (autor + ano) com tolerância fuzzy.
 * Retorna true se forem provavelmente a mesma obra.
 */
function chavesCitaçãoIguais(citacaoTexto, referenciaTexto, regras = null) {
  const r = regras || carregarRegras();
  if (!citacaoTexto || !referenciaTexto) return false;

  const anoCitacao = extrairAnoBase(citacaoTexto);
  const anoRef = extrairAnoBase(referenciaTexto);
  if (!anoCitacao || !anoRef || anoCitacao !== anoRef) return false;

  const autorCitacao = normalizarAutor(citacaoTexto);
  const autorRef = normalizarAutor(referenciaTexto);
  if (!autorCitacao || !autorRef) return false;

  // Contém um no outro (cobre "Silva" vs "Silva Santos")
  return (
    autorCitacao.includes(autorRef.split(' ')[0]) || autorRef.includes(autorCitacao.split(' ')[0])
  );
}

module.exports = {
  carregarRegras,
  ehSiglaProtegida,
  ehNomeProprioProtegido,
  limiarML,
  preposicoesNBR6023,
  fontesCinzasPadrao,
  acoesAlerta,
  normalizarAutor,
  extrairAnoBase,
  chavesCitaçãoIguais,
  CAMINHO_REGRAS,
};
