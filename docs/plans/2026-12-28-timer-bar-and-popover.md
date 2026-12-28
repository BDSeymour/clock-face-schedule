# Top-Bar Timer Pill, Setup Popover, and Clear Confirmation Dialog (Wave 1)

**Status:** in progress — tracked in #47
**Issue:** #47, #48
**Docs:** ADR 0008 (teacher bar), ADR 0009 (bar height allocation), `docs/brainstorms/2026-08-17-class-timer.md`

## Scope

PR B delivers the standalone HTML DOM controls for Decision #7 Wave 1 so Wave 2 can wire them into `main.ts`, `Styles.html`, and the timer engine without cross-PR coupling:

1. **Top-bar Timer button / Skylight-style bidirectional view-toggle pill (`src/client/teacher-bar.ts`):**
   - Optional `onTimerClick` and `timerState` keep existing callers 100% backwards-compatible.
   - Idle state renders `"⏱ Timer"` (`data-testid="timer-bar-button"`, `data-timer-state="idle"`, `aria-haspopup="dialog"`, `aria-expanded` updated via `setTimerPopoverOpen(open)`).
   - Active state renders the live digital countdown pill (`⏱ ${remainingText}`, `data-timer-state="running" | "paused" | "expired"`, `data-timer-view="clock" | "timer"`, `aria-pressed`) for one-tap switching between clock and timer views.
2. **Timer setup popover and clear confirmation dialog (`src/client/timer-popover.ts`):**
   - `timerSetupPopover`: `role="dialog"` with presets (`1 min`, `2 min`, `5 min`, `10 min`, `20 min`), `MM:SS` steppers (`-1m`, `-15s`, `+15s`, `+1m`) clamped to `[60, 43200]`, Bands/Pie style toggle, Empties/Fills direction toggle, Digital readout toggle, Mute chime toggle, synchronous `onStart(settings)` inside the `Start` click handler for Web Audio gesture unlock, `Cancel`, `Escape`, and `destroy()`.
   - `timerClearConfirmDialog`: `role="alertdialog"` (`"Stop and Clear Timer?"`) with `Clear Timer`, `Keep Running`, `Escape`, and `destroy()`.
3. **Strict isolation:** Pure DOM builders (`document.createElement` + `textContent`), local option types independent of Wave 1 PR A, and zero server bundle (`build/Code.gs`) impact.
