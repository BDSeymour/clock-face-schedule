# Remove Brittle Pin Card Counts and Add Advisory PR Preview Diff

**Status:** in progress — tracked in #163
**Issue:** #163, #101
**Docs:** [../../README.md](../../README.md), [../DESIGN.md](../DESIGN.md)

## Scope (Decision #8 Wave 1 — PR B)

1. **README per-pin floating-card counts (#163):**
   - Remove the brittle hand-maintained per-pin card count literals (`five cards at 03:00, four at 04:15, three at 08:30`) from `README.md`'s rotation-variance paragraph while keeping the invariant explanation that floating-card overflow varies across pins and drifts unpinned so reviewers must judge label placement on a named pin.
   - Add a targeted test in `src/client/pin-table.test.ts` verifying both that `README.md` no longer hardcodes per-pin card count literals in that paragraph and that the underlying rotation-variance claim remains true across canonical pins (`03:00`, `04:15`, `08:30`) on the real fixture.

2. **Advisory PR screenshot diff workflow (#101):**
   - Add `scripts/preview-diff.mjs` using only Node.js built-ins (`node:zlib`, `node:fs/promises`, `node:path`, `node:url`) to decode 8-bit RGB/RGBA PNGs (with None/Sub/Up/Average/Paeth filter reconstruction), compute exact `diffPixels`, `totalPixels`, `diffPct`, encode magenta-highlighted diff PNGs, emit a Markdown summary table, and drive `--capture` / `--compare` across canonical views (`03:00`, `04:15`, `1h-03:00` at `1920x1080`, plus `03:00` at `1024x768`).
   - Add `.github/workflows/preview-diff.yml` on `pull_request` with `permissions: { contents: read }`, `cancel-in-progress: true`, `continue-on-error: true` (advisory/non-blocking), `preview-diff-pr-<N>` artifact upload (14-day retention), and safe `env:` parameter passing.
   - Add `scripts/preview-diff.test.mjs` covering PNG encode/decode/filter reconstruction, pixel diffing and dimension mismatch handling, Markdown summary formatting, CLI arg parsing, and workflow YAML security/advisory hygiene.

## Verification

- `npm run check-types`
- `npm run check-plans`
- `npm run build`
- `npm test`
