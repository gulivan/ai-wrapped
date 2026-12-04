// Interface language for the wrapped, the share page, the local app and the
// landing page. The language is the one an agent wrote its notes in (so the
// agent's text and the interface match), otherwise the browser's, otherwise
// English. One language per page, so the current one is module state.

import en, { type MessageKey, type Messages } from "./en";

export const LOCALES = ["en", "ru", "uk", "es", "pt", "de", "fr", "it", "ja", "ko", "zh", "tr"] as const;
export type Locale = (typeof LOCALES)[number];
export type { MessageKey, Messages };

const catalog: Partial<Record<Locale, Messages>> = { en };

/** Add translations (see locales.ts). */
export const registerLocales = (all: Partial<Record<Locale, Messages>>) => Object.assign(catalog, all);

let current: Locale = "en";

/** "ru-RU" -> "ru"; null when we don't have that language. */
export const matchLocale = (tag: string | null | undefined): Locale | null => {
  if (!tag) return null;
  const base = tag.toLowerCase().split(/[-_]/)[0];
  return (LOCALES as readonly string[]).includes(base) ? (base as Locale) : null;
};

export const browserLocale = (): Locale => {
  if (typeof navigator === "undefined") return "en";
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const match = matchLocale(tag);
    if (match) return match;
  }
  return "en";
};

/** The agent's language wins (its notes are in it), then the browser's. */
export const resolveLocale = (agentLang?: string | null): Locale => matchLocale(agentLang) ?? browserLocale();

export const setLocale = (locale: Locale) => {
  current = locale;
  if (typeof document !== "undefined") document.documentElement.lang = locale;
};

export const getLocale = (): Locale => current;

/** BCP 47 tag for Intl formatting. */
export const intlTag = (locale: Locale = current): string =>
  ({ en: "en-US", zh: "zh-CN", pt: "pt-BR" } as Partial<Record<Locale, string>>)[locale] ?? locale;

const fill = (text: string, vars?: Record<string, string | number>) =>
  vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match)) : text;

const lookup = (key: string): string | undefined =>
  (catalog[current] as Record<string, string> | undefined)?.[key] ?? (en as Record<string, string>)[key];

/** Translate a key, filling {placeholders}. Falls back to English, then the key. */
export const t = (key: MessageKey, vars?: Record<string, string | number>): string => fill(lookup(key) ?? key, vars);

const pluralRules = new Map<string, Intl.PluralRules>();

/**
 * Plural form of `base` for n ("n.days" -> "n.days.few" in Russian). `{n}` is
 * filled with the formatted number unless `vars.n` is given.
 */
export const tp = (base: string, n: number, vars?: Record<string, string | number>): string => {
  const tag = intlTag();
  let rules = pluralRules.get(tag);
  if (!rules) {
    rules = new Intl.PluralRules(tag);
    pluralRules.set(tag, rules);
  }
  const text = lookup(`${base}.${rules.select(n)}`) ?? lookup(`${base}.other`) ?? base;
  return fill(text, { n: new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }).format(n), ...vars });
};
