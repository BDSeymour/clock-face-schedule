# Rejected approaches

Ideas that were **considered, measured, and deliberately rejected** in `clock-face-schedule`,
recorded in one place so future contributors and agent sessions do not rebuild the tidiest-sounding
wrong answer (#210). Nothing in `src/` implements any of these.

For accepted architectural decisions see [DESIGN.md](./DESIGN.md).

---

## 1. Duration-proportional agenda card height

**Rejected:** Sizing agenda cards proportionally to event duration — plus lanes, a true timeline
axis, or an elastic vertical axis. Rejected twice, a month apart.

**Why:** Re-imports the exact sliver failure that short events already suffer on the dial's arcs.
The agenda's vertical axis is **order**, not time (`src/shared/clock/panel-layout.ts` derives card
height solely from wrapped line count; ADR 0009).

---

## 2. "Nothing; let the times say it" for panel concurrency

**Rejected:** Leaving overlapping agenda events unmarked because their start and end timestamps
already imply overlap.

**Why:** Fails the audience constraint (see `AGENTS.md`). Working out that `04:00–04:30` overlaps
`04:02–04:26` *is* clock arithmetic. Concurrent events receive explicit grouping and playhead
indicators instead (`src/shared/clock/agenda-playhead.ts`).

---

## 3. "Every event states its length" as a hard promise

**Rejected:** Promising that every single arc on the dial displays a duration, or promoting every
silent sliver arc to a floating card to close the gap.

**Why:** Measured at a **41.0%** ceiling across existing dial surfaces (2026-08-22 192-state sweep),
and nine floating cards already exceed what vertical displacement can separate without crowding.
`showEventDurations` promises that every card and every *titled* arc states its length, while
keeping "every named event states its length" as the destination (ADR 0013).

---

## 4. "The panel carries durations; the dial carries none"

**Rejected:** Moving all durations exclusively to the agenda panel, or coupling `showEventDurations`
so turning durations on forces the agenda panel on.

**Why:** Fails outright on narrow or panel-less boards where no side column is drawn. The panel is
additive and never load-bearing for the duration promise (ADR 0013).

---

## 5. Five contrast shortcuts ("be safe, floor everything at 4.5:1")

**Rejected:**
1. **Applying the 4.5:1 text floor to live arc fills.** `readableTextColor`'s white→black crossover
   for ⚫ sits at **3.34:1** (`#70767f`); flooring fills to 4.5:1 (`#888e95`) flips ⚫'s title from
   white to black. Non-text graphical objects use WCAG 1.4.11's **3:1** floor (`FILL_MIN_CONTRAST`).
2. **Recolouring the live arc separator to 4.5:1 against the band.** Gives ⚫ `#747b83` — identical
   to an elapsed ⚫ arc's outline — blurring the live vs elapsed signal. Flooring the *fill* to 3:1
   lifts separator contrast naturally (`1.15 → 2.76` on ⚫).
3. **Reusing the floored arc fill for floating-label connectors.** Arc fills composite at `0.85`
   alpha whereas connectors composite at `0.60`, so reusing the arc colour under-corrects
   connectors.
4. **Flooring connectors to 4.5:1.** Washes **8 of 9** palette colours into pastels, destroying the
   colour match that pairs a connector with its arc. Connectors floor at **3:1**
   (`CONNECTOR_MIN_CONTRAST`).
5. **Measuring band elements against `--card` instead of `BAND_BACKGROUND` (`#0c0e12`).** No arc
   paints on `--card`; measuring against the wrong ground produced stale ratios (⚫ `1.21:1` vs real
   `1.316:1`).

---

## 6. Pushing the label locus further out to cure crowding

**Rejected:** Restoring #21's 39.7 units of radius, pushing the circular locus outward as far as
possible, or assuming outward radius is monotonically better.

**Why:** Restoring 40 units buys only **1.9°** of angular separation (under 4 minutes on the 12h
dial), and usable card width is non-monotonic — it peaks near a 350-unit locus and falls sharply
past it. `LABEL_RADIUS_RATIO` stays `0.02` unless paired with an explicit band-clearing layout.

---

## 7. The elliptical label locus (#88) — including off-centre and inward variants

