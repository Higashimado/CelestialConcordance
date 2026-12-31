/** sky-names.js - what a star or a figure is called, by the sky being read and the language. */

// The culture says which sky is read and the locale in which language, that one alone: a name not
// available in it falls to the designation, never to the other script.
import { isHan } from './i18n.js';

/** @typedef {'song'|'iau'} Culture */
export const CULTURES = ['song', 'iau'];

const GREEK = {
  Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ', Iot: 'ι', Kap: 'κ', Lam: 'λ', Mu: 'μ',
  Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω',
}; // prettier-ignore

const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const DIGITS = '〇一二三四五六七八九';
const TENS = { 十: 10, 廿: 20, 卅: 30 };

// A Flamsteed number, a letter with its index, and the constellation; the first three are optional.
const DESIGNATION = /^(\d*)\s*([A-Z][a-z]{1,2}|[a-z])?\s*(\d*)\s*([A-Z][A-Za-z]{2})$/;

/**
 * Everything a name is worked out from.
 *
 * @param {import('./star-catalog.js').StarCatalog} catalog
 * @param {{starNames: Object, xingguan: Object[]}} [sky] the sky culture file
 * @param {{constellations: Object[]}} [western]
 */
export function skyNames(catalog, sky, western) {
  return {
    catalog,
    own: sky?.starNames ?? {},
    asterisms: new Map((sky?.xingguan ?? []).map(({ name }) => [bare(name.zh), name])),
    constellations: new Map((western?.constellations ?? []).map(({ id, name }) => [id, name])),
  };
}

/** A name in the characters of the reader's language. A form not given is the simplified one. */
export const hanName = (name, locale) => name[locale] ?? name.zh;

/** A name without the lodge some asterisms carry in parentheses to be told apart by. */
const bare = (name) => name.replace(/\s*\(.*\)$/, '');

/**
 * The name of one catalogue row. A star with no name of its own takes its designation, never its
 * asterism's name, which several stars share.
 *
 * @param {ReturnType<typeof skyNames>} names
 * @param {number} index the catalogue row
 * @param {Culture} culture
 * @param {string} locale the interface language
 * @returns {string}
 */
export function starName(names, index, culture, locale) {
  const { catalog } = names;
  const hip = catalog.hip[index];
  const han = isHan(locale);
  const own = culture === 'song' ? names.own[hip] : null;
  if (own?.zh) {
    const name = han ? hanName(own, locale) : own[locale] || numbered(names, own.zh, locale);
    if (name) return name;
  }
  const letter = catalog.bayer[index];
  const written = han && letter ? designation(names, letter, locale) : '';
  return written || catalog.proper[index] || letter || (hip ? `HIP ${hip}` : '');
}

/** The same, for callers holding a HIP number rather than a row. */
export function starNameByHip(names, hip, culture, locale) {
  const index = names.catalog.byHip.get(hip);
  if (index === undefined) return hip ? `HIP ${hip}` : '';
  return starName(names, index, culture, locale);
}

/**
 * The name of a figure, in the reader's language. A constellation's English name is its Latin one.
 *
 * @param {Object} group an asterism or a constellation
 * @param {string} locale
 * @returns {string}
 */
export function figureName({ name }, locale) {
  if (isHan(locale)) return hanName(name, locale);
  return (locale !== 'en' && name[locale]) || name.la || name.en;
}

// The stars that were added to an asterism after its own had been counted.
const ADDED = { en: 'added', fr: 'ajoutée', es: 'añadida', it: 'aggiunta' };

/** 毕宿五 (Net 5) or 毕宿增九 (Net added 9) from the Chinese, or nothing for another make of name. */
function numbered({ asterisms }, zh, locale) {
  const [, group, added, figure] = zh.match(/^(.+?)(增?)([一二三四五六七八九十廿卅]*)$/);
  const name = asterisms.get(group)?.[locale];
  if (!name || (added && !figure)) return '';
  return [bare(name), added && ADDED[locale], figure && numberOf(figure)].filter(Boolean).join(' ');
}

function numberOf(figure) {
  let sum = 0;
  for (const sign of figure) {
    const ten = TENS[sign];
    if (ten) sum = (sum || 1) * (ten === 10 ? 10 : ten);
    else sum += DIGITS.indexOf(sign);
  }
  return sum;
}

/**
 * Alp UMa as 大熊座 (Ursa Major) α and 36 Dra as 天龙座 (Draco) 36, or nothing for another form.
 * Japanese ends both with the word for a star, the second after the word for number.
 */
function designation({ constellations }, letter, locale) {
  const [, number, sign, raised, id] = letter.match(DESIGNATION) ?? [];
  const name = constellations.get(id);
  if (!name) return '';
  const figure = hanName(name, locale);
  const star = locale === 'ja' ? '星' : '';
  if (!sign) return figure + number + (star && '番' + star);
  return figure + (GREEK[sign] ?? sign) + raised.replace(/\d/g, (digit) => RAISED[digit]) + star;
}
