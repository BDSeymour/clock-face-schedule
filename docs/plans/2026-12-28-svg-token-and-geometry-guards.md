# SVG Attribute, CSS-to-TS Token Parity, and Label Geometry Guards

**Status:** in progress — tracked in #227
**Issue:** #227, #225, #224
**Docs:** [../../README.md](../../README.md), [../DESIGN.md](../DESIGN.md)

## Scope (Decision #8 Wave 2 — PR B)

1. **Enforce kebab-case SVG attributes (`#227`):**
   - Add `VALID_CAMEL_CASE_SVG_ATTRIBUTES` and `ValidCamelCaseSvgAttribute` in `src/client/svg.ts` covering standard SVG camelCase attributes (`viewBox`, `stdDeviation`, `maskUnits`, `gradientUnits`, `startOffset`, and the full SVG filter/gradient/animation camelCase set).
   - Add a type-level guard on `SvgAttributes` rejecting non-allowlisted attribute keys containing uppercase letters, plus a runtime guard in `svg()` throwing an error that names the offending key and suggested real SVG spelling.
   - Add unit tests in `src/client/svg.test.ts` covering valid kebab-case, `data-*`, `aria-*`, allowlisted SVG camelCase attributes, and compile-time + runtime rejection of JSX camelCase spellings.

2. **Automate CSS-to-TS colour token parity (`#225`):**
   - Export `BAND_FOREGROUND` alongside `BAND_BACKGROUND` from `src/client/render/event-arc.ts`.
   - Parse `:root { ... }` custom properties (`--page`, `--card`, `--card-foreground`) dynamically from `static/Styles.html?raw` in `src/client/render/event-arc.test.ts` and `src/client/render/event-card.test.ts` so `BAND_BACKGROUND`, `BAND_FOREGROUND`, and card swatch/gap token tests cannot drift from `Styles.html`.

3. **Eliminate redundant `floatingLabelGeometry` recomputations (`#224`):**
   - Accept optional `precomputed?: FloatingLabelGeometry` in `floatingLabel(params, precomputed)` in `src/client/render/floating-label.ts`, applying `params.verticalNudge` by shallow-copying the rect without re-running `floatingLabelGeometry`.
   - Memoize `floatingLabelGeometry` per `(card, duration-state, cardAngle)` inside `renderEvents()` in `src/client/render/analog-clock.ts`, reusing pre-pass geometries when `cardAngle === sectorTarget` and passing the winning precomputed geometry to `floatingLabel`.
   - Add parity and call-count deduplication tests in `src/client/render/floating-label.test.ts` and `src/client/render/analog-clock.test.ts`.

## Verification

- `npm run check-types`
- `npm run check-plans`
- `npm run build`
- `npm test`
