/**
 * The display.
 *
 * Mounts the dial, ticks it, and polls the accessing user's calendar. The diagnostic panels from
 * the scaffold survive behind `?check=1` — a smart board still has to be checked for a colour
 * emoji font and a working bridge, and that check has to happen on the device.
 */
import {
  type AgendaMode,
  type AgendaSide,
  type ClockEventInput,
  type DialScaleId,
  type PanelModeConfig,
  type ResolvedAgendaSide,
  type TimeFormat,
  type TimerDirection,
  type TimerState,
  type TimerStyle,
  agendaUpcomingMidpointAngles,
  chooseAgendaSide,
  createTimeSource,
  describeClockPin,
  describePinnedInstant,
  dialOrigin,
  dialScale,
  dialWindow,
  effectiveShowSeconds,
  formatClockTime,
  formatTimerPillReadout,
  getFetchWindow,
  LABEL_MARGIN_KNEE_UNITS,
  PANEL_BOTTOM_HEIGHT_UNITS,
  PANEL_RESERVE_UNITS,
  choosePanelMode,
  getPeriodBounds,
  labelMarginUnits,
  noticeFreeDialBox,
  panelNamedKey,
  pauseTimer,
  remainingSeconds,
  restartTimer,
  resumeTimer,
  shouldPlayCompletionCue,
  startTimer,
  tick,
} from "../shared/clock";
import {
  PREFERENCES,
  decodePreferences,
  encodePreferences,
  resolveOverride
} from "../shared/preferences";
import { readClockPin } from "./clock-pin";
import { fixtureRefresher } from "./fixture-refresh";
import {
  type PreferenceStore,
  preferenceStore,
  readDeploymentPreferenceWire,
  readPreferenceWire
} from "./preferences";
import { type AgendaCardAnchor, type AgendaPanelHandle, agendaPanel } from "./render/agenda-panel";
import {
  type AnalogClockHandle,
  type LabelLocus,
  type LabelPlacement,
  DIAL_VIEWBOX_SIZE,
  analogClock,
} from "./render/analog-clock";
import { type TimerFaceHandle, timerFace } from "./render/timer-face";
import { type ScheduleStatus, describeStatus, nextStatus } from "./schedule-status";
import { prefersReducedMotion, scaleSwapper, withQueryParam } from "./scale-swap";
import { type TeacherBarHandle, type TeacherBarTimerView, teacherBar } from "./teacher-bar";
import { getCompletionAudioContext, playCompletionCue } from "./timer-audio-cue";
import {
  type TimerClearConfirmDialogHandle,
  type TimerPopoverSettings,
  type TimerSetupPopoverHandle,
  timerClearConfirmDialog,
  timerSetupPopover,
} from "./timer-popover";

const TICK_INTERVAL_MS = 1_000;
const POLL_INTERVAL_MS = 5 * 60 * 1_000;
const ABANDONED_WRITE_NOTICE_MS = 8_000;
const ABANDONED_WRITE_NOTICE =
  "Couldn't save setting — display will keep using it until reload";
const PREFERENCE_PROBE_DEADLINE_MS = 10_000;

/**
 * Events are fetched for the dial's rolling window (#25) and the whole calendar day (#37, for
 * #36's benefit), each widened by this many hours. The margin covers the time between polls: the
 * rolling window moves continuously, so without it the leading edge would outrun the last fetch
 * by however long it has been since. See `getFetchWindow`.
 */
const FETCH_MARGIN_HOURS = 1;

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
const panelPermitted = chosenShowAgendaPanel(
  mount,
  decodePreferences(readPreferenceWire(mount)).showAgendaPanel
);


/** google.script.run is callback-based; everything downstream wants to await. */
function callServer<T>(name: string, ...args: unknown[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const runner = google.script.run
      .withSuccessHandler((value) => resolve(value as T))
      .withFailureHandler(reject);

    const fn = runner[name] as ((...args: unknown[]) => void) | undefined;
    if (typeof fn !== "function") {
      // Not a network failure: google.script.run's method list is generated from a static scan
      // of top-level declarations, so a missing name means the build footer did not emit one.
      reject(new Error(`no server function named "${name}" — check the build footer`));
      return;
    }
    fn.apply(runner, args);
  });
}

function fetchWindow(): Promise<ClockEventInput[]> {
  const { windowStart, windowEnd } = getFetchWindow(now(), FETCH_MARGIN_HOURS);

  return callServer<ClockEventInput[]>(
    "getEvents",
    windowStart.toISOString(),
    windowEnd.toISOString()
  );
}

/**
 * Which scale the dial opens on — the URL first, then what the teacher last pressed.
 *
 * The same four layers `chosenDurations` resolves, and now for the same reason: the parameter is an
 * *override* of a stored setting rather than the setting itself. `?scale=` is what a board is
 * pointed at to check something on the device, so it wins where it is present and valid; anything
 * unrecognised falls *through* to the store rather than being repaired, which is
 * `resolvePreferences`' own rule applied across raw layers.
 *
 * The templated attribute still beats the page's own query string, which is unchanged and still
 * matters: on the deployed app `window.location` is the sandbox iframe's, so the query string here
 * is not the one the teacher typed — `doGet` templated that onto the mount. In the preview, which
 * has no server, the attribute strips to `""` and the query string is the whole of it.
 *
 * `parseDialScaleId` is deliberately **not** used: it falls back to `12h` for unrecognised input,
 * which is right for a URL nobody can correct and wrong for a layer that has another beneath it —
 * it would answer for the store instead of deferring to it. `PREFERENCES.dialScale` rejects.
 */
function chosenScale(mount: Element, preferences: PreferenceStore): DialScaleId {
  const templated = mount instanceof HTMLElement ? mount.dataset["scale"] : undefined;
  const query = new URLSearchParams(window.location.search).get("scale");

  return resolveOverride(
    PREFERENCES.dialScale,
    [templated, query],
    preferences.get().dialScale
  );
}

