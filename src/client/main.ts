/**
 * The display.
 *
 * Mounts the dial, ticks it, and polls the accessing user's calendar via `bootDisplay`. The
 * diagnostic panels from the scaffold survive behind `?check=1` — a smart board still has to be
 * checked for a colour emoji font and a working bridge, and that check has to happen on the device.
 */
import {
  type ClockEventInput,
  type TimeFormat,
  createTimeSource,
  describePinnedInstant,
  formatClockTime,
  getPeriodBounds,
} from "../shared/clock";
import { PREFERENCES, decodePreferences, encodePreferences, resolveOverride } from "../shared/preferences";
import {
  type OverrideLayers,
  bootDisplay,
  callServer,
  chosenAgendaSide,
  chosenDigitalTimes,
  chosenShowAgendaPanel,
  chosenTimeFormat,
  measureLabelMargin,
  resolvePanelLayout,
} from "./boot-coordinator";
import { readClockPin } from "./clock-pin";
import {
  type PreferenceStore,
  readDeploymentPreferenceWire,
  readPreferenceWire,
} from "./preferences";

const PREFERENCE_PROBE_DEADLINE_MS = 10_000;

const mount = document.querySelector("#dial");

/**
 * The dial's notion of "now", read through one seam so `?now` / `?freeze` have one place to apply
 * and every time-dependent state is reachable on purpose rather than by luck (#72).
 */
const clockPin = readClockPin(
  mount instanceof HTMLElement ? mount : null,
  window.location.search,
  new Date()
);
const now = createTimeSource(clockPin);

/**
 * Whether the agenda column may be drawn (#185, #214) — read at module level for the reason the pin
 * is: it is a property of the load, not of a frame, and `resolvePanelLayout` runs on every board
 * resize.
 *
 * One read for both of its callers, so the column `trackBoardLayout` draws and the state
 * `?check=1`'s label-margin row reports cannot come apart. The stored layer is read from the wire
 * `doGet` templated, which is what the preference store starts from; nothing on the display writes
 * `showAgendaPanel`, so it cannot change under a running page.
 */
function readOverrideLayers(
  target: Element | null,
  search = window.location.search
): OverrideLayers {
  const el = target instanceof HTMLElement ? target : null;
  const query = new URLSearchParams(search);
  return {
    scale: [el?.dataset["scale"], query.get("scale")],
    durations: [el?.dataset["durations"], query.get("durations")],
    times: [el?.dataset["times"], query.get("times")],
    timeFormat: [el?.dataset["timeFormat"], query.get("timeFormat")],
    agendaSide: [el?.dataset["agendaSide"], query.get("agendaSide")],
    agendaMode: [el?.dataset["agendaMode"], query.get("agendaMode")],
    panel: [el?.dataset["panel"], query.get("panel")],
    labels: [el?.dataset["labels"], query.get("labels")],
    locus: [el?.dataset["locus"], query.get("locus")],
  };
}

const pageOverrides = readOverrideLayers(mount);

const panelPermitted = resolveOverride(
  PREFERENCES.showAgendaPanel,
  pageOverrides.panel,
  decodePreferences(readPreferenceWire(mount)).showAgendaPanel
);

// ---------------------------------------------------------------------------
// Diagnostics — rendered only when doGet was called with ?check=1.
// ---------------------------------------------------------------------------

interface Pong {
  serverTime: string;
  timeZone: string;
}

type RowState = "ok" | "note" | "fail";

function addRow(list: Element, label: string, value: string, state: RowState): void {
  const term = document.createElement("dt");
  term.textContent = label;

  const description = document.createElement("dd");
  description.textContent = value;
  description.dataset["state"] = state;

  list.append(term, description);
}

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return "unknown";
  }
}

/**
 * Preferences, checked on the device rather than on a workstation: what arrived in the page, and
 * whether the store is reachable through the bridge at all.
 *
 * **Deliberately read-only, and both write entry points are reachable that way.** An empty patch
 * exercises `savePreferences` without storing anything, and an empty key list exercises
 * `resetPreferences` without deleting anything (#83).
 */
