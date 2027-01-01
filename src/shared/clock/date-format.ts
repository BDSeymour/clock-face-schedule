/**
 * Locale-aware calendar date and clock time formatting (#283, #298).
 *
 * Pure literal tables with zero `Intl.DateTimeFormat` instances so output is deterministic across
 * Node, Chromium, jsdom, and Apps Script (exact DT2-A & DT4-A strings) and esbuild tree-shakes the
 * entire module out of `build/Code.gs` (ADR 0003).
 */
import type { DisplayLocale } from "./locale";
import type { TimeFormat } from "./time-format";

export type DateFormatStyle = "numeric" | "compact" | "header" | "full";

const EN_WEEKDAYS_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday"
];
const EN_WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const EN_MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
const EN_MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
];

const ES_WEEKDAYS_LONG = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado"
];
const ES_WEEKDAYS_SHORT = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const ES_MONTHS_LONG = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre"
];
const ES_MONTHS_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sept",
  "oct",
  "nov",
  "dic"
];

/** DT4-A: elementary classroom `星期` form with a space before the weekday. */
const ZH_WEEKDAYS = [
  "星期日",
  "星期一",
  "星期二",
  "星期三",
  "星期四",
  "星期五",
  "星期六"
];

function isValidDate(date: Date): boolean {
  return !Number.isNaN(date.getTime());
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** True when `a` and `b` fall on the same local calendar day. */
export function isSameCalendarDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Full classroom date for the centered above-dial header slot (DT2-A / DT4-A).
 *
 * - `en`: `Tuesday, September 15`
 * - `es`: `martes, 15 de septiembre`
 * - `zhHans`: `9月15日 星期二`
 */
export function formatHeaderDate(date: Date, locale: DisplayLocale = "en"): string {
  if (!isValidDate(date)) return "";
  const day = date.getDate();
  const month = date.getMonth();
  const weekday = date.getDay();

  if (locale === "es") {
    return `${ES_WEEKDAYS_LONG[weekday]}, ${day} de ${ES_MONTHS_LONG[month]}`;
  }
  if (locale === "zhHans") {
    return `${month + 1}月${day}日 ${ZH_WEEKDAYS[weekday]}`;
  }
  return `${EN_WEEKDAYS_LONG[weekday]}, ${EN_MONTHS_LONG[month]} ${day}`;
}

/**
 * Compact weekday + date for the F4 Preview pill (DT2-A / DT4-A).
 *
 * - `en`: `Tue, Sep 15`
 * - `es`: `mar, 15 de sept`
 * - `zhHans`: `9月15日 星期二`
 */
export function formatCompactDate(date: Date, locale: DisplayLocale = "en"): string {
  if (!isValidDate(date)) return "";
  const day = date.getDate();
  const month = date.getMonth();
  const weekday = date.getDay();

  if (locale === "es") {
    return `${ES_WEEKDAYS_SHORT[weekday]}, ${day} de ${ES_MONTHS_SHORT[month]}`;
  }
  if (locale === "zhHans") {
    return `${month + 1}月${day}日 ${ZH_WEEKDAYS[weekday]}`;
  }
  return `${EN_WEEKDAYS_SHORT[weekday]}, ${EN_MONTHS_SHORT[month]} ${day}`;
}

/**
 * Full classroom date with year for the `#277` picker echo and cross-year Event Details.
 *
 * - `en`: `Tuesday, September 15, 2026`
 * - `es`: `martes, 15 de septiembre de 2026`
 * - `zhHans`: `2026年9月15日 星期二`
 */
export function formatFullDate(date: Date, locale: DisplayLocale = "en"): string {
  if (!isValidDate(date)) return "";
  const year = date.getFullYear();
  const day = date.getDate();
  const month = date.getMonth();
  const weekday = date.getDay();

  if (locale === "es") {
    return `${ES_WEEKDAYS_LONG[weekday]}, ${day} de ${ES_MONTHS_LONG[month]} de ${year}`;
  }
  if (locale === "zhHans") {
    return `${year}年${month + 1}月${day}日 ${ZH_WEEKDAYS[weekday]}`;
  }
  return `${EN_WEEKDAYS_LONG[weekday]}, ${EN_MONTHS_LONG[month]} ${day}, ${year}`;
}

/**
 * Locale-ordered short numeric date (MDY / DMY / YMD).
 *
 * - `en`: `9/15/2026`
 * - `es`: `15/9/2026`
 * - `zhHans`: `2026/9/15`
 */
export function formatNumericDate(date: Date, locale: DisplayLocale = "en"): string {
  if (!isValidDate(date)) return "";
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  if (locale === "es") return `${day}/${month}/${year}`;
  if (locale === "zhHans") return `${year}/${month}/${day}`;
  return `${month}/${day}/${year}`;
}

/**
 * Prose clock time for HTML chrome, notices, aria-labels, and pills.
 *
 * Respects both `PREFERENCES.timeFormat` and `PREFERENCES.locale`:
 * - `24h` (all locales): `09:15` (or `09:15:30` with `seconds: true`)
 * - `12h` `en`: `9:15 AM` (or `9:15:30 AM`)
 * - `12h` `es`: `9:15 a. m.` (or `9:15:30 a. m.`)
 * - `12h` `zhHans`: `上午9:15` (or `上午9:15:30`)
 */
export function formatLocaleTime(
  date: Date,
  timeFormat: TimeFormat = "12h",
  locale: DisplayLocale = "en",
  options?: { seconds?: boolean }
): string {
  if (!isValidDate(date)) return "";
  const hours = date.getHours();
  const minutes = pad2(date.getMinutes());
  const secs = options?.seconds ? `:${pad2(date.getSeconds())}` : "";

  if (timeFormat === "24h") {
    return `${pad2(hours)}:${minutes}${secs}`;
  }

  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const isPm = hours >= 12;

  if (locale === "zhHans") {
    return `${isPm ? "下午" : "上午"}${hour12}:${minutes}${secs}`;
  }
  if (locale === "es") {
    return `${hour12}:${minutes}${secs} ${isPm ? "p. m." : "a. m."}`;
  }
  return `${hour12}:${minutes}${secs} ${isPm ? "PM" : "AM"}`;
}

/** Combined localized date + time string respecting both `timeFormat` and `locale`. */
export function formatLocaleDateTime(
  date: Date,
  timeFormat: TimeFormat = "12h",
  locale: DisplayLocale = "en",
  options?: { dateStyle?: DateFormatStyle; seconds?: boolean }
): string {
  if (!isValidDate(date)) return "";
  const style = options?.dateStyle ?? "numeric";
  const timePart = formatLocaleTime(date, timeFormat, locale, { seconds: options?.seconds });

  if (style === "numeric") {
    return `${formatNumericDate(date, locale)} ${timePart}`;
  }
  const datePart =
    style === "compact"
      ? formatCompactDate(date, locale)
      : style === "header"
        ? formatHeaderDate(date, locale)
        : formatFullDate(date, locale);
  return `${datePart} · ${timePart}`;
}