/**
 * Write the scale the switch has just chosen where the page already records it: onto the mount,
 * which is what `chosenScale` reads, and into `?scale=`, which is the control a board can be pointed
 * at from a URL.
 *
 * Both, rather than either. The attribute alone would leave a URL describing a dial that is no
 * longer on screen; the parameter alone would leave the two disagreeing about the mode, and the
 * attribute is the one anything re-reading the page believes.
 *
 * **The address bar does not change on the deployed app, and cannot.** The page runs inside an
 * HtmlService sandbox iframe on a `googleusercontent.com` origin that rotates between sessions, so
 * `window.location` here is the *frame's* URL — the `script.google.com/…/exec?scale=1h` one a
 * teacher typed belongs to the parent document, which this page may not touch. `doGet` templates
 * that parameter onto the mount instead, which is exactly why `chosenScale` prefers the attribute.
 * On `build/preview.html`, where the page is the document, both halves are the URL the reader sees.
 *
 * `replaceState` rather than `pushState`: a back button that silently un-toggles a wall display is
 * worse than no history at all. Wrapped, because a display must not stop working over a URL it could
 * not rewrite — `replaceState` throws in a sandbox without `allow-same-origin`, and the dial is
 * correct either way.
 */
function recordMountParam(
  mount: Element,
  datasetKey: string,
  param: string,
  value: string
): void {
  if (mount instanceof HTMLElement) mount.dataset[datasetKey] = value;

  try {
    window.history.replaceState(
      window.history.state,
      "",
      withQueryParam(window.location.search, param, value) + window.location.hash
    );
  } catch (error) {
    console.warn(`${param} not written to the URL — ${(error as Error).message}`);
  }
}

/**
 * Whether any surface states an event's length (#178) — the URL first, then what the teacher stored.
 *
 * Four layers, most specific first: the templated attribute (what `doGet` saw in the URL), the
 * page's own query string (the preview, which has no server), the viewer's stored preference, and
 * the registry default. The parameter beating the store is the point of having one: #178 asks for
 * *"a URL parameter for checking it on the device"*, and a setting a wall display cannot be pointed
 * at is one that can only be checked from a workstation.
 *
 * The same four layers `chosenScale` resolves, and no longer the inverse of them: `?scale=` was the
 * setting itself until #85 gave the scale a stored value, and both are now a parameter overriding a
 * preference. The layer *order* is what carried across — templated ahead of the query string,
 * because on the deployed app the query string is the sandbox iframe's rather than the teacher's.
 *
 * The parameter's alphabet is the preference definition's own — `1` and `0` — because it is parsed
 * by that definition. One parser for both forms, so a value the store accepts and one the URL
 * accepts cannot come apart. Anything else falls *through* to the store rather than being repaired,
 * which is `resolvePreferences`' rule applied to one more layer.
 */
function chosenDurations(mount: Element, preferences: PreferenceStore): boolean {
  const templated = mount instanceof HTMLElement ? mount.dataset["durations"] : undefined;
  const query = new URLSearchParams(window.location.search).get("durations");

  return resolveOverride(
    PREFERENCES.showEventDurations,
    [templated, query],
    preferences.get().showEventDurations
  );
}

/** Resolves `timeFormat` (#169) with the same four-layer precedence as `chosenDurations`. */
function chosenTimeFormat(mount: Element | null, stored: TimeFormat): TimeFormat {
  const templated = mount instanceof HTMLElement ? mount.dataset["timeFormat"] : undefined;
  const query = new URLSearchParams(window.location.search).get("timeFormat");

  return resolveOverride(PREFERENCES.timeFormat, [templated, query], stored);
}

/**
 * Resolves `showAgendaPanel` (#214) over `?panel=1|0` with the same four-layer precedence as
 * `chosenDurations` — the first layer that parses wins, otherwise the stored value.
 *
 * **`true` is still not a force-on (#185).** It means "draw the column where the board can carry
 * it": `resolvePanelLayout` asks `choosePanelMode` next, so no layer can put a column on a board ADR
 * 0009 says is too narrow for one. `false`, from the URL or from the store, hides it everywhere.
 */
function chosenShowAgendaPanel(mount: Element | null, stored: boolean): boolean {
  const templated = mount instanceof HTMLElement ? mount.dataset["panel"] : undefined;
  const query = new URLSearchParams(window.location.search).get("panel");

  return resolveOverride(PREFERENCES.showAgendaPanel, [templated, query], stored);
}

/**
 * Resolves `showDigitalTimes` (#241) over `?times=1|0`, same four layers as `chosenDurations` and
 * independent of it: `?times=0&durations=1` is a board that teaches length without the time of day.
 */
function chosenDigitalTimes(mount: Element | null, stored: boolean): boolean {
  const templated = mount instanceof HTMLElement ? mount.dataset["times"] : undefined;
  const query = new URLSearchParams(window.location.search).get("times");

  return resolveOverride(PREFERENCES.showDigitalTimes, [templated, query], stored);
}

/** Resolves `agendaSide` (#172) with the same four-layer precedence as `chosenTimeFormat`. */
function chosenAgendaSide(mount: Element | null, stored: AgendaSide): AgendaSide {
  const templated = mount instanceof HTMLElement ? mount.dataset["agendaSide"] : undefined;
  const query = new URLSearchParams(window.location.search).get("agendaSide");

  return resolveOverride(PREFERENCES.agendaSide, [templated, query], stored);
}

/**
 * Resolves `agendaMode` (#41) from URL/template ONLY (session-only, never stored in
 * `PropertiesService`). Defaults fail-closed to `"scrolling"`.
 */
function chosenAgendaMode(mount: Element | null): AgendaMode {
  const templated = mount instanceof HTMLElement ? mount.dataset["agendaMode"] : undefined;
  const query = new URLSearchParams(window.location.search).get("agendaMode");

  for (const raw of [templated, query]) {
    if (raw === "day" || raw === "scrolling") return raw;
  }
  return "scrolling";
}

