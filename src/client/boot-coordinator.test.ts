/**
 * Behavioral tests for `bootDisplay` and its load-order invariants (#156).
 *
 * Unlike `main-load-order.test.ts`'s wiring guards on `main.ts`, these tests execute
 * `bootDisplay` directly under jsdom with injected clocks, timers, resize observers, URL hooks,
 * and server mocks.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ClockEventInput, parseClockPin } from "../shared/clock";
import {
  ABANDONED_WRITE_NOTICE,
  ABANDONED_WRITE_NOTICE_MS,
  type BootDependencies,
  type BootHandle,
  EXPIRY_CHIME_REPEAT_MS,
  FETCH_MARGIN_HOURS,
  POLL_INTERVAL_MS,
  PREVIEW_IDLE_TIMEOUT_MS,
  TICK_INTERVAL_MS,
  bootDisplay,
  chosenAgendaMode,
  chosenAgendaSide,
  chosenDigitalTimes,
  chosenDurations,
  chosenLabelLocus,
  chosenLabelPlacement,
  chosenScale,
  chosenShowAgendaPanel,
  chosenTimeFormat,
  displayPreferences,
  measureLabelMargin,
} from "./boot-coordinator";

interface DomFixtures {
  display: HTMLElement;
  bar: HTMLElement;
  board: HTMLElement;
  dial: HTMLElement;
  panel: HTMLElement;
  status: HTMLElement;
}

function createDomFixtures(options: {
  demo?: boolean;
  wire?: string;
  deploymentWire?: string;
  attrs?: Record<string, string>;
} = {}): DomFixtures {
  const { demo = false, wire = "", deploymentWire = "", attrs = {} } = options;
  document.body.textContent = "";

  const display = document.createElement("main");
  display.id = "display";

  const bar = document.createElement("div");
  bar.id = "bar";

  const board = document.createElement("div");
  board.id = "board";

  const dial = document.createElement("div");
  dial.id = "dial";
  if (demo) dial.setAttribute("data-demo", "1");
  dial.setAttribute("data-preferences", wire);
  dial.setAttribute("data-deployment-preferences", deploymentWire);
  for (const [key, value] of Object.entries(attrs)) {
    dial.setAttribute(key, value);
  }

  const panel = document.createElement("div");
  panel.id = "panel";
  panel.setAttribute("hidden", "");

  board.append(dial, panel);

  const status = document.createElement("p");
  status.id = "status";
  status.setAttribute("role", "status");
  status.setAttribute("hidden", "");

  display.append(bar, board, status);
  document.body.append(display);

  return { display, bar, board, dial, panel, status };
}

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

function mockBox(el: Element, box: () => DOMRect): void {
  Object.defineProperty(el, "getBoundingClientRect", {
    configurable: true,
    value: box,
  });
}

function createManualTimers() {
  let nextId = 1;
  const intervals: { id: number; ms: number; fn: () => void; cleared: boolean }[] = [];
  const timeouts: { id: number; ms: number; fn: () => void; cleared: boolean }[] = [];

  return {
    intervals,
    timeouts,
    setInterval: (fn: () => void, ms: number): number => {
      const id = nextId++;
      intervals.push({ id, ms, fn, cleared: false });
      return id;
    },
    clearInterval: (id: number): void => {
      const entry = intervals.find((item) => item.id === id);
      if (entry) entry.cleared = true;
    },
    setTimeout: (fn: () => void, ms: number): number => {
      const id = nextId++;
      timeouts.push({ id, ms, fn, cleared: false });
      return id;
    },
    clearTimeout: (id: number): void => {
      const entry = timeouts.find((item) => item.id === id);
      if (entry) entry.cleared = true;
    },
    fireInterval(ms: number): void {
      for (const entry of intervals) {
        if (!entry.cleared && entry.ms === ms) entry.fn();
      }
    },
  };
}

function createFakeAudioContext(): {
  context: AudioContext;
  oscillatorsCreated: number;
} {
  let oscillatorsCreated = 0;
  const fakeContext = {
    state: "running",
    currentTime: 0,
    destination: {},
    resume: async () => undefined,
    createOscillator: () => {
      oscillatorsCreated += 1;
      return {
        type: "sine",
        frequency: { setValueAtTime: () => undefined },
        connect: () => undefined,
        start: () => undefined,
        stop: () => undefined,
      };
    },
    createGain: () => ({
      gain: {
        setValueAtTime: () => undefined,
        linearRampToValueAtTime: () => undefined,
        exponentialRampToValueAtTime: () => undefined,
      },
      connect: () => undefined,
    }),
  } as unknown as AudioContext;

  return {
    context: fakeContext,
    get oscillatorsCreated() {
      return oscillatorsCreated;
    },
  };
}

function bootWithCleanup(
  handles: BootHandle[],
  deps: BootDependencies
): BootHandle {
  const handle = bootDisplay(deps);
  if (!handle) throw new Error("expected bootDisplay to return a BootHandle");
  handles.push(handle);
  return handle;
}

describe("bootDisplay coordinator (#156)", () => {
  const activeHandles: BootHandle[] = [];

  afterEach(() => {
    while (activeHandles.length > 0) {
      activeHandles.pop()?.stop();
    }
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.textContent = "";
  });

  it("returns null when #dial is absent", () => {
    document.body.textContent = "";
    expect(bootDisplay({ mounts: { dial: null } })).toBeNull();
  });

  it("shares a single loadedAt read across analogClock, agendaPanel, and fixtureRefresher (#152)", () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    const baseTime = new Date(2026, 11, 28, 3, 0, 0, 0).getTime();

    // Advance clock +5_000 ms on every call after call #1. If fixtureRefresher read a fresh
    // now(), `at(3, 0)` (🔴 Deadline) would end 5s after loadedAt and draw a phantom 2nd drain mask.
    let nowReads = 0;
    const now = (): Date => {
      const readIndex = nowReads++;
      return new Date(baseTime + readIndex * 5_000);
    };

    const getEventsCalls: unknown[][] = [];
    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now,
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>(name: string, ...args: unknown[]): Promise<T> => {
        if (name === "getEvents") getEventsCalls.push(args);
        return [] as unknown as T;
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });

    // Call 1 = loadedAt (used by analogClock, agendaPanel, and fixture anchor),
    // Call 2 = fixtureRefresher's first dialWindow(now(), ...).
    expect(nowReads).toBe(2);
    expect(getEventsCalls).toHaveLength(0);

    // Only 🟡 Tidy Up and Line Up straddles loadedAt; 🔴 Deadline ends right at loadedAt so it
    // must NOT get a drain mask.
    expect(
      Array.from(fixtures.dial.querySelectorAll('mask[id^="arc-drain-"]')).map((m) => m.id)
    ).toEqual(["arc-drain-n"]);
    expect(fixtures.panel.querySelector("svg")).not.toBeNull();
  });

  it("mounts hands before async getEvents resolves and transitions loading -> live -> stale / unavailable alongside clockPin notices", async () => {
    const fixtures = createDomFixtures({ demo: false });
    const timers = createManualTimers();
    let currentTime = new Date(2026, 11, 28, 9, 0, 0, 0);
    const pin = parseClockPin("09:00", "1", currentTime);

    let pendingResolve!: (events: ClockEventInput[]) => void;
    let pendingReject!: (err: Error) => void;
    let fetchAttempt = 0;
    const fetchWindows: string[][] = [];

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentTime.getTime()),
      clockPin: pin,
      panelPermitted: true,
      callServer: <T>(name: string, ...args: unknown[]): Promise<T> => {
        if (name === "getEvents") {
          fetchAttempt += 1;
          fetchWindows.push(args as string[]);
          return new Promise<ClockEventInput[]>((resolve, reject) => {
            pendingResolve = resolve;
            pendingReject = reject;
          }) as Promise<T>;
        }
        return Promise.resolve("" as unknown as T);
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?now=09:00&freeze=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });

    // Hands & face are mounted immediately before getEvents resolves.
    expect(fixtures.dial.querySelector('[data-testid="clock-face"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="hour-hand"]')).not.toBeNull();
    expect(fixtures.panel.querySelector("svg")).not.toBeNull();
    expect(fetchAttempt).toBe(1);
    expect(fetchWindows[0]).toHaveLength(2);
    expect(FETCH_MARGIN_HOURS).toBe(1);

    // Loading notice appears alongside the standing clockPin notice.
    expect(fixtures.status.hasAttribute("hidden")).toBe(false);
    expect(fixtures.status.textContent).toContain("Clock frozen at");
    expect(fixtures.status.textContent).toContain("Loading schedule…");

    // Resolve first fetch with one event -> live status drops "Loading schedule…" but keeps pin notice.
    const sampleEvent: ClockEventInput = {
      id: "evt-1",
      title: "Morning Circle",
      startDate: new Date(2026, 11, 28, 9, 15, 0).toISOString(),
      endDate: new Date(2026, 11, 28, 9, 45, 0).toISOString(),
      isAllDay: false,
      fallbackColor: "#3b82f6",
    };
    pendingResolve([sampleEvent]);
    await Promise.resolve();
    await Promise.resolve();

    expect(fixtures.status.hasAttribute("hidden")).toBe(false);
    expect(fixtures.status.textContent).toContain("Clock frozen at");
    expect(fixtures.status.textContent).not.toContain("Loading schedule…");
    expect(fixtures.panel.querySelector('[data-testid="agenda-card-group-evt-1"]')).not.toBeNull();
    expect(fixtures.panel.textContent).toMatch(/Morning\s*Circle/);
    expect(fixtures.dial.querySelector('[data-testid="event-arc-evt-1"]')).not.toBeNull();

    // Poll #2 fails -> transitions to stale with original live timestamp, keeping loaded arcs on dial.
    currentTime = new Date(2026, 11, 28, 9, 5, 0, 0);
    timers.fireInterval(POLL_INTERVAL_MS);
    expect(fetchAttempt).toBe(2);
    pendingReject(new Error("timeout"));
    await Promise.resolve();
    await Promise.resolve();

    const firstStaleText = fixtures.status.textContent ?? "";
    expect(firstStaleText).toContain("Clock frozen at");
    expect(firstStaleText).toContain("Schedule last updated");
    expect(fixtures.dial.querySelector('[data-testid="event-arc-evt-1"]')).not.toBeNull();

    // Poll #3 also fails later -> keeps the original stale timestamp rather than creeping forward.
    currentTime = new Date(2026, 11, 28, 9, 10, 0, 0);
    timers.fireInterval(POLL_INTERVAL_MS);
    pendingReject(new Error("still down"));
    await Promise.resolve();
    await Promise.resolve();

    expect(fixtures.status.textContent).toBe(firstStaleText);

    // Separate unpinned boot where initial fetch rejects -> unavailable status.
    const unpinnedFixtures = createDomFixtures({ demo: false });
    let rejectFirst!: (err: Error) => void;
    bootWithCleanup(activeHandles, {
      mounts: unpinnedFixtures,
      now: () => new Date(2026, 11, 28, 9, 0, 0, 0),
      clockPin: null,
      panelPermitted: false,
      callServer: <T>(): Promise<T> =>
        new Promise<T>((_resolve, reject) => {
          rejectFirst = reject;
        }),
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    expect(unpinnedFixtures.status.textContent).toBe("Loading schedule…");
    rejectFirst(new Error("offline"));
    await Promise.resolve();
    await Promise.resolve();
    expect(unpinnedFixtures.status.hasAttribute("hidden")).toBe(false);
    expect(unpinnedFixtures.status.textContent).toBe("Schedule unavailable — offline");
  });

  it("ticks the panel before the dial (#172) and gates panelAnchors on #panel visibility", async () => {
    const fixtures = createDomFixtures({ demo: false });
    const timers = createManualTimers();
    let currentTime = new Date(2026, 11, 28, 9, 0, 0, 0);

    // Wide board so #panel is visible (4-card cap in upcoming mode).
    mockBox(fixtures.board, () => makeRect(0, 0, 1920, 1000));
    mockBox(fixtures.dial, () => makeRect(0, 0, 1400, 1000));
    mockBox(fixtures.panel, () => makeRect(1400, 0, 420, 1000));

    // Ten short (15 min = 7.5°) events. e1..e9 fill the morning; e10 sits at 14:45–15:00
    // (3 o'clock, straight across from the right-side panel). At 09:00, e1..e8 fill the wide
    // panel column so e10 overflows into a floating label. At 10:21 (after e1..e4 finish), e10
    // enters the panel: panel.setTime MUST run before clock.setTime so e10 switches from
    // floating-label-e10 to agenda-leader-e10 on that exact tick.
    const events: ClockEventInput[] = Array.from({ length: 10 }, (_, idx) => {
      const n = idx + 1;
      const start =
        n === 10
          ? new Date(2026, 11, 28, 14, 45, 0, 0)
          : new Date(new Date(2026, 11, 28, 9, 0, 0, 0).getTime() + (5 + idx * 20) * 60_000);
      const end = new Date(start.getTime() + 15 * 60_000);
      return {
        id: `e${n}`,
        title: `Event ${n} Long Title`,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        isAllDay: false,
        fallbackColor: "#3b82f6",
      };
    });

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentTime.getTime()),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>(name: string): Promise<T> =>
        (name === "getEvents" ? events : "") as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      // Pin right-side panel explicitly: left-side leaders are suppressed (#267), and e1..e9 sit
      // in the left semicircle so "auto" places the panel on the left.
      locationSearch: "?agendaSide=right",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    await Promise.resolve();
    await Promise.resolve();

    // Give the scrollport a 600u measurable viewport (1.0 px/unit) so e10 at y=702.13 starts
    // below the fold until e1..e4 finish and shift it into view (#268 E1, L1).
    const scrollport = fixtures.panel.querySelector('[data-testid="agenda-scrollport"]') as HTMLElement;
    const timedSvg = fixtures.panel.querySelector('[data-testid="agenda-panel"]') as SVGSVGElement;
    Object.defineProperty(scrollport, "clientHeight", { value: 600, configurable: true });
    Object.defineProperty(scrollport, "clientWidth", { value: 252, configurable: true });
    mockBox(timedSvg, () => makeRect(1400, 0, 252, 800));

    // Re-sync clock with the newly measurable scrollport viewport before checking 09:00 state.
    timers.fireInterval(TICK_INTERVAL_MS);

    expect(fixtures.panel.hasAttribute("hidden")).toBe(false);
    expect(fixtures.panel.querySelector('[data-testid="agenda-card-group-e10"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="floating-label-e10"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="agenda-leader-e10"]')).toBeNull();

    // Advance past e1..e4 ending so e10 enters the visible 600u viewport on a single tick.
    currentTime = new Date(2026, 11, 28, 10, 21, 0, 0);
    timers.fireInterval(TICK_INTERVAL_MS);

    expect(fixtures.panel.querySelector('[data-testid="agenda-card-group-e10"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="agenda-leader-e10"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="floating-label-e10"]')).toBeNull();

    // When panelPermitted is false, hidden panel must NOT suppress floating labels.
    const hiddenPanelFixtures = createDomFixtures({ demo: false });
    mockBox(hiddenPanelFixtures.board, () => makeRect(0, 0, 1920, 1000));
    mockBox(hiddenPanelFixtures.dial, () => makeRect(0, 0, 1920, 1000));

    bootWithCleanup(activeHandles, {
      mounts: hiddenPanelFixtures,
      now: () => new Date(2026, 11, 28, 9, 0, 0, 0),
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>(name: string): Promise<T> =>
        (name === "getEvents" ? events : "") as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(hiddenPanelFixtures.panel.hasAttribute("hidden")).toBe(true);
    expect(hiddenPanelFixtures.dial.querySelector('[data-testid="floating-label-e1"]')).not.toBeNull();
  });

  it("auto-places left-semicircle events on the left with zero leaders and keeps floating labels (#267)", async () => {
    const fixtures = createDomFixtures({ demo: false });
    const timers = createManualTimers();
    const now = new Date(2026, 11, 28, 9, 0, 0, 0);

    mockBox(fixtures.board, () => makeRect(0, 0, 1920, 1000));
    mockBox(fixtures.dial, () => makeRect(420, 0, 1400, 1000));
    mockBox(fixtures.panel, () => makeRect(0, 0, 420, 1000));

    // All upcoming events sit in the left semicircle [270°, 360°), so default "auto" (F1)
    // resolves the agenda panel to "left"; Option O3 suppresses every cross-panel leader while
    // keeping overflowing arcs on floating labels.
    const events: ClockEventInput[] = Array.from({ length: 6 }, (_, idx) => {
      const start = new Date(now.getTime() + (5 + idx * 20) * 60_000);
      const end = new Date(start.getTime() + 15 * 60_000);
      return {
        id: `l${idx + 1}`,
        title: `Left Event ${idx + 1} Long Title`,
        startDate: start.toISOString(),
        endDate: end.toISOString(),
        isAllDay: false,
        fallbackColor: "#3b82f6",
      };
    });

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => now,
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>(name: string): Promise<T> =>
        (name === "getEvents" ? events : "") as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(fixtures.board.dataset["agendaSide"]).toBe("left");
    expect(fixtures.dial.querySelectorAll('[data-testid^="agenda-leader-"]')).toHaveLength(0);
    expect(
      fixtures.dial.querySelectorAll('[data-testid^="floating-label-rect-"]').length
    ).toBeGreaterThan(0);
  });

  it("runs trackBoardLayout after append, observes #board, resolves wide/narrow/bottom notice-invariantly, and gates on panelPermitted", () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();

    let boardW = 1920;
    let boardH = 1000;
    let dialW = 1400;
    let dialH = 1000;
    let statusVisible = false;
    let statusBottom = 1000;

    mockBox(fixtures.board, () => makeRect(0, 0, boardW, boardH));
    mockBox(fixtures.dial, () => makeRect(0, 0, dialW, dialH));
    mockBox(fixtures.panel, () =>
      fixtures.board.dataset["panelMode"] === "bottom"
        ? makeRect(0, 820, boardW, 180)
        : makeRect(dialW, 0, boardW - dialW, boardH)
    );
    mockBox(fixtures.status, () =>
      makeRect(0, boardH, boardW, statusVisible ? statusBottom - boardH : 0)
    );

    const observedTargets: Element[] = [];
    let triggerResize!: () => void;

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(2026, 11, 28, 4, 15, 0, 0),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>() => "" as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: (target, onResize) => {
        observedTargets.push(target);
        triggerResize = onResize;
        return () => undefined;
      },
      clientWidth: () => boardW,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });

    // Observes #board (not #panel) and runs initial layout synchronously after mounting SVG.
    expect(observedTargets).toEqual([fixtures.board]);
    expect(fixtures.board.dataset["panelMode"]).toBe("wide");
    expect(fixtures.panel.style.getPropertyValue("--panel-units")).toBe("252");
    expect(fixtures.panel.hasAttribute("hidden")).toBe(false);

    // Narrow 16:10 board: notice-invariant across hidden vs visible #status row.
    boardW = 1440;
    boardH = 900;
    dialW = 1165;
    dialH = 900;
    fixtures.status.setAttribute("hidden", "");
    statusVisible = false;
    triggerResize();
    expect(fixtures.board.dataset["panelMode"]).toBe("narrow");
    expect(fixtures.panel.style.getPropertyValue("--panel-units")).toBe("183");
    const narrowMarginWithoutStatus = measureLabelMargin(
      fixtures.dial,
      fixtures.board,
      fixtures.status,
      183,
      boardW
    );
    expect(narrowMarginWithoutStatus).not.toBeNull();
    expect(narrowMarginWithoutStatus!).toBeGreaterThan(0);
    const snapshotLabelRects = () =>
      Array.from(fixtures.dial.querySelectorAll('[data-testid^="floating-label-"] rect')).map(
        (rect) => `${rect.getAttribute("x")},${rect.getAttribute("width")}`
      );
    const narrowRectsWithoutStatus = snapshotLabelRects();
    expect(narrowRectsWithoutStatus.length).toBeGreaterThan(0);

    // Visible #status shrinks boardH/dialH by 32px while statusBottom stays 900 -> identical mode, margin & card rects.
    boardH = 868;
    dialH = 868;
    statusVisible = true;
    statusBottom = 900;
    fixtures.status.removeAttribute("hidden");
    triggerResize();
    expect(fixtures.board.dataset["panelMode"]).toBe("narrow");
    expect(
      measureLabelMargin(fixtures.dial, fixtures.board, fixtures.status, 183, boardW)
    ).toBeCloseTo(narrowMarginWithoutStatus!, 6);
    expect(snapshotLabelRects()).toEqual(narrowRectsWithoutStatus);

    // Portrait board -> bottom strip mode.
    boardW = 1080;
    boardH = 1800;
    dialW = 1080;
    dialH = 1500;
    fixtures.status.setAttribute("hidden", "");
    statusVisible = false;
    triggerResize();
    expect(fixtures.board.dataset["panelMode"]).toBe("bottom");
    expect(fixtures.panel.hasAttribute("hidden")).toBe(false);

    // Square 700x700 -> bottom strip fallback; unmeasured 0x0 -> panel hidden.
    boardW = 700;
    boardH = 700;
    dialW = 700;
    dialH = 700;
    triggerResize();
    expect(fixtures.board.dataset["panelMode"]).toBe("bottom");
    expect(fixtures.panel.hasAttribute("hidden")).toBe(false);

    boardW = 0;
    boardH = 0;
    dialW = 0;
    dialH = 0;
    triggerResize();
    expect(fixtures.board.dataset["panelMode"]).toBe("");
    expect(fixtures.panel.hasAttribute("hidden")).toBe(true);

    // panelPermitted: false hides #panel even on a wide 1920x1080 board.
    const lockedFixtures = createDomFixtures({ demo: true });
    mockBox(lockedFixtures.board, () => makeRect(0, 0, 1920, 1080));
    mockBox(lockedFixtures.dial, () => makeRect(0, 0, 1920, 1080));
    bootWithCleanup(activeHandles, {
      mounts: lockedFixtures,
      now: () => new Date(2026, 11, 28, 4, 15, 0, 0),
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>() => "" as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    expect(lockedFixtures.panel.hasAttribute("hidden")).toBe(true);
    expect(lockedFixtures.board.dataset["panelMode"]).toBe("");
  });

  it("handles demo scale swaps (preserving loadedAt anchor), session-only agendaMode, and the single tick loop with timer expiry auto-return", async () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    const audio = createFakeAudioContext();

    let currentTime = new Date(2026, 11, 28, 3, 0, 0, 0);
    let currentSearch = "?demo=1&now=03:00&freeze=1";
    const replacedUrls: string[] = [];
    const savedWires: string[] = [];

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentTime.getTime()),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>(name: string, ...args: unknown[]): Promise<T> => {
        if (name === "savePreferences") savedWires.push(String(args[0]));
        return String(args[0] ?? "") as unknown as T;
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: () => currentSearch,
      replaceUrl: (nextSearch) => {
        currentSearch = nextSearch;
        replacedUrls.push(nextSearch);
      },
      reducedMotion: () => true,
      getAudioContext: () => audio.context,
    });

    // Exactly one TICK_INTERVAL_MS loop and one POLL_INTERVAL_MS loop.
    expect(timers.intervals.filter((item) => item.ms === TICK_INTERVAL_MS)).toHaveLength(1);
    expect(timers.intervals.filter((item) => item.ms === POLL_INTERVAL_MS)).toHaveLength(1);

    // Advance now by 15 seconds, then swap scale 12h -> 1h: fixture re-seats from loadedAt (03:00),
    // NOT from 03:00:15, and URL + dial dataset + saved preference update cleanly.
    currentTime = new Date(2026, 11, 28, 3, 0, 15, 0);
    const oneHourRadio = fixtures.bar.querySelector(
      'input[name="dial-scale"][value="1h"]'
    ) as HTMLInputElement;
    oneHourRadio.click();
    await Promise.resolve();

    expect(fixtures.dial.dataset["scale"]).toBe("1h");
    expect(replacedUrls[0]).toBe("?demo=1&now=03:00&freeze=1&scale=1h");
    expect(savedWires).toEqual(["dialScale=1h"]);
    // At 03:00:15, 🟡 Tidy Up and Line Up is still the only draining arc on 1h (anchored at loadedAt).
    expect(
      Array.from(fixtures.dial.querySelectorAll('mask[id^="arc-drain-"]')).map((m) => m.id)
    ).toEqual(["arc-drain-n"]);

    // Toggle agendaMode -> session-only URL + dataset update, zero savePreferences calls.
    const dayModeRadio = fixtures.bar.querySelector(
      'input[name="agenda-mode"][value="day"]'
    ) as HTMLInputElement;
    dayModeRadio.click();
    expect(fixtures.dial.dataset["agendaMode"]).toBe("day");
    expect(replacedUrls[1]).toBe("?demo=1&now=03:00&freeze=1&scale=1h&agendaMode=day");
    expect(savedWires).toEqual(["dialScale=1h"]);

    // Timer flow: open popover, step duration down to 60s (minimum 1m step), start timer, switch
    // to clock view, then advance ticks past 60s -> chime plays and view auto-returns to timer.
    const timerBtn = fixtures.bar.querySelector(
      '[data-testid="timer-bar-button"]'
    ) as HTMLButtonElement;
    timerBtn.click();

    const minus1Min = fixtures.display.querySelector(
      '[data-testid="timer-step-minus-1m"]'
    ) as HTMLButtonElement;
    for (let i = 0; i < 5; i += 1) minus1Min.click();

    const startBtn = fixtures.display.querySelector(
      '[data-testid="timer-popover-start"]'
    ) as HTMLButtonElement;
    startBtn.click();

    expect(audio.oscillatorsCreated).toBe(0);
    const timerView = fixtures.board.querySelector("#timer-view") as HTMLElement;
    expect(timerView.hasAttribute("hidden")).toBe(false);
    expect(fixtures.dial.hasAttribute("hidden")).toBe(true);

    // Switch back to clock view while timer runs.
    timerBtn.click();
    expect(timerView.hasAttribute("hidden")).toBe(true);
    expect(fixtures.dial.hasAttribute("hidden")).toBe(false);

    // Advance clock past the 60s minimum duration and fire a single tick.
    currentTime = new Date(currentTime.getTime() + 61_000);
    timers.fireInterval(TICK_INTERVAL_MS);

    expect(audio.oscillatorsCreated).toBe(2);
    expect(timerView.hasAttribute("hidden")).toBe(false);
    expect(fixtures.dial.hasAttribute("hidden")).toBe(true);
    expect(
      timerView.querySelector('[data-testid="timer-face-readout"]')?.textContent
    ).toBe("00:00");
    expect(
      timerView.querySelector('[data-testid="timer-expired-ring"]')
    ).not.toBeNull();
  });

  it("shows transient abandoned-write notice alongside standing notices and restores #status after 8_000 ms (#167)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 28, 14, 5, 0));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const fixtures = createDomFixtures({ demo: true, wire: "timeFormat=24h" });
    const pin = parseClockPin("09:00", "1", new Date(2026, 11, 28, 14, 5, 0));

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      clockPin: pin,
      panelPermitted: true,
      callServer: <T>(): Promise<T> => new Promise<T>(() => undefined),
      observeResize: () => () => undefined,
      locationSearch: "?demo=1&now=09:00&freeze=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });

    expect(fixtures.status.textContent).toContain("Clock frozen at");
    expect(fixtures.status.textContent).toContain("Sample events — not a real calendar");

    (
      fixtures.bar.querySelector('input[name="dial-scale"][value="1h"]') as HTMLInputElement
    ).click();

    await vi.advanceTimersByTimeAsync(10_000);
    expect(fixtures.status.textContent).toContain("Clock frozen at");
    expect(fixtures.status.textContent).toContain("Sample events — not a real calendar");
    expect(fixtures.status.textContent).toContain(ABANDONED_WRITE_NOTICE);

    await vi.advanceTimersByTimeAsync(ABANDONED_WRITE_NOTICE_MS);
    expect(fixtures.status.hasAttribute("hidden")).toBe(false);
    expect(fixtures.status.textContent).not.toContain(ABANDONED_WRITE_NOTICE);
    expect(fixtures.status.textContent).toContain("Clock frozen at");
  });

  it("clears in-flight preference deadline timers on stop() so disposed handles post no notices", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const fixtures = createDomFixtures({ demo: false });
    const handle = bootDisplay({
      mounts: fixtures,
      clockPin: null,
      panelPermitted: false,
      callServer: <T>(): Promise<T> => new Promise<T>(() => undefined),
      observeResize: () => () => undefined,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    expect(handle).not.toBeNull();

    (
      fixtures.bar.querySelector('input[name="dial-scale"][value="1h"]') as HTMLInputElement
    ).click();
    handle!.stop();

    await vi.advanceTimersByTimeAsync(15_000);
    expect(fixtures.status.textContent).not.toContain(ABANDONED_WRITE_NOTICE);
  });

  it("resolves URL/template overrides with templated data-* winning over query string and agendaMode fail-closed", () => {
    const { dial } = createDomFixtures({
      wire: "dialScale=12h;showEventDurations=0;timeFormat=12h;agendaSide=auto;showAgendaPanel=1;showDigitalTimes=1",
      attrs: {
        "data-scale": "1h",
        "data-durations": "1",
        "data-time-format": "24h",
        "data-agenda-side": "left",
        "data-agenda-mode": "day",
        "data-panel": "0",
        "data-times": "0",
        "data-labels": "ring",
        "data-locus": "320",
      },
    });
    const prefs = displayPreferences(dial, {
      callServer: async <T>() => "" as unknown as T,
    });

    expect(chosenScale(dial, prefs, "?scale=12h")).toBe("1h");
    expect(chosenDurations(dial, prefs, "?durations=0")).toBe(true);
    expect(chosenTimeFormat(dial, "12h", "?timeFormat=12h")).toBe("24h");
    expect(chosenAgendaSide(dial, "auto", "?agendaSide=right")).toBe("left");
    expect(chosenAgendaMode(dial, "?agendaMode=scrolling")).toBe("day");
    expect(chosenShowAgendaPanel(dial, true, "?panel=1")).toBe(false);
    expect(chosenDigitalTimes(dial, true, "?times=1")).toBe(false);
    const placement = chosenLabelPlacement(dial, "?labels=sides");
    expect(placement).toBe("ring");
    expect(chosenLabelLocus(dial, placement, "?locus=wide")).toBe(320);

    // Invalid/empty agendaMode fails closed to "scrolling"; sides default locus is "clear", ring is null.
    const bare = createDomFixtures({}).dial;
    expect(chosenAgendaMode(bare, "?agendaMode=bogus")).toBe("scrolling");
    expect(chosenLabelPlacement(bare, "")).toBe("sides");
    expect(chosenLabelLocus(bare, "sides", "")).toBe("clear");
    expect(chosenLabelLocus(bare, "ring", "")).toBeNull();
  });

  it("opens Event Details Card from arcs, floating labels, and agenda cards, starts timer until event ends, and guards active-timer replacement (#231)", () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    const audio = createFakeAudioContext();
    const savedWires: string[] = [];

    mockBox(fixtures.board, () => makeRect(0, 0, 1920, 1000));
    mockBox(fixtures.dial, () => makeRect(0, 0, 1400, 1000));
    mockBox(fixtures.panel, () => makeRect(1400, 0, 420, 1000));

    let currentTime = new Date(2026, 11, 28, 3, 0, 0, 0);
    const handle = bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentTime.getTime()),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>(name: string, ...args: unknown[]): Promise<T> => {
        if (name === "savePreferences") savedWires.push(String(args[0]));
        return String(args[0] ?? "") as unknown as T;
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
      getAudioContext: () => audio.context,
    });

    // 1. Clicking an upcoming floating label ("f" Parent Teacher Conference...) shows full title and no timer shortcut.
    const floatingF = fixtures.dial.querySelector('[data-testid="floating-label-f"]') as Element;
    expect(floatingF.getAttribute("role")).toBe("button");
    floatingF.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(
      fixtures.display.querySelector('[data-testid="event-details-title"]')?.textContent
    ).toBe("Parent Teacher Conference Planning Committee");
    expect(
      fixtures.display.querySelector(".event-details-actions")?.hasAttribute("hidden")
    ).toBe(true);

    // Dismiss via Escape.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).toBeNull();

    // 2. Clicking the active draining agenda card ("n" Tidy Up and Line Up, 14 min remaining) shows the shortcut.
    const agendaN = fixtures.panel.querySelector('[data-testid="agenda-card-group-n"]') as Element;
    expect(agendaN.getAttribute("role")).toBe("button");
    agendaN.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(
      fixtures.display.querySelector('[data-testid="event-details-title"]')?.textContent
    ).toBe("Tidy Up and Line Up");
    expect(
      fixtures.display.querySelector('[data-testid="event-details-timer-countdown"]')?.textContent
    ).toBe("14:00");

    // Start Timer Until Event Ends -> opens Timer View with 14:00 without overwriting saved timerDurationSeconds pref.
    (
      fixtures.display.querySelector(
        '[data-testid="event-details-start-timer"]'
      ) as HTMLButtonElement
    ).click();

    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).toBeNull();
    const timerView = fixtures.board.querySelector("#timer-view") as HTMLElement;
    expect(timerView.hasAttribute("hidden")).toBe(false);
    expect(
      timerView.querySelector('[data-testid="timer-face-readout"]')?.textContent
    ).toBe("14:00");
    expect(savedWires).toEqual([]);

    // 3. Switch back to clock view, advance 2 minutes, click active event arc "n" -> triggers #47 replace confirmation.
    (fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement).click();
    currentTime = new Date(2026, 11, 28, 3, 2, 0, 0);
    timers.fireInterval(TICK_INTERVAL_MS);

    const arcN = fixtures.dial.querySelector('[data-testid="event-arc-group-n"]') as Element;
    expect(arcN.getAttribute("role")).toBe("button");
    arcN.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    (
      fixtures.display.querySelector(
        '[data-testid="event-details-start-timer"]'
      ) as HTMLButtonElement
    ).click();

    // Replace confirmation modal opens on top of details card.
    const confirmDialog = fixtures.display.querySelector('[data-testid="timer-clear-dialog"]');
    expect(confirmDialog?.textContent).toContain("Replace Active Timer?");
    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).not.toBeNull();

    // Escape dismisses ONLY the confirm dialog, keeping the details card open.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(fixtures.display.querySelector('[data-testid="timer-clear-dialog"]')).toBeNull();
    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).not.toBeNull();

    // Confirm replacement after 30s delay -> recomputes fresh 11:30 remaining rather than stale 12:00.
    (
      fixtures.display.querySelector(
        '[data-testid="event-details-start-timer"]'
      ) as HTMLButtonElement
    ).click();
    currentTime = new Date(2026, 11, 28, 3, 2, 30, 0);
    (
      fixtures.display.querySelector('[data-testid="timer-clear-confirm"]') as HTMLButtonElement
    ).click();

    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).toBeNull();
    expect(timerView.hasAttribute("hidden")).toBe(false);
    expect(
      timerView.querySelector('[data-testid="timer-face-readout"]')?.textContent
    ).toBe("11:30");

    // 4. After stop(), clicking an arc no longer opens the details card.
    handle.stop();
    arcN.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).toBeNull();
  });

  it("persists active timer lifecycle and restores running/paused timers (with event accent color) on reload while silently dismissing expired ones (#274, #276)", async () => {
    const t0 = new Date(2026, 11, 28, 10, 0, 0, 0);
    const tReload = new Date(t0.getTime() + 90_000); // 1m 30s later

    // 1. Live running event-colored timer persisted in data-active-timer -> resumes at 03:30 remaining,
    // preserves yellow event accent across shell & pill, and unlocks audio on first gesture.
    const runningWire = `st=running;d=300;b=0;s=${t0.getTime()};c=eab308`;
    const runningFixtures = createDomFixtures({
      demo: false,
      attrs: { "data-active-timer": runningWire },
    });
    const timers1 = createManualTimers();
    const audio1 = createFakeAudioContext();
    let audioContextCalls = 0;
    const serverCalls1: { name: string; args: unknown[] }[] = [];

    const handle1 = bootWithCleanup(activeHandles, {
      mounts: runningFixtures,
      now: () => new Date(tReload.getTime()),
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>(name: string, ...args: unknown[]): Promise<T> => {
        serverCalls1.push({ name, args });
        return (name === "getEvents" ? [] : "") as unknown as T;
      },
      setInterval: timers1.setInterval,
      clearInterval: timers1.clearInterval,
      setTimeout: timers1.setTimeout,
      clearTimeout: timers1.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
      getAudioContext: () => {
        audioContextCalls += 1;
        return audio1.context;
      },
    });

    const timerView1 = runningFixtures.board.querySelector("#timer-view") as HTMLElement;
    const shell1 = timerView1.querySelector('[data-testid="timer-view-shell"]') as HTMLElement;
    const barBtn1 = runningFixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;
    expect(timerView1.hasAttribute("hidden")).toBe(false);
    expect(runningFixtures.dial.hasAttribute("hidden")).toBe(true);
    expect(
      timerView1.querySelector('[data-testid="timer-face-readout"]')?.textContent
    ).toBe("03:30");
    expect(shell1.style.getPropertyValue("--timer-accent").toLowerCase()).toBe("#eab308");
    expect(barBtn1.style.getPropertyValue("--timer-accent").toLowerCase()).toBe("#eab308");
    expect(audioContextCalls).toBe(0);

    // Opportunistic one-shot audio unlock fires on first user gesture.
    document.dispatchEvent(new Event("pointerdown"));
    expect(audioContextCalls).toBe(1);
    document.dispatchEvent(new Event("pointerdown"));
    expect(audioContextCalls).toBe(1);

    // Pause persists paused state (preserving c=eab308); Clear invokes clearActiveTimer.
    (timerView1.querySelector('[data-testid="timer-btn-pause"]') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(
      serverCalls1.some(
        (c) => c.name === "saveActiveTimer" && String(c.args[0]) === "st=paused;d=300;b=90000;c=eab308"
      )
    ).toBe(true);

    (timerView1.querySelector('[data-testid="timer-btn-clear"]') as HTMLButtonElement).click();
    (runningFixtures.display.querySelector('[data-testid="timer-clear-confirm"]') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(serverCalls1.some((c) => c.name === "clearActiveTimer")).toBe(true);
    handle1.stop();

    // 2. Paused timer persisted in data-active-timer -> resumes paused at exact remaining time.
    const pausedFixtures = createDomFixtures({
      demo: false,
      attrs: { "data-active-timer": "st=paused;d=300;b=120000" },
    });
    const timers2 = createManualTimers();
    const handle2 = bootWithCleanup(activeHandles, {
      mounts: pausedFixtures,
      now: () => new Date(tReload.getTime()),
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>(name: string): Promise<T> =>
        (name === "getEvents" ? [] : "") as unknown as T,
      setInterval: timers2.setInterval,
      clearInterval: timers2.clearInterval,
      setTimeout: timers2.setTimeout,
      clearTimeout: timers2.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    const timerView2 = pausedFixtures.board.querySelector("#timer-view") as HTMLElement;
    expect(timerView2.hasAttribute("hidden")).toBe(false);
    expect(timerView2.querySelector('[data-testid="timer-face-readout"]')?.textContent).toBe("03:00");
    expect(timerView2.querySelector('[data-testid="timer-face-status"]')?.textContent).toBe("PAUSED");
    handle2.stop();

    // 3. Expired timer on reload -> NOT displayed, zero chimes, silently calls clearActiveTimer.
    const expiredFixtures = createDomFixtures({
      demo: false,
      attrs: { "data-active-timer": `st=running;d=60;b=0;s=${t0.getTime()}` },
    });
    const timers3 = createManualTimers();
    const audio3 = createFakeAudioContext();
    const serverCalls3: string[] = [];
    const handle3 = bootWithCleanup(activeHandles, {
      mounts: expiredFixtures,
      now: () => new Date(tReload.getTime()), // 90s elapsed > 60s duration
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>(name: string): Promise<T> => {
        serverCalls3.push(name);
        return (name === "getEvents" ? [] : "") as unknown as T;
      },
      setInterval: timers3.setInterval,
      clearInterval: timers3.clearInterval,
      setTimeout: timers3.setTimeout,
      clearTimeout: timers3.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
      getAudioContext: () => audio3.context,
    });
    await Promise.resolve();
    const timerView3 = expiredFixtures.board.querySelector("#timer-view") as HTMLElement;
    expect(timerView3.hasAttribute("hidden")).toBe(true);
    expect(expiredFixtures.dial.hasAttribute("hidden")).toBe(false);
    expect(audio3.oscillatorsCreated).toBe(0);
    expect(serverCalls3).toContain("clearActiveTimer");
    handle3.stop();

    // 4. Demo / pinned loads ignore data-active-timer completely.
    const demoFixtures = createDomFixtures({
      demo: true,
      attrs: { "data-active-timer": runningWire },
    });
    const timers4 = createManualTimers();
    const demoCalls: string[] = [];
    const handle4 = bootWithCleanup(activeHandles, {
      mounts: demoFixtures,
      now: () => new Date(tReload.getTime()),
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>(name: string): Promise<T> => {
        demoCalls.push(name);
        return "" as unknown as T;
      },
      setInterval: timers4.setInterval,
      clearInterval: timers4.clearInterval,
      setTimeout: timers4.setTimeout,
      clearTimeout: timers4.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    expect((demoFixtures.board.querySelector("#timer-view") as HTMLElement).hasAttribute("hidden")).toBe(true);
    expect(demoCalls).toEqual([]);
    handle4.stop();
  });

  it("opens timer options from Event Details split dropdown, applies event color across bands/pill/restart, and resets on standalone/clear (#273, #274)", async () => {
    const fixtures = createDomFixtures({ demo: false });
    const timers = createManualTimers();
    const audio = createFakeAudioContext();
    const savedWires: string[] = [];

    mockBox(fixtures.board, () => makeRect(0, 0, 1920, 1000));
    mockBox(fixtures.dial, () => makeRect(0, 0, 1400, 1000));
    mockBox(fixtures.panel, () => makeRect(1400, 0, 420, 1000));

    // Active yellow event with 26 seconds remaining (sub-minute edge case for #273).
    const currentTime = new Date(2026, 11, 28, 9, 59, 34, 0);
    const activeEvent: ClockEventInput = {
      id: "evt-yellow",
      title: "🟡 Tidy Up",
      startDate: new Date(2026, 11, 28, 9, 45, 0, 0).toISOString(),
      endDate: new Date(2026, 11, 28, 10, 0, 0, 0).toISOString(),
      isAllDay: false,
      fallbackColor: "#3b82f6",
    };

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentTime.getTime()),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>(name: string, ...args: unknown[]): Promise<T> => {
        if (name === "getEvents") return [activeEvent] as unknown as T;
        if (name === "savePreferences") savedWires.push(String(args[0]));
        return String(args[0] ?? "") as unknown as T;
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
      getAudioContext: () => audio.context,
    });
    await Promise.resolve();
    await Promise.resolve();

    // Open Event Details card and click dropdown toggle.
    const cardTarget = fixtures.panel.querySelector('[data-testid="agenda-card-group-evt-yellow"]') as Element;
    cardTarget.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    const optionsBtn = fixtures.display.querySelector(
      '[data-testid="event-details-timer-options"]'
    ) as HTMLButtonElement;
    optionsBtn.click();

    const popover = fixtures.display.querySelector('[data-testid="timer-setup-popover"]') as HTMLElement;
    expect(popover).not.toBeNull();
    expect(popover.dataset["popoverContext"]).toBe("event-details");
    expect(optionsBtn.getAttribute("aria-expanded")).toBe("true");
    // Sub-minute remaining duration (26s) is preserved verbatim, not bumped to 01:00.
    expect(
      popover.querySelector('[data-testid="timer-popover-duration"]')?.textContent
    ).toBe("00:26");

    // Pressing Escape closes ONLY the popover, leaving Event Details open.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(fixtures.display.querySelector('[data-testid="timer-setup-popover"]')).toBeNull();
    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).not.toBeNull();
    expect(optionsBtn.getAttribute("aria-expanded")).toBe("false");

    // Re-open dropdown, switch to Pie + Fills, click Start -> saves options (NOT timerDurationSeconds),
    // applies yellow event color to pie and toolbar pill.
    optionsBtn.click();
    (fixtures.display.querySelector('[data-testid="timer-style-pie"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-direction-fills"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();

    expect(fixtures.display.querySelector('[data-testid="timer-setup-popover"]')).toBeNull();
    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).toBeNull();
    expect(savedWires).toHaveLength(1);
    expect(savedWires[0]).toContain("timerStyle=pie");
    expect(savedWires[0]).toContain("timerDirection=fills");
    expect(savedWires[0]).not.toContain("timerDurationSeconds=");

    const timerView = fixtures.board.querySelector("#timer-view") as HTMLElement;
    const shell = timerView.querySelector('[data-testid="timer-view-shell"]') as HTMLElement;
    const timerBtn = fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;
    expect(shell.style.getPropertyValue("--timer-accent").toLowerCase()).toBe("#eab308");
    expect(timerBtn.style.getPropertyValue("--timer-accent").toLowerCase()).toBe("#eab308");

    // Restart preserves the source event's color.
    (timerView.querySelector('[data-testid="timer-btn-restart"]') as HTMLButtonElement).click();
    expect(shell.style.getPropertyValue("--timer-accent").toLowerCase()).toBe("#eab308");
    expect(timerBtn.style.getPropertyValue("--timer-accent").toLowerCase()).toBe("#eab308");

    // Clear resets toolbar button accent to neutral idle styling; standalone timer uses default sky blue.
    (timerView.querySelector('[data-testid="timer-btn-clear"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-clear-confirm"]') as HTMLButtonElement).click();
    expect(timerBtn.style.getPropertyValue("--timer-accent")).toBe("");

    timerBtn.click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    const standaloneShell = timerView.querySelector('[data-testid="timer-view-shell"]') as HTMLElement;
    expect(standaloneShell.style.getPropertyValue("--timer-accent")).toBe("#38bdf8");
    expect(timerBtn.style.getPropertyValue("--timer-accent")).toBe("");
  });

  it("animates a visible running timer smoothly via requestAnimationFrame and pauses on reduced-motion, pause, view-switch, or stop (#272)", () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    const audio = createFakeAudioContext();

    let currentTime = new Date(2026, 11, 28, 3, 0, 0, 0);
    let nextRafId = 1;
    const rafQueue = new Map<number, (ts: number) => void>();
    let cancelledIds: number[] = [];

    const handle = bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentTime.getTime()),
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>(_name: string, wire?: unknown): Promise<T> =>
        String(wire ?? "") as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      requestAnimationFrame: (fn) => {
        const id = nextRafId++;
        rafQueue.set(id, fn);
        return id;
      },
      cancelAnimationFrame: (id) => {
        cancelledIds.push(id);
        rafQueue.delete(id);
      },
      observeResize: () => () => undefined,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => false,
      getAudioContext: () => audio.context,
    });

    // No rAF scheduled while no timer is running.
    expect(rafQueue.size).toBe(0);

    // Start a 1-minute timer -> schedules one rAF loop.
    (fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-preset-minutes="1"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    expect(rafQueue.size).toBe(1);

    // Advance 500ms (sub-second!) and fire one rAF frame -> SVG arc advances smoothly before 1s tick.
    currentTime = new Date(currentTime.getTime() + 500);
    const [[firstId, firstCb]] = [...rafQueue.entries()];
    rafQueue.delete(firstId);
    firstCb(500);
    const fillPath = fixtures.board
      .querySelector('#timer-view [data-testid="timer-band-fill-0"]')
      ?.getAttribute("d") ?? "";
    expect(fillPath).toContain("A 240 240");
    expect(rafQueue.size).toBe(1);

    // Switching to clock view cancels rAF immediately; switching back resumes it.
    (fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement).click();
    expect(rafQueue.size).toBe(0);
    expect(cancelledIds.length).toBeGreaterThan(0);

    (fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement).click();
    expect(rafQueue.size).toBe(1);

    // Pausing cancels rAF; resuming re-arms it.
    (fixtures.board.querySelector('[data-testid="timer-btn-pause"]') as HTMLButtonElement).click();
    expect(rafQueue.size).toBe(0);
    (fixtures.board.querySelector('[data-testid="timer-btn-resume"]') as HTMLButtonElement).click();
    expect(rafQueue.size).toBe(1);

    // stop() cancels rAF cleanly.
    handle.stop();
    expect(rafQueue.size).toBe(0);
  });

  it("repeats expiry chime until dismissed, restarted, or stopped, turns toolbar button into Dismiss, and stays silent when muted (#271)", () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    const audio = createFakeAudioContext();
    let currentTime = new Date(2026, 11, 28, 3, 0, 0, 0);

    const handle = bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentTime.getTime()),
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>(_name: string, wire?: unknown): Promise<T> =>
        String(wire ?? "") as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
      getAudioContext: () => audio.context,
    });

    const timerBtn = fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;
    const timerView = fixtures.board.querySelector("#timer-view") as HTMLElement;

    // Start 1-minute unmuted timer and let it expire.
    timerBtn.click();
    (fixtures.display.querySelector('[data-preset-minutes="1"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();

    currentTime = new Date(currentTime.getTime() + 61_000);
    timers.fireInterval(TICK_INTERVAL_MS);

    // Chime played immediately (2 oscillators) and scheduled one repeat interval; toolbar shows Dismiss.
    expect(audio.oscillatorsCreated).toBe(2);
    expect(
      timers.intervals.filter((i) => i.ms === EXPIRY_CHIME_REPEAT_MS && !i.cleared)
    ).toHaveLength(1);
    expect(timerBtn.textContent).toBe("Dismiss");
    expect(timerBtn.hasAttribute("aria-pressed")).toBe(false);
    expect(timerBtn.getAttribute("aria-label")).toBe("Dismiss expired timer");

    // Firing the repeat interval plays the two-note chime again.
    timers.fireInterval(EXPIRY_CHIME_REPEAT_MS);
    expect(audio.oscillatorsCreated).toBe(4);

    // Clicking toolbar Dismiss stops repeat chime, clears timer, and returns to clock view.
    timerBtn.click();
    expect(
      timers.intervals.filter((i) => i.ms === EXPIRY_CHIME_REPEAT_MS && !i.cleared)
    ).toHaveLength(0);
    expect(timerView.hasAttribute("hidden")).toBe(true);
    expect(fixtures.dial.hasAttribute("hidden")).toBe(false);
    expect(timerBtn.textContent).toBe("⏱ Timer");

    // Expire again, then click Restart -> repeat interval is cancelled immediately.
    timerBtn.click();
    (fixtures.display.querySelector('[data-preset-minutes="1"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    currentTime = new Date(currentTime.getTime() + 61_000);
    timers.fireInterval(TICK_INTERVAL_MS);
    expect(audio.oscillatorsCreated).toBe(6);
    expect(
      timers.intervals.filter((i) => i.ms === EXPIRY_CHIME_REPEAT_MS && !i.cleared)
    ).toHaveLength(1);

    (timerView.querySelector('[data-testid="timer-btn-restart"]') as HTMLButtonElement).click();
    expect(
      timers.intervals.filter((i) => i.ms === EXPIRY_CHIME_REPEAT_MS && !i.cleared)
    ).toHaveLength(0);
    expect(timerBtn.textContent).toContain("⏱");

    // Expire again, then call stop() -> no leaked repeat interval.
    currentTime = new Date(currentTime.getTime() + 61_000);
    timers.fireInterval(TICK_INTERVAL_MS);
    expect(
      timers.intervals.filter((i) => i.ms === EXPIRY_CHIME_REPEAT_MS && !i.cleared)
    ).toHaveLength(1);
    handle.stop();
    expect(
      timers.intervals.filter((i) => i.ms === EXPIRY_CHIME_REPEAT_MS && !i.cleared)
    ).toHaveLength(0);

    // Muted expired timer schedules zero repeat intervals and creates zero audio nodes.
    const mutedFixtures = createDomFixtures({ demo: true, wire: "timerMuted=1" });
    const mutedTimers = createManualTimers();
    const mutedAudio = createFakeAudioContext();
    let mutedTime = new Date(2026, 11, 28, 3, 0, 0, 0);

    bootWithCleanup(activeHandles, {
      mounts: mutedFixtures,
      now: () => new Date(mutedTime.getTime()),
      clockPin: null,
      panelPermitted: false,
      callServer: async <T>(_name: string, wire?: unknown): Promise<T> =>
        String(wire ?? "") as unknown as T,
      setInterval: mutedTimers.setInterval,
      clearInterval: mutedTimers.clearInterval,
      setTimeout: mutedTimers.setTimeout,
      clearTimeout: mutedTimers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
      getAudioContext: () => mutedAudio.context,
    });

    const mutedBtn = mutedFixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;
    mutedBtn.click();
    (mutedFixtures.display.querySelector('[data-preset-minutes="1"]') as HTMLButtonElement).click();
    (mutedFixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    mutedTime = new Date(mutedTime.getTime() + 61_000);
    mutedTimers.fireInterval(TICK_INTERVAL_MS);

    expect(mutedAudio.oscillatorsCreated).toBe(0);
    expect(
      mutedTimers.intervals.filter((i) => i.ms === EXPIRY_CHIME_REPEAT_MS)
    ).toHaveLength(0);
    expect(mutedBtn.textContent).toBe("Dismiss");
  });

  it("opens the side drawer, live-applies preference edits without interrupting an active timer, clears URL overrides, and syncs all surfaces on 2-tap Reset (#275)", async () => {
    const fixtures = createDomFixtures({
      demo: true,
      wire: "dialScale=1h;showSeconds=0;showEventDurations=1;timeFormat=12h;showAgendaPanel=1;showDigitalTimes=1;agendaSide=right",
      deploymentWire: "",
      attrs: {
        "data-durations": "0",
        "data-time-format": "24h",
        "data-panel": "1",
        "data-times": "1",
        "data-agenda-side": "left",
        "data-scale": "1h",
      },
    });
    mockBox(fixtures.board, () => makeRect(0, 0, 1920, 1000));
    mockBox(fixtures.dial, () => makeRect(0, 0, 1400, 1000));
    mockBox(fixtures.panel, () => makeRect(1400, 0, 420, 1000));

    const timers = createManualTimers();
    const savedWires: string[] = [];
    const resetWires: string[] = [];
    let currentSearch =
      "?demo=1&now=04:15&freeze=1&scale=1h&durations=0&timeFormat=24h&panel=1&times=1&agendaSide=left";
    const replacedUrls: string[] = [];

    const handle = bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(2026, 11, 28, 4, 15, 0, 0),
      clockPin: null,
      callServer: async <T>(name: string, wire?: unknown): Promise<T> => {
        if (name === "savePreferences") savedWires.push(String(wire ?? ""));
        if (name === "resetPreferences") resetWires.push(String(wire ?? ""));
        return "" as unknown as T;
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      locationSearch: () => currentSearch,
      replaceUrl: (next) => {
        currentSearch = next;
        replacedUrls.push(next);
      },
      reducedMotion: () => true,
    });

    // Initial overrides apply: scale=1h, showSeconds=0, durations=0, timeFormat=24h, agendaSide=left.
    expect(fixtures.dial.querySelector('[data-testid="second-hand"]')).toBeNull();
    expect(fixtures.board.dataset["agendaSide"]).toBe("left");
    expect(fixtures.panel.hasAttribute("hidden")).toBe(false);

    // Start a timer first — drawer toggles & reset must NOT interrupt it.
    const timerBtn = fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;
    timerBtn.click();
    (fixtures.display.querySelector('[data-preset-minutes="5"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    expect(timerBtn.dataset["timerState"]).toBe("running");

    // Open menu drawer -> closes popover/details if any, sets aria-expanded="true".
    const menuBtn = fixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement;
    menuBtn.click();
    expect(menuBtn.getAttribute("aria-expanded")).toBe("true");
    const drawer = fixtures.display.querySelector('[data-testid="side-drawer-backdrop"]') as HTMLElement;
    expect(drawer.hasAttribute("hidden")).toBe(false);

    // Toggle Second hand ON -> immediate live clock-face update.
    (drawer.querySelector('[data-testid="pref-show-seconds"]') as HTMLButtonElement).click();
    expect(fixtures.dial.querySelector('[data-testid="second-hand"]')).not.toBeNull();

    // Toggle Event durations ON -> clears conflicting ?durations=0 & data-durations.
    (drawer.querySelector('[data-testid="pref-show-event-durations"]') as HTMLButtonElement).click();
    expect(fixtures.dial.dataset["durations"]).toBeUndefined();
    expect(currentSearch).not.toContain("durations=");
    expect(currentSearch).toContain("now=04:15");

    // Toggle Time format to 12h -> clears conflicting ?timeFormat=24h & data-time-format.
    (drawer.querySelector('[data-testid="pref-time-format-12h"]') as HTMLInputElement).click();
    expect(fixtures.dial.dataset["timeFormat"]).toBeUndefined();
    expect(currentSearch).not.toContain("timeFormat=");

    // Toggle Agenda side to right -> board flips right, clears ?agendaSide=left.
    (drawer.querySelector('[data-testid="pref-agenda-side-right"]') as HTMLInputElement).click();
    expect(fixtures.board.dataset["agendaSide"]).toBe("right");
    expect(currentSearch).not.toContain("agendaSide=");

    // Toggle Agenda panel OFF -> panel hides, dependent controls dim, clears ?panel=1.
    (drawer.querySelector('[data-testid="pref-show-agenda-panel"]') as HTMLButtonElement).click();
    expect(fixtures.panel.hasAttribute("hidden")).toBe(true);
    expect(currentSearch).not.toContain("panel=");
    expect(
      (drawer.querySelector('[data-testid="pref-show-digital-times"]') as HTMLButtonElement).disabled
    ).toBe(true);

    // Active timer was never interrupted by live preference edits.
    expect(timerBtn.dataset["timerState"]).toBe("running");

    // Confirm 2-tap Reset -> calls preferences.reset, clears remaining URL overrides, syncs scale switch back to 12h, re-shows panel, re-enables controls.
    (drawer.querySelector('[data-testid="pref-reset-button"]') as HTMLButtonElement).click();
    expect(resetWires).toHaveLength(0);
    (drawer.querySelector('[data-testid="pref-reset-confirm"]') as HTMLButtonElement).click();
    // Flush the single-flight preference queue so the preceding in-flight save settles before reset sends.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(resetWires).toHaveLength(1);
    expect(currentSearch).not.toContain("scale=");
    expect(currentSearch).not.toContain("times=");
    expect(currentSearch).toContain("now=04:15");
    expect(fixtures.panel.hasAttribute("hidden")).toBe(false);
    expect(
      (fixtures.bar.querySelector('.scale-switch') as HTMLElement).dataset["scale"]
    ).toBe("12h");
    expect(
      (drawer.querySelector('[data-testid="pref-show-digital-times"]') as HTMLButtonElement).disabled
    ).toBe(false);
    expect(
      drawer.querySelector('[data-testid="pref-show-seconds"]')?.getAttribute("aria-checked")
    ).toBe("true");
    expect(timerBtn.dataset["timerState"]).toBe("running");

    // Escape closes drawer and restores focus to hamburger button.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(drawer.hasAttribute("hidden")).toBe(true);
    expect(menuBtn.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(menuBtn);

    // stop() cleans up the drawer DOM and listeners.
    menuBtn.click();
    expect(drawer.hasAttribute("hidden")).toBe(false);
    handle.stop();
    expect(drawer.isConnected).toBe(false);
    expect(replacedUrls.length).toBeGreaterThan(0);
    expect(savedWires.length).toBeGreaterThan(0);
  });

  it("closes an open drawer when opening the timer setup popover or event details card (#275)", () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(2026, 11, 28, 4, 15, 0, 0),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>() => "" as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });

    const menuBtn = fixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement;
    const timerBtn = fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;
    const drawer = fixtures.display.querySelector('[data-testid="side-drawer-backdrop"]') as HTMLElement;

    // Opening timer popover closes open drawer.
    menuBtn.click();
    expect(drawer.hasAttribute("hidden")).toBe(false);
    timerBtn.click();
    expect(drawer.hasAttribute("hidden")).toBe(true);
    expect(menuBtn.getAttribute("aria-expanded")).toBe("false");
    expect(fixtures.display.querySelector('[data-testid="timer-setup-popover"]')).not.toBeNull();

    // Opening drawer closes open timer popover.
    menuBtn.click();
    expect(drawer.hasAttribute("hidden")).toBe(false);
    expect(fixtures.display.querySelector('[data-testid="timer-setup-popover"]')).toBeNull();

    // Opening event details closes open drawer.
    const eventTarget = fixtures.dial.querySelector("[data-event-id]") as Element;
    eventTarget.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(drawer.hasAttribute("hidden")).toBe(true);
    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).not.toBeNull();

    // Opening drawer closes open event details.
    menuBtn.click();
    expect(drawer.hasAttribute("hidden")).toBe(false);
    expect(fixtures.display.querySelector('[data-testid="event-details-dialog"]')).toBeNull();

    // Opening drawer closes an active timer clear confirmation dialog (no Escape overlap).
    menuBtn.click();
    timerBtn.click();
    (fixtures.display.querySelector('[data-preset-minutes="5"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    (fixtures.board.querySelector('[data-testid="timer-btn-clear"]') as HTMLButtonElement).click();
    expect(fixtures.display.querySelector('[data-testid="timer-clear-dialog"]')).not.toBeNull();

    menuBtn.click();
    expect(drawer.hasAttribute("hidden")).toBe(false);
    expect(fixtures.display.querySelector('[data-testid="timer-clear-dialog"]')).toBeNull();
  });

  it("mounts preview controls in liveSlot, keeps activeTimer & schedule-status on real wall clock, guards stale fetches, reformats pill on timeFormat toggle, and auto-returns after 15m idle (#277)", async () => {
    const fixtures = createDomFixtures({ demo: false });
    const timers = createManualTimers();
    let realNow = new Date(2026, 11, 28, 9, 0, 0, 0);
    const savedCalls: string[] = [];

    interface PendingFetch {
      args: unknown[];
      resolve: (events: ClockEventInput[]) => void;
    }
    const pendingFetches: PendingFetch[] = [];

    const liveEvent: ClockEventInput = {
      id: "live-1",
      title: "Live Morning Reading",
      startDate: new Date(2026, 11, 28, 9, 0, 0, 0).toISOString(),
      endDate: new Date(2026, 11, 28, 10, 0, 0, 0).toISOString(),
      isAllDay: false,
      fallbackColor: "#3b82f6",
    };
    const previewEvent: ClockEventInput = {
      id: "preview-1",
      title: "Preview Afternoon Art",
      startDate: new Date(2027, 0, 4, 14, 0, 0, 0).toISOString(),
      endDate: new Date(2027, 0, 4, 15, 0, 0, 0).toISOString(),
      isAllDay: false,
      fallbackColor: "#eab308",
    };

    const handle = bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(realNow.getTime()),
      clockPin: null,
      panelPermitted: true,
      callServer: <T>(name: string, ...args: unknown[]): Promise<T> => {
        if (name === "savePreferences") {
          savedCalls.push(String(args[0] ?? ""));
          return Promise.resolve("" as unknown as T);
        }
        if (name === "getEvents") {
          return new Promise<T>((resolve) => {
            pendingFetches.push({
              args,
              resolve: (events) => resolve(events as unknown as T),
            });
          });
        }
        return Promise.resolve("" as unknown as T);
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });

    // Resolve initial live fetch.
    expect(pendingFetches).toHaveLength(1);
    pendingFetches[0].resolve([liveEvent]);
    await Promise.resolve();
    await Promise.resolve();
    expect(fixtures.status.hasAttribute("hidden")).toBe(true);
    expect(fixtures.dial.querySelector('[data-testid="event-arc-live-1"]')).not.toBeNull();

    // Start a 5-minute active timer at realNow (09:00:00).
    const timerBtn = fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;
    timerBtn.click();
    (fixtures.display.querySelector('[data-preset-minutes="5"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    expect(timerBtn.dataset["timerState"]).toBe("running");

    // Open menu -> live section is visible above Display preferences with preview controls.
    const menuBtn = fixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement;
    menuBtn.click();
    const liveSection = fixtures.display.querySelector(
      '[data-testid="side-drawer-live-section"]'
    ) as HTMLElement;
    expect(liveSection.hasAttribute("hidden")).toBe(false);
    const input = fixtures.display.querySelector(
      '[data-testid="preview-datetime-input"]'
    ) as HTMLInputElement;
    expect(input.value).toBe("2026-12-28T09:00");

    // Enter UI preview mode for a future date (2027-01-04 14:15).
    const savesBeforePreview = savedCalls.length;
    input.value = "2027-01-04T14:15";
    (fixtures.display.querySelector('[data-testid="preview-apply-button"]') as HTMLButtonElement).click();

    // Drawer closed, preview mode active, fuchsia styling + exit button + top-bar pill shown, #status stays hidden (0 px cost).
    const drawer = fixtures.display.querySelector('[data-testid="side-drawer-backdrop"]') as HTMLElement;
    expect(drawer.hasAttribute("hidden")).toBe(true);
    expect(savedCalls).toHaveLength(savesBeforePreview);
    expect(fixtures.status.hasAttribute("hidden")).toBe(true);
    expect(
      fixtures.dial.querySelector('[data-testid="clock-face"]')?.getAttribute("data-preview-mode")
    ).toBe("true");
    expect(fixtures.dial.querySelector('[data-testid="clock-preview-exit"]')).not.toBeNull();
    // #298: Preview pill moved out of #bar into #dial's shared above-dial header slot.
    expect(fixtures.bar.querySelector('[data-testid="preview-bar-pill"]')).toBeNull();
    const header = fixtures.dial.querySelector('[data-testid="dial-header"]') as HTMLElement;
    expect(header.dataset["mode"]).toBe("preview");
    const pill = header.querySelector('[data-testid="preview-bar-pill"]') as HTMLButtonElement;
    expect(pill.hasAttribute("hidden")).toBe(false);
    expect(pill.querySelector(".preview-bar-pill-label")?.textContent).toContain("2:15 PM");

    // Active timer is completely undisturbed by jumping preview forward a week.
    expect(timerBtn.dataset["timerState"]).toBe("running");
    expect(timerBtn.textContent).toContain("5:00");
    realNow = new Date(realNow.getTime() + 10_000);
    timers.fireInterval(TICK_INTERVAL_MS);
    expect(timerBtn.textContent).toContain("4:50");
    expect(timerBtn.dataset["timerState"]).toBe("running");

    // Resolve preview fetch (gen 2) and simulate stale earlier fetch returning late (gen 1 ignored!).
    expect(pendingFetches).toHaveLength(2);
    pendingFetches[1].resolve([previewEvent]);
    await Promise.resolve();
    await Promise.resolve();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-preview-1"]')).not.toBeNull();

    // Trigger another preview change (gen 3), then a poll (gen 4), and resolve gen 3 AFTER gen 4.
    menuBtn.click();
    input.value = "2027-01-04T14:30";
    (fixtures.display.querySelector('[data-testid="preview-apply-button"]') as HTMLButtonElement).click();
    expect(pendingFetches).toHaveLength(3);
    timers.fireInterval(POLL_INTERVAL_MS);
    expect(pendingFetches).toHaveLength(4);
    pendingFetches[3].resolve([previewEvent]);
    await Promise.resolve();
    await Promise.resolve();
    // Stale gen 3 resolves with liveEvent — must be ignored!
    pendingFetches[2].resolve([liveEvent]);
    await Promise.resolve();
    await Promise.resolve();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-preview-1"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-live-1"]')).toBeNull();

    // Verify schedule-status freshness used realNow (2026-12-28 09:00:10), NOT preview date (2027-01-04).
    timers.fireInterval(POLL_INTERVAL_MS);
    expect(pendingFetches).toHaveLength(5);
    pendingFetches[4].resolve([previewEvent]);
    await Promise.resolve();
    await Promise.resolve();
    // Next fetch fails -> status becomes stale showing realNow time (09:00), NOT 14:30.
    menuBtn.click();
    (drawer.querySelector('[data-testid="pref-time-format-24h"]') as HTMLInputElement).click();
    expect(pill.querySelector(".preview-bar-pill-label")?.textContent).toContain("14:30");
    // Fail a refresh and check status timestamp.
    const failingBootTimers = createManualTimers();
    const failFixtures = createDomFixtures({ demo: false });
    let failCall = 0;
    const failHandle = bootWithCleanup(activeHandles, {
      mounts: failFixtures,
      now: () => new Date(2026, 11, 28, 9, 5, 0, 0),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>(name: string): Promise<T> => {
        if (name === "getEvents") {
          failCall += 1;
          if (failCall >= 3) throw new Error("offline");
          return [] as unknown as T;
        }
        return "" as unknown as T;
      },
      setInterval: failingBootTimers.setInterval,
      clearInterval: failingBootTimers.clearInterval,
      setTimeout: failingBootTimers.setTimeout,
      clearTimeout: failingBootTimers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    await Promise.resolve();
    await Promise.resolve();
    (failFixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement).click();
    const failInput = failFixtures.display.querySelector(
      '[data-testid="preview-datetime-input"]'
    ) as HTMLInputElement;
    failInput.value = "2027-05-01T18:45";
    (
      failFixtures.display.querySelector('[data-testid="preview-apply-button"]') as HTMLButtonElement
    ).click();
    await Promise.resolve();
    await Promise.resolve();
    (failFixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement).click();
    (
      failFixtures.display.querySelector('[data-testid="pref-time-format-24h"]') as HTMLInputElement
    ).click();
    failingBootTimers.fireInterval(POLL_INTERVAL_MS);
    await Promise.resolve();
    await Promise.resolve();
    expect(failFixtures.status.textContent).toBe("Schedule last updated 09:05");
    failHandle.stop();

    // 15-minute idle auto-return timer fires and exits preview mode cleanly.
    const activeIdleTimers = timers.timeouts.filter(
      (t) => !t.cleared && t.ms === PREVIEW_IDLE_TIMEOUT_MS
    );
    expect(activeIdleTimers).toHaveLength(1);
    activeIdleTimers[0].cleared = true;
    activeIdleTimers[0].fn();
    expect(
      fixtures.dial.querySelector('[data-testid="clock-face"]')?.hasAttribute("data-preview-mode")
    ).toBe(false);
    expect(fixtures.dial.querySelector('[data-testid="clock-preview-exit"]')).toBeNull();
    expect(pill.hasAttribute("hidden")).toBe(true);

    // Re-enter preview and confirm stop() clears the idle timer.
    menuBtn.click();
    input.value = "2027-01-04T15:00";
    (fixtures.display.querySelector('[data-testid="preview-apply-button"]') as HTMLButtonElement).click();
    const beforeStop = timers.timeouts.filter(
      (t) => !t.cleared && t.ms === PREVIEW_IDLE_TIMEOUT_MS
    );
    expect(beforeStop).toHaveLength(1);
    handle.stop();
    expect(beforeStop[0].cleared).toBe(true);
  });

  it("activates UI preview styling only when ?previewUi=1 accompanies a clock pin, leaving plain ?now= pins unstyled (#277)", () => {
    const plainFixtures = createDomFixtures({ demo: true });
    const plainTimers = createManualTimers();
    const pin = parseClockPin("04:15", "1", new Date(2026, 11, 28, 12, 0, 0, 0));
    bootWithCleanup(activeHandles, {
      mounts: plainFixtures,
      clockPin: pin,
      panelPermitted: true,
      callServer: async <T>() => "" as unknown as T,
      setInterval: plainTimers.setInterval,
      clearInterval: plainTimers.clearInterval,
      setTimeout: plainTimers.setTimeout,
      clearTimeout: plainTimers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?demo=1&now=04:15&freeze=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    expect(
      plainFixtures.dial
        .querySelector('[data-testid="clock-face"]')
        ?.hasAttribute("data-preview-mode")
    ).toBe(false);
    expect(plainFixtures.bar.querySelector('[data-testid="preview-bar-pill"]')).toBeNull();

    const uiFixtures = createDomFixtures({ demo: true });
    const uiTimers = createManualTimers();
    bootWithCleanup(activeHandles, {
      mounts: uiFixtures,
      clockPin: pin,
      panelPermitted: true,
      callServer: async <T>() => "" as unknown as T,
      setInterval: uiTimers.setInterval,
      clearInterval: uiTimers.clearInterval,
      setTimeout: uiTimers.setTimeout,
      clearTimeout: uiTimers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?demo=1&now=04:15&freeze=1&previewUi=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    expect(
      uiFixtures.dial.querySelector('[data-testid="clock-face"]')?.getAttribute("data-preview-mode")
    ).toBe("true");
    expect(uiFixtures.dial.querySelector('[data-testid="clock-preview-exit"]')).not.toBeNull();
    expect(uiFixtures.bar.querySelector('[data-testid="preview-bar-pill"]')).toBeNull();
    expect(
      (uiFixtures.dial.querySelector('[data-testid="preview-bar-pill"]') as HTMLElement).hasAttribute(
        "hidden"
      )
    ).toBe(false);
    // Exiting via clock face ⏩ button returns cleanly to unstyled theme.
    uiFixtures.dial
      .querySelector('[data-testid="clock-preview-exit"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(
      uiFixtures.dial.querySelector('[data-testid="clock-face"]')?.hasAttribute("data-preview-mode")
    ).toBe(false);
    expect(
      (uiFixtures.dial.querySelector('[data-testid="preview-bar-pill"]') as HTMLElement).hasAttribute(
        "hidden"
      )
    ).toBe(true);
  });

  it("writes decoupled --panel-width-px from dial square, preserves wide on 1920x1080 with vertical #dial padding, and guards touch-drag from opening Event Details (#268)", () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();

    // Simulate 1920x1080 healthy board with vertical --label-frame = 78.84px owned by #dial.
    let boardW = 1762.32;
    let boardH = 991.44;
    let framePx = 78.84;

    const origGetComputedStyle = window.getComputedStyle;
    const styleSpy = vi.spyOn(window, "getComputedStyle").mockImplementation((el) => {
      const base = origGetComputedStyle(el);
      if (el === fixtures.dial) {
        return new Proxy(base, {
          get(target, prop) {
            if (prop === "paddingTop") return `${framePx}px`;
            if (prop === "paddingBottom") {
              return fixtures.board.dataset["panelMode"] === "bottom" ? "0px" : `${framePx}px`;
            }
            const value = Reflect.get(target, prop);
            return typeof value === "function" ? value.bind(target) : value;
          },
        });
      }
      return base;
    });

    try {
      mockBox(fixtures.board, () => makeRect(framePx, 88.56, boardW, boardH));
      mockBox(fixtures.dial, () => makeRect(framePx, 88.56, 1412.14, boardH));
      mockBox(fixtures.panel, () => makeRect(1490.98, 88.56, 350.18, boardH));
      mockBox(fixtures.status, () => makeRect(0, boardH + 88.56, 1920, 0));

      let triggerResize!: () => void;
      bootWithCleanup(activeHandles, {
        mounts: fixtures,
        now: () => new Date(2026, 11, 28, 3, 0, 0, 0),
        clockPin: null,
        panelPermitted: true,
        callServer: async <T>() => "" as unknown as T,
        setInterval: timers.setInterval,
        clearInterval: timers.clearInterval,
        setTimeout: timers.setTimeout,
        clearTimeout: timers.clearTimeout,
        observeResize: (_target, onResize) => {
          triggerResize = onResize;
          return () => undefined;
        },
        clientWidth: () => 1920,
        locationSearch: "?demo=1&now=03:00&freeze=1",
        replaceUrl: () => undefined,
        reducedMotion: () => true,
      });

      // Without subtracting 2 * 78.84px, 1762.32 / 991.44 = 1.778 would wrongly drop to narrow.
      expect(fixtures.board.dataset["panelMode"]).toBe("wide");
      expect(fixtures.panel.style.getPropertyValue("--panel-units")).toBe("252");
      expect(fixtures.panel.style.getPropertyValue("--panel-width-px")).toBe("350.18px");

      // Bottom mode (1024x768 -> 7.3vmin = 56.06px) clears --panel-units and --panel-width-px, and returning restores wide symmetrically.
      framePx = 56.06;
      boardW = 911.87;
      boardH = 705.02;
      triggerResize();
      expect(fixtures.board.dataset["panelMode"]).toBe("bottom");
      expect(fixtures.panel.style.getPropertyValue("--panel-units")).toBe("");
      expect(fixtures.panel.style.getPropertyValue("--panel-width-px")).toBe("");

      framePx = 78.84;
      boardW = 1762.32;
      boardH = 991.44;
      triggerResize();
      expect(fixtures.board.dataset["panelMode"]).toBe("wide");
      expect(fixtures.panel.style.getPropertyValue("--panel-width-px")).toBe("350.18px");

      // Touch drag vs. tap guard on #panel.
      const card = fixtures.panel.querySelector('[data-event-id]') as Element;
      const sp = fixtures.panel.querySelector('[data-testid="agenda-scrollport"]') as HTMLElement;
      expect(card).not.toBeNull();
      expect(sp).not.toBeNull();

      // Pointer drag > 8px suppresses Event Details modal.
      fixtures.panel.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 }));
      fixtures.panel.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 10, clientY: 25 }));
      card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(document.querySelector('[data-testid="event-details-dialog"]')).toBeNull();

      // Scroll offset change > 2px suppresses Event Details modal even without pointermove.
      sp.scrollTop = 0;
      fixtures.panel.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 }));
      sp.scrollTop = 10;
      card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(document.querySelector('[data-testid="event-details-dialog"]')).toBeNull();

      // Cancelled drag clears suppression so a subsequent clean tap still opens Event Details.
      fixtures.panel.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 }));
      fixtures.panel.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientX: 10, clientY: 25 }));
      fixtures.panel.dispatchEvent(new Event("pointercancel", { bubbles: true }));
      card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(document.querySelector('[data-testid="event-details-dialog"]')).not.toBeNull();
      (document.querySelector('[data-testid="event-details-close"]') as HTMLButtonElement).click();
      expect(document.querySelector('[data-testid="event-details-dialog"]')).toBeNull();

      // Clean tap opens Event Details modal.
      fixtures.panel.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, clientX: 10, clientY: 10 }));
      card.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      expect(document.querySelector('[data-testid="event-details-dialog"]')).not.toBeNull();
    } finally {
      styleSpy.mockRestore();
    }
  });

  it("synchronizes elapsed floating cards with agendaMode on load and toggle (#295)", () => {
    const timers = createManualTimers();
    const fixtures = createDomFixtures({ demo: true });
    mockBox(fixtures.board, () => makeRect(0, 0, 1762.32, 833.76));
    mockBox(fixtures.dial, () => makeRect(0, 0, 1412.14, 833.76));
    mockBox(fixtures.panel, () => makeRect(1412.14, 0, 350.18, 833.76));

    const at = new Date(2026, 11, 28, 4, 15, 0, 0);
    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      clockPin: { origin: at, frozen: true, displaced: true },
      panelPermitted: true,
      callServer: async <T>() => "" as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      locationSearch: "?demo=1&now=04:15&freeze=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });

    // Default Upcoming mode suppresses elapsed floating card "n" while keeping its arc.
    expect(fixtures.dial.querySelector('[data-testid="event-arc-n"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="floating-label-n"]')).toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="agenda-leader-n"]')).toBeNull();

    // Switching to Full day shows elapsed floating cards/leaders immediately.
    const dayRadio = fixtures.bar.querySelector(
      'input[name="agenda-mode"][value="day"]'
    ) as HTMLInputElement;
    dayRadio.checked = true;
    dayRadio.dispatchEvent(new Event("change", { bubbles: true }));
    expect(
      fixtures.dial.querySelector('[data-testid="floating-label-n"]') ??
        fixtures.dial.querySelector('[data-testid="agenda-leader-n"]')
    ).not.toBeNull();

    // Switching back to Upcoming suppresses elapsed cards again.
    const upcomingRadio = fixtures.bar.querySelector(
      'input[name="agenda-mode"][value="scrolling"]'
    ) as HTMLInputElement;
    upcomingRadio.checked = true;
    upcomingRadio.dispatchEvent(new Event("change", { bubbles: true }));
    expect(fixtures.dial.querySelector('[data-testid="floating-label-n"]')).toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="agenda-leader-n"]')).toBeNull();

    // Opening directly with ?agendaMode=day shows elapsed cards on load.
    const dayFixtures = createDomFixtures({ demo: true });
    mockBox(dayFixtures.board, () => makeRect(0, 0, 1762.32, 833.76));
    mockBox(dayFixtures.dial, () => makeRect(0, 0, 1412.14, 833.76));
    mockBox(dayFixtures.panel, () => makeRect(1412.14, 0, 350.18, 833.76));
    bootWithCleanup(activeHandles, {
      mounts: dayFixtures,
      clockPin: { origin: at, frozen: true, displaced: true },
      panelPermitted: true,
      callServer: async <T>() => "" as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      clientWidth: () => 1920,
      locationSearch: "?demo=1&now=04:15&freeze=1&agendaMode=day",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });
    expect(
      dayFixtures.dial.querySelector('[data-testid="floating-label-n"]') ??
        dayFixtures.dial.querySelector('[data-testid="agenda-leader-n"]')
    ).not.toBeNull();
  });

  it("omits the manual sync button in demo mode while keeping preview controls mounted (#291)", () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(2026, 11, 28, 9, 0, 0, 0),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>() => "" as unknown as T,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "?demo=1",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
    });

    (fixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement).click();
    expect(fixtures.display.querySelector('[data-testid="sync-calendar-button"]')).toBeNull();
    expect(fixtures.display.querySelector('[data-testid="preview-controls"]')).not.toBeNull();
    expect(
      (
        fixtures.display.querySelector('[data-testid="side-drawer-live-section"]') as HTMLElement
      ).hasAttribute("hidden")
    ).toBe(false);
  });

  it("handles manual sync bypassCache, deduplication, poll reset, active timer preservation, timeFormat updates, and error preservation (#291)", async () => {
    const fixtures = createDomFixtures({ demo: false });
    const timers = createManualTimers();
    let currentTime = new Date(2026, 11, 28, 9, 0, 0, 0);
    const fakeAudio = createFakeAudioContext();

    const initialEvent: ClockEventInput = {
      id: "ev-initial",
      title: "Morning Block",
      startDate: new Date(2026, 11, 28, 9, 0, 0, 0).toISOString(),
      endDate: new Date(2026, 11, 28, 10, 0, 0, 0).toISOString(),
      isAllDay: false,
      fallbackColor: "#3b82f6",
    };
    const updatedEvent: ClockEventInput = {
      id: "ev-updated",
      title: "Updated Block",
      startDate: new Date(2026, 11, 28, 9, 30, 0, 0).toISOString(),
      endDate: new Date(2026, 11, 28, 10, 30, 0, 0).toISOString(),
      isAllDay: false,
      fallbackColor: "#22c55e",
    };

    const calls: {
      args: unknown[];
      resolve: (events: ClockEventInput[]) => void;
      reject: (err: Error) => void;
    }[] = [];

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentTime.getTime()),
      clockPin: null,
      panelPermitted: true,
      callServer: <T>(name: string, ...args: unknown[]): Promise<T> => {
        if (name === "getEvents") {
          return new Promise<ClockEventInput[]>((resolve, reject) => {
            calls.push({ args, resolve, reject });
          }) as Promise<T>;
        }
        return Promise.resolve("" as unknown as T);
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: "",
      replaceUrl: () => undefined,
      reducedMotion: () => true,
      getAudioContext: () => fakeAudio.context,
    });

    // Initial load omits 3rd arg (2 args).
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toHaveLength(2);
    calls[0].resolve([initialEvent]);
    await Promise.resolve();
    await Promise.resolve();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-ev-initial"]')).not.toBeNull();

    // Start an active class timer so we can confirm manual sync leaves it undisturbed.
    (fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement).click();
    (fixtures.display.querySelector('[data-testid="timer-popover-start"]') as HTMLButtonElement).click();
    const timerBtn = fixtures.bar.querySelector('[data-testid="timer-bar-button"]') as HTMLButtonElement;
    expect(timerBtn.dataset["timerState"]).toBe("running");

    // Open drawer: sync button is mounted ABOVE preview controls and shows initial 12h sync time.
    const menuBtn = fixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement;
    menuBtn.click();
    const liveSlot = fixtures.display.querySelector('[data-testid="side-drawer-live-slot"]') as HTMLElement;
    expect(liveSlot.firstElementChild?.getAttribute("data-testid")).toBe("sync-calendar-control");
    const syncBtn = fixtures.display.querySelector('[data-testid="sync-calendar-button"]') as HTMLButtonElement;
    const syncSubtitle = fixtures.display.querySelector('[data-testid="sync-calendar-subtitle"]') as HTMLElement;
    expect(syncSubtitle.textContent).toBe("Last synced 9:00 AM");

    // Record active poll interval before manual sync.
    const pollBefore = timers.intervals.find((i) => !i.cleared && i.ms === POLL_INTERVAL_MS);
    expect(pollBefore).toBeDefined();

    // Trigger manual sync at 09:04 -> passes `true` as 3rd arg, disables button, keeps drawer open.
    currentTime = new Date(2026, 11, 28, 9, 4, 0, 0);
    syncBtn.click();
    expect(calls).toHaveLength(2);
    expect(calls[1].args).toHaveLength(3);
    expect(calls[1].args[2]).toBe(true);
    expect(syncBtn.disabled).toBe(true);
    expect(syncBtn.getAttribute("aria-busy")).toBe("true");
    expect(
      (fixtures.display.querySelector('[data-testid="side-drawer-backdrop"]') as HTMLElement).hasAttribute(
        "hidden"
      )
    ).toBe(false);

    // Concurrent click and scheduled poll while manual sync is in flight do NOT stack calls.
    syncBtn.click();
    timers.fireInterval(POLL_INTERVAL_MS);
    expect(calls).toHaveLength(2);

    // Complete manual sync -> updates dial/agenda, resets 5-min poll interval, updates subtitle,
    // keeps timer running and drawer open.
    calls[1].resolve([updatedEvent]);
    await Promise.resolve();
    await Promise.resolve();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-ev-updated"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-ev-initial"]')).toBeNull();
    expect(syncBtn.disabled).toBe(false);
    expect(syncBtn.getAttribute("aria-busy")).toBe("false");
    expect(syncSubtitle.textContent).toBe("Last synced 9:04 AM");
    expect(pollBefore?.cleared).toBe(true);
    expect(timers.intervals.filter((i) => !i.cleared && i.ms === POLL_INTERVAL_MS)).toHaveLength(1);
    expect(timerBtn.dataset["timerState"]).toBe("running");

    // Switching timeFormat updates the subtitle immediately.
    (fixtures.display.querySelector('[data-testid="pref-time-format-24h"]') as HTMLInputElement).click();
    expect(syncSubtitle.textContent).toBe("Last synced 09:04");

    // Failed manual sync preserves last-good dial and surfaces retryable error state.
    currentTime = new Date(2026, 11, 28, 9, 6, 0, 0);
    syncBtn.click();
    expect(calls).toHaveLength(3);
    expect(calls[2].args[2]).toBe(true);
    calls[2].reject(new Error("network down"));
    await Promise.resolve();
    await Promise.resolve();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-ev-updated"]')).not.toBeNull();
    expect(syncBtn.disabled).toBe(false);
    expect(syncBtn.dataset["syncState"]).toBe("error");
    expect(syncSubtitle.textContent).toBe("Sync failed — tap to retry");
    expect(fixtures.status.textContent).toBe("Schedule last updated 09:04");

    // A failing background poll does NOT wipe out the manual sync error state.
    timers.fireInterval(POLL_INTERVAL_MS);
    expect(calls).toHaveLength(4);
    expect(calls[3].args).toHaveLength(2);
    calls[3].reject(new Error("still offline"));
    await Promise.resolve();
    await Promise.resolve();
    expect(syncBtn.dataset["syncState"]).toBe("error");
    expect(syncSubtitle.textContent).toBe("Sync failed — tap to retry");

    // Preview change superseding an in-flight manual sync leaves the sync button unlocked.
    syncBtn.click();
    expect(calls).toHaveLength(5);
    expect(syncBtn.disabled).toBe(true);
    const previewInput = fixtures.display.querySelector(
      '[data-testid="preview-datetime-input"]'
    ) as HTMLInputElement;
    previewInput.value = "2026-12-28T09:35";
    (
      fixtures.display.querySelector('[data-testid="preview-apply-button"]') as HTMLButtonElement
    ).click();
    expect(calls).toHaveLength(6);
    // Sync button unlocks immediately upon supersede, before the preview fetch settles.
    expect(syncBtn.disabled).toBe(false);
    expect(syncBtn.getAttribute("aria-busy")).toBe("false");
    calls[5].reject(new Error("preview failed"));
    await Promise.resolve();
    await Promise.resolve();
    expect(syncBtn.disabled).toBe(false);
    expect(syncBtn.getAttribute("aria-busy")).toBe("false");
    // Late superseded manual sync settles without altering state.
    calls[4].resolve([initialEvent]);
    await Promise.resolve();
    await Promise.resolve();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-ev-updated"]')).not.toBeNull();
    expect(fixtures.dial.querySelector('[data-testid="event-arc-ev-initial"]')).toBeNull();
  });

  it("applies ?lang= override, updates <html lang>, keeps timeFormat orthogonal, hides 24h center indicator, and resets cleanly (#282)", async () => {
    const savedCalls: string[] = [];
    const resetCalls: string[] = [];
    const replacedUrls: string[] = [];
    let currentSearch = "?demo=1&now=04:15&freeze=1&lang=zhHans";

    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    const at = new Date(2026, 11, 28, 4, 15, 0, 0);

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      clockPin: { origin: at, frozen: true, displaced: true },
      panelPermitted: true,
      callServer: async <T>(name: string, ...args: unknown[]): Promise<T> => {
        if (name === "savePreferences") savedCalls.push(String(args[0] ?? ""));
        if (name === "resetPreferences") resetCalls.push(String(args[0] ?? ""));
        return "" as unknown as T;
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: () => currentSearch,
      replaceUrl: (next) => {
        replacedUrls.push(next);
        currentSearch = next;
      },
      reducedMotion: () => true,
    });

    // URL ?lang=zhHans sets <html lang="zh-Hans"> without writing PropertiesService.
    expect(document.documentElement.lang).toBe("zh-Hans");
    expect(savedCalls).toHaveLength(0);
    expect(
      fixtures.dial.querySelector('[data-testid="period-indicator"]')?.textContent
    ).toBe("上午");

    // Switching locale in drawer to es updates <html lang>, indicator, persists, clears ?lang=, and preserves timeFormat.
    (fixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement).click();
    const drawer = fixtures.display.querySelector('[data-testid="side-drawer-backdrop"]') as HTMLElement;
    (drawer.querySelector('[data-testid="pref-locale-es"]') as HTMLInputElement).click();
    expect(document.documentElement.lang).toBe("es-US");
    expect(
      fixtures.dial.querySelector('[data-testid="period-indicator"]')?.textContent
    ).toBe("a. m.");
    expect(savedCalls).toContain("locale=es");
    expect(currentSearch).not.toContain("lang=");
    expect(
      (drawer.querySelector('[data-testid="pref-time-format-12h"]') as HTMLInputElement).checked
    ).toBe(true);

    // Switching timeFormat to 24h hides center indicator without mutating locale.
    (drawer.querySelector('[data-testid="pref-time-format-24h"]') as HTMLInputElement).click();
    expect(
      fixtures.dial.querySelector('[data-testid="period-indicator"]')?.getAttribute("display")
    ).toBe("none");
    expect(document.documentElement.lang).toBe("es-US");

    // Reset to defaults restores en-US and shows AM again.
    (drawer.querySelector('[data-testid="pref-reset-button"]') as HTMLButtonElement).click();
    (drawer.querySelector('[data-testid="pref-reset-confirm"]') as HTMLButtonElement).click();
    // Flush single-flight preference queue so resetPreferences drains after the earlier save.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(document.documentElement.lang).toBe("en-US");
    expect(
      fixtures.dial.querySelector('[data-testid="period-indicator"]')?.getAttribute("display")
    ).toBeNull();
    expect(
      fixtures.dial.querySelector('[data-testid="period-indicator"]')?.textContent
    ).toBe("AM");
    expect(resetCalls.length).toBeGreaterThan(0);
    expect(resetCalls[0]).toContain("locale");
    expect(replacedUrls.length).toBeGreaterThan(0);
  });

  it("mounts the shared above-dial header slot, wires ?showDate=, rolls over at midnight, and keeps DT3-A echo live (#283, #298)", async () => {
    const fixtures = createDomFixtures({ demo: true });
    const timers = createManualTimers();
    const savedCalls: string[] = [];
    let currentSearch = "?demo=1&lang=es&showDate=1";
    let currentClock = new Date(2026, 8, 15, 23, 59, 59, 0);

    bootWithCleanup(activeHandles, {
      mounts: fixtures,
      now: () => new Date(currentClock.getTime()),
      clockPin: null,
      panelPermitted: true,
      callServer: async <T>(name: string, wire?: unknown): Promise<T> => {
        if (name === "savePreferences" && typeof wire === "string") savedCalls.push(wire);
        return "" as unknown as T;
      },
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      observeResize: () => () => undefined,
      locationSearch: () => currentSearch,
      replaceUrl: (next) => {
        currentSearch = next;
      },
      reducedMotion: () => true,
    });

    const header = fixtures.dial.querySelector('[data-testid="dial-header"]') as HTMLElement;
    const liveDate = header.querySelector('[data-testid="live-date-readout"]') as HTMLElement;
    expect(header.dataset["mode"]).toBe("live");
    expect(liveDate.textContent).toBe("martes, 15 de septiembre");
    expect(fixtures.bar.querySelector('[data-testid="preview-bar-pill"]')).toBeNull();

    // Midnight rollover updates header date automatically on the tick loop.
    currentClock = new Date(2026, 8, 16, 0, 0, 0, 0);
    timers.fireInterval(TICK_INTERVAL_MS);
    expect(liveDate.textContent).toBe("miércoles, 16 de septiembre");

    // Open drawer -> verify DT3-A live echo matches target locale & time format.
    (fixtures.bar.querySelector('[data-testid="menu-bar-button"]') as HTMLButtonElement).click();
    const drawer = fixtures.display.querySelector('[data-testid="side-drawer-backdrop"]') as HTMLElement;
    const echo = drawer.querySelector('[data-testid="preview-locale-echo"]') as HTMLElement;
    expect(echo.textContent).toBe("miércoles, 16 de septiembre de 2026 · 12:00 a. m.");

    // Switch locale live to zhHans -> both header date and drawer echo update immediately.
    (drawer.querySelector('[data-testid="pref-locale-zhHans"]') as HTMLInputElement).click();
    expect(liveDate.textContent).toBe("9月16日 星期三");
    expect(echo.textContent).toBe("2026年9月16日 星期三 · 上午12:00");

    // Toggle Date header off -> hides header slot, persists showDate=0, clears ?showDate=.
    (drawer.querySelector('[data-testid="pref-show-date"]') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(header.hasAttribute("hidden")).toBe(true);
    expect(savedCalls).toContain("showDate=0");
    expect(currentSearch).not.toContain("showDate=");

    // Enter preview mode while showDate=false -> F4 pill appears in #dial-header (NOT #bar).
    const input = drawer.querySelector('[data-testid="preview-datetime-input"]') as HTMLInputElement;
    input.value = "2026-09-15T09:15";
    (drawer.querySelector('[data-testid="preview-apply-button"]') as HTMLButtonElement).click();
    expect(header.hasAttribute("hidden")).toBe(false);
    expect(header.dataset["mode"]).toBe("preview");
    expect(fixtures.bar.querySelector('[data-testid="preview-bar-pill"]')).toBeNull();
    expect(
      header.querySelector(".preview-bar-pill-label")?.textContent
    ).toBe("Preview: 9月15日 星期二 · 上午9:15");
    expect(liveDate.hasAttribute("hidden")).toBe(true);

    // Exit preview -> returns to hidden because showDate=false.
    (header.querySelector('[data-testid="preview-bar-pill"]') as HTMLButtonElement).click();
    expect(header.hasAttribute("hidden")).toBe(true);
  });
});