function callServerWithDeadline<T>(
  name: string,
  deadlineMs: number,
  ...args: unknown[]
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error(`timed out after ${deadlineMs} ms — no answer`));
    }, deadlineMs);

    callServer<T>(name, ...args).then(
      (value) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

function formatAbandonedTimestamp(at: Date, timeFormat: TimeFormat): string {
  return timeFormat === "24h" ? formatClockTime(at, "24h") : at.toLocaleTimeString();
}

function addPreferenceWritesRow(
  list: Element,
  preferences: PreferenceStore | null,
  timeFormat: TimeFormat,
  probeFailures: readonly string[]
): void {
  const abandonedCount = preferences?.abandonedWriteCount() ?? 0;
  const lastAbandonedAt = preferences?.lastAbandonedWriteAt() ?? null;
  const probeNote =
    probeFailures.length > 0 ? `live probe failed (${probeFailures.join("; ")})` : null;

  if (abandonedCount === 0) {
    addRow(
      list,
      "preference writes",
      probeNote ? `0 abandoned; ${probeNote}` : "0 abandoned",
      probeNote ? "fail" : "ok"
    );
    return;
  }

  const when = lastAbandonedAt
    ? formatAbandonedTimestamp(lastAbandonedAt, timeFormat)
    : "unknown time";
  const summary = `${abandonedCount} abandoned (last at ${when})`;
  addRow(list, "preference writes", probeNote ? `${summary}; ${probeNote}` : summary, "fail");
}

async function checkPreferences(
  list: Element,
  preferences: PreferenceStore | null
): Promise<void> {
  const dial = document.querySelector("#dial");
  const wire = readPreferenceWire(dial);

  if (wire === null) {
    // The attribute is emitted whatever the conditions are, so its absence means templating broke.
    addRow(list, "preferences", "no data-preferences on the mount", "fail");
    addPreferenceWritesRow(list, preferences, chosenTimeFormat(dial, "12h"), []);
    return;
  }
  const timeFormat = chosenTimeFormat(dial, decodePreferences(wire).timeFormat);
  addRow(list, "preferences", wire === "" ? "none stored — using defaults" : wire, "ok");
  addRow(list, "time format", timeFormat, "ok");
  addRow(list, "agenda side", chosenAgendaSide(dial, decodePreferences(wire).agendaSide), "ok");
  addRow(
    list,
    "agenda panel",
    chosenShowAgendaPanel(dial, decodePreferences(wire).showAgendaPanel) ? "shown" : "hidden",
    "ok"
  );
  addRow(
    list,
    "digital times",
    chosenDigitalTimes(dial, decodePreferences(wire).showDigitalTimes) ? "shown" : "hidden",
    "ok"
  );

  /**
   * The layer a reset lands on, checked for the same reason and with the same failure: the attribute
   * is emitted whatever the conditions are, so its absence means templating broke (#157).
   */
  const deployment = readDeploymentPreferenceWire(dial);

  if (deployment === null) {
    addRow(list, "deployment preferences", "no data-deployment-preferences on the mount", "fail");
  } else {
    addRow(
      list,
      "deployment preferences",
      deployment === "" ? "not templated — a reset lands on the code defaults" : deployment,
      "ok"
    );
  }

  const templated = encodePreferences(decodePreferences(wire));
  const probeFailures: string[] = [];
  try {
    const resolved = await callServerWithDeadline<string>(
      "savePreferences",
      PREFERENCE_PROBE_DEADLINE_MS,
      ""
    );
    addRow(
      list,
      "preference store",
      resolved === templated ? "reachable, and agrees with the page" : `reachable, but holds ${resolved}`,
      resolved === templated ? "ok" : "note"
    );
  } catch (error) {
    const reason = (error as Error).message;
    probeFailures.push(`savePreferences: ${reason}`);
    addRow(list, "preference store", `unreachable — ${reason}`, "fail");
  }

  try {
    const resolved = await callServerWithDeadline<string>(
      "resetPreferences",
      PREFERENCE_PROBE_DEADLINE_MS,
      ""
    );
    addRow(
      list,
      "preference reset",
      resolved === templated ? "reachable, and changed nothing" : `reachable, but holds ${resolved}`,
      resolved === templated ? "ok" : "note"
    );
  } catch (error) {
    const reason = (error as Error).message;
    probeFailures.push(`resetPreferences: ${reason}`);
    addRow(list, "preference reset", `unreachable — ${reason}`, "fail");
  }

  addPreferenceWritesRow(list, preferences, timeFormat, probeFailures);
}

async function renderDiagnostics(
  list: Element,
  preferences: PreferenceStore | null
): Promise<void> {
  list.textContent = "";
  const localZone = browserTimeZone();

  try {
    const pong = await callServer<Pong>("ping");
    addRow(list, "server time", pong.serverTime, "ok");
    addRow(list, "script timezone", pong.timeZone, "ok");
    addRow(
      list,
      "browser timezone",
      localZone === pong.timeZone ? localZone : `${localZone} — manifest says ${pong.timeZone}`,
      localZone === pong.timeZone ? "ok" : "note"
    );
  } catch (error) {
    addRow(list, "server bridge", `unreachable — ${(error as Error).message}`, "fail");
    addRow(list, "browser timezone", localZone, "ok");
  }

  addRow(list, "browser time", new Date().toString(), "ok");
  if (clockPin) {
    addRow(list, "clock pin", describePinnedInstant(clockPin, now()), "note");
  }

  const board = document.querySelector("#board");
  if (mount && board) {
    const panelHost = document.querySelector("#panel");
    const statusLine = document.querySelector("#status");
    const layout = resolvePanelLayout(board, panelHost, statusLine, panelPermitted);
    const margin = measureLabelMargin(
      mount,
      board,
      statusLine,
      layout ? (layout.mode === "bottom" ? 0 : layout.widthUnits) : null
    );
    const { width, height } = mount.getBoundingClientRect();
    const activeSide = board.getAttribute("data-agenda-side") ?? "right";

    addRow(
      list,
      "label margin",
      margin === null
        ? "not measurable — the dial has no layout"
        : `${margin.toFixed(1)} units per side past the viewBox, at ${Math.min(width, height).toFixed(0)} px of dial, panel ${layout ? `${layout.mode} (${layout.widthUnits}u, side ${activeSide})` : "absent"}`,
      margin === null ? "fail" : "ok"
    );
  }

  const { periodStart, periodEnd } = getPeriodBounds(now());
  try {
    const events = await callServer<ClockEventInput[]>(
      "getEvents",
      periodStart.toISOString(),
      periodEnd.toISOString()
    );
    const plural = events.length === 1 ? "event" : "events";
    addRow(list, "calendar", `${events.length} ${plural} in this period`, "ok");
  } catch (error) {
    addRow(list, "calendar", `unavailable — ${(error as Error).message}`, "fail");
  }

  await checkPreferences(list, preferences);
}

const booted = bootDisplay({
  mounts: {
    dial: mount,
    board: document.querySelector("#board"),
    panel: document.querySelector("#panel"),
    bar: document.querySelector("#bar"),
    status: document.querySelector("#status"),
    display: document.querySelector("#display"),
  },
  now,
  clockPin,
  panelPermitted,
  overrides: pageOverrides,
  callServer,
});
const livePreferences = booted?.preferences ?? null;

const diagnostics = document.querySelector("#bridge-results");
if (diagnostics) void renderDiagnostics(diagnostics, livePreferences);
