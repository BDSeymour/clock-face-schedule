/**
 * Display boot coordinator (#156).
 *
 * Extracted from `main.ts` so the load-order invariants, adaptive board layout, tick/poll loops,
 * timer view lifecycle, and abandoned-write notices can be executed under jsdom with injected
 * dependencies while `main.ts` remains a thin browser entry point.
 */
import {
  type AgendaMode,
  type AgendaSide,
  type ClockEventInput,
  type ClockPin,
  type DialScaleId,
  type PanelModeConfig,
  type ResolvedAgendaSide,
  type TimeFormat,
  type TimeSource,
  type TimerDirection,
  type TimerState,
  type TimerStyle,
  agendaUpcomingMidpointAngles,
  chooseAgendaSide,
  choosePanelMode,
  createTimeSource,
  describeClockPin,
  dialOrigin,
  dialScale,
  dialWindow,
  effectiveShowSeconds,
  formatTimerPillReadout,
  getFetchWindow,
  LABEL_MARGIN_KNEE_UNITS,
  labelMarginUnits,
  localeToBcp47,
  noticeFreeDialBox,
  PANEL_BOTTOM_HEIGHT_UNITS,
  PANEL_RESERVE_UNITS,
  panelNamedKey,
  parseEventTitle,
  pauseTimer,
  remainingSeconds,
  restartTimer,
  resumeTimer,
  shouldPlayCompletionCue,
  startTimer,
  tick,
} from "../shared/clock";
import {
  type PersistedActiveTimer,
  decodeActiveTimer,
  encodeActiveTimer,
} from "../shared/active-timer";
import { PREFERENCE_KEYS, PREFERENCES, resolveOverride } from "../shared/preferences";
import { readClockPin } from "./clock-pin";
import { type DialHeaderHandle, dialHeader } from "./dial-header";
import {
  type EventDetailsCardHandle,
  computeEventRemainingSeconds,
  eventDetailsCard,
} from "./event-details-card";
import { fixtureRefresher } from "./fixture-refresh";
import {
  type PreferenceStore,
  preferenceStore,
  readDeploymentPreferenceWire,
  readPreferenceWire,
} from "./preferences";
import { type PreviewControlsHandle, previewControls } from "./preview-controls";
import { type AgendaCardAnchor, type AgendaPanelHandle, agendaPanel } from "./render/agenda-panel";
import {
  type AnalogClockHandle,
  type LabelLocus,
  type LabelPlacement,
  DIAL_VIEWBOX_SIZE,
  analogClock,
} from "./render/analog-clock";
import {
  type ResolvedTimerAccent,
  type TimerFaceHandle,
  resolveTimerAccent,
  timerFace,
} from "./render/timer-face";
import { type ScheduleStatus, describeStatus, nextStatus } from "./schedule-status";
import {
  prefersReducedMotion,
  scaleSwapper,
  withQueryParam,
  withoutQueryParams,
} from "./scale-swap";
import {
  type SideDrawerHandle,
  type SideDrawerPreferences,
  type SyncCalendarControlHandle,
  sideDrawer,
  syncCalendarControl,
} from "./side-drawer";
import { type TeacherBarHandle, type TeacherBarTimerView, teacherBar } from "./teacher-bar";
import { getCompletionAudioContext, playCompletionCue } from "./timer-audio-cue";
import {
  type TimerClearConfirmDialogHandle,
  type TimerPopoverSettings,
  type TimerSetupPopoverHandle,
  timerClearConfirmDialog,
  timerSetupPopover,
} from "./timer-popover";

export const TICK_INTERVAL_MS = 1_000;
export const POLL_INTERVAL_MS = 5 * 60 * 1_000;
export const EXPIRY_CHIME_REPEAT_MS = 2_800;
export const PREVIEW_IDLE_TIMEOUT_MS = 15 * 60 * 1_000;
export const ABANDONED_WRITE_NOTICE_MS = 8_000;
export const ABANDONED_WRITE_NOTICE =
  "Couldn't save setting — display will keep using it until reload";

/**
 * Events are fetched for the dial's rolling window (#25) and the whole calendar day (#37, for
 * #36's benefit), each widened by this many hours. The margin covers the time between polls: the
 * rolling window moves continuously, so without it the leading edge would outrun the last fetch
 * by however long it has been since. See `getFetchWindow`.
 */
export const FETCH_MARGIN_HOURS = 1;

export type CallServerFn = <T>(name: string, ...args: unknown[]) => Promise<T>;
export type ObserveResize = (target: Element, onResize: () => void) => () => void;

export interface BootMounts {
  dial?: Element | null;
  board?: Element | null;
  panel?: Element | null;
  bar?: Element | null;
  status?: Element | null;
  display?: Element | null;
}

export interface OverrideLayers {
  scale: [string | undefined, string | null];
  durations: [string | undefined, string | null];
  times: [string | undefined, string | null];
  timeFormat: [string | undefined, string | null];
  lang: [string | undefined, string | null];
  showDate: [string | undefined, string | null];
  agendaSide: [string | undefined, string | null];
  agendaMode: [string | undefined, string | null];
  panel: [string | undefined, string | null];
  labels: [string | undefined, string | null];
  locus: [string | undefined, string | null];
}

export function readOverrideLayers(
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
    lang: [el?.dataset["lang"], query.get("lang")],
    showDate: [el?.dataset["showDate"], query.get("showDate")],
    agendaSide: [el?.dataset["agendaSide"], query.get("agendaSide")],
    agendaMode: [el?.dataset["agendaMode"], query.get("agendaMode")],
    panel: [el?.dataset["panel"], query.get("panel")],
    labels: [el?.dataset["labels"], query.get("labels")],
    locus: [el?.dataset["locus"], query.get("locus")],
  };
}

export interface BootDependencies {
  mounts?: BootMounts;
  now?: TimeSource;
  clockPin?: ClockPin | null;
  panelPermitted?: boolean;
  overrides?: OverrideLayers;
  callServer?: CallServerFn;
  setInterval?: (fn: () => void, ms: number) => number;
  clearInterval?: (id: number) => void;
  setTimeout?: (fn: () => void, ms: number) => number;
  clearTimeout?: (id: number) => void;
  requestAnimationFrame?: (fn: (ts: number) => void) => number;
  cancelAnimationFrame?: (id: number) => void;
  observeResize?: ObserveResize;
  locationSearch?: string | (() => string);
  replaceUrl?: (nextSearch: string) => void;
  clientWidth?: () => number;
  reducedMotion?: () => boolean;
  getAudioContext?: () => AudioContext;
}

export interface BootHandle {
  preferences: PreferenceStore;
  stop(): void;
}

export interface DisplayPreferencesOptions {
  callServer?: CallServerFn;
  schedule?: (run: () => void, delayMs: number) => () => void;
  onWriteAbandoned?: (count: number) => void;
}

export interface TrackBoardLayoutOptions {
  board: Element;
  mount: Element;
  panelHost: Element | null;
  statusLine: Element | null;
  clock: AnalogClockHandle;
  panel: AgendaPanelHandle | null;
  panelPermitted: boolean;
  clientWidth?: () => number;
  observeResize?: ObserveResize;
  onLayoutChange?: () => void;
}

export interface BoardLayoutController {
  apply: () => void;
  setPanelPermitted: (permitted: boolean) => void;
  stop: () => void;
}

