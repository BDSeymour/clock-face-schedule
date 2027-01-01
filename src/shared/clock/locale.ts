/**
 * Pilot display locales for digital times, clock-face period indicators, and durations (#282).
 *
 * Wire IDs are strictly alphanumeric (`"en"`, `"es"`, `"zhHans"`) so `PREFERENCES.locale` preserves
 * the `[A-Za-z0-9;=]` invariant in `src/shared/preferences.test.ts`. BCP 47 tags (`"en-US"`,
 * `"es-US"`, `"zh-Hans"`) drive `<html lang>` so Chromium selects Simplified Chinese Han glyphs
 * rather than Japanese fallback forms.
 *
 * Pure literal definitions so esbuild tree-shakes this module out of `build/Code.gs` (ADR 0003).
 */

export type DisplayLocale = "en" | "es" | "zhHans";

export const DISPLAY_LOCALES: readonly DisplayLocale[] = ["en", "es", "zhHans"];

export const DISPLAY_LOCALE_TAGS: Record<DisplayLocale, string> = {
  en: "en-US",
  es: "es-US",
  zhHans: "zh-Hans"
};

/** Native endonyms so teachers always recognize their own language in the picker (Decision #10 S1-A). */
export const DISPLAY_LOCALE_ENDONYMS: Record<DisplayLocale, string> = {
  en: "English",
  es: "Español",
  zhHans: "中文 (简体)"
};

/** Map a stored alphanumeric locale wire ID to its BCP 47 `<html lang>` tag. */
export function localeToBcp47(locale: DisplayLocale = "en"): string {
  return DISPLAY_LOCALE_TAGS[locale] ?? DISPLAY_LOCALE_TAGS.en;
}
