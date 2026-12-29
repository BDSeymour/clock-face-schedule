# Persist Active Timer Across Reloads in User Properties

**Status:** in progress — PR pending for #276
**Issue:** #276
**Docs:** ADR 0002, ADR 0003, ADR 0015, Platform constraints (`docs/DESIGN.md`)

## Scope

1. **HTML-safe wire schema (`src/shared/active-timer.ts`):** Encode/decode `PersistedActiveTimer` (`status`, `durationSeconds`, `bankedMs`, `startedAtMs`, optional `accentColor`) strictly over `[A-Za-z0-9;=]` with zero imports from `src/shared/clock` so `build/Code.gs` stays isolated (`scripts/server-bundle.test.mjs`).
2. **Server persistence (`src/server/active-timer.ts`, `src/server/main.ts`, `static/Index.html`):** Store under `timer.active` in `PropertiesService.getUserProperties()` (separate from `pref.*` so `resetPreferences()` never touches it). Expose `saveActiveTimer(wire)` and `clearActiveTimer()` via the generated Apps Script footer, and template `data-active-timer="<?= activeTimer ?>"` unconditionally in `doGet` with fail-safe error handling.
3. **Client lifecycle sync (`src/client/boot-coordinator.ts`):**
   - Single-flight non-blocking persistence on start, restart, pause, resume, and clear/dismiss (skipped when `?demo=1` or `?now=` pin is active).
   - On boot (`loadedAt`), resume still-running or paused timers with zero extra round trip and arm a one-shot `pointerdown`/`keydown` audio unlock listener while resumed and running; silently treat already-expired timers (`remaining <= 0`) as dismissed and clear the stored record without showing expired UI or chiming.
4. **Docs (`docs/DESIGN.md`):** Document reload persistence in ADR 0015.

## Verification

- Unit tests in `src/shared/active-timer.test.ts`, `src/server/active-timer.test.ts`, `src/server/index-template.test.ts`, and `src/client/boot-coordinator.test.ts`.
- Full quality gate (`npm run build`, `npm run check-types`, `npm run check-plans`, `npm test`), verifying `scripts/server-bundle.test.mjs` and exported `Code.gs` footer (`saveActiveTimer`, `clearActiveTimer`).