/**
 * Which of #138's two label placements to draw — the two side sectors by default, or the legacy
 * ring when `?labels=ring` asks for it as a comparison or fallback.
 *
 * The templated attribute first and the page's own query string second, the same order and for the
 * same reason as `chosenScale`: on the deployed app `window.location` is the sandbox iframe's, so
 * the query string here is not the one the teacher typed.
 */
function chosenLabelPlacement(mount: Element): LabelPlacement {
  const templated = mount instanceof HTMLElement ? mount.dataset["labels"] : undefined;
  const query = new URLSearchParams(window.location.search).get("labels");

  return (templated || query) === "ring" ? "ring" : "sides";
}

/**
 * The locus radius a card sits on, in viewBox units (#138).
 *
 * Defaults to `"clear"` (`bandClearingLocus`) under side placement and to `null` (the shipped
 * `297.84` ring locus) under `?labels=ring`, so the ring fallback draws the pre-#138 ring cleanly
 * unless a `?locus=` override explicitly requests another radius.
 *
 * Two named arms derive their radius from whatever margin the board granted, so they track the
 * board instead of naming a radius for one aspect:
 *
 * - `clear` — `bandClearingLocus`, where no card covers the band at any bearing in the sector.
 * - `wide` — ADR 0009's circle (three-o'clock point solution; enters the band off-axis).
 *
 * A positive number up to 1000 is taken as authored; anything unparseable falls through to the
 * placement's default, matching every other parameter here.
 */
function chosenLabelLocus(mount: Element, placement: LabelPlacement): LabelLocus {
  const templated = mount instanceof HTMLElement ? mount.dataset["locus"] : undefined;
  const raw = templated || new URLSearchParams(window.location.search).get("locus") || "";

  if (raw === "wide" || raw === "clear") return raw;
  const radius = Number(raw);
  if (Number.isFinite(radius) && radius > 0 && radius <= 1000) return radius;
  return placement === "sides" ? "clear" : null;
}

/**
 * Preferences as `doGet` left them, with nothing on screen waiting for a save.
 *
 * A failed save is a log line rather than a status-line failure: the status line is the schedule's,
 * and a display that cannot remember a setting is still showing the right time with the right
 * events on it.
 *
 * The bridge call is *returned* rather than fired, which is what lets the store keep one write in
 * flight at a time (#84) — two `google.script.run` calls have no ordering between them, so the
 * store needs to know when one is over. The log line rethrows rather than swallowing: the store
 * drains on a rejection just as it does on a success, so this changes no behaviour today, but a
 * promise that only ever resolves would report a refused write as a stored one — and #84's other
 * remedy, reconciling against the wire `savePreferences` echoes back, needs the truth.
 */
function displayPreferences(
  mount: Element,
  onWriteAbandoned?: (count: number) => void
): PreferenceStore {
  return preferenceStore({
    wire: readPreferenceWire(mount),
    // The layer beneath the viewer's own, so a reset shows its result without a round trip (#157).
    deploymentWire: readDeploymentPreferenceWire(mount),
    save: (wire) =>
      callServer<string>("savePreferences", wire).catch((error: Error) => {
        console.warn(`preference not saved — ${error.message}`);
        throw error;
      }),
    // Its wire *is* used, unlike the save's: only the server knows what dropping a viewer's own
    // value falls back to, so the store learns the outcome from this answer (#83).
    reset: (keysWire) =>
      callServer<string>("resetPreferences", keysWire).catch((error: Error) => {
        console.warn(`preference not reset — ${error.message}`);
        throw error;
      }),
    onWriteAbandoned
  });
}

/**
 * The board's spare width, in the dial's own units — ADR 0009's allocation, measured (#30 item 1).
 *
 * `#dial` is the flex remainder of `#board` — the row it shares with the panel (#39) — and its box
 * is definite on both axes, so its rendered size is the scale the whole page resolved at.
 * `clientWidth` rather than `innerWidth` because the latter counts a scrollbar, and this page has
 * none by construction.
 *
 * `null` on a page with no layout — the preview before paint, a jsdom spec — which leaves the
 * renderer on its inherited allowance rather than on a zero.
 */
function visibleStatusBottom(statusLine: Element | null): number | null {
  return statusLine && !statusLine.hasAttribute("hidden")
    ? statusLine.getBoundingClientRect().bottom
    : null;
}

function measureLabelMargin(
  mount: Element,
  board: Element,
  statusLine: Element | null,
  panelWidthUnits: number | null
): number | null {
  if (mount.hasAttribute("hidden")) return null;
  const dialBox = mount.getBoundingClientRect();
  const boardBox = board.getBoundingClientRect();

  /**
   * The viewport, or the row — and which one it is decides whether a card can land on the panel.
   *
   * Subtract the exact active panel width (`252u` in wide mode, `183u` in narrow mode) so floating
   * labels never collide with the widened column on 16:9 (#174 × #169). Compensate for a visible
   * `#status` row before measuring (`noticeFreeDialBox`, #138 Q1.4) so card widths and
   * `bandClearingLocus` stay invariant across notice states.
   */
  const stableBox = noticeFreeDialBox(dialBox, boardBox.bottom, visibleStatusBottom(statusLine));
  const panelShown = panelWidthUnits !== null;
  const available = panelShown ? boardBox.width : document.documentElement.clientWidth;

  return labelMarginUnits(
    stableBox,
    available,
    DIAL_VIEWBOX_SIZE,
    panelShown ? panelWidthUnits : PANEL_RESERVE_UNITS
  );
}

/**
 * Resolve the adaptive agenda panel layout (`wide` 252u, `narrow` 183u, or `null` hidden) from
 * `#board`'s notice-free box (#39, #174 × #169, #185).
 *
 * Compensating for a visible `#status` row keeps mode selection invariant across notice states so
 * a 16:10 board never flips into wide mode when `?demo=1` or a fetch notice appears. `?panel=0`
 * can only take the column away, never add one — see `chosenShowAgendaPanel` (#185).
 */
