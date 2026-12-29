# Move Shared Dial ViewBox Constants and Guard `Code.gs`

**Status:** in progress — tracked in #193
**Issue:** #193
**Docs:** ADR 0003 (no architecture change; pure constant relocation + bundle isolation guard)

## Context

`DIAL_VIEWBOX_SIZE`, `EDGE_MARGIN`, and `ARC_BAND_RATIO` lived in
`src/client/render/analog-clock.ts`, forcing `src/shared/clock/` modules and node tests to restate
`600` and `(600 / 2 − 8) × 0.26 = 75.92` because `src/shared/` cannot import `src/client/`
(ADR 0003). Meanwhile, `PANEL_RESERVE_UNITS` already lives in `src/shared/clock/label-margin.ts`.

Separately, #190 discovered by manual bundle inspection that computing `PANEL_CARD_FONT_SIZE` via
`roundCoord(...)` at module scope in `src/shared/clock/` defeats esbuild tree-shaking and leaks
dial geometry into `build/Code.gs`, with no automated test preventing regressions.

## Plan

1. Move `DIAL_VIEWBOX_SIZE = 600`, `EDGE_MARGIN = 8`, and `ARC_BAND_RATIO = 0.26` into
   `src/shared/clock/dial-geometry.ts` as bare numeric literals and export them from
   `src/shared/clock/index.ts`.
2. Re-export all three from `src/client/render/analog-clock.ts` so existing client callers and tests
   keep their imports unchanged.
3. Update `src/shared/clock/panel-layout.ts` comments to reference `./dial-geometry` directly while
   keeping `PANEL_CARD_FONT_SIZE = 21.2576` a literal, and update `src/shared/clock/panel-layout.test.ts`
   to use `DIAL_VIEWBOX_SIZE`, `EDGE_MARGIN`, and `ARC_BAND_RATIO` directly.
4. Add `scripts/server-bundle.test.mjs` to bundle `src/server/main.ts` in memory with the same
   esbuild settings as `scripts/build.mjs` and assert that dial geometry, panel layout, and emoji
   regex tables never leak into `Code.gs`.

## Verification

- `npm run check-types`
- `npm run check-plans`
- `npm run build` — verify `build/Code.gs` byte size is unchanged (`19,389` bytes, 0 B delta)
- `npm test`
