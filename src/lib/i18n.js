// i18n system — Nandha Music.
// To add a language: copy src/locales/en.js, translate the values,
// save as src/locales/<code>.js, and add one line to LOCALES below.
// Every key falls back to English when missing in the active locale.
import { createContext, createElement, useContext, useEffect, useMemo, useState } from 'react';
import en from '../locales/en.js';

// v1.2.19 speed: Tamil/Hindi string tables (~150 KB source) are lazy
// chunks — the default English first paint never downloads them.
// They load on demand when the user picks (or previously saved) that
// language; until the chunk lands, t() falls back to English.
const LOCALE_LOADERS = {
  ta: () => import('../locales/ta.js'),
  hi: () => import('../locales/hi.js'),
};
const loadedStrings = { en };

export const LOCALES = {
  en: { label: 'English', font: "'Inter', 'Noto Sans Tamil', system-ui, sans-serif" },
  ta: { label: 'தமிழ்', font: "'Noto Sans Tamil', 'Inter', system-ui, sans-serif" },
  hi: { label: 'हिन्दी', font: "'Inter', 'Noto Sans Tamil', system-ui, sans-serif" },
};

const DEFAULT_LANG = 'en';
const STORAGE_KEY = 'nandha-lang-v2';

/**
 * True only for a real locale key (S8475): a plain `LOCALES[code]`
 * lookup is NOT enough — `LOCALES['__proto__']` returns
 * Object.prototype (truthy), so a poisoned localStorage value would
 * be accepted as the language and `LOCALES[lang].font` would be
 * undefined. Own-property check closes that hole.
 */
export function isKnownLocale(code) {
  return typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(LOCALES, code)
}

const LanguageContext = createContext(null);

function interpolate(str, vars) {
  if (!vars) return str;
  return str.replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ''));
}

/** Plural form key (N1, exported for tests): `_one` for n === 1,
 *  `_other` for everything else (including 0). */
export function pluralFormKey(key, n) {
  return Number(n) === 1 ? `${key}_one` : `${key}_other`;
}

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && isKnownLocale(saved)) return saved;
    } catch { /* ignore */ }
    return DEFAULT_LANG;
  });

  const setLang = (code) => {
    if (!isKnownLocale(code)) return;
    setLangState(code);
    try { localStorage.setItem(STORAGE_KEY, code); } catch { /* ignore */ }
  };

  const [stringsTick, setStringsTick] = useState(0);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.style.setProperty('--font-ui', LOCALES[lang].font);
    if (!loadedStrings[lang] && LOCALE_LOADERS[lang]) {
      let live = true;
      LOCALE_LOADERS[lang]()
        .then((mod) => {
          loadedStrings[lang] = mod.default || {};
          if (live) setStringsTick((n) => n + 1);
        })
        .catch(() => { /* keep English fallback */ });
      return () => { live = false; };
    }
  }, [lang]);

  const value = useMemo(() => {
    const strings = loadedStrings[lang] || {};
    const t = (key, vars) => interpolate(strings[key] ?? en[key] ?? key, vars);
    // Plural-aware lookup (N1): tp('playlists.tracks', n) picks the
    // `<key>_one` form for n === 1 and `<key>_other` otherwise, falling
    // back to the base key (and then to English) when a form is missing.
    // Tamil/Hindi keep the same one/other split (1 பாடல் / n பாடல்கள்,
    // 1 गाना / n गाने) — no locale needs more than two forms today.
    const tp = (key, n) => {
      const count = Number(n) || 0;
      const formKey = pluralFormKey(key, count);
      return interpolate(
        strings[formKey] ?? strings[key] ?? en[formKey] ?? en[key] ?? key,
        { n: count },
      );
    };
    return { lang, setLang, t, tp, locales: Object.keys(LOCALES) };
    // stringsTick: recompute once a lazy locale chunk lands.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, stringsTick]);

  return createElement(LanguageContext.Provider, { value }, children);
}

export function useI18n() {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    const t = (k, v) => interpolate(en[k] ?? k, v);
    const tp = (key, n) => {
      const count = Number(n) || 0;
      const formKey = pluralFormKey(key, count);
      return interpolate(en[formKey] ?? en[key] ?? key, { n: count });
    };
    return { lang: DEFAULT_LANG, setLang: () => {}, t, tp, locales: Object.keys(LOCALES) };
  }
  return ctx;
}

/**
 * Resolve a locale-shaped field (title/description/...) from the active
 * language. Catalog objects carry `titleEn`/`titleTa` (+ `descriptionEn`/
 * `descriptionTa`); user-created objects carry only the plain field.
 * Tamil picks the Tamil text first, every other language picks English
 * first, and the plain field is the last resort — so the heading is
 * never empty while any variant exists.
 */
function localizedField(obj, lang, enKey, taKey, plainKey) {
  if (!obj) return '';
  if (lang === 'ta') return obj[taKey] || obj[enKey] || obj[plainKey] || '';
  return obj[enKey] || obj[taKey] || obj[plainKey] || '';
}

/** Locale-aware title for a catalog/user object (titleEn/titleTa/title). */
export function localizedTitle(obj, lang) {
  return localizedField(obj, lang, 'titleEn', 'titleTa', 'title');
}

/** Locale-aware description (descriptionEn/descriptionTa/description). */
export function localizedDescription(obj, lang) {
  return localizedField(obj, lang, 'descriptionEn', 'descriptionTa', 'description');
}