function resolvePanelLayout(
  board: Element,
  panelHost: Element | null,
  statusLine: Element | null
): PanelModeConfig | null {
  if (!panelHost) return null;
  const boardBox = board.getBoundingClientRect();
  const stableBoard = noticeFreeDialBox(boardBox, boardBox.bottom, visibleStatusBottom(statusLine));

  return panelPermitted
    ? choosePanelMode(stableBoard, DIAL_VIEWBOX_SIZE, LABEL_MARGIN_KNEE_UNITS)
    : null;
}

function measurePanelEdgeX(
  mount: Element,
  panelHost: Element | null,
  side: ResolvedAgendaSide
): number | null {
  if (!panelHost || panelHost.hasAttribute("hidden")) return null;
  const dialBox = mount.getBoundingClientRect();
  const panelBox = panelHost.getBoundingClientRect();
  const dialPx = Math.min(dialBox.width, dialBox.height);
  if (!(dialPx > 0) || !(panelBox.width > 0) || !(panelBox.height > 0)) return null;

  const pxPerUnit = dialPx / DIAL_VIEWBOX_SIZE;
  const dialOriginX = dialBox.left + (dialBox.width - dialPx) / 2;
  return side === "right"
    ? (panelBox.left - dialOriginX) / pxPerUnit
    : (panelBox.right - dialOriginX) / pxPerUnit;
}

/**
 * Grant the labels' margin and settle the panel's column, now and again whenever the row the two
 * sit in changes size.
 *
 * `#board` is what is observed, since its own box does not depend on whether `#panel` is hidden
 * or switched between `183u` and `252u`, preventing ResizeObserver flapping.
 */
function trackBoardLayout(
  board: Element,
  mount: Element,
  panelHost: Element | null,
  statusLine: Element | null,
  clock: AnalogClockHandle,
  panel: AgendaPanelHandle | null,
  onLayoutChange?: () => void
): () => void {
  const apply = (): void => {
    const layout = resolvePanelLayout(board, panelHost, statusLine);
    const shown = layout !== null;
    if (board instanceof HTMLElement) {
      const nextMode = layout?.mode ?? "";
      if (board.dataset["panelMode"] !== nextMode) {
        board.dataset["panelMode"] = nextMode;
      }
    }
    if (panelHost instanceof HTMLElement && layout && layout.mode !== "bottom") {
      const nextUnits = String(layout.widthUnits);
      if (panelHost.style.getPropertyValue("--panel-units") !== nextUnits) {
        panelHost.style.setProperty("--panel-units", nextUnits);
      }
    }
    panelHost?.toggleAttribute("hidden", !shown);
    if (layout) {
      let bottomWidthUnits: number | undefined;
      if (layout.mode === "bottom" && panelHost) {
        const panelBox = panelHost.getBoundingClientRect();
        if (panelBox.width > 0 && panelBox.height > 0) {
          bottomWidthUnits = (panelBox.width / panelBox.height) * PANEL_BOTTOM_HEIGHT_UNITS;
        }
      }
      panel?.setMode(layout.mode, bottomWidthUnits);
    }
    if (!mount.hasAttribute("hidden")) {
      clock.setLabelMargin(
        measureLabelMargin(
          mount,
          board,
          statusLine,
          layout ? (layout.mode === "bottom" ? 0 : layout.widthUnits) : null
        )
      );
      onLayoutChange?.();
    }
  };

  apply();
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(apply).observe(board);
    return apply;
  }
  window.addEventListener("resize", apply);
  return apply;
}

