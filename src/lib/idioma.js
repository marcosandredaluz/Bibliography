/** Idioma de um trecho, pelas palavras mais comuns de cada língua. Devolve '' quando não dá para saber. */
const COMUNS = {
  pt: 'de que não uma para com os as dos das pelo pela são também mais entre foi ao ou seu sua',
  en: 'the of and to in that for with is are was were from this by which our their have has',
  de: 'der die das und den von zu mit ist für auf im des eine nicht sich dem werden oder bei',
  es: 'el los las del que una por con para es se su más como entre fue al sus también sobre',
  fr: 'le les des et une dans pour est que qui sur par avec au du sont plus cette ce aux',
  it: 'il di che della per una con sono nel alla dei gli delle più anche come dal questo nella si',
};
const LISTAS = Object.entries(COMUNS).map(([id, s]) => [id, new Set(s.split(' '))]);

export function detectarIdioma(texto) {
  const palavras = String(texto || '')
    .slice(0, 6000)
    .toLowerCase()
    .match(/\p{L}+/gu);
  if (!palavras || palavras.length < 8) return '';
  const notas = LISTAS.map(([id, lista]) => [id, palavras.filter((p) => lista.has(p)).length]).sort(
    (a, b) => b[1] - a[1]
  );
  const [[id, n], [, segundo]] = notas;
  return n >= 2 && n >= segundo * 1.3 && n / palavras.length >= 0.08 ? id : '';
}
