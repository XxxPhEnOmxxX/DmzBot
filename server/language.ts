const ALIASES: Record<string, string> = { pt: "pt-br" };

/** A tag as the app's language list writes it ("pt-BR" and "pt" → "pt-br"); empty stays empty. */
export function canonicalLanguage(language: string): string {
  const tag = language.trim().toLowerCase();
  return ALIASES[tag] ?? tag;
}

/** The entry for the language set in Settings, else for its parent ("pt-br" → "pt"), else English. */
export function byLanguage<T>(table: { en: T } & Partial<Record<string, T>>, language: string | undefined): T {
  let candidate = language?.trim().toLowerCase() || "en";
  while (candidate) {
    const entry = table[ALIASES[candidate] ?? candidate];
    if (entry !== undefined) return entry;
    const separator = candidate.lastIndexOf("-");
    if (separator < 0) break;
    candidate = candidate.slice(0, separator);
  }
  return table.en;
}

/** The locale dates and times are formatted in: the language set in Settings, else US English. */
export function intlLocale(language: string | undefined): string {
  try {
    return Intl.getCanonicalLocales(language?.trim() || "en-US")[0] ?? "en-US";
  } catch {
    return "en-US";
  }
}

/** The locale a line's amounts and dates are written in, by the language it is in: English keeps US formats. */
export const lineLocale = (language: string | undefined): string => byLanguage({ en: "en-US", "pt-br": "pt-BR" }, language);

/** Dollars as a reader of `language` writes them: "$12.50" in English, "US$ 12,50" in Portuguese. */
export function usdText(usd: number, digits: number, language: string | undefined): string {
  const locale = lineLocale(language);
  return locale === "en-US"
    ? `$${usd.toFixed(digits)}`
    : new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false }).format(usd);
}
