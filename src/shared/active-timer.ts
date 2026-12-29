/**
 * HTML-safe wire encoding/decoding for active class timer persistence (#276).
 *
 * Kept strictly independent of `src/shared/clock` (zero runtime imports) so Apps Script's
 * `build/Code.gs` never pulls dial geometry or emoji tables when `doGet` templates
 * `data-active-timer` (ADR 0003 / #193).
 *
 * Wire format is semicolon-delimited `key=value` pairs over `[A-Za-z0-9;=]` — never JSON — so
 * `Index.html` can template it via `<?= activeTimer ?>` without HTML-escaping hazards.
 */

export type PersistedTimerStatus = "running" | "paused";

export interface PersistedActiveTimer {
  readonly status: PersistedTimerStatus;
  /** Total requested countdown duration, in whole seconds (`1..43200`). */
  readonly durationSeconds: number;
  /** Whole milliseconds elapsed before the current running segment (or total elapsed while paused). */
  readonly bankedMs: number;
  /** Epoch milliseconds when the current running segment started (`null` when paused). */
  readonly startedAtMs: number | null;
  /** Optional 6-digit hex accent color (`#rrggbb`) when launched from a calendar event (#274). */
  readonly accentColor?: string;
}

const MIN_DURATION_SECONDS = 1;
const MAX_DURATION_SECONDS = 12 * 60 * 60;
const PAIR_SEPARATOR = ";";
const VALUE_SEPARATOR = "=";
const DIGITS = /^[0-9]+$/;
const HEX6 = /^[0-9a-f]{6}$/i;

function parseWholeNonNegInt(raw: string | undefined): number | null {
  if (!raw || !DIGITS.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function normalizeHexColor(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const stripped = raw.charAt(0) === "#" ? raw.slice(1) : raw;
  return HEX6.test(stripped) ? `#${stripped.toLowerCase()}` : undefined;
}

/**
 * Encode a validated active timer into an HTML-safe `key=value;` wire string (`[A-Za-z0-9;=]*`),
 * or `""` when `timer` is `null` or carries invalid bounds.
 */
export function encodeActiveTimer(timer: PersistedActiveTimer | null | undefined): string {
  if (!timer) return "";
  if (timer.status !== "running" && timer.status !== "paused") return "";

  const durationSeconds = Math.round(timer.durationSeconds);
  if (
    !Number.isSafeInteger(durationSeconds) ||
    durationSeconds < MIN_DURATION_SECONDS ||
    durationSeconds > MAX_DURATION_SECONDS
  ) {
    return "";
  }

  const bankedMs = Math.round(timer.bankedMs);
  if (!Number.isSafeInteger(bankedMs) || bankedMs < 0 || bankedMs > durationSeconds * 1000) {
    return "";
  }

  const pairs: string[] = [
    `st=${timer.status}`,
    `d=${durationSeconds}`,
    `b=${bankedMs}`,
  ];

  if (timer.status === "running") {
    if (timer.startedAtMs === null) return "";
    const startedAtMs = Math.round(timer.startedAtMs);
    if (!Number.isSafeInteger(startedAtMs) || startedAtMs <= 0) return "";
    pairs.push(`s=${startedAtMs}`);
  }

  const color = normalizeHexColor(timer.accentColor);
  if (color) {
    pairs.push(`c=${color.slice(1)}`);
  }

  return pairs.join(PAIR_SEPARATOR);
}

/**
 * Decode an untrusted wire string into a validated `PersistedActiveTimer`, failing closed to `null`
 * on any missing, unknown-shape, or out-of-range field.
 */
export function decodeActiveTimer(wire: string | null | undefined): PersistedActiveTimer | null {
  if (!wire) return null;

  const raw: { [key: string]: string } = {};
  for (const entry of wire.split(PAIR_SEPARATOR)) {
    const split = entry.indexOf(VALUE_SEPARATOR);
    if (split <= 0) continue;
    raw[entry.slice(0, split)] = entry.slice(split + 1);
  }

  const status = raw["st"];
  if (status !== "running" && status !== "paused") return null;

  const durationSeconds = parseWholeNonNegInt(raw["d"]);
  if (
    durationSeconds === null ||
    durationSeconds < MIN_DURATION_SECONDS ||
    durationSeconds > MAX_DURATION_SECONDS
  ) {
    return null;
  }

  const bankedMs = parseWholeNonNegInt(raw["b"]);
  if (bankedMs === null || bankedMs > durationSeconds * 1000) return null;

  let startedAtMs: number | null = null;
  if (status === "running") {
    const parsedStart = parseWholeNonNegInt(raw["s"]);
    if (parsedStart === null || parsedStart <= 0) return null;
    startedAtMs = parsedStart;
  }

  const colorRaw = raw["c"];
  const accentColor = colorRaw !== undefined ? normalizeHexColor(colorRaw) : undefined;
  if (colorRaw !== undefined && accentColor === undefined) return null;

  return accentColor
    ? { status, durationSeconds, bankedMs, startedAtMs, accentColor }
    : { status, durationSeconds, bankedMs, startedAtMs };
}
