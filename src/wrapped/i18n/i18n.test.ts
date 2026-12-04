import { expect, test } from "bun:test";
import en from "./en";
import { LOCALES, matchLocale, resolveLocale, setLocale, t, tp, intlTag, type Locale } from "./index";
import "./locales";
import de from "./de";
import es from "./es";
import fr from "./fr";
import it from "./it";
import ja from "./ja";
import ko from "./ko";
import pt from "./pt";
import ru from "./ru";
import tr from "./tr";
import uk from "./uk";
import zh from "./zh";

const ALL: Record<Exclude<Locale, "en">, Record<string, string>> = { de, es, fr, it, ja, ko, pt, ru, tr, uk, zh };
const PLURAL = /\.(zero|one|two|few|many|other)$/;
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

const pluralBases = [...new Set(Object.keys(en).filter((k) => PLURAL.test(k)).map((k) => k.replace(PLURAL, "")))];
const plainKeys = Object.keys(en).filter((k) => !PLURAL.test(k));

for (const [locale, messages] of Object.entries(ALL)) {
  test(`${locale}: every string translated with the same placeholders`, () => {
    // The intro headline's two lines may swap where {year} goes ("2026 / Wrapped", "Итоги / 2026").
    const pair = ["hero.year.first", "hero.year.second"];
    for (const key of plainKeys) {
      const value = messages[key];
      expect(value, `${locale} ${key}`).toBeString();
      // time.after / prompts.after may be empty when the language puts the whole sentence before the number.
      if (key !== "time.after" && key !== "prompts.after") expect(value.length, `${locale} ${key}`).toBeGreaterThan(0);
      if (pair.includes(key)) continue;
      expect(placeholders(value), `${locale} ${key}`).toEqual(placeholders((en as Record<string, string>)[key]));
    }
    const joined = (m: Record<string, string>) => placeholders(pair.map((k) => m[k]).join(" "));
    expect(joined(messages), `${locale} hero.year`).toEqual(joined(en as Record<string, string>));
  });

  test(`${locale}: plural forms for every category the language uses`, () => {
    const categories = new Intl.PluralRules(intlTag(locale as Locale)).resolvedOptions().pluralCategories;
    for (const base of pluralBases) {
      for (const category of categories) {
        const value = messages[`${base}.${category}`] ?? (category === "other" ? undefined : messages[`${base}.other`]);
        expect(value, `${locale} ${base}.${category}`).toBeString();
        expect(placeholders(value as string), `${locale} ${base}.${category}`).toEqual(placeholders((en as Record<string, string>)[`${base}.other`]));
      }
    }
  });
}

test("language choice: agent's notes, then browser, then English", () => {
  expect(matchLocale("ru-RU")).toBe("ru");
  expect(matchLocale("pt_BR")).toBe("pt");
  expect(matchLocale("xx")).toBeNull();
  expect(resolveLocale("de")).toBe("de");
  expect(LOCALES).toContain("zh");
});

test("plurals and placeholders", () => {
  setLocale("ru");
  expect(tp("n.days", 1)).toContain("1");
  expect(tp("n.days", 3)).not.toBe(tp("n.days", 5));
  setLocale("en");
  expect(tp("n.days", 1)).toBe("1 day");
  expect(tp("n.days", 1234)).toBe("1,234 days");
  expect(t("time.since", { date: "Nov 1" })).toBe("Since Nov 1");
});
