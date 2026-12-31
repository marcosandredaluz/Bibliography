import React, { createContext, useContext, useMemo } from 'react';
import ptBrPack from './locales/pt-BR.json';
import ptPtPack from './locales/pt-PT.json';
import enPack from './locales/en.json';
import esPack from './locales/es.json';
import frPack from './locales/fr.json';
import zhCnPack from './locales/zh-CN.json';

export const IDIOMAS_INTERFACE = [
  { id: 'pt-BR', nome: 'Português (Brasil)', sigla: 'PT', bandeira: '🇧🇷' },
  { id: 'pt-PT', nome: 'Português (Portugal)', sigla: 'PT', bandeira: '🇵🇹' },
  { id: 'en', nome: 'English (International)', sigla: 'EN', bandeira: '🇺🇸' },
  { id: 'es', nome: 'Español (Internacional)', sigla: 'ES', bandeira: '🇪🇸' },
  { id: 'fr', nome: 'Français (International)', sigla: 'FR', bandeira: '🇫🇷' },
  { id: 'zh-CN', nome: '中文（简体）', sigla: 'ZH', bandeira: '🇨🇳' },
];

const PACOTES = {
  'pt-BR': ptBrPack,
  'pt-PT': ptPtPack,
  en: enPack,
  es: esPack,
  fr: frPack,
  'zh-CN': zhCnPack,
};

function buscarChaveAninhada(obj, caminho) {
  if (!obj || !caminho) return undefined;
  const partes = String(caminho).split('.');
  let atual = obj;
  for (const p of partes) {
    if (atual && typeof atual === 'object' && Object.prototype.hasOwnProperty.call(atual, p)) {
      atual = atual[p];
    } else {
      return undefined;
    }
  }
  return typeof atual === 'string' ? atual : undefined;
}

/** Troca {0}, {1}… pelos valores de `vars`. */
const preencher = (texto, vars) =>
  Array.isArray(vars) ? texto.replace(/\{(\d+)\}/g, (_, i) => String(vars[i] ?? '')) : texto;

const I18nContext = createContext({
  idioma: 'pt-BR',
  ehEn: false,
  alternarIdioma: () => {},
  mudarIdioma: () => {},
  t: (k, varsOrFallback) => (typeof varsOrFallback === 'string' ? varsOrFallback : k),
  tr: (pt, en, vars) => preencher(pt, vars),
  fmtNum: (n) => Number(n || 0).toLocaleString('pt-BR'),
  fmtData: (d, opts) => new Date(d).toLocaleString('pt-BR', opts),
});

export function I18nProvider({ idioma = 'pt-BR', aoMudarIdioma, children }) {
  const idiomaValido = Object.prototype.hasOwnProperty.call(PACOTES, idioma) ? idioma : 'pt-BR';
  const pacoteAtivo = PACOTES[idiomaValido] || ptBrPack;
  const ehEn = idiomaValido === 'en';

  const valor = useMemo(() => {
    const t = (chave, varsOuFallback = null) => {
      let bruto =
        buscarChaveAninhada(pacoteAtivo, chave) ??
        buscarChaveAninhada(ptBrPack, chave) ??
        (typeof varsOuFallback === 'string' ? varsOuFallback : chave);
      if (varsOuFallback && typeof varsOuFallback === 'object') {
        for (const [k, v] of Object.entries(varsOuFallback)) {
          bruto = bruto.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v ?? ''));
        }
      }
      return bruto;
    };

    const escolher = (ptTexto, enFallback) => {
      if (idiomaValido === 'pt-BR') return ptTexto;
      const deDicionario = pacoteAtivo?.phrases?.[ptTexto];
      if (typeof deDicionario === 'string' && deDicionario.length > 0) {
        return deDicionario;
      }
      if (ehEn) {
        return typeof enFallback === 'string' && enFallback.length > 0 ? enFallback : ptTexto;
      }
      return ptTexto;
    };
    const tr = (ptTexto, enFallback = null, vars = null) =>
      preencher(escolher(ptTexto, enFallback), vars);

    const localeParaNumero =
      idiomaValido === 'en'
        ? 'en-US'
        : idiomaValido === 'es'
          ? 'es-ES'
          : idiomaValido === 'fr'
            ? 'fr-FR'
            : idiomaValido === 'zh-CN'
              ? 'zh-CN'
              : 'pt-BR';

    const fmtNum = (n) => {
      const num = Number(n);
      if (Number.isNaN(num)) return String(n ?? '');
      return num.toLocaleString(localeParaNumero);
    };

    const fmtData = (d, opts) => {
      try {
        return new Date(d).toLocaleString(localeParaNumero, opts);
      } catch {
        return String(d ?? '');
      }
    };

    return {
      idioma: idiomaValido,
      ehEn,
      alternarIdioma: () => aoMudarIdioma?.(idiomaValido === 'pt-BR' ? 'en' : 'pt-BR'),
      mudarIdioma: (novo) => aoMudarIdioma?.(PACOTES[novo] ? novo : 'pt-BR'),
      t,
      tr,
      fmtNum,
      fmtData,
    };
  }, [idiomaValido, pacoteAtivo, ehEn, aoMudarIdioma]);

  return <I18nContext.Provider value={valor}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}