function startDisplay(): PreferenceStore | null {
  const statusLine = document.querySelector("#status");
  const panelHost = document.querySelector("#panel");
  // The teacher's controls (ADR 0008). Absent only on a jsdom fixture that mounts a bare `#dial`;
  // `Index.html` emits it outside every scriptlet, so a real page always has one.
  const barHost = document.querySelector("#bar");
  // The row the dial and the panel share. `Index.html` emits it outside every scriptlet, so a real
  // page always has one and the fallback below is only reached by a jsdom fixture that mounts a bare
  // `#dial`. Falling back to the mount keeps such a page working with no panel, rather than throwing.
  const board = document.querySelector("#board");
  if (!mount) return null;

  /**
   * The mount, past the guard above.
   *
   * `mount` is module-level, and TypeScript does not carry the `if (!mount) return` narrowing into a
   * nested function — so the closures below would see `Element | null` and have to re-test something
   * that cannot be null by the time they run. Verified by removing this and reading the error rather
   * than assumed.
   */
  const dial = mount;

  let notices: string[] = [];
  let baseStatusText: string | null = null;
  let transientNotice: string | null = null;
  let transientNoticeTimer: number | null = null;

  function renderStatusLine(): void {
    if (!statusLine) return;
    const parts = [...notices];
    if (baseStatusText !== null) parts.push(baseStatusText);
    if (transientNotice !== null) parts.push(transientNotice);
    statusLine.textContent = parts.join(" · ");
    statusLine.toggleAttribute("hidden", parts.length === 0);
  }

  function setStatusText(text: string | null): void {
    baseStatusText = text;
    renderStatusLine();
  }

  function showTransientStatusNotice(text: string): void {
    if (transientNoticeTimer !== null) {
      window.clearTimeout(transientNoticeTimer);
      transientNoticeTimer = null;
    }
    transientNotice = text;
    renderStatusLine();
    transientNoticeTimer = window.setTimeout(() => {
      transientNoticeTimer = null;
      transientNotice = null;
      renderStatusLine();
    }, ABANDONED_WRITE_NOTICE_MS);
  }

  const preferences = displayPreferences(mount, () =>
    showTransientStatusNotice(ABANDONED_WRITE_NOTICE)
  );
  /**
   * The scale the switch is showing, which the dial follows rather than leads.
   *
   * Moved by `changeScale` alone, and moved *there* before the picture catches up: the fade means
   * the dial arrives a beat late, and a press during that beat has to be answered by the scale the
   * switch now says rather than by the one the earlier press asked for.
   */
  let currentScale = chosenScale(mount, preferences);
  /**
   * Read once for the load, and handed to both drawings so they cannot disagree about it — the same
   * property `loadedAt` has below. A dial stating lengths beside a panel that is not is the mixed
   * picture #178 exists to remove, arriving from the plumbing instead of from the geometry.
   */
  const showDurations = chosenDurations(mount, preferences);
  const showDigitalTimes = chosenDigitalTimes(mount, preferences.get().showDigitalTimes);
  const timeFormat = chosenTimeFormat(mount, preferences.get().timeFormat);
  /**
   * Standing notices, ahead of whatever the schedule has to say. A pinned clock has to announce
   * itself for the reason demo mode does: a wall showing a time that is not the time is worse than
   * one showing invented events, and worse still if it looks ordinary.
   */
  notices = clockPin ? [describeClockPin(clockPin, new Date(), timeFormat)] : [];
  const agendaSidePreference = chosenAgendaSide(mount, preferences.get().agendaSide);
  let currentAgendaMode = chosenAgendaMode(mount);
  let currentAgendaSide: ResolvedAgendaSide =
    agendaSidePreference === "left" ? "left" : "right";
  let currentEvents: ClockEventInput[] = [];

  /**
   * One read for the whole of the load, so everything the first frame is built from agrees about
   * when that frame is (#152).
   *
   * A second read further down the function is later by however long the append and the label
   * measurement take, and the demo fixture has an event ending exactly on the anchor boundary — so
   * the load frame drew a drain the next tick removed, and a screenshot taken inside that second
   * showed a seam that is not there afterwards. Which is a race in the load order rather than
   * anything about the geometry, and the review habit `CLAUDE.md` mandates needs the load frame to
   * be reproducible.
   */
  const loadedAt = now();
  let lastTickAt = loadedAt;
  let lastAgendaMinute = Math.floor(loadedAt.getTime() / 60_000);
  let lastAgendaNamesKey = "";

  /**
   * The agenda column beside the dial (#39). Declared before the dial because the dial reads it, and
   * assigned after because it is built from the same instant — so the binding is what carries the
   * dependency and the closure below is what defers it.
   */
  let panel: AgendaPanelHandle | null = null;

  /**
   * Visible agenda card anchors for cross-SVG leader planning (#172).
   *
   * **Gated on the column being drawn, not merely built.** `main` ticks the panel even where the
   * board is too narrow to show it, so `panel.cardAnchors()` is populated on a board that displays
   * no column at all (#171) — and planning leaders against an invisible surface would draw lines to
   * nowhere. `trackBoardLayout` owns the `hidden` attribute, so reading it here keeps one answer
   * to "is the panel up".
   */
  const panelAnchors = (): ReadonlyMap<string, AgendaCardAnchor> | null =>
    panel && panelHost && !panelHost.hasAttribute("hidden") ? panel.cardAnchors() : null;

  const labelPlacement = chosenLabelPlacement(mount);
  const clock = analogClock({
    events: [],
    showSeconds: effectiveShowSeconds(preferences.get().showSeconds, undefined),
    time: loadedAt,
    scale: currentScale,
    showDurations,
    panelAnchors,
    agendaSide: currentAgendaSide,
    panelEdgeX: null,
    labelPlacement,
    labelLocus: chosenLabelLocus(mount, labelPlacement)
  });
  mount.append(clock.element);

  const timerHost = document.createElement("div");
  timerHost.id = "timer-view";
  timerHost.toggleAttribute("hidden", true);
  if (board) {
    board.insertBefore(timerHost, dial.nextSibling);
  } else {
    dial.parentElement?.insertBefore(timerHost, dial.nextSibling);
  }

  /**
   * Built from the same instant the dial's first frame was — the property #152 is about, extended to
   * the second drawing on the page. Two reads here would put the panel and the band a few
   * milliseconds apart, which is invisible until an event ends inside the gap and the card set
   * disagrees with the arcs on the load frame.
   *
   * Empty until the first fetch answers, like the dial. Appended before the panel is known to fit,
   * because `trackBoardLayout` decides that from `#board`'s box and hides the host either way.
   */
  panel = panelHost
    ? agendaPanel({
        events: [],
        time: loadedAt,
        showDurations,
        showDigitalTimes,
        timeFormat,
        agendaSide: currentAgendaSide,
        agendaMode: currentAgendaMode,
      })
    : null;
  if (panel && panelHost) panelHost.append(panel.element);

  function updateAgendaSide(at: Date): void {
    const scale = dialScale(currentScale);
    const periodStart = dialOrigin(at, scale);
    const { windowStart, windowEnd } = dialWindow(at, scale);
    const upcomingAngles = agendaUpcomingMidpointAngles(
      currentEvents,
      at,
      panel?.namedIds() ?? new Set<string>(),
      periodStart,
      scale.periodMinutes,
      windowStart,
      windowEnd
    );
    const nextSide = chooseAgendaSide({
      preference: agendaSidePreference,
      currentSide: currentAgendaSide,
      upcomingAngles
    });
    currentAgendaSide = nextSide;
    panel?.setAgendaSide(nextSide);
    if (board instanceof HTMLElement && board.dataset["agendaSide"] !== nextSide) {
      board.dataset["agendaSide"] = nextSide;
    }
    clock.setAgendaLayout(
      nextSide,
      board instanceof HTMLElement && board.dataset["panelMode"] === "bottom"
        ? null
        : measurePanelEdgeX(dial, panelHost, nextSide)
    );
  }

  function applyEvents(events: ClockEventInput[], at: Date): void {
    currentEvents = events;
    // Panel first, for the reason the tick is: the dial reads the column's card anchors (#172).
    panel?.setEvents(events);
    lastAgendaNamesKey = panel ? panelNamedKey(panel.namedIds()) : "";
    updateAgendaSide(at);
    clock.setEvents(events);
  }

  // After the append, so the box being measured is the one the drawing is laid out in.
  const applyBoardLayout = trackBoardLayout(
    board ?? mount,
    mount,
    panelHost,
    statusLine,
    clock,
    panel,
    () => {
      updateAgendaSide(lastTickAt);
    }
  );

  interface ActiveTimerSettings {
    style: TimerStyle;
    direction: TimerDirection;
    showDigital: boolean;
    muted: boolean;
  }

  const displayRoot = document.querySelector("#display");
  let barHandle: TeacherBarHandle | null = null;
  let activeTimer: TimerState | null = null;
  let activeTimerSettings: ActiveTimerSettings = {
    style: preferences.get().timerStyle,
    direction: preferences.get().timerDirection,
    showDigital: preferences.get().timerShowDigital,
    muted: preferences.get().timerMuted,
  };
  let currentView: TeacherBarTimerView = "clock";
  let timerFaceHandle: TimerFaceHandle | null = null;
  let popoverHandle: TimerSetupPopoverHandle | null = null;
  let detachOutsideClick: (() => void) | null = null;
  let clearDialogBackdrop: HTMLElement | null = null;
  let clearDialogHandle: TimerClearConfirmDialogHandle | null = null;

  function setDisplayView(nextView: TeacherBarTimerView): void {
    currentView = nextView;
    const showTimer = nextView === "timer" && activeTimer !== null;
    dial.toggleAttribute("hidden", showTimer);
    timerHost.toggleAttribute("hidden", !showTimer);
    if (!showTimer) {
      applyBoardLayout();
    }
  }

  function syncTimerBar(at: Date): void {
    if (!barHandle) return;
    if (!activeTimer) {
      barHandle.setTimerState({ active: false });
      return;
    }
    const expired =
      activeTimer.status === "finished" && activeTimer.completionReason === "expired";
    const paused = activeTimer.status === "paused";
    const remainingText = expired
      ? "00:00"
      : formatTimerPillReadout(remainingSeconds(activeTimer, at));
    barHandle.setTimerState({
      active: true,
      remainingText,
      view: currentView,
      expired,
      paused,
    });
  }

  function unlockTimerAudio(muted: boolean): void {
    if (muted || typeof AudioContext === "undefined") return;
    try {
      getCompletionAudioContext();
    } catch {
      // Audio unavailable or blocked — timer state machine must still proceed.
    }
  }

  function playTimerCompletionChime(muted: boolean): void {
    if (muted || typeof AudioContext === "undefined") return;
    try {
      playCompletionCue(getCompletionAudioContext(), { muted: false });
    } catch {
      // Visual blue expired state remains visible even if audio fails.
    }
  }

  function updateTimerFace(at: Date): void {
    if (!activeTimer) return;
    const snapshot = {
      state: activeTimer,
      now: at,
      style: activeTimerSettings.style,
      direction: activeTimerSettings.direction,
      showDigital: activeTimerSettings.showDigital,
    };
    if (!timerFaceHandle) {
      timerFaceHandle = timerFace({
        ...snapshot,
        onPause: () => {
          if (!activeTimer) return;
          const instant = now();
          activeTimer = pauseTimer(activeTimer, instant);
          updateTimerFace(instant);
          syncTimerBar(instant);
        },
        onResume: () => {
          if (!activeTimer) return;
          const instant = now();
          activeTimer = resumeTimer(activeTimer, instant);
          updateTimerFace(instant);
          syncTimerBar(instant);
        },
        onRestart: () => {
          if (!activeTimer) return;
          unlockTimerAudio(activeTimerSettings.muted);
          const instant = now();
          activeTimer = restartTimer(activeTimer, instant);
          updateTimerFace(instant);
          syncTimerBar(instant);
        },
        onClear: openClearConfirmDialog,
        onDismiss: clearActiveTimer,
      });
      timerHost.textContent = "";
      timerHost.append(timerFaceHandle.element);
      return;
    }
    timerFaceHandle.update(snapshot);
  }

  function closePopover(): void {
    if (detachOutsideClick) {
      detachOutsideClick();
      detachOutsideClick = null;
    }
    if (popoverHandle) {
      popoverHandle.destroy();
      popoverHandle.element.remove();
      popoverHandle = null;
    }
    barHandle?.setTimerPopoverOpen(false);
  }

  function closeClearConfirmDialog(): void {
    if (clearDialogHandle) {
      clearDialogHandle.destroy();
      clearDialogHandle = null;
    }
    if (clearDialogBackdrop) {
      clearDialogBackdrop.remove();
      clearDialogBackdrop = null;
    }
  }

  function clearActiveTimer(): void {
    closeClearConfirmDialog();
    activeTimer = null;
    timerFaceHandle = null;
    timerHost.textContent = "";
    setDisplayView("clock");
    barHandle?.setTimerState({ active: false });
  }

  function openClearConfirmDialog(): void {
    if (clearDialogHandle || !activeTimer) return;
    const backdrop = document.createElement("div");
    backdrop.className = "timer-clear-backdrop";
    backdrop.dataset["testid"] = "timer-clear-backdrop";

    const dialog = timerClearConfirmDialog({
      onConfirm: clearActiveTimer,
      onCancel: closeClearConfirmDialog,
    });
    backdrop.append(dialog.element);
    (displayRoot ?? document.body).append(backdrop);
    clearDialogBackdrop = backdrop;
    clearDialogHandle = dialog;
  }

  function startFromPopover(settings: TimerPopoverSettings): void {
    unlockTimerAudio(settings.muted);
    preferences.set({
      timerDurationSeconds: settings.durationSeconds,
      timerStyle: settings.style,
      timerDirection: settings.direction,
      timerShowDigital: settings.showDigital,
      timerMuted: settings.muted,
    });
    activeTimerSettings = {
      style: settings.style,
      direction: settings.direction,
      showDigital: settings.showDigital,
      muted: settings.muted,
    };
    const startInstant = now();
    activeTimer = startTimer(settings.durationSeconds, startInstant);
    closePopover();
    updateTimerFace(startInstant);
    setDisplayView("timer");
    syncTimerBar(startInstant);
  }

  function openPopover(): void {
    if (popoverHandle) return;
    const prefs = preferences.get();
    const popover = timerSetupPopover({
      initial: {
        durationSeconds: prefs.timerDurationSeconds,
        style: prefs.timerStyle,
        direction: prefs.timerDirection,
        showDigital: prefs.timerShowDigital,
        muted: prefs.timerMuted,
      },
      onStart: startFromPopover,
      onClose: closePopover,
    });

    (displayRoot ?? document.body).append(popover.element);
    popoverHandle = popover;
    barHandle?.setTimerPopoverOpen(true);

    const onDocumentClick = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (popover.element.contains(target)) return;
      const timerButton = barHost?.querySelector('[data-testid="timer-bar-button"]');
      if (timerButton && timerButton.contains(target)) return;
      closePopover();
    };
    document.addEventListener("click", onDocumentClick);
    detachOutsideClick = () => {
      document.removeEventListener("click", onDocumentClick);
    };
  }

  function handleTimerBarClick(): void {
    if (!activeTimer) {
      if (popoverHandle) closePopover();
      else openPopover();
      return;
    }
    const nextView: TeacherBarTimerView = currentView === "timer" ? "clock" : "timer";
    setDisplayView(nextView);
    syncTimerBar(now());
  }

  // Hands before data. A google.script.run round trip runs 0.5–2s and the server cache does not
  // help a cold start, so the wall shows a working clock rather than an empty panel.
  // The panel is ticked even where the board is too narrow to show it. `setTime` early-returns
  // unless the card set changed, so a hidden column costs a filter and a sort over one day's events
  // and touches no DOM — and gating it on visibility would need a "bring it current on re-show" path
  // that reads the clock a second time, which is the defect #152 was. Same call #57 makes about the
  // drain rebuild: cheap on any modern device, and no measurement says otherwise.
  //
  // **The panel goes first, and the order is load-bearing since #172.** The dial's suppression pass
  // reads the column's card set, so ticking the dial first would decide which labels to drop against
  // the *previous* tick's column — for one tick after every change, which is exactly the moment a
  // card is appearing or leaving. The dial's own rebuild key would correct it on the following tick,
  // so the symptom is a single stale frame rather than a stuck one, which is worse to find.
  window.setInterval(() => {
    const at = now();
    lastTickAt = at;
    panel?.setTime(at);
    const minuteNow = Math.floor(at.getTime() / 60_000);
    const namesNow = panel ? panelNamedKey(panel.namedIds()) : "";
    if (minuteNow !== lastAgendaMinute || namesNow !== lastAgendaNamesKey) {
      lastAgendaMinute = minuteNow;
      lastAgendaNamesKey = namesNow;
      updateAgendaSide(at);
    }
    clock.setTime(at);
    if (activeTimer) {
      const prev = activeTimer;
      const next = tick(prev, at);
      activeTimer = next;
      if (shouldPlayCompletionCue(prev, next)) {
        playTimerCompletionChime(activeTimerSettings.muted);
        if (currentView !== "timer") {
          setDisplayView("timer");
        }
      }
      updateTimerFace(at);
      syncTimerBar(at);
    }
  }, TICK_INTERVAL_MS);

  /**
   * Sample events instead of a calendar, for judging legibility on the display itself.
   *
   * Set by `?demo=1` on the deployed app, and always on in the local preview, which has no server
   * to ask. Deliberately says so on screen: a wall left in this mode must not be mistaken for a
   * real schedule, and the whole point of the mode is that someone is standing in front of it.
   */
  const showingFixture = mount instanceof HTMLElement && mount.dataset["demo"] === "1";

  /** The demo fixture's poll, once one has been seated. Re-seated by every scale change. */
  let refreshFixture: (() => void) | null = null;

  /**
   * Point the fixture at a scale.
   *
   * Called again on every scale change, because both halves of the fixture are scale-bound (#34):
   * `demoFixture` picks a different set of sample events per scale, and `fixtureAnchor` places it
   * against that scale's own window. A refresher kept across a switch would tile the 12-hour
   * fixture's thirteen hours of events across a window 55 minutes wide.
   *
   * Re-seated from `loadedAt` rather than from a fresh `now()`, which is the property #152 bought
   * and the one a scale switch could quietly spend: the anchor is what fixes every event's offset
   * from `now`, so reading the clock here would move the fixture's *states* — the elapsed arc, the
   * one straddling `now` — as a side effect of changing scale.
   */
  function seatFixture(forScale: DialScaleId): void {
    // Handed the same `now` the tick above reads, which is the whole of what `fixture-refresh.ts`
    // exists to make checkable: a pinned dial whose copy set kept moving would empty itself (#80).
    refreshFixture = fixtureRefresher({
      scale: forScale,
      pin: clockPin,
      loadedAt,
      now,
      setEvents: (events) => applyEvents(events, lastTickAt)
    });
    refreshFixture();
  }

  /**
   * Redraw at the other scale — everything a scale change touches, in one place, so the fade below
   * has one thing to defer.
   */
  function drawScale(next: DialScaleId): void {
    clock.setScale(next);
    if (showingFixture) seatFixture(next);
    else updateAgendaSide(lastTickAt);
  }

  /** The fade, and the clearing of it on every path out — `scale-swap.ts` owns both. */
  const swapDial = scaleSwapper({
    dial: dial instanceof HTMLElement ? dial : null,
    redraw: drawScale,
    reducedMotion: prefersReducedMotion
  });

  /**
   * The switch's answer: record the choice, then let the dial catch up behind a fade.
   *
   * Two steps, in this order and not the other. The URL and the mount are written *now* because they
   * are the record of what was asked for; the picture is deferred because swapping every mark on the
   * dial at once reads as a fault rather than as a mode. The switch has already moved by the time
   * this runs and does not wait either — a control that lagged the press by the fade would feel
   * broken to whoever is standing at the board.
   */
  function changeScale(next: DialScaleId): void {
    if (next === currentScale) return;
    currentScale = next;
    recordMountParam(dial, "scale", "scale", next);
    // The press is what persists, and only the press: a board opened once on `?scale=1h` to check
    // an arc must not leave every later visitor on the 1-hour dial with nobody having chosen it.
    // Fire-and-forget, like every write here — a setting the store did not keep costs the next
    // reload's memory of it, which is not worth interrupting a lesson over.
    preferences.set({ dialScale: next });
    swapDial(next);
  }

  function changeAgendaMode(next: AgendaMode): void {
    if (next === currentAgendaMode) return;
    currentAgendaMode = next;
    recordMountParam(dial, "agendaMode", "agendaMode", next);
    panel?.setAgendaMode(next);
    lastAgendaNamesKey = panel ? panelNamedKey(panel.namedIds()) : "";
    updateAgendaSide(lastTickAt);
    clock.setTime(lastTickAt);
  }

  if (barHost) {
    barHandle = teacherBar({
      scale: currentScale,
      onScaleChange: changeScale,
      agendaMode: currentAgendaMode,
      onAgendaModeChange: changeAgendaMode,
      onTimerClick: handleTimerBarClick
    });
    barHost.append(barHandle.element);
  }

  if (showingFixture) {
    setStatusText("Sample events — not a real calendar");
    seatFixture(currentScale);
    window.setInterval(() => refreshFixture?.(), POLL_INTERVAL_MS);
    return preferences;
  }

  let status: ScheduleStatus = { kind: "loading" };

  function showStatus(): void {
    setStatusText(describeStatus(status, timeFormat));
  }

  async function refresh(): Promise<void> {
    try {
      const events = await fetchWindow();
      const at = now();
      lastTickAt = at;
      lastAgendaMinute = Math.floor(at.getTime() / 60_000);
      status = nextStatus(status, { ok: true, at });
      showStatus();
      applyEvents(events, at);
    } catch (error) {
      // Deliberately does not touch the dial: whatever it is showing stays up, marked old.
      status = nextStatus(status, { ok: false, reason: (error as Error).message });
      showStatus();
    }
  }

  showStatus();
  void refresh();
  window.setInterval(() => void refresh(), POLL_INTERVAL_MS);
  return preferences;
}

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
 * **Deliberately read-only, and both write entry points are reachable that way.** An earlier version
 * sent the resolved values back to prove the save path, which is a no-op in content and a one-way
 * change in provenance: it copies the deployment's script-store defaults into the viewer's own store,
 * after which they stop tracking the deployment (#83). An empty patch exercises the entry point, the
 * patch parser and the resolution order without storing anything, and an empty key list is read-only
 * for the same reason — `resetPreferences` deletes what its wire names, and an empty wire names
 * nothing.
 *
 * Both are probed because **a missing footer entry fails silently in the browser** and nothing
 * offline catches it: the footer is generated from the bundle's export list (ADR 0002), and this is
 * the only check that the generated name is the one `google.script.run` actually resolves. Every
 * other property of these two functions a spec settles; that one it cannot.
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
   * is emitted whatever the conditions are, so its absence means templating broke — and a reset would
   * then silently land on the code default where the deployment has an answer of its own, which is
   * the exact behaviour #157 removed and has no other symptom on screen.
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
    // A mismatch is worth seeing rather than hiding: the page and the store disagreeing means the
    // display is showing something other than what a reload would give it.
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
    // A mismatch is not a failure — ADR 0005 makes the browser authoritative — but it means the
    // manifest timeZone is wrong for wherever this display lives.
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

  // The device's own clock, deliberately not the dial's: this panel exists to find a display whose
  // clock is wrong, and a pin would mask exactly that. The pin gets its own row instead, in the
  // same format as the row above so the two can be read against each other. The status line's
  // wording is not reused here — it names the time a second time, and the row label already says
  // what this is.
  addRow(list, "browser time", new Date().toString(), "ok");
  if (clockPin) {
    addRow(list, "clock pin", describePinnedInstant(clockPin, now()), "note");
  }

  // ADR 0009's allocation is arithmetic over an assumed board, and #30 item 1 makes it a
  // measurement — so the measurement is worth reading on the display rather than inferring it from
  // the resolution. A margin at the inherited 50.4 on a widescreen board means the sizing rule did
  // not resolve, which is #115 returning and is invisible in the drawing itself.
  //
  // The rendered size is quoted beside it because the margin is a count of *viewBox units* and so
  // moves inversely with it — and this panel is one of the few places the dial is not the whole of
  // the page, since the sections below it take height the dial would otherwise have. So the two
  // numbers are only ADR 0009's figures when read together, and the pixel one is the direct check
  // on #115: 600 px on a board taller than that is the defect, whatever the margin says.
  //
  // Reported against the panel's own state (#39), because the two answers differ: with the column up
  // the margin is the room beside the dial, and without it the whole of the board's slack. A row
  // saying "234.5" on a board whose panel is drawn would mean `measureLabelMargin` had divided the
  // viewport rather than the row, which is the intrusion this panel exists to make visible.
  const board = document.querySelector("#board");
  if (mount && board) {
    const panelHost = document.querySelector("#panel");
    const statusLine = document.querySelector("#status");
    const layout = resolvePanelLayout(board, panelHost, statusLine);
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

const livePreferences = startDisplay();

const diagnostics = document.querySelector("#bridge-results");
if (diagnostics) void renderDiagnostics(diagnostics, livePreferences);
