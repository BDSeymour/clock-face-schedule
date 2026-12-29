# Extract Injectable Boot Coordinator from `src/client/main.ts`

**Status:** in progress — tracked in #156
**Issue:** #156
**Docs:** ADR 0006, ADR 0008, ADR 0009 in `docs/DESIGN.md`

## Scope (Decision #8 Wave 2 — PR A)

1. **Extract `bootDisplay(deps)` into `src/client/boot-coordinator.ts`:**
   - Accepts injectable DOM mounts (`#dial`, `#board`, `#panel`, `#bar`, `#status`, `#display`), `now: TimeSource`, `clockPin`, `panelPermitted`, `callServer`, timer hooks (`setInterval`, `clearInterval`, `setTimeout`, `clearTimeout`), `observeResize`, `locationSearch`, `replaceUrl`, `clientWidth`, `reducedMotion`, and `getAudioContext` with browser defaults.
   - Exports the shared override/layout helpers (`chosenScale`, `chosenDurations`, `chosenTimeFormat`, `chosenShowAgendaPanel`, `chosenDigitalTimes`, `chosenAgendaSide`, `chosenAgendaMode`, `chosenLabelPlacement`, `chosenLabelLocus`, `resolvePanelLayout`, `measureLabelMargin`, `measurePanelEdgeX`, `trackBoardLayout`, `displayPreferences`, `callServer`) so `main.ts` diagnostics reuse the exact same logic.
   - Preserves 100% of existing behavior: `#152` single `loadedAt` read for dial, panel, and demo fixture; `#171`/`#172`/`#185`/`#214`/`#241` adaptive panel & preferences; `#42`/`#46`/`#47`/`#48` Skylight timer flow; `#157`/`#167` abandoned-preference write notices.

2. **Thin `src/client/main.ts`:**
   - Keeps module-level single reads of `clockPin`, `now`, and `panelPermitted`, invokes `bootDisplay(...)`, and passes `booted?.preferences ?? null` into `?check=1` `renderDiagnostics`.

3. **Behaviorally test load-order invariants (`src/client/boot-coordinator.test.ts`, `src/client/main-load-order.test.ts`):**
   - `boot-coordinator.test.ts` runs `bootDisplay` directly under jsdom with injected clocks, deferred `getEvents`, resize observers, URL hooks, and fake audio/timers to verify `#152` single `loadedAt`, hands-before-fetch, status transitions alongside standing `clockPin` notices, panel-before-dial tick order (`#172`), notice-invariant `trackBoardLayout` (`wide`/`narrow`/`bottom` & `panelPermitted`), demo scale swaps preserving `loadedAt`, session-only `agendaMode`, single `TICK_INTERVAL_MS` loop with timer expiry auto-return, and `#167` abandoned-write notices.
   - `main-load-order.test.ts` keeps thin wiring guards on `main.ts` and the end-to-end `?check=1` / abandoned-write integration tests.

## Verification

- `npm run check-types`, `npm run check-plans`, `npm run build`, `npm test`
- Verify pure LF line endings, ES2019 compatibility, zero `innerHTML`, and 0 B delta on `build/Code.gs` vs `origin/main`.