/** google.script.run is callback-based; everything downstream wants to await. */
export function callServer<T>(name: string, ...args: unknown[]): Promise<T> {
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

/**
 * Which scale the dial opens on — the URL first, then what the teacher last pressed.
 *
 * The templated attribute beats the page's own query string because on the deployed app
 * `window.location` is the sandbox iframe's rather than the parent URL `doGet` templated.
 * `parseDialScaleId` is deliberately not used so unrecognised values fall through to the store.
 */
export function chosenScale(
  mount: Element,
  preferences: PreferenceStore,
  search = window.location.search
): DialScaleId {
  const templated = mount instanceof HTMLElement ? mount.dataset["scale"] : undefined;
  const query = new URLSearchParams(search).get("scale");

  return resolveOverride(PREFERENCES.dialScale, [templated, query], preferences.get().dialScale);
}

/**
 * Write a parameter choice onto both the mount element and the page's query string via
 * `replaceUrl`. Wrapped so a sandbox without `allow-same-origin` cannot break the display.
 */
function recordMountParam(
  mount: Element,
  datasetKey: string,
  param: string,
  value: string,
  readSearch: () => string,
  replaceUrl: (nextSearch: string) => void
): void {
  if (mount instanceof HTMLElement) mount.dataset[datasetKey] = value;

  try {
    replaceUrl(withQueryParam(readSearch(), param, value));
  } catch (error) {
    console.warn(`${param} not written to the URL — ${(error as Error).message}`);
  }
}

function clearMountParams(
  mount: Element,
  entries: readonly { datasetKey: string; param: string }[],
  readSearch: () => string,
  replaceUrl: (nextSearch: string) => void
): void {
  const paramsToDrop: string[] = [];
  const currentQuery = new URLSearchParams(readSearch());

  for (const { datasetKey, param } of entries) {
    if (mount instanceof HTMLElement && mount.dataset[datasetKey] !== undefined) {
      delete mount.dataset[datasetKey];
    }
    if (currentQuery.has(param)) {
      paramsToDrop.push(param);
    }
  }

  if (paramsToDrop.length === 0) return;

  try {
    replaceUrl(withoutQueryParams(readSearch(), paramsToDrop));
  } catch (error) {
    console.warn(`${paramsToDrop.join(", ")} not cleared from the URL — ${(error as Error).message}`);
  }
}

/** Resolves `showEventDurations` (#178) over `?durations=1|0`, templated attribute ahead of query. */
export function chosenDurations(
  mount: Element,
  preferences: PreferenceStore,
  search = window.location.search
): boolean {
  const templated = mount instanceof HTMLElement ? mount.dataset["durations"] : undefined;
  const query = new URLSearchParams(search).get("durations");

  return resolveOverride(
    PREFERENCES.showEventDurations,
    [templated, query],
    preferences.get().showEventDurations
  );
}

/** Resolves `timeFormat` (#169) with the same four-layer precedence as `chosenDurations`. */
export function chosenTimeFormat(
  mount: Element | null,
  stored: TimeFormat,
  search = window.location.search
): TimeFormat {
  const templated = mount instanceof HTMLElement ? mount.dataset["timeFormat"] : undefined;
  const query = new URLSearchParams(search).get("timeFormat");

  return resolveOverride(PREFERENCES.timeFormat, [templated, query], stored);
}

/**
 * Resolves `showAgendaPanel` (#214) over `?panel=1|0` with the same four-layer precedence as
 * `chosenDurations`. `true` still means "where the board fits", gated by `resolvePanelLayout`.
 */
export function chosenShowAgendaPanel(
  mount: Element | null,
  stored: boolean,
  search = window.location.search
): boolean {
  const templated = mount instanceof HTMLElement ? mount.dataset["panel"] : undefined;
  const query = new URLSearchParams(search).get("panel");

  return resolveOverride(PREFERENCES.showAgendaPanel, [templated, query], stored);
}

/** Resolves `showDigitalTimes` (#241) over `?times=1|0`, independent of `chosenDurations`. */
export function chosenDigitalTimes(
  mount: Element | null,
  stored: boolean,
  search = window.location.search
): boolean {
  const templated = mount instanceof HTMLElement ? mount.dataset["times"] : undefined;
  const query = new URLSearchParams(search).get("times");

  return resolveOverride(PREFERENCES.showDigitalTimes, [templated, query], stored);
}

/** Resolves `agendaSide` (#172) with the same four-layer precedence as `chosenTimeFormat`. */
export function chosenAgendaSide(
  mount: Element | null,
  stored: AgendaSide,
  search = window.location.search
): AgendaSide {
  const templated = mount instanceof HTMLElement ? mount.dataset["agendaSide"] : undefined;
  const query = new URLSearchParams(search).get("agendaSide");

  return resolveOverride(PREFERENCES.agendaSide, [templated, query], stored);
}

function parseAgendaMode(layers: readonly (string | null | undefined)[]): AgendaMode {
  for (const raw of layers) {
    if (raw === "day" || raw === "scrolling") return raw;
  }
  return "scrolling";
}

function parseLabelPlacement(layers: readonly (string | null | undefined)[]): LabelPlacement {
  return (layers[0] || layers[1]) === "ring" ? "ring" : "sides";
}

function parseLabelLocus(
  layers: readonly (string | null | undefined)[],
  placement: LabelPlacement
): LabelLocus {
  const raw = layers[0] || layers[1] || "";
  if (raw === "wide" || raw === "clear") return raw;
  const radius = Number(raw);
  if (Number.isFinite(radius) && radius > 0 && radius <= 1000) return radius;
  return placement === "sides" ? "clear" : null;
}

/**
 * Resolves `agendaMode` (#41) from URL/template ONLY (session-only, never stored in
 * `PropertiesService`). Defaults fail-closed to `"scrolling"`.
 */
export function chosenAgendaMode(
  mount: Element | null,
  search = window.location.search
): AgendaMode {
  const templated = mount instanceof HTMLElement ? mount.dataset["agendaMode"] : undefined;
  const query = new URLSearchParams(search).get("agendaMode");
  return parseAgendaMode([templated, query]);
}

/** Resolves `#138`'s label placement (`"sides"` by default, `"ring"` when `?labels=ring`). */
export function chosenLabelPlacement(
  mount: Element,
  search = window.location.search
): LabelPlacement {
  const templated = mount instanceof HTMLElement ? mount.dataset["labels"] : undefined;
  const query = new URLSearchParams(search).get("labels");
  return parseLabelPlacement([templated, query]);
}

/** Resolves the locus radius a card sits on, in viewBox units (#138). */
export function chosenLabelLocus(
  mount: Element,
  placement: LabelPlacement,
  search = window.location.search
): LabelLocus {
  const templated = mount instanceof HTMLElement ? mount.dataset["locus"] : undefined;
  const query = new URLSearchParams(search).get("locus");
  return parseLabelLocus([templated, query], placement);
}

/**
 * Preferences as `doGet` left them, backed by single-flight server persistence (#84, #157, #167).
 */
export function displayPreferences(
  mount: Element,
  options: DisplayPreferencesOptions = {}
): PreferenceStore {
  const serverCall = options.callServer ?? callServer;

  return preferenceStore({
    wire: readPreferenceWire(mount),
    // The layer beneath the viewer's own, so a reset shows its result without a round trip (#157).
    deploymentWire: readDeploymentPreferenceWire(mount),
    save: (wire) =>
      serverCall<string>("savePreferences", wire).catch((error: Error) => {
        console.warn(`preference not saved — ${error.message}`);
        throw error;
      }),
    reset: (keysWire) =>
      serverCall<string>("resetPreferences", keysWire).catch((error: Error) => {
        console.warn(`preference not reset — ${error.message}`);
        throw error;
      }),
    schedule: options.schedule,
    onWriteAbandoned: options.onWriteAbandoned,
  });
}

/** Returns the bottom edge of `#status` when visible, or `null` when absent/hidden. */
export function visibleStatusBottom(statusLine: Element | null): number | null {
  return statusLine && !statusLine.hasAttribute("hidden")
    ? statusLine.getBoundingClientRect().bottom
    : null;
}

/** Reads `#dial`'s top padding (vertical `--label-frame`) in CSS pixels; `0` in jsdom. */
function paddingTopPx(el: Element | null): number {
  if (!el || typeof getComputedStyle !== "function") return 0;
  const top = Number.parseFloat(getComputedStyle(el).paddingTop);
  return Number.isFinite(top) ? top : 0;
}

/**
 * Returns `#dial`'s content box excluding its vertical `--label-frame` padding (#268 S1).
 * In jsdom where computed padding is empty, falls back to the full bounding rect.
 */
function dialContentBox(mount: Element): {
  top: number;
  left: number;
  width: number;
  height: number;
  bottom: number;
  right: number;
} {
  const rect = mount.getBoundingClientRect();
  if (typeof getComputedStyle !== "function") return rect;
  const style = getComputedStyle(mount);
  const padTop = Number.parseFloat(style.paddingTop);
  const padBottom = Number.parseFloat(style.paddingBottom);
  const topInset = Number.isFinite(padTop) ? padTop : 0;
  const bottomInset = Number.isFinite(padBottom) ? padBottom : 0;
  const height = Math.max(0, rect.height - topInset - bottomInset);
  return {
    top: rect.top + topInset,
    left: rect.left,
    width: rect.width,
    height,
    bottom: rect.top + topInset + height,
    right: rect.right,
  };
}

/** Measures the board's spare width in dial viewBox units (#30 item 1, #138 Q1.4, #268 S1). */
export function measureLabelMargin(
  mount: Element,
  board: Element,
  statusLine: Element | null,
  panelWidthUnits: number | null,
  viewportWidth = document.documentElement.clientWidth
): number | null {
  if (mount.hasAttribute("hidden")) return null;
  const dialBox = dialContentBox(mount);
  const boardBox = board.getBoundingClientRect();

  // Compensate for a visible #status row so card widths stay invariant across notice states.
  const stableBox = noticeFreeDialBox(dialBox, boardBox.bottom, visibleStatusBottom(statusLine));
  const panelShown = panelWidthUnits !== null;
  const available = panelShown ? boardBox.width : viewportWidth;

  return labelMarginUnits(
    stableBox,
    available,
    DIAL_VIEWBOX_SIZE,
    panelShown ? panelWidthUnits : PANEL_RESERVE_UNITS
  );
}

/**
 * Resolve the adaptive agenda panel layout (`wide` 252u, `narrow` 183u, `bottom`, or `null` hidden)
 * from `#board`'s notice-free dial-square box (#39, #174 × #169, #185, #268 S1).
 *
 * Subtracts `2 * paddingTop(mount)` (the two vertical `--label-frame` allowances owned by `#dial`)
 * regardless of whether `data-panel-mode` is currently `bottom` or side, so aspect checks stay
 * symmetric across transitions and `1920×1080` preserves `wide` (`252u`) mode.
 */
export function resolvePanelLayout(
  board: Element,
  panelHost: Element | null,
  statusLine: Element | null,
  panelPermitted: boolean,
  mount?: Element | null
): PanelModeConfig | null {
  if (!panelHost) return null;
  const boardBox = board.getBoundingClientRect();
  const stableBoard = noticeFreeDialBox(boardBox, boardBox.bottom, visibleStatusBottom(statusLine));
  const frameV = 2 * paddingTopPx(mount ?? null);
  const dialSquareBoard =
    frameV > 0 && stableBoard.height > 0
      ? { width: stableBoard.width, height: Math.max(0, stableBoard.height - frameV) }
      : stableBoard;

  return panelPermitted
    ? choosePanelMode(dialSquareBoard, DIAL_VIEWBOX_SIZE, LABEL_MARGIN_KNEE_UNITS)
    : null;
}

/** Measures the panel edge in dial viewBox coordinates for cross-SVG leader lines (#172, #268 S1). */
export function measurePanelEdgeX(
  mount: Element,
  panelHost: Element | null,
  side: ResolvedAgendaSide
): number | null {
  if (!panelHost || panelHost.hasAttribute("hidden")) return null;
  const dialBox = dialContentBox(mount);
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
 * Measures the agenda scrollport's top edge relative to `#dial`'s content origin in viewBox units
 * (#268 L1). Returns `0` when unmeasurable so jsdom tests keep scrollport-free coordinates.
 */
export function measurePanelYOffset(mount: Element, panelHost: Element | null): number {
  if (!panelHost || panelHost.hasAttribute("hidden")) return 0;
  const dialBox = dialContentBox(mount);
  const dialPx = Math.min(dialBox.width, dialBox.height);
  if (!(dialPx > 0)) return 0;
  const scrollport = panelHost.querySelector('[data-testid="agenda-scrollport"]');
  const targetBox = (scrollport ?? panelHost).getBoundingClientRect();
  if (!(targetBox.height > 0)) return 0;
  const pxPerUnit = dialPx / DIAL_VIEWBOX_SIZE;
  const dialOriginY = dialBox.top + (dialBox.height - dialPx) / 2;
  return (targetBox.top - dialOriginY) / pxPerUnit;
}

function defaultObserveResize(target: Element, onResize: () => void): () => void {
  if (typeof ResizeObserver === "function") {
    const observer = new ResizeObserver(onResize);
    observer.observe(target);
    return () => observer.disconnect();
  }
  window.addEventListener("resize", onResize);
  return () => window.removeEventListener("resize", onResize);
}

/**
 * Grant the labels' margin and settle the panel's column, now and whenever `#board` changes size.
 * Observes `#board` rather than `#panel` so toggling `#panel` or switching widths never flaps.
 */
export function trackBoardLayout({
  board,
  mount,
  panelHost,
  statusLine,
  clock,
  panel,
  panelPermitted,
  clientWidth = () => document.documentElement.clientWidth,
  observeResize = defaultObserveResize,
  onLayoutChange,
}: TrackBoardLayoutOptions): BoardLayoutController {
  let currentPanelPermitted = panelPermitted;

  const apply = (): void => {
    const layout = resolvePanelLayout(board, panelHost, statusLine, currentPanelPermitted, mount);
    const shown = layout !== null;
    if (board instanceof HTMLElement) {
      const nextMode = layout?.mode ?? "";
      if (board.dataset["panelMode"] !== nextMode) {
        board.dataset["panelMode"] = nextMode;
      }
    }
    if (panelHost instanceof HTMLElement) {
      if (layout && layout.mode !== "bottom") {
        const nextUnits = String(layout.widthUnits);
        if (panelHost.style.getPropertyValue("--panel-units") !== nextUnits) {
          panelHost.style.setProperty("--panel-units", nextUnits);
        }
        const boardBox = board.getBoundingClientRect();
        const dialSquarePx = Math.max(
          0,
          Math.min(boardBox.width, boardBox.height - 2 * paddingTopPx(mount))
        );
        if (dialSquarePx > 0) {
          const panelWidthPx = (dialSquarePx * layout.widthUnits) / DIAL_VIEWBOX_SIZE;
          const nextWidthPx = `${panelWidthPx.toFixed(2)}px`;
          if (panelHost.style.getPropertyValue("--panel-width-px") !== nextWidthPx) {
            panelHost.style.setProperty("--panel-width-px", nextWidthPx);
          }
        }
      } else {
        panelHost.style.removeProperty("--panel-units");
        panelHost.style.removeProperty("--panel-width-px");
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
          layout ? (layout.mode === "bottom" ? 0 : layout.widthUnits) : null,
          clientWidth()
        )
      );
      onLayoutChange?.();
    }
  };

  apply();
  const stop = observeResize(board, apply);
  return {
    apply,
    setPanelPermitted(permitted: boolean): void {
      if (permitted === currentPanelPermitted) return;
      currentPanelPermitted = permitted;
      apply();
    },
    stop,
  };
}

/**
 * Mounts the dial, panel, teacher bar, and timer view, and drives tick/poll/resize loops.
 * Returns `null` when `#dial` is absent.
 */
export function bootDisplay(deps: BootDependencies = {}): BootHandle | null {
  const mounts = deps.mounts ?? {};
  const rawDial = "dial" in mounts ? (mounts.dial ?? null) : document.querySelector("#dial");
  if (!rawDial) return null;
  const dial: Element = rawDial;

  const statusLine =
    "status" in mounts ? (mounts.status ?? null) : document.querySelector("#status");
  const panelHost = "panel" in mounts ? (mounts.panel ?? null) : document.querySelector("#panel");
  const barHost = "bar" in mounts ? (mounts.bar ?? null) : document.querySelector("#bar");
  const board = "board" in mounts ? (mounts.board ?? null) : document.querySelector("#board");
  const displayRoot =
    "display" in mounts ? (mounts.display ?? null) : document.querySelector("#display");

  const readSearch: () => string =
    typeof deps.locationSearch === "function"
      ? deps.locationSearch
      : deps.locationSearch !== undefined
        ? () => deps.locationSearch as string
        : () => window.location.search;
  const replaceUrl =
    deps.replaceUrl ??
    ((nextSearch: string) => {
      const target = nextSearch === "" ? window.location.pathname : nextSearch;
      window.history.replaceState(window.history.state, "", target + window.location.hash);
    });

  const setIntervalFn =
    deps.setInterval ?? ((fn: () => void, ms: number) => window.setInterval(fn, ms));
  const clearIntervalFn =
    deps.clearInterval ?? ((id: number) => window.clearInterval(id));
  const setTimeoutFn =
    deps.setTimeout ?? ((fn: () => void, ms: number) => window.setTimeout(fn, ms));
  const clearTimeoutFn =
    deps.clearTimeout ?? ((id: number) => window.clearTimeout(id));
  const requestAnimationFrameFn =
    deps.requestAnimationFrame ??
    (typeof window.requestAnimationFrame === "function"
      ? (fn: (ts: number) => void) => window.requestAnimationFrame(fn)
      : null);
  const cancelAnimationFrameFn =
    deps.cancelAnimationFrame ??
    (typeof window.cancelAnimationFrame === "function"
      ? (id: number) => window.cancelAnimationFrame(id)
      : null);
  const callServerFn = deps.callServer ?? callServer;
  const clientWidthFn = deps.clientWidth ?? (() => document.documentElement.clientWidth);
  const reducedMotionFn = deps.reducedMotion ?? prefersReducedMotion;

  const clockPin =
    deps.clockPin !== undefined
      ? deps.clockPin
      : readClockPin(dial instanceof HTMLElement ? dial : null, readSearch(), new Date());
  const realNow: TimeSource = deps.now ?? createTimeSource(clockPin);

  const initialPreviewUi =
    clockPin !== null && new URLSearchParams(readSearch()).get("previewUi") === "1";
  let previewDate: Date | null =
    initialPreviewUi && clockPin !== null ? new Date(clockPin.origin.getTime()) : null;
  let previewIdleTimerId: number | null = null;
  let fetchGeneration = 0;

  // Swappable display clock (#277): schedule/dial/agenda read `displayNow()`, while active timers
  // and fetch-freshness timestamps strictly read `realNow()`.
  const displayNow: TimeSource = () =>
    previewDate !== null ? new Date(previewDate.getTime()) : realNow();

  let disposed = false;
  let notices: string[] = [];
  let baseStatusText: string | null = null;
  let transientNotice: string | null = null;
  let transientNoticeTimer: number | null = null;
  const pendingPreferenceTimers = new Set<number>();
  let tickIntervalId: number | null = null;
  let pollIntervalId: number | null = null;
  let expiryChimeIntervalId: number | null = null;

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
    if (disposed) return;
    if (transientNoticeTimer !== null) {
      clearTimeoutFn(transientNoticeTimer);
      transientNoticeTimer = null;
    }
    transientNotice = text;
    renderStatusLine();
    transientNoticeTimer = setTimeoutFn(() => {
      transientNoticeTimer = null;
      transientNotice = null;
      renderStatusLine();
    }, ABANDONED_WRITE_NOTICE_MS);
  }

  const schedulePreferenceDeadline = (run: () => void, delayMs: number): (() => void) => {
    const id = setTimeoutFn(() => {
      pendingPreferenceTimers.delete(id);
      if (!disposed) run();
    }, delayMs);
    pendingPreferenceTimers.add(id);
    return () => {
      pendingPreferenceTimers.delete(id);
      clearTimeoutFn(id);
    };
  };

  const preferences = displayPreferences(dial, {
    callServer: callServerFn,
    schedule: schedulePreferenceDeadline,
    onWriteAbandoned: () => showTransientStatusNotice(ABANDONED_WRITE_NOTICE),
  });

  const overrides = deps.overrides ?? readOverrideLayers(dial, readSearch());
  const stored = preferences.get();
  let currentScale = resolveOverride(PREFERENCES.dialScale, overrides.scale, stored.dialScale);
  let currentShowSeconds = stored.showSeconds;
  let currentShowDurations = resolveOverride(
    PREFERENCES.showEventDurations,
    overrides.durations,
    stored.showEventDurations
  );
  let currentShowDigitalTimes = resolveOverride(
    PREFERENCES.showDigitalTimes,
    overrides.times,
    stored.showDigitalTimes
  );
  let currentTimeFormat = resolveOverride(
    PREFERENCES.timeFormat,
    overrides.timeFormat,
    stored.timeFormat
  );
  let currentLocale = resolveOverride(PREFERENCES.locale, overrides.lang, stored.locale);
  let currentShowDate = resolveOverride(
    PREFERENCES.showDate,
    overrides.showDate,
    stored.showDate
  );
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = localeToBcp47(currentLocale);
  }
  let currentPanelPermitted =
    deps.panelPermitted ??
    resolveOverride(PREFERENCES.showAgendaPanel, overrides.panel, stored.showAgendaPanel);

  notices = clockPin
    ? [describeClockPin(clockPin, new Date(), currentTimeFormat, currentLocale)]
    : [];
  let currentAgendaSidePreference = resolveOverride(
    PREFERENCES.agendaSide,
    overrides.agendaSide,
    stored.agendaSide
  );
  let currentAgendaMode: AgendaMode = parseAgendaMode(overrides.agendaMode);
  let currentAgendaSide: ResolvedAgendaSide =
    currentAgendaSidePreference === "left" ? "left" : "right";
  let currentEvents: ClockEventInput[] = [];

  // One read for the whole load so dial, panel, and demo fixture anchor agree on the instant (#152).
  const loadedAt = displayNow();
  let lastTickAt = loadedAt;
  let lastAgendaMinute = Math.floor(loadedAt.getTime() / 60_000);
  let lastAgendaNamesKey = "";

  let panel: AgendaPanelHandle | null = null;

  // Gated on the panel host's visible `hidden` attribute so hidden columns never suppress labels (#172).
  const panelAnchors = (): ReadonlyMap<string, AgendaCardAnchor> | null =>
    panel && panelHost && !panelHost.hasAttribute("hidden") ? panel.cardAnchors() : null;

  const labelPlacement: LabelPlacement = parseLabelPlacement(overrides.labels);
  const labelLocus: LabelLocus = parseLabelLocus(overrides.locus, labelPlacement);
  const clock = analogClock({
    events: [],
    showSeconds: effectiveShowSeconds(currentShowSeconds, undefined),
    time: loadedAt,
    scale: currentScale,
    showDurations: currentShowDurations,
    timeFormat: currentTimeFormat,
    locale: currentLocale,
    panelAnchors,
    agendaSide: currentAgendaSide,
    panelEdgeX: null,
    labelPlacement,
    labelLocus,
    showElapsedFloatingLabels: currentAgendaMode === "day",
    interactive: true,
    hasHeader: currentShowDate || previewDate !== null,
  });
  dial.append(clock.element);

  let dialHeaderHandle: DialHeaderHandle | null = null;

  function syncDialHeader(at: Date): void {
    const hasHeader = currentShowDate || previewDate !== null;
    clock.setHasHeader(hasHeader);
    dialHeaderHandle?.update({
      date: at,
      showDate: currentShowDate,
      previewActive: previewDate !== null,
      locale: currentLocale,
      timeFormat: currentTimeFormat,
    });
  }

  const timerHost = document.createElement("div");
  timerHost.id = "timer-view";
  timerHost.toggleAttribute("hidden", true);
  if (board) {
    board.insertBefore(timerHost, dial.nextSibling);
  } else {
    dial.parentElement?.insertBefore(timerHost, dial.nextSibling);
  }

  function syncClockAgendaLayout(side: ResolvedAgendaSide): void {
    const isBottom = board instanceof HTMLElement && board.dataset["panelMode"] === "bottom";
    clock.setAgendaLayout(
      side,
      isBottom ? null : measurePanelEdgeX(dial, panelHost, side),
      isBottom ? 0 : measurePanelYOffset(dial, panelHost)
    );
  }

  panel = panelHost
    ? agendaPanel({
        events: [],
        time: loadedAt,
        showDurations: currentShowDurations,
        showDigitalTimes: currentShowDigitalTimes,
        timeFormat: currentTimeFormat,
        locale: currentLocale,
        agendaSide: currentAgendaSide,
        agendaMode: currentAgendaMode,
        interactive: true,
        onScroll: () => {
          if (disposed) return;
          if (board instanceof HTMLElement && board.dataset["panelMode"] === "bottom") return;
          syncClockAgendaLayout(currentAgendaSide);
          clock.refreshLeaders();
        },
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
      preference: currentAgendaSidePreference,
      currentSide: currentAgendaSide,
      upcomingAngles,
    });
    currentAgendaSide = nextSide;
    panel?.setAgendaSide(nextSide);
    if (board instanceof HTMLElement && board.dataset["agendaSide"] !== nextSide) {
      board.dataset["agendaSide"] = nextSide;
    }
    syncClockAgendaLayout(nextSide);
  }

  function applyEvents(events: ClockEventInput[], at: Date): void {
    currentEvents = events;
    // Panel first so the dial's suppression pass reads current card anchors (#172).
    panel?.setEvents(events);
    lastAgendaNamesKey = panel ? panelNamedKey(panel.namedIds()) : "";
    updateAgendaSide(at);
    clock.setEvents(events);
  }

  // After the append, so the box being measured is the one the drawing is laid out in.
  const boardLayout = trackBoardLayout({
    board: board ?? dial,
    mount: dial,
    panelHost,
    statusLine,
    clock,
    panel,
    panelPermitted: currentPanelPermitted,
    clientWidth: clientWidthFn,
    observeResize: deps.observeResize,
    onLayoutChange: () => {
      updateAgendaSide(lastTickAt);
    },
  });

  interface ActiveTimerSettings {
    style: TimerStyle;
    direction: TimerDirection;
    showDigital: boolean;
    muted: boolean;
    accentColor?: string;
    resolvedAccent?: ResolvedTimerAccent;
  }

  let barHandle: TeacherBarHandle | null = null;
  let drawerHandle: SideDrawerHandle | null = null;
  let syncControlHandle: SyncCalendarControlHandle | null = null;
  let manualSync: { generation: number; promise: Promise<void> } | null = null;
  let previewControlsHandle: PreviewControlsHandle | null = null;
  let lastSyncedAt: Date | null = null;
  let triggerManualSync = (): void => undefined;
  let activeTimer: TimerState | null = null;
  let activeTimerSettings: ActiveTimerSettings = {
    style: preferences.get().timerStyle,
    direction: preferences.get().timerDirection,
    showDigital: preferences.get().timerShowDigital,
    muted: preferences.get().timerMuted,
  };
  let currentView: TeacherBarTimerView = "clock";
  let timerFaceHandle: TimerFaceHandle | null = null;
  let timerAnimFrameId: number | null = null;
  let lastSyncedBarKey = "";
  let popoverHandle: TimerSetupPopoverHandle | null = null;
  let popoverContext: "toolbar" | "event-details" | null = null;
  let detachOutsideClick: (() => void) | null = null;
  let clearDialogBackdrop: HTMLElement | null = null;
  let clearDialogHandle: TimerClearConfirmDialogHandle | null = null;
  let detailsHandle: EventDetailsCardHandle | null = null;
  let detailsPreviousFocus: Element | null = null;

  const showingFixture = dial instanceof HTMLElement && dial.dataset["demo"] === "1";
  const persistActiveTimerEnabled = !showingFixture && clockPin === null;
  let timerPersistInFlight = false;
  let queuedTimerPersistWire: string | null = null;
  let detachResumeAudioUnlock: (() => void) | null = null;

  function clearResumeAudioUnlock(): void {
    if (detachResumeAudioUnlock) {
      detachResumeAudioUnlock();
      detachResumeAudioUnlock = null;
    }
  }

  function armResumeAudioUnlock(): void {
    clearResumeAudioUnlock();
    if (activeTimerSettings.muted) return;
    const onGesture = (): void => {
      clearResumeAudioUnlock();
      unlockTimerAudio(activeTimerSettings.muted);
    };
    document.addEventListener("pointerdown", onGesture, { once: true });
    document.addEventListener("keydown", onGesture, { once: true });
    detachResumeAudioUnlock = () => {
      document.removeEventListener("pointerdown", onGesture);
      document.removeEventListener("keydown", onGesture);
    };
  }

  function drainTimerPersistQueue(): void {
    if (disposed || timerPersistInFlight || queuedTimerPersistWire === null) return;
    const wire = queuedTimerPersistWire;
    queuedTimerPersistWire = null;
    timerPersistInFlight = true;
    let req: Promise<string>;
    try {
      req =
        wire === ""
          ? callServerFn<string>("clearActiveTimer")
          : callServerFn<string>("saveActiveTimer", wire);
    } catch (error) {
      console.warn(`active timer persistence failed — ${(error as Error).message}`);
      timerPersistInFlight = false;
      drainTimerPersistQueue();
      return;
    }
    req
      .catch((error: Error) => {
        console.warn(`active timer persistence failed — ${error.message}`);
      })
      .finally(() => {
        timerPersistInFlight = false;
        drainTimerPersistQueue();
      });
  }

  function persistTimerWire(wire: string): void {
    if (!persistActiveTimerEnabled) return;
    queuedTimerPersistWire = wire;
    drainTimerPersistQueue();
  }

  function persistTimerState(state: TimerState | null): void {
    if (!state || (state.status !== "running" && state.status !== "paused")) {
      persistTimerWire("");
      return;
    }
    const payload: PersistedActiveTimer = {
      status: state.status,
      durationSeconds: state.durationSeconds,
      bankedMs: Math.round(state.bankedSeconds * 1000),
      startedAtMs: state.segmentStartedAt ? state.segmentStartedAt.getTime() : null,
      accentColor: activeTimerSettings.accentColor,
    };
    persistTimerWire(encodeActiveTimer(payload));
  }

  function restoreTimerState(record: PersistedActiveTimer): TimerState {
    const bankedSeconds = record.bankedMs / 1000;
    const segmentStartedAt =
      record.status === "running" && record.startedAtMs !== null
        ? new Date(record.startedAtMs)
        : null;
    const elapsedInBand = ((bankedSeconds % 60) + 60) % 60;
    const startedSecOfMin = segmentStartedAt
      ? segmentStartedAt.getSeconds() + segmentStartedAt.getMilliseconds() / 1000
      : 0;
    const seamDegrees = (((startedSecOfMin - elapsedInBand) * 6) % 360 + 360) % 360;
    return {
      status: record.status,
      completionReason: null,
      durationSeconds: record.durationSeconds,
      bankedSeconds,
      segmentStartedAt,
      seamDegrees,
    };
  }

  function stopTimerAnimation(): void {
    if (timerAnimFrameId !== null) {
      cancelAnimationFrameFn?.(timerAnimFrameId);
      timerAnimFrameId = null;
    }
  }

  function advanceActiveTimer(at: Date): void {
    if (!activeTimer) return;
    const prev = activeTimer;
    const next = tick(prev, at);
    activeTimer = next;
    if (shouldPlayCompletionCue(prev, next)) {
      clearResumeAudioUnlock();
      persistTimerWire("");
      startExpiryChimeRepeat();
      if (currentView !== "timer") {
        setDisplayView("timer");
      }
    }
    updateTimerFace(at);
    syncTimerBar(at);
    if (activeTimer.status !== "running") {
      stopTimerAnimation();
    }
  }

  function shouldAnimateTimer(): boolean {
    if (disposed || !requestAnimationFrameFn) return false;
    if (!activeTimer || activeTimer.status !== "running" || currentView !== "timer") return false;
    if (reducedMotionFn()) return false;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return false;
    return true;
  }

  function syncTimerAnimation(): void {
    if (!shouldAnimateTimer() || !requestAnimationFrameFn) {
      stopTimerAnimation();
      return;
    }
    if (timerAnimFrameId !== null) return;
    const step = (): void => {
      timerAnimFrameId = null;
      if (!shouldAnimateTimer()) return;
      advanceActiveTimer(realNow());
      if (shouldAnimateTimer()) {
        timerAnimFrameId = requestAnimationFrameFn(step);
      }
    };
    timerAnimFrameId = requestAnimationFrameFn(step);
  }

  const handleVisibilityChange = (): void => {
    syncTimerAnimation();
  };
  if (requestAnimationFrameFn) {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }

  function setDisplayView(nextView: TeacherBarTimerView): void {
    currentView = nextView;
    const showTimer = nextView === "timer" && activeTimer !== null;
    dial.toggleAttribute("hidden", showTimer);
    timerHost.toggleAttribute("hidden", !showTimer);
    if (!showTimer) {
      boardLayout.apply();
    }
    syncTimerAnimation();
  }

  function syncTimerBar(at: Date): void {
    if (!barHandle) return;
    if (!activeTimer) {
      if (lastSyncedBarKey !== "idle") {
        lastSyncedBarKey = "idle";
        barHandle.setTimerState({ active: false });
      }
      return;
    }
    const expired = isTimerExpired(activeTimer);
    const paused = activeTimer.status === "paused";
    const remainingText = expired
      ? "00:00"
      : formatTimerPillReadout(remainingSeconds(activeTimer, at));
    const resolvedAccent = activeTimerSettings.resolvedAccent ?? null;
    const nextKey = `${currentView}|${expired ? 1 : 0}|${paused ? 1 : 0}|${remainingText}|${resolvedAccent?.accent ?? ""}`;
    if (nextKey === lastSyncedBarKey) return;
    lastSyncedBarKey = nextKey;
    barHandle.setTimerState({
      active: true,
      remainingText,
      view: currentView,
      expired,
      paused,
      accentColor: resolvedAccent?.accent,
      accentLight: resolvedAccent?.light,
      accentForeground: resolvedAccent?.foreground,
    });
  }

  function resolveAudioContext(): AudioContext | null {
    if (deps.getAudioContext) return deps.getAudioContext();
    if (typeof AudioContext === "undefined") return null;
    return getCompletionAudioContext();
  }

  function unlockTimerAudio(muted: boolean): void {
    if (muted) return;
    try {
      resolveAudioContext();
    } catch {
      // Audio unavailable or blocked — timer state machine must still proceed.
    }
  }

  function playTimerCompletionChime(muted: boolean): void {
    if (muted) return;
    try {
      const ctx = resolveAudioContext();
      if (ctx) playCompletionCue(ctx, { muted: false });
    } catch {
      // Visual blue expired state remains visible even if audio fails.
    }
  }

  function stopExpiryChimeRepeat(): void {
    if (expiryChimeIntervalId !== null) {
      clearIntervalFn(expiryChimeIntervalId);
      expiryChimeIntervalId = null;
    }
  }

  function isTimerExpired(state: TimerState | null): boolean {
    return state !== null && state.status === "finished" && state.completionReason === "expired";
  }

  function startExpiryChimeRepeat(): void {
    stopExpiryChimeRepeat();
    if (disposed || activeTimerSettings.muted || !isTimerExpired(activeTimer)) return;
    playTimerCompletionChime(false);
    expiryChimeIntervalId = setIntervalFn(() => {
      if (disposed || activeTimerSettings.muted || !isTimerExpired(activeTimer)) {
        stopExpiryChimeRepeat();
        return;
      }
      playTimerCompletionChime(false);
    }, EXPIRY_CHIME_REPEAT_MS);
  }

  function updateTimerFace(at: Date): void {
    if (!activeTimer) return;
    const snapshot = {
      state: activeTimer,
      now: at,
      style: activeTimerSettings.style,
      direction: activeTimerSettings.direction,
      showDigital: activeTimerSettings.showDigital,
      accentColor: activeTimerSettings.accentColor,
      locale: currentLocale,
    };
    if (!timerFaceHandle) {
      timerFaceHandle = timerFace({
        ...snapshot,
        onPause: () => {
          if (!activeTimer) return;
          const instant = realNow();
          activeTimer = pauseTimer(activeTimer, instant);
          persistTimerState(activeTimer);
          stopTimerAnimation();
          updateTimerFace(instant);
          syncTimerBar(instant);
        },
        onResume: () => {
          if (!activeTimer) return;
          clearResumeAudioUnlock();
          const instant = realNow();
          activeTimer = resumeTimer(activeTimer, instant);
          persistTimerState(activeTimer);
          updateTimerFace(instant);
          syncTimerBar(instant);
          syncTimerAnimation();
        },
        onRestart: () => {
          if (!activeTimer) return;
          clearResumeAudioUnlock();
          stopExpiryChimeRepeat();
          unlockTimerAudio(activeTimerSettings.muted);
          const instant = realNow();
          activeTimer = restartTimer(activeTimer, instant);
          persistTimerState(activeTimer);
          updateTimerFace(instant);
          syncTimerBar(instant);
          syncTimerAnimation();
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

  function closePopover(restoreEventOptionsFocus = false): void {
    const prevContext = popoverContext;
    popoverContext = null;
    if (detachOutsideClick) {
      detachOutsideClick();
      detachOutsideClick = null;
    }
    if (popoverHandle) {
      popoverHandle.destroy();
      popoverHandle.element.remove();
      popoverHandle = null;
    }
    if (prevContext === "event-details") {
      detailsHandle?.setTimerOptionsExpanded(false);
      if (restoreEventOptionsFocus) {
        const trigger = detailsHandle?.element.querySelector(
          '[data-testid="event-details-timer-options"]'
        );
        if (trigger instanceof HTMLElement) trigger.focus();
      }
    } else {
      barHandle?.setTimerPopoverOpen(false);
    }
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

  function closeEventDetails(): void {
    if (popoverContext === "event-details") {
      closePopover(false);
    }
    if (detailsHandle) {
      detailsHandle.destroy();
      detailsHandle.element.remove();
      detailsHandle = null;
    }
    const prev = detailsPreviousFocus;
    detailsPreviousFocus = null;
    if (prev && prev.isConnected && "focus" in prev && typeof (prev as HTMLElement).focus === "function") {
      (prev as HTMLElement).focus();
    }
  }

  function startTimerWithSettings(
    durationSeconds: number,
    settings: ActiveTimerSettings
  ): void {
    clearResumeAudioUnlock();
    stopExpiryChimeRepeat();
    unlockTimerAudio(settings.muted);
    activeTimerSettings = {
      ...settings,
      resolvedAccent: settings.accentColor ? resolveTimerAccent(settings.accentColor) : undefined,
    };
    const startInstant = realNow();
    activeTimer = startTimer(durationSeconds, startInstant);
    persistTimerState(activeTimer);
    closePopover(false);
    closeClearConfirmDialog();
    closeEventDetails();
    updateTimerFace(startInstant);
    setDisplayView("timer");
    syncTimerBar(startInstant);
  }

  function startTimerForDuration(durationSeconds: number, accentColor?: string): void {
    const prefs = preferences.get();
    startTimerWithSettings(durationSeconds, {
      style: prefs.timerStyle,
      direction: prefs.timerDirection,
      showDigital: prefs.timerShowDigital,
      muted: prefs.timerMuted,
      accentColor,
    });
  }

  function openTimerConfirmDialog(params: {
    title?: string;
    description?: string;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm(): void;
  }): void {
    if (clearDialogHandle) return;
    drawerHandle?.close({ restoreFocus: false });
    const backdrop = document.createElement("div");
    backdrop.className = "timer-clear-backdrop";
    backdrop.dataset["testid"] = "timer-clear-backdrop";
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeClearConfirmDialog();
    });

    const dialog = timerClearConfirmDialog({
      ...params,
      onCancel: closeClearConfirmDialog,
    });
    backdrop.append(dialog.element);
    (displayRoot ?? document.body).append(backdrop);
    clearDialogBackdrop = backdrop;
    clearDialogHandle = dialog;
  }

  function openReplaceTimerConfirm(
    event: ClockEventInput,
    options?: { durationSeconds?: number; settings?: ActiveTimerSettings }
  ): void {
    const eventColor = parseEventTitle(event.title, event.fallbackColor).color;
    openTimerConfirmDialog({
      title: "Replace Active Timer?",
      description: "Start a new timer until this event ends? The current timer will be replaced.",
      confirmLabel: "Replace Timer",
      cancelLabel: "Keep Current",
      onConfirm: () => {
        if (options?.settings && options.durationSeconds !== undefined) {
          startTimerWithSettings(options.durationSeconds, {
            ...options.settings,
            accentColor: eventColor,
          });
          return;
        }
        const freshRemaining = computeEventRemainingSeconds(event, displayNow());
        if (freshRemaining <= 0) {
          closeClearConfirmDialog();
          detailsHandle?.update(displayNow());
          return;
        }
        startTimerForDuration(freshRemaining, eventColor);
      },
    });
  }

  function openEventTimerOptionsPopover(event: ClockEventInput, remainingSec: number): void {
    if (popoverHandle && popoverContext === "event-details") {
      closePopover(true);
      return;
    }
    closePopover(false);
    const prefs = preferences.get();
    const eventColor = parseEventTitle(event.title, event.fallbackColor).color;

    const popover = timerSetupPopover({
      initial: {
        durationSeconds: remainingSec,
        style: prefs.timerStyle,
        direction: prefs.timerDirection,
        showDigital: prefs.timerShowDigital,
        muted: prefs.timerMuted,
      },
      minDurationSeconds: 1,
      onStart: (settings) => {
        unlockTimerAudio(settings.muted);
        preferences.set({
          timerStyle: settings.style,
          timerDirection: settings.direction,
          timerShowDigital: settings.showDigital,
          timerMuted: settings.muted,
        });
        const nextSettings: ActiveTimerSettings = {
          style: settings.style,
          direction: settings.direction,
          showDigital: settings.showDigital,
          muted: settings.muted,
          accentColor: eventColor,
        };
        if (activeTimer && activeTimer.status !== "finished") {
          closePopover(false);
          openReplaceTimerConfirm(event, {
            durationSeconds: settings.durationSeconds,
            settings: nextSettings,
          });
          return;
        }
        startTimerWithSettings(settings.durationSeconds, nextSettings);
      },
      onClose: () => closePopover(true),
    });

    popover.element.dataset["popoverContext"] = "event-details";
    (displayRoot ?? document.body).append(popover.element);
    popoverHandle = popover;
    popoverContext = "event-details";
    detailsHandle?.setTimerOptionsExpanded(true);

    const onDocumentClick = (clickEvent: MouseEvent): void => {
      const target = clickEvent.target;
      if (!(target instanceof Node)) return;
      if (popover.element.contains(target)) return;
      const optionsBtn = detailsHandle?.element.querySelector(
        '[data-testid="event-details-timer-options"]'
      );
      if (optionsBtn && optionsBtn.contains(target)) return;
      closePopover(true);
    };
    document.addEventListener("click", onDocumentClick);
    detachOutsideClick = () => {
      document.removeEventListener("click", onDocumentClick);
    };
  }

  function openEventDetails(eventId: string): void {
    const event = currentEvents.find((item) => item.id === eventId);
    if (!event) return;
    drawerHandle?.close({ restoreFocus: false });
    closePopover(false);
    closeEventDetails();
    detailsPreviousFocus = document.activeElement instanceof Element ? document.activeElement : null;
    const eventColor = parseEventTitle(event.title, event.fallbackColor).color;

    const handle = eventDetailsCard({
      event,
      now: displayNow(),
      today: realNow(),
      timeFormat: currentTimeFormat,
      locale: currentLocale,
      isTopmost: () => clearDialogHandle === null && popoverHandle === null,
      onStartTimerUntilEnd: (remainingSec) => {
        if (activeTimer && activeTimer.status !== "finished") {
          openReplaceTimerConfirm(event);
          return;
        }
        startTimerForDuration(remainingSec, eventColor);
      },
      onOpenTimerOptions: (remainingSec) => {
        openEventTimerOptionsPopover(event, remainingSec);
      },
      onClose: closeEventDetails,
    });
    (displayRoot ?? document.body).append(handle.element);
    detailsHandle = handle;
    const closeBtn = handle.element.querySelector('[data-testid="event-details-close"]');
    if (closeBtn instanceof HTMLElement) closeBtn.focus();
  }

  function handleEventTargetActivation(event: Event): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const hit = target.closest("[data-event-id]");
    const eventId = hit?.getAttribute("data-event-id");
    if (!eventId) return;
    openEventDetails(eventId);
  }

  function handleEventTargetKeyDown(event: KeyboardEvent): void {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const hit = target.closest("[data-event-id]");
    const eventId = hit?.getAttribute("data-event-id");
    if (!eventId) return;
    event.preventDefault();
    openEventDetails(eventId);
  }

  let panelPointerStart: {
    x: number;
    y: number;
    scrollTop: number;
    scrollLeft: number;
  } | null = null;
  let suppressNextPanelClick = false;

  function handlePanelPointerDown(event: PointerEvent): void {
    const sp = panelHost?.querySelector('[data-testid="agenda-scrollport"]') ?? null;
    panelPointerStart = {
      x: event.clientX,
      y: event.clientY,
      scrollTop: sp ? sp.scrollTop : 0,
      scrollLeft: sp ? sp.scrollLeft : 0,
    };
    suppressNextPanelClick = false;
  }

  function handlePanelPointerMove(event: PointerEvent): void {
    if (!panelPointerStart) return;
    const dx = event.clientX - panelPointerStart.x;
    const dy = event.clientY - panelPointerStart.y;
    if (Math.hypot(dx, dy) > 8) {
      suppressNextPanelClick = true;
    }
  }

  function handlePanelPointerCancel(): void {
    panelPointerStart = null;
    suppressNextPanelClick = false;
  }

  function handlePanelClick(event: Event): void {
    const sp = panelHost?.querySelector('[data-testid="agenda-scrollport"]') ?? null;
    const scrollMoved =
      panelPointerStart !== null &&
      sp !== null &&
      (Math.abs(sp.scrollTop - panelPointerStart.scrollTop) > 2 ||
        Math.abs(sp.scrollLeft - panelPointerStart.scrollLeft) > 2);
    const suppressed = suppressNextPanelClick || scrollMoved;
    panelPointerStart = null;
    suppressNextPanelClick = false;
    if (suppressed) return;
    handleEventTargetActivation(event);
  }

  dial.addEventListener("click", handleEventTargetActivation);
  dial.addEventListener("keydown", handleEventTargetKeyDown as EventListener);
  panelHost?.addEventListener("pointerdown", handlePanelPointerDown as EventListener);
  panelHost?.addEventListener("pointermove", handlePanelPointerMove as EventListener);
  panelHost?.addEventListener("pointercancel", handlePanelPointerCancel);
  panelHost?.addEventListener("click", handlePanelClick);
  panelHost?.addEventListener("keydown", handleEventTargetKeyDown as EventListener);

  function clearActiveTimer(): void {
    clearResumeAudioUnlock();
    stopExpiryChimeRepeat();
    stopTimerAnimation();
    closeClearConfirmDialog();
    activeTimer = null;
    activeTimerSettings = {
      ...activeTimerSettings,
      accentColor: undefined,
      resolvedAccent: undefined,
    };
    timerFaceHandle = null;
    timerHost.textContent = "";
    persistTimerWire("");
    lastSyncedBarKey = "idle";
    setDisplayView("clock");
    barHandle?.setTimerState({ active: false });
  }

  function openClearConfirmDialog(): void {
    if (!activeTimer) return;
    openTimerConfirmDialog({ onConfirm: clearActiveTimer });
  }

  function startFromPopover(settings: TimerPopoverSettings): void {
    preferences.set({
      timerDurationSeconds: settings.durationSeconds,
      timerStyle: settings.style,
      timerDirection: settings.direction,
      timerShowDigital: settings.showDigital,
      timerMuted: settings.muted,
    });
    startTimerWithSettings(settings.durationSeconds, {
      style: settings.style,
      direction: settings.direction,
      showDigital: settings.showDigital,
      muted: settings.muted,
      accentColor: undefined,
    });
  }

  function openPopover(): void {
    if (popoverHandle) return;
    drawerHandle?.close({ restoreFocus: false });
    closeEventDetails();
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
      onClose: () => closePopover(false),
    });

    (displayRoot ?? document.body).append(popover.element);
    popoverHandle = popover;
    popoverContext = "toolbar";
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
    if (isTimerExpired(activeTimer)) {
      clearActiveTimer();
      return;
    }
    const nextView: TeacherBarTimerView = currentView === "timer" ? "clock" : "timer";
    setDisplayView(nextView);
    syncTimerBar(realNow());
  }

  // Panel ticks before the dial so floating-label suppression sees current card anchors (#172).
  // Display surfaces follow `displayNow()`, while active timers always tick against `realNow()`.
  tickIntervalId = setIntervalFn(() => {
    const displayAt = displayNow();
    lastTickAt = displayAt;
    panel?.setTime(displayAt);
    const minuteNow = Math.floor(displayAt.getTime() / 60_000);
    const namesNow = panel ? panelNamedKey(panel.namedIds()) : "";
    if (minuteNow !== lastAgendaMinute || namesNow !== lastAgendaNamesKey) {
      lastAgendaMinute = minuteNow;
      lastAgendaNamesKey = namesNow;
      updateAgendaSide(displayAt);
      syncDialHeader(displayAt);
    }
    clock.setTime(displayAt);
    if (activeTimer) {
      advanceActiveTimer(realNow());
    }
    detailsHandle?.update(displayAt);
  }, TICK_INTERVAL_MS);

  let refreshFixture: (() => void) | null = null;

  function seatFixture(forScale: DialScaleId): void {
    const previewPin: ClockPin | null =
      previewDate !== null
        ? { origin: new Date(previewDate.getTime()), frozen: true, displaced: true }
        : clockPin;
    const anchorAt = previewDate !== null ? new Date(previewDate.getTime()) : loadedAt;
    refreshFixture = fixtureRefresher({
      scale: forScale,
      pin: previewPin,
      loadedAt: anchorAt,
      now: displayNow,
      setEvents: (events) => applyEvents(events, lastTickAt),
    });
    refreshFixture();
  }

  function drawScale(next: DialScaleId): void {
    clock.setScale(next);
    if (showingFixture) seatFixture(next);
    else updateAgendaSide(lastTickAt);
  }

  const swapDial = scaleSwapper({
    dial: dial instanceof HTMLElement ? dial : null,
    redraw: drawScale,
    reducedMotion: reducedMotionFn,
  });

  function changeScale(next: DialScaleId): void {
    if (next === currentScale) return;
    currentScale = next;
    recordMountParam(dial, "scale", "scale", next, readSearch, replaceUrl);
    preferences.set({ dialScale: next });
    swapDial(next);
  }

  function changeAgendaMode(next: AgendaMode): void {
    if (next === currentAgendaMode) return;
    currentAgendaMode = next;
    recordMountParam(dial, "agendaMode", "agendaMode", next, readSearch, replaceUrl);
    panel?.setAgendaMode(next);
    lastAgendaNamesKey = panel ? panelNamedKey(panel.namedIds()) : "";
    updateAgendaSide(lastTickAt);
    clock.setShowElapsedFloatingLabels(next === "day");
    clock.setTime(lastTickAt);
  }

  function drawerPreferenceSnapshot(): SideDrawerPreferences {
    return {
      showSeconds: currentShowSeconds,
      showEventDurations: currentShowDurations,
      timeFormat: currentTimeFormat,
      locale: currentLocale,
      showDate: currentShowDate,
      showAgendaPanel: currentPanelPermitted,
      showDigitalTimes: currentShowDigitalTimes,
      agendaSide: currentAgendaSidePreference,
    };
  }

  function refreshTimeFormatNotices(): void {
    notices = clockPin
      ? [describeClockPin(clockPin, new Date(), currentTimeFormat, currentLocale)]
      : [];
    if (showingFixture) {
      renderStatusLine();
    } else {
      showStatus();
    }
  }

  function applyLiveDisplayPreferences(patch: Partial<SideDrawerPreferences>): void {
    if (patch.showSeconds !== undefined) {
      currentShowSeconds = patch.showSeconds;
      clock.setShowSeconds(effectiveShowSeconds(currentShowSeconds, undefined));
    }

    if (patch.showEventDurations !== undefined) {
      currentShowDurations = patch.showEventDurations;
      panel?.setShowDurations(currentShowDurations);
      clock.setShowDurations(currentShowDurations);
    }

    if (patch.timeFormat !== undefined) {
      currentTimeFormat = patch.timeFormat;
      clock.setTimeFormat(currentTimeFormat);
      panel?.setTimeFormat(currentTimeFormat);
      refreshTimeFormatNotices();
      syncDialHeader(lastTickAt);
      previewControlsHandle?.setTimeFormat(currentTimeFormat);
      syncControlHandle?.setTimeFormat(currentTimeFormat);
      detailsHandle?.setFormat(currentTimeFormat, currentLocale, lastTickAt);
    }

    if (patch.locale !== undefined) {
      currentLocale = patch.locale;
      if (typeof document !== "undefined" && document.documentElement) {
        document.documentElement.lang = localeToBcp47(currentLocale);
      }
      clock.setLocale(currentLocale);
      panel?.setLocale(currentLocale);
      refreshTimeFormatNotices();
      syncDialHeader(lastTickAt);
      previewControlsHandle?.setLocale(currentLocale);
      syncControlHandle?.setLocale(currentLocale);
      detailsHandle?.setFormat(currentTimeFormat, currentLocale, lastTickAt);
      if (activeTimer) {
        updateTimerFace(realNow());
      }
    }

    if (patch.showDate !== undefined) {
      currentShowDate = patch.showDate;
      syncDialHeader(lastTickAt);
    }

    if (patch.showDigitalTimes !== undefined) {
      currentShowDigitalTimes = patch.showDigitalTimes;
      panel?.setShowDigitalTimes(currentShowDigitalTimes);
    }

    if (patch.showAgendaPanel !== undefined) {
      currentPanelPermitted = patch.showAgendaPanel;
      boardLayout.setPanelPermitted(currentPanelPermitted);
    }

    if (patch.agendaSide !== undefined) {
      currentAgendaSidePreference = patch.agendaSide;
      updateAgendaSide(lastTickAt);
    }

    if (patch.showAgendaPanel !== undefined) {
      clock.setTime(lastTickAt);
    }
  }

  function applyDrawerPreferencePatch(patch: Partial<SideDrawerPreferences>): void {
    const paramsToClear: { datasetKey: string; param: string }[] = [];
    if (patch.showEventDurations !== undefined) {
      paramsToClear.push({ datasetKey: "durations", param: "durations" });
    }
    if (patch.timeFormat !== undefined) {
      paramsToClear.push({ datasetKey: "timeFormat", param: "timeFormat" });
    }
    if (patch.locale !== undefined) {
      paramsToClear.push({ datasetKey: "lang", param: "lang" });
    }
    if (patch.showDate !== undefined) {
      paramsToClear.push({ datasetKey: "showDate", param: "showDate" });
    }
    if (patch.showDigitalTimes !== undefined) {
      paramsToClear.push({ datasetKey: "times", param: "times" });
    }
    if (patch.showAgendaPanel !== undefined) {
      paramsToClear.push({ datasetKey: "panel", param: "panel" });
    }
    if (patch.agendaSide !== undefined) {
      paramsToClear.push({ datasetKey: "agendaSide", param: "agendaSide" });
    }

    applyLiveDisplayPreferences(patch);

    if (paramsToClear.length > 0) {
      clearMountParams(dial, paramsToClear, readSearch, replaceUrl);
    }

    preferences.set(patch);
  }

  function resetAllPreferences(): void {
    preferences.reset(PREFERENCE_KEYS);
    clearMountParams(
      dial,
      [
        { datasetKey: "scale", param: "scale" },
        { datasetKey: "durations", param: "durations" },
        { datasetKey: "times", param: "times" },
        { datasetKey: "timeFormat", param: "timeFormat" },
        { datasetKey: "lang", param: "lang" },
        { datasetKey: "showDate", param: "showDate" },
        { datasetKey: "panel", param: "panel" },
        { datasetKey: "agendaSide", param: "agendaSide" },
      ],
      readSearch,
      replaceUrl
    );

    const defaults = preferences.get();
    applyLiveDisplayPreferences({
      showSeconds: defaults.showSeconds,
      showEventDurations: defaults.showEventDurations,
      timeFormat: defaults.timeFormat,
      locale: defaults.locale,
      showDate: defaults.showDate,
      showAgendaPanel: defaults.showAgendaPanel,
      showDigitalTimes: defaults.showDigitalTimes,
      agendaSide: defaults.agendaSide,
    });

    if (defaults.dialScale !== currentScale) {
      currentScale = defaults.dialScale;
      barHandle?.setScale(currentScale);
      swapDial(currentScale);
    }

    drawerHandle?.setValues(drawerPreferenceSnapshot());
  }

  let triggerPreviewScheduleRefresh = (): void => {
    if (showingFixture) seatFixture(currentScale);
  };

  function clearPreviewIdleTimer(): void {
    if (previewIdleTimerId !== null) {
      clearTimeoutFn(previewIdleTimerId);
      previewIdleTimerId = null;
    }
  }

  function armPreviewIdleTimer(): void {
    clearPreviewIdleTimer();
    if (disposed || previewDate === null) return;
    previewIdleTimerId = setTimeoutFn(() => {
      previewIdleTimerId = null;
      if (!disposed && previewDate !== null) {
        exitPreviewMode();
      }
    }, PREVIEW_IDLE_TIMEOUT_MS);
  }

  function syncPreviewSurfaces(displayAt: Date): void {
    lastTickAt = displayAt;
    lastAgendaMinute = Math.floor(displayAt.getTime() / 60_000);
    // Panel before dial so floating-label suppression sees current card anchors (#172).
    panel?.setTime(displayAt);
    lastAgendaNamesKey = panel ? panelNamedKey(panel.namedIds()) : "";
    updateAgendaSide(displayAt);
    clock.setTime(displayAt);
    detailsHandle?.update(displayAt);
  }

  function enterPreviewMode(
    nextDate: Date,
    options: { closeDrawer?: boolean } = {}
  ): void {
    if (disposed) return;
    previewDate = new Date(nextDate.getTime());
    const displayAt = displayNow();
    if (currentView !== "clock") {
      setDisplayView("clock");
    }
    clock.setPreviewMode(true, exitPreviewMode);
    syncPreviewSurfaces(displayAt);
    syncDialHeader(displayAt);
    previewControlsHandle?.setPreviewDate(displayAt);
    armPreviewIdleTimer();
    if (options.closeDrawer) {
      drawerHandle?.close({ restoreFocus: false });
    }
    triggerPreviewScheduleRefresh();
  }

  function exitPreviewMode(): void {
    if (disposed || previewDate === null) return;
    previewDate = null;
    clearPreviewIdleTimer();
    const displayAt = displayNow();
    clock.setPreviewMode(false);
    syncPreviewSurfaces(displayAt);
    syncDialHeader(displayAt);
    previewControlsHandle?.setPreviewDate(null);
    triggerPreviewScheduleRefresh();
  }

  function handleMenuBarClick(): void {
    if (!drawerHandle) return;
    if (drawerHandle.isOpen()) {
      drawerHandle.close({ restoreFocus: true });
      return;
    }
    closePopover(false);
    closeEventDetails();
    closeClearConfirmDialog();
    if (previewDate === null) {
      previewControlsHandle?.prefill(displayNow());
    } else {
      armPreviewIdleTimer();
    }
    barHandle?.setMenuOpen(true);
    drawerHandle.open();
  }

  dialHeaderHandle = dialHeader({
    initial: {
      date: loadedAt,
      showDate: currentShowDate,
      previewActive: previewDate !== null,
      locale: currentLocale,
      timeFormat: currentTimeFormat,
    },
    onExitPreview: exitPreviewMode,
  });
  dial.insertBefore(dialHeaderHandle.element, clock.element);

  if (barHost) {
    drawerHandle = sideDrawer({
      initial: drawerPreferenceSnapshot(),
      onChange: applyDrawerPreferencePatch,
      onReset: resetAllPreferences,
      onClose: () => barHandle?.setMenuOpen(false),
      returnFocusTo: () => {
        const trigger = barHost.querySelector('[data-testid="menu-bar-button"]');
        return trigger instanceof HTMLElement ? trigger : null;
      },
    });
    if (!showingFixture) {
      syncControlHandle = syncCalendarControl({
        timeFormat: currentTimeFormat,
        locale: currentLocale,
        initialLastSyncedAt: lastSyncedAt,
        onSync: () => triggerManualSync(),
      });
      drawerHandle.liveSlot.append(syncControlHandle.element);
    }
    previewControlsHandle = previewControls({
      initialDate: previewDate,
      timeFormat: currentTimeFormat,
      locale: currentLocale,
      onApply: (nextDate) => enterPreviewMode(nextDate, { closeDrawer: true }),
      onExit: exitPreviewMode,
      onInteract: () => {
        if (previewDate !== null) armPreviewIdleTimer();
      },
    });
    drawerHandle.liveSlot.append(previewControlsHandle.element);
    drawerHandle.setHasLiveContent();
    (displayRoot ?? document.body).append(drawerHandle.element);

    barHandle = teacherBar({
      scale: currentScale,
      onScaleChange: changeScale,
      agendaMode: currentAgendaMode,
      onAgendaModeChange: changeAgendaMode,
      onTimerClick: handleTimerBarClick,
      onMenuClick: handleMenuBarClick,
    });
    barHost.append(barHandle.element);
  }

  if (previewDate !== null) {
    clock.setPreviewMode(true, exitPreviewMode);
    syncDialHeader(previewDate);
    previewControlsHandle?.setPreviewDate(previewDate);
    armPreviewIdleTimer();
  }

  // Restore any persisted active timer on live loads (#276); expired records are silently dismissed.
  if (persistActiveTimerEnabled && dial instanceof HTMLElement) {
    const persisted = decodeActiveTimer(dial.dataset["activeTimer"]);
    if (persisted) {
      const candidate = restoreTimerState(persisted);
      if (remainingSeconds(candidate, loadedAt) <= 0) {
        persistTimerWire("");
      } else {
        activeTimerSettings = {
          ...activeTimerSettings,
          accentColor: persisted.accentColor,
          resolvedAccent: persisted.accentColor ? resolveTimerAccent(persisted.accentColor) : undefined,
        };
        activeTimer = candidate;
        updateTimerFace(loadedAt);
        setDisplayView("timer");
        syncTimerBar(loadedAt);
        if (candidate.status === "running") {
          armResumeAudioUnlock();
        }
      }
    }
  }

  function stop(): void {
    if (disposed) return;
    disposed = true;
    clearResumeAudioUnlock();
    clearPreviewIdleTimer();
    queuedTimerPersistWire = null;
    stopExpiryChimeRepeat();
    stopTimerAnimation();
    if (requestAnimationFrameFn) {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    if (tickIntervalId !== null) {
      clearIntervalFn(tickIntervalId);
      tickIntervalId = null;
    }
    if (pollIntervalId !== null) {
      clearIntervalFn(pollIntervalId);
      pollIntervalId = null;
    }
    if (transientNoticeTimer !== null) {
      clearTimeoutFn(transientNoticeTimer);
      transientNoticeTimer = null;
    }
    for (const id of pendingPreferenceTimers) {
      clearTimeoutFn(id);
    }
    pendingPreferenceTimers.clear();
    boardLayout.stop();
    panel?.destroy();
    dial.removeEventListener("click", handleEventTargetActivation);
    dial.removeEventListener("keydown", handleEventTargetKeyDown as EventListener);
    panelHost?.removeEventListener("pointerdown", handlePanelPointerDown as EventListener);
    panelHost?.removeEventListener("pointermove", handlePanelPointerMove as EventListener);
    panelHost?.removeEventListener("pointercancel", handlePanelPointerCancel);
    panelHost?.removeEventListener("click", handlePanelClick);
    panelHost?.removeEventListener("keydown", handleEventTargetKeyDown as EventListener);
    closePopover();
    closeEventDetails();
    closeClearConfirmDialog();
    manualSync = null;
    if (syncControlHandle) {
      syncControlHandle.destroy();
      syncControlHandle = null;
    }
    if (previewControlsHandle) {
      previewControlsHandle.destroy();
      previewControlsHandle = null;
    }
    if (dialHeaderHandle) {
      dialHeaderHandle.destroy();
      dialHeaderHandle = null;
    }
    if (drawerHandle) {
      drawerHandle.destroy();
      drawerHandle = null;
    }
  }

  if (showingFixture) {
    setStatusText("Sample events — not a real calendar");
    seatFixture(currentScale);
    pollIntervalId = setIntervalFn(() => refreshFixture?.(), POLL_INTERVAL_MS);
    return { preferences, stop };
  }

  let status: ScheduleStatus = { kind: "loading" };

  function showStatus(): void {
    setStatusText(describeStatus(status, currentTimeFormat, currentLocale));
  }

  function resetPollInterval(): void {
    if (pollIntervalId !== null) {
      clearIntervalFn(pollIntervalId);
      pollIntervalId = null;
    }
    if (!disposed) {
      pollIntervalId = setIntervalFn(() => void refresh(), POLL_INTERVAL_MS);
    }
  }

  function fetchWindow(bypassCache = false): Promise<ClockEventInput[]> {
    const { windowStart, windowEnd } = getFetchWindow(displayNow(), FETCH_MARGIN_HOURS);

    if (bypassCache) {
      return callServerFn<ClockEventInput[]>(
        "getEvents",
        windowStart.toISOString(),
        windowEnd.toISOString(),
        true
      );
    }

    return callServerFn<ClockEventInput[]>(
      "getEvents",
      windowStart.toISOString(),
      windowEnd.toISOString()
    );
  }

  function refresh(options: { bypassCache?: boolean; supersede?: boolean } = {}): Promise<void> {
    const bypassCache = options.bypassCache === true;
    const supersede = options.supersede === true;

    if (manualSync !== null && !supersede) {
      return manualSync.promise;
    }

    const generation = ++fetchGeneration;
    if (bypassCache) {
      syncControlHandle?.setState("syncing", { lastSyncedAt });
    } else if (supersede && manualSync !== null) {
      manualSync = null;
      syncControlHandle?.setState("idle", { lastSyncedAt });
    }

    const promise = (async (): Promise<void> => {
      try {
        const events = await fetchWindow(bypassCache);
        if (disposed || generation !== fetchGeneration) return;
        const displayAt = displayNow();
        const syncedAt = realNow();
        lastTickAt = displayAt;
        lastAgendaMinute = Math.floor(displayAt.getTime() / 60_000);
        lastSyncedAt = syncedAt;
        status = nextStatus(status, { ok: true, at: syncedAt });
        showStatus();
        applyEvents(events, displayAt);
        if (bypassCache) {
          resetPollInterval();
        }
        if (manualSync === null || manualSync.generation === generation) {
          syncControlHandle?.setState("idle", { lastSyncedAt });
        }
      } catch (error) {
        if (disposed || generation !== fetchGeneration) return;
        // Deliberately does not touch the dial: whatever it is showing stays up, marked old.
        status = nextStatus(status, { ok: false, reason: (error as Error).message });
        showStatus();
        if (bypassCache) {
          syncControlHandle?.setState("error", { lastSyncedAt });
        }
      } finally {
        if (manualSync?.generation === generation) {
          manualSync = null;
        }
      }
    })();

    if (bypassCache) {
      manualSync = { generation, promise };
    }
    return promise;
  }

  triggerManualSync = () => {
    void refresh({ bypassCache: true });
  };

  triggerPreviewScheduleRefresh = () => {
    void refresh({ supersede: true });
  };

  showStatus();
  void refresh();
  resetPollInterval();
  return { preferences, stop };
}
