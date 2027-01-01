/**
 * Wiring and entry-point integration checks for `src/client/main.ts` (#152, #156, #167, #185, #214, #241).
 *
 * Behavioral invariants of the display boot sequence now execute directly against `bootDisplay` in
 * `src/client/boot-coordinator.test.ts`. This file keeps the thin entry-point wiring guards on
 * `main.ts` (single module-level reads of `clockPin`, `now`, `panelPermitted`, diagnostics wiring)
 * and runs the end-to-end `?check=1` + abandoned-write integration tests by importing `./main`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import source from "./main.ts?raw";

function sourceSays(pattern: RegExp, hint: string): RegExpExecArray {
  const found = pattern.exec(source);

  if (!found) {
    throw new Error(
      `main.ts no longer matches ${pattern} — ${hint}. Fix the pattern or restore the shape; this ` +
        `guard is asserting nothing until you do.`
    );
  }
  return found;
}

describe("main.ts entry-point wiring", () => {
  it("reads clockPin, now, and panelPermitted once at module level and passes them to bootDisplay", () => {
    expect(source).toMatch(/^const clockPin = readClockPin\(/m);
    expect(source).toMatch(/^const now = createTimeSource\(clockPin\);/m);
    expect(source).toMatch(/^const pageOverrides = readOverrideLayers\(mount\);/m);
    expect(source).toMatch(
      /^const panelPermitted = resolveOverride\(\s*PREFERENCES\.showAgendaPanel,\s*pageOverrides\.panel,\s*decodePreferences\(readPreferenceWire\(mount\)\)\.showAgendaPanel\s*\);/m
    );

    const [bootCall] = sourceSays(
      /const booted = bootDisplay\(\{[\s\S]*?\}\);/,
      "`bootDisplay` call in `main.ts` is missing or changed shape"
    );

    expect(bootCall).toMatch(/\bmounts:\s*\{/);
    expect(bootCall).toMatch(/\bdial:\s*mount\b/);
    expect(bootCall).toMatch(/\bnow\b/);
    expect(bootCall).toMatch(/\bclockPin\b/);
    expect(bootCall).toMatch(/\bpanelPermitted\b/);
    expect(bootCall).toMatch(/\boverrides:\s*pageOverrides\b/);
    expect(bootCall).toMatch(/\bcallServer\b/);
  });

  it("delegates dial, panel, fixture, and tick loops to bootDisplay without duplicating them in main.ts", () => {
    expect(source).not.toMatch(/\banalogClock\(/);
    expect(source).not.toMatch(/\bagendaPanel\(/);
    expect(source).not.toMatch(/\bfixtureRefresher\(/);
    expect(source).not.toMatch(/\bTICK_INTERVAL_MS\b/);
  });

  it("shares panelPermitted between bootDisplay and renderDiagnostics (#185, #214)", () => {
    const [diagFn] = sourceSays(
      /async function renderDiagnostics\([\s\S]*?\n\}/,
      "`renderDiagnostics` is no longer a top-level function"
    );

    expect(diagFn).toMatch(/resolvePanelLayout\(\s*board,\s*panelHost,\s*statusLine,\s*panelPermitted\s*\)/);
    expect(diagFn).toMatch(/measureLabelMargin\(/);
  });

  it("reports agenda panel and digital times in ?check=1 preference rows (#214, #241)", () => {
    const [fn] = sourceSays(
      /async function checkPreferences\([\s\S]*?\n\}/,
      "`checkPreferences` is no longer a top-level function"
    );

    expect(fn).toMatch(/"agenda panel"[\s\S]*?chosenShowAgendaPanel\(/);
    expect(fn).toMatch(/"digital times"[\s\S]*?chosenDigitalTimes\(/);
  });

  it("passes live preferences into renderDiagnostics/checkPreferences and emits the preference writes row (#167)", () => {
    expect(source).toMatch(/const livePreferences = booted\?\.preferences \?\? null;/);
    expect(source).toMatch(/renderDiagnostics\(\s*diagnostics,\s*livePreferences\s*\)/);

    const [checkFn] = sourceSays(
      /async function checkPreferences\([\s\S]*?\n\}/,
      "`checkPreferences` is no longer a top-level function"
    );
    expect(checkFn).toMatch(/callServerWithDeadline<string>\(\s*["']savePreferences["']/);
    expect(checkFn).toMatch(/callServerWithDeadline<string>\(\s*["']resetPreferences["']/);
    expect(checkFn).toMatch(
      /addPreferenceWritesRow\(\s*list,\s*preferences,\s*timeFormat,\s*locale,\s*probeFailures\s*\)/
    );

    const [rowFn] = sourceSays(
      /function addPreferenceWritesRow\([\s\S]*?\n\}/,
      "`addPreferenceWritesRow` is no longer a top-level function"
    );
    expect(rowFn).toMatch(/"preference writes"/);
    expect(rowFn).toMatch(/formatAbandonedTimestamp\(/);
  });
});

interface MockBridgeBehavior {
  saveMode?: "resolve" | "hang" | "reject";
  resetMode?: "resolve" | "hang" | "reject";
  resolvedWire?: string;
  pingDelayMs?: number;
}

function installDisplayDom(options: {
  demo?: boolean;
  nowAttr?: string;
  wire?: string;
  withDiagnostics?: boolean;
} = {}): void {
  const { demo = true, nowAttr = "", wire = "", withDiagnostics = false } = options;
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
  dial.setAttribute("data-now", nowAttr);
  dial.setAttribute("data-freeze", nowAttr ? "1" : "");
  for (const attr of [
    "data-scale",
    "data-durations",
    "data-times",
    "data-time-format",
    "data-agenda-side",
    "data-agenda-mode",
    "data-panel",
    "data-labels",
    "data-locus",
    "data-deployment-preferences"
  ]) {
    dial.setAttribute(attr, "");
  }
  dial.setAttribute("data-preferences", wire);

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

  if (withDiagnostics) {
    const results = document.createElement("dl");
    results.id = "bridge-results";
    document.body.append(results);
  }
}

function installMockGoogle(behavior: MockBridgeBehavior = {}): {
  saveCalls: string[];
  resetCalls: string[];
} {
  const saveCalls: string[] = [];
  const resetCalls: string[] = [];
  const {
    saveMode = "resolve",
    resetMode = "resolve",
    resolvedWire = "",
    pingDelayMs = 0
  } = behavior;

  const makeRunner = () => {
    let onSuccess: ((value: unknown) => void) | undefined;
    let onFailure: ((error: Error) => void) | undefined;

    const runner: Record<string, unknown> = {
      withSuccessHandler(fn: (value: unknown) => void) {
        onSuccess = fn;
        return runner;
      },
      withFailureHandler(fn: (error: Error) => void) {
        onFailure = fn;
        return runner;
      },
      ping() {
        const answer = () =>
          onSuccess?.({
            serverTime: new Date().toISOString(),
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
          });
        if (pingDelayMs > 0) window.setTimeout(answer, pingDelayMs);
        else answer();
      },
      getEvents() {
        onSuccess?.([]);
      },
      savePreferences(wire: string) {
        saveCalls.push(wire);
        if (saveMode === "resolve") onSuccess?.(resolvedWire || wire);
        else if (saveMode === "reject") onFailure?.(new Error("save rejected"));
      },
      resetPreferences(wire: string) {
        resetCalls.push(wire);
        if (resetMode === "resolve") onSuccess?.(resolvedWire);
        else if (resetMode === "reject") onFailure?.(new Error("reset rejected"));
      }
    };
    return runner;
  };

  (globalThis as Record<string, unknown>)["google"] = {
    script: {
      run: new Proxy(
        {},
        {
          get(_target, prop) {
            const runner = makeRunner();
            const value = runner[prop as string];
            return typeof value === "function" ? value.bind(runner) : value;
          }
        }
      )
    }
  };

  return { saveCalls, resetCalls };
}

function readDiagnosticRows(): Map<string, { value: string; state: string | undefined }> {
  const rows = new Map<string, { value: string; state: string | undefined }>();
  const list = document.querySelector("#bridge-results");
  if (!list) return rows;
  const dts = Array.from(list.querySelectorAll("dt"));
  const dds = Array.from(list.querySelectorAll("dd"));
  for (let i = 0; i < dts.length; i += 1) {
    rows.set(dts[i]?.textContent ?? "", {
      value: dds[i]?.textContent ?? "",
      state: dds[i]?.dataset["state"]
    });
  }
  return rows;
}

describe("main.ts abandoned preference notice & diagnostics runtime (#167)", () => {
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (globalThis as Record<string, unknown>)["google"];
    document.body.textContent = "";
    window.history.replaceState(null, "", "/");
  });

  it("shows transient #status notice alongside standing notices on write abandonment, resets timer on overlap, and restores #status", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 28, 14, 5, 0));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();

    installDisplayDom({ demo: true, nowAttr: "09:00", wire: "timeFormat=24h" });
    const { saveCalls } = installMockGoogle({ saveMode: "hang" });

    await import("./main");

    const statusEl = document.querySelector("#status") as HTMLElement;
    expect(statusEl.hasAttribute("hidden")).toBe(false);
    expect(statusEl.textContent).toContain("Clock frozen at");
    expect(statusEl.textContent).toContain("Sample events — not a real calendar");
    expect(statusEl.textContent).not.toContain("Couldn't save setting");

    // Trigger first hung preference write via the 1h scale toggle.
    const oneHourButton = document.querySelector(
      'input[name="dial-scale"][value="1h"]'
    ) as HTMLInputElement;
    oneHourButton.click();
    expect(saveCalls).toEqual(["dialScale=1h"]);

    // Just before 10s deadline: notice not shown yet.
    await vi.advanceTimersByTimeAsync(9_999);
    expect(statusEl.textContent).not.toContain("Couldn't save setting");

    // At 10s deadline: transient notice appears alongside standing pin & demo notices.
    await vi.advanceTimersByTimeAsync(1);
    expect(statusEl.textContent).toContain("Clock frozen at");
    expect(statusEl.textContent).toContain("Sample events — not a real calendar");
    expect(statusEl.textContent).toContain(
      "Couldn't save setting — display will keep using it until reload"
    );
    expect(statusEl.textContent?.split(" · ")).toHaveLength(3);

    // Trigger a second hung write while the first transient notice still has 3s left.
    const twelveHourButton = document.querySelector(
      'input[name="dial-scale"][value="12h"]'
    ) as HTMLInputElement;
    twelveHourButton.click();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(saveCalls).toEqual(["dialScale=1h", "dialScale=12h"]);

    // 5s after the second abandonment (past the first 8s window), notice must still be visible.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(statusEl.textContent).toContain(
      "Couldn't save setting — display will keep using it until reload"
    );

    // 3s later (8s after the second abandonment), transient notice dismisses and standing notices stay.
    await vi.advanceTimersByTimeAsync(3_000);
    expect(statusEl.hasAttribute("hidden")).toBe(false);
    expect(statusEl.textContent).toContain("Clock frozen at");
    expect(statusEl.textContent).toContain("Sample events — not a real calendar");
    expect(statusEl.textContent).not.toContain("Couldn't save setting");
  });

  it("hides #status again after transient notice auto-dismisses when no standing notices are active", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();

    installDisplayDom({ demo: false, wire: "" });
    installMockGoogle({ saveMode: "hang" });

    await import("./main");

    const statusEl = document.querySelector("#status") as HTMLElement;
    expect(statusEl.hasAttribute("hidden")).toBe(true);

    (document.querySelector('input[name="dial-scale"][value="1h"]') as HTMLInputElement).click();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(statusEl.hasAttribute("hidden")).toBe(false);
    expect(statusEl.textContent).toBe(
      "Couldn't save setting — display will keep using it until reload"
    );

    await vi.advanceTimersByTimeAsync(8_000);
    expect(statusEl.hasAttribute("hidden")).toBe(true);
    expect(statusEl.textContent).toBe("");
  });

  it("reports '0 abandoned' (ok) in ?check=1 diagnostics when clean and probes succeed", async () => {
    vi.useFakeTimers();
    vi.resetModules();

    const wire = "showSeconds=1;timerMuted=0;timerDurationSeconds=300;showEventDurations=1;dialScale=12h;timeFormat=12h;agendaSide=auto;showAgendaPanel=1;showDigitalTimes=1;timerStyle=bands;timerDirection=empties;timerShowDigital=1";
    installDisplayDom({ demo: true, wire, withDiagnostics: true });
    installMockGoogle({ saveMode: "resolve", resetMode: "resolve", resolvedWire: wire });

    await import("./main");
    await vi.advanceTimersByTimeAsync(0);

    const rows = readDiagnosticRows();
    expect(rows.get("preference writes")).toEqual({
      value: "0 abandoned",
      state: "ok"
    });
  });

  it("reports abandoned count, 24h timestamp, and probe timeout in ?check=1 diagnostics", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 28, 14, 5, 0));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();

    const wire = "showSeconds=1;timerMuted=0;timerDurationSeconds=300;showEventDurations=1;dialScale=12h;timeFormat=24h;agendaSide=auto;showAgendaPanel=1;showDigitalTimes=1;timerStyle=bands;timerDirection=empties;timerShowDigital=1";
    installDisplayDom({ demo: true, wire, withDiagnostics: true });
    installMockGoogle({ saveMode: "hang", resetMode: "reject", pingDelayMs: 50 });

    // ping takes 50 ms, so the 1h toggle click arms its 10 s store deadline before the live
    // savePreferences probe starts. By t = 10,050 ms both have elapsed when the row renders.
    await import("./main");
    (document.querySelector('input[name="dial-scale"][value="1h"]') as HTMLInputElement).click();

    await vi.advanceTimersByTimeAsync(10_050);

    const rows = readDiagnosticRows();
    const writesRow = rows.get("preference writes");
    expect(writesRow?.state).toBe("fail");
    expect(writesRow?.value).toContain("1 abandoned (last at 14:05)");
    expect(writesRow?.value).toContain("live probe failed");
    expect(writesRow?.value).toContain("savePreferences: timed out");
    expect(writesRow?.value).toContain("resetPreferences: reset rejected");
  });

  it("notes live probe failure in ?check=1 diagnostics even when zero writes were abandoned", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();

    const wire = "showSeconds=1;timerMuted=0;timerDurationSeconds=300;showEventDurations=1;dialScale=12h;timeFormat=12h;agendaSide=auto;showAgendaPanel=1;showDigitalTimes=1;timerStyle=bands;timerDirection=empties;timerShowDigital=1";
    installDisplayDom({ demo: true, wire, withDiagnostics: true });
    installMockGoogle({ saveMode: "reject", resetMode: "resolve", resolvedWire: wire });

    await import("./main");
    await vi.advanceTimersByTimeAsync(0);

    const rows = readDiagnosticRows();
    const writesRow = rows.get("preference writes");
    expect(writesRow?.state).toBe("fail");
    expect(writesRow?.value).toContain("0 abandoned; live probe failed");
    expect(writesRow?.value).toContain("savePreferences: save rejected");
  });
});