**Rejected:**
1. **Centred ellipse (#88).** Buys +78% separation at 12 and 6 o'clock and **0%** at 3 and 9 where
   the frame actually binds; once ADR 0009 grants margin past the 75.4-unit knee, the plain circle
   already saturates at 155.2 units (13 chars/line) and the ellipse buys nothing.
2. **Off-centre ellipse.** Moves 12 o'clock off the vertical axis, tilting its connector from
   vertical to **81° from vertical** — a card pointing sideways at the top of the dial. Centring the
   dial in the width remaining after the panel keeps `sin θ = 0` vertical instead.
3. **Inward optimum.** Shifting the locus inward to gain horizontal room pulls cards across the arc
   band, causing #98's band occlusion (⚽ 100% covered, `50 min` reading `0 min`).

---

## 8. Two fixes for clock hands crossing numerals (#112)

**Rejected:**
1. **Halos on every numeral.** Adds twelve or more duplicate elements per rebuild and repeatedly
   notches the hands around the entire clock face.
2. **Mounting numerals after the hands with no halo.** Paints `--card-foreground` directly on
   `--card-foreground` at **1:1**, making the numeral vanish silently into the hand.

**Shipped instead:** Mount numerals *between* the hand halos and the hand lines (`clock-face.ts`),
reducing halo erasure from **16.4% → 0.0%** with zero extra elements.

---

## 9. Four alternatives for the AM/PM indicator (#107 / #113)

**Rejected:**
1. **Moving the indicator out of the hands' way.** Every hand radiates from the centre, so no spot
   at `r = 71.5` avoids the hour and minute hands, and moving outward adds the second hand (`r = 190`).
2. **Drawing the indicator last with no halo.** Leaves `--muted-foreground` on `--card-foreground`
   hands at **2.4:1** (below even the 3:1 graphical floor).
3. **`paint-order: stroke fill`.** An SVG2 attribute that fails silently if unsupported and breaks
   the file's established two-element `handWithHalo` idiom.
4. **A rounded-rect chip behind the text.** Sized to `42.08 × 25.84`, it cuts a rectangular notch
   out of the hour hand, reaches `r = 84.7` (shrinking 1-hour inner-ring clearance from 17.1 to
   10.4), and relies on `CHAR_WIDTH_RATIO`, which underestimates bold `"AM"` by 47% (`1.2` vs
   `1.768` em).

**Shipped instead:** A glyph-shaped `var(--card)` halo (`×2` hand halo = `4.09` units) mounted with
the indicator after the hands.

---

## 10. Three governance shortcuts

**Rejected:**
1. **A heartbeat for the automated claim protocol.** Expensive to maintain, and a run dying between
   beats still burns the full 6-hour claim window.
2. **A date-keyed exemption for pre-convention plans (#126).** Embeds an arbitrary cutoff literal in
   `scripts/plan-status.mjs` merely to avoid a two-line backfill on one historical plan.
3. **Transferring #101's "advisory beats blocking" argument to plan checks.** #101 applies to
   tunable visual heuristics whose false positives train people to override CI; a closed plan-header
   vocabulary has zero tolerance to tune, so blocking checks are right.

---

## 11. Five preference-mechanism shortcuts (#31, #83, #122)

**Rejected:**
1. **A reset sentinel (`showSeconds=`).** Makes empty values meaningful where `readWire` treats
   empty entries as ignored, breaking wire simplicity. Shipped instead: dedicated
   `resetPreferences(keysWire)` with a mutually non-confusable key-only wire.
2. **Never storing a value equal to the lower layers.** Silently opts a viewer who deliberately
   selected today's default into whatever future code or deployment default replaces it.
3. **`Promise.race` write deadline wrapper (`withDeadline`).** Converts documented synchronous
   throws inside `sendValues` (e.g. non-thenable `save` returns) into asynchronous rejections.
   Shipped instead: explicit single-flight turn with an `over` flag and 10 s deadline.
4. **`deleteAllProperties()` or `setProperties(kept, true)` for full reset.** Wipes unrelated keys
   sharing Apps Script's `PropertiesService` outside `PROPERTY_PREFIX`.
5. **Registering preference keys for unshipped features (e.g. an unbuilt light theme).** Every key
   in `PREFERENCES` is a contract that the renderer honours it.

---

## 12. A `--panel-share` CSS width expression (#115)

**Rejected:** Reserving ADR 0009's panel via a CSS `--panel-share` expression on the dial container.

**Why:** Built, measured, and reverted. The panel is a share of dial units (`180 / 600`) while the
dial is height-bound, so subtracting a share from the dial's box mis-centred the drawing by
**65 px** at share `0.3` on `1920×1080` (**130 px** of dead space). Giving the panel its own CSS
grid column centres the dial in the remainder cleanly.

---

## 13. Two fixture load-frame shortcuts (#152)

**Rejected:**
1. **Nudging 🔴 Deadline off the anchor boundary.** Leaves the two-clock boot race intact for the
   next event that lands on a boundary and weakens the fixture as a stress case.
2. **Documenting "wait 1 second before screenshotting".** Unenforceable prose habit that relies on
   every reviewer remembering a workaround.

**Shipped instead:** Hoist one required `loadedAt = now()` per boot and pass it to both the dial
and the fixture refresher (ADR 0005).

---

## 14. Left-side agenda leaders: O1 bottom-to-top and O2 crossing guard (#267)

**Rejected:**
1. **O1 — Bottom-to-top card order on the left side.** Measured at `1920×1080` with the wide
   `252u` full-height (`713.5u`) agenda panel (`edgeX = -208.1u`), flipping card order eliminates
   crossings (**0/10** crossing pairs across 6 left-semicircle events at `200°–350°`, keeping 5
   clean leaders at mean length `335.5u`), but fails the `AGENTS.md` second-glance rule: reading a
   schedule bottom-to-top fights top-to-bottom habit for students and guests even with an upward
   rail and `NOW` badge.
2. **O2 — Top-to-bottom order with a pairwise leader crossing guard.** On the left semicircle
   `[180°, 360°)`, arc anchor Y decreases strictly with time while top-to-bottom card Y increases
   strictly with time. By Dilworth's / LIS theorem, the largest crossing-free subset of straight
   leaders between opposite-ordered sequences has size **at most 1** (leaving 1 leader beside 3–5
   floating labels — awkward visual asymmetry). Staggered orthogonal bus elbows also produce all
   `n(n-1)/2` perpendicular crossings by the Jordan Curve Theorem.

**Shipped instead:** Option **O3 + F1** ([decision-6-left-agenda-leaders.html](./plans/artifacts/decision-6-left-agenda-leaders.html))
— keep top-to-bottom card order on both sides, suppress cross-panel `agenda-leader-*` lines when
`agendaSide` resolves to `"left"` so overflowing arcs render cleanly as floating labels in the
left corridor (matched by colour + emoji), and leave `PREFERENCES.agendaSide` default at `"auto"`.
