# UI/UX pass — dashboard drill-downs, stacked share, live valuation

Jordan's spec (2026-07-27), for the UI cycle on fable/deeper-replayable.

**STATUS: SHIPPED 2026-07-27.** Everything below is in, plus three
mid-pass additions from Jordan's live playtest (absolute-tokens axis,
per-lab uptime, and the Net income statement). Implementation notes are
folded in as `→` lines. The one item deliberately left out is event
marker lines on the charts, which stays QUEUED in `docs/ideas.md`.

The shape of the work: every feature is a pure view-model in `src/ui/`
(state → rows/series) with executed vitest coverage, plus a thin
component that renders it. `src/ui/vitalsDrilldown.ts`,
`shareSeries.ts`, `marketBoard.ts`, `pricePerfSeries.ts`,
`computeMarketSeries.ts`, `dailyMarketSeries.ts`, `uptime.ts`.

## Dashboard: every vital is clickable

Clicking a vitals card opens a drill-down (expandable panel below the vitals
grid or a drawer — pick what reads best with the sticky playhead; it must not
cover the playhead). Breakdown per metric:

- **Demand** → per-model demand: requested vs served tokens/day for every
  serving model (and rival aggregate context where cheap to show).
  → SHIPPED. `YOUR MODELS` (asked/delivered/fill %, starved models flagged)
  plus a `THE FIELD` section with every lab's book for the day.
- **GPUs / Served** → allocation table: per-model serving GPUs, training-run
  reservations, idle, rented vs owned.
  → SHIPPED. Reconciles to `lastDay.reservedGpus` rather than to the run
  records, because an auto-reserving run never writes its total back and a
  run that finished today has already left state. `OWNED VS RENTED` adds
  paid-for-and-in-transit.
- **Revenue** → revenue items: per-model rev/day (list, sortable by value).
  → SHIPPED, ranked by book with price and served tokens per row.
- **Today / Cost** → all expense items: opex, rentals, serving cost per
  model, training spend — the daily cash attribution trace already exists,
  surface it (WhyPopover machinery / accrual contributions).
  → SHIPPED, and superseded mid-pass by Jordan: **Net** is now its own
  clickable vital showing the whole income statement — `REVENUE IN` per
  model, `COSTS OUT` per stream, and a bottom line that is exactly
  `netToday`. A third section splits the GPU-opex line across serving,
  training and idle: an allocation of a line already counted, never an
  addition to it. Cost survives as the expenses-only view; both read the
  same `_revenueRows`/`_expenseRows` so they cannot disagree.
  Engine: `DayStats.costBreakdown` (additive, sums exactly to `costToday`).
- **Share** → stacked area graph over time (see below) + per-segment stacked
  breakdowns.
  → SHIPPED: the stack with its segment tabs, plus served-share standings.
- **Valuation** → make valuation a REALTIME (daily) metric, not
  quarter-frozen; drill-down shows the basis (multiple × revenue run-rate,
  last mark, delta since funding round).
  → SHIPPED. `markValuationDaily` in `_funding.ts` runs the *same*
  `computeValuation` the quarter close runs, over the quarter's revenue run
  rate. On day 90 the annualization is the identity, so the live mark lands
  exactly on the close's mark instead of jumping to meet it — observed in
  play as `Since close −$0` on a quarter boundary. `DayStats.valuation` and
  `revenueQuarterToDate` are read-only; `company.valuation` still holds the
  last realized close, shown beneath the KPI. The basis renders step by
  step: run-rate → annualized → × multiple → hype factor → mark.

## Market share: stacked area, not lines

- One stacked area chart (all labs incl. player, distinct stable colors,
  served-share basis) replacing/augmenting the current lined-up display.
- Per-segment stacked charts (developers / enterprise / massMarket) —
  tab or small-multiples under the main chart.
- Needs per-actor per-day share history in the store (engine already
  produces actor operating rows daily; extend HistoryPoint or a parallel
  series, capped like DAILY_SERIES_CAP).
  → SHIPPED, and no new store series was needed: `DayStats.shares` already
  carries per-actor share, served tokens and per-segment share, and
  `dailySeries` already keeps 180 days of it. Colour is keyed on *doctrine*
  (red outspends, amber undercuts, cyan gives it away, magenta sells trust)
  rather than roster position, so a lab that exits takes its colour with it
  instead of handing it to whoever was next in the list.

### Mid-pass additions (Jordan, live playtest)

- **Legend drift — FIXED.** The legend and the bands were derived
  separately and disagreed. `ShareSeries` now hands out one ordered,
  coloured array; bands map it and the legend maps it. Verified against
  the live DOM: legend order and swatch colours match the rendered band
  order and fills exactly.
- **Absolute-tokens toggle — SHIPPED.** The stack switches between % of
  the contested market and tokens delivered per day. The y axis rescales
  to the tallest stack in the window plus a quarter of headroom
  (`SHARE_AXIS_HEADROOM` 0.75), so a flat percentage line in a market
  growing 8% a quarter is finally visible as the growing business it is.
  Segment token views read the per-actor `segmentServed` rows, since the
  share rows only carry a lab's total.

## GPU market: supply vs demand over time (Jordan, mid-pass addition) — SHIPPED

In the Compute tab (and/or the GPUs vital drill-down): a chart showing how
price responds to the market — trailing ~30-day moving demand (units bought
+ net new rentals per day) vs supply coming online (production trickle +
restocks), with the spot price series overlaid. Needs a small daily history
of gpuMarket state + transaction volumes in the store (cap like other
series). Cycle 3 already computes all inputs daily; this is surfacing, not
simulation. Pick the clearest form — dual-line demand/supply with price on a
second axis, or shelf-level area with price line; prototype both if cheap.

→ SHIPPED in the Compute tab as `SUPPLY VS DEMAND`: stacked-area demand
and supply on the left axis, spot price on the right. The flows are
recovered *exactly* rather than estimated — units only ever move between
the shelf and the labs, so `taken(t)` is the change in what every lab
holds (including paid-for orders in transit) and `production(t)` is the
remainder. No engine change. 30-day trailing window.

## Capability per dollar

Jordan: "i don't know what happened before but it looks like we got rid of
that graph or pushed it to end of quarter only." Investigate git history for
the old capability-per-dollar chart; restore it as a live chart (per-lab
best-model capability/price over time) in the Market tab.

→ Found: the Price/Perf board was a `LeaderboardPanel` in the Market tab
until `f38bf20` ("Benchmark split"), which replaced it with the KNOWLEDGE
and ALIGNMENT boards. It survived only in the Quarter Check-in — hence
"pushed to end of quarter only".
→ SHIPPED as `CAPABILITY PER DOLLAR` in the Market tab: each lab's best
value-for-money model sampled every day (`pricePerfSeries.ts`), stored in
`store.marketSeries.pricePerf` and capped like `dailySeries`. Unreleased
models and exited labs stay off it, reusing the engine's own
`pricePerfEligibleRivals` eligibility rule.

## Market tab: me vs competitors, lined up

One comparison table: rows = You + each rival, columns = best capability,
price, served tokens/day, share, est. revenue/day, GPUs, trust, momentum.
Player row visually distinguished. This is the at-a-glance "how am I doing
against the field" view.

→ SHIPPED as `YOU VS THE FIELD` (`marketBoard.ts`): lab (doctrine swatch),
flagship model, capability, price, cap/$, served, share, rev/day, GPUs
(owned + rented + in transit), trust, uptime. Ranked on share, falling
back to capability before the first tick; a winding-down or exited lab
stays on the board, marked. Momentum was dropped in favour of **uptime**
(below), which is the reliability signal the table was actually missing.

### Uptime (Jordan, mid-pass addition) — SHIPPED

Trust says whether a lab is *liked*; uptime says whether it *served*.
`uptime.ts` computes delivered-over-requested across a trailing 30 days
from the per-actor daily rows the store already keeps — no engine state.
One ratio over the summed window rather than a mean of daily ratios, so a
tiny perfect day cannot cancel a huge failed one; a lab nobody has asked
anything of reads 100% rather than 0/0. Surfaced on the comparison board,
as a chip beside the Trust sparkline, in the Trust KPI sub-label, and in
each rival card's operating grid.

## Constraints

- Respect existing visual language (dark, mono chips, panel grid).
- No store-subscription regressions: new components use selectors (the
  no-selector re-render issue is known tech debt — don't add to it).
- Tests: this repo has no DOM renderer; keep UI tests to view-model modules
  (pure functions over state → drilldown rows / chart series) with real
  executed tests, NOT source-greps. Extract view-models deliberately.

---

# Batch 2 — the event spine, lab profiles, chart markers

**STATUS: SHIPPED 2026-07-27** on `fable/deeper-replayable`. Same shape as
batch 1: every feature is a pure view-model in `src/ui/` with executed
vitest coverage, plus a thin component that renders it. New modules:
`labEvents.ts`, `labProfile.ts`, `eventMarkers.ts`, `fleetOrders.ts`,
`trainingEta.ts`, `todayVitals.ts`.

## The event spine — `labEvents.ts`

One normalized timeline for the whole market: releases, open-weights drops,
post-train completions, price moves, funding rounds, wind-downs and exits.

Two sources, one shape, agreeing on ids so a happening both of them see
still counts once:

- **Collected from ticks** (`collectLabEvents`) — the only place a price
  *change* exists, because state keeps the new price and forgets the old
  one. Fed from the tick loop AND from `act`, since a player's own release
  happens outside the tick loop.
- **Derived from durable state** (`deriveLabEvents`) — launches from the
  models' own provenance, lifecycles from `solvency`. A save loaded fresh
  still knows every launch day and every lab that died.

Store: `labEvents`, capped at 400, persisted.

### Engine additions (all additive, all contract-tested)

- `ModelEntity.releasedDay` / `launchPrice` / `openWeightsDay` — written
  once by the canonical `deploy` / `releaseOpenWeights` actions, so a
  rival's catalogue is recorded on exactly the same terms as the player's.
  Opening models carry day 0. (`tests/engine/lab-provenance.spec.ts`)
- `currentDay(state)` in `state.ts` — the six places that computed the
  absolute day index now say it once.
- `GameEvent.actorId` — **load-bearing**, see the bug below.
- `GameEventKind` gains `posttrainComplete`, carrying the alignment and
  capability move. A rival's is forwarded onto the player's wire (market
  news, like a rival release); it no longer fires `modelReady`, which used
  to stop the clock to send the player to deploy a model already serving.
- `GpuDelivery.orderedOnDay`, `TrainingRun.lastInvestedGpus` —
  see the Compute tab below. (`tests/engine/order-and-run-provenance.spec.ts`)
- `previewDay(state)` — see day-0 prefill.

### Bug found and fixed: every Wire link opened the player's profile

`_nextModelId` numbers models **per lab**, so a rival's second model and the
player's second model are both literally `model-2`. The first resolver
matched a feed row to a lab by model id, hit the player's portfolio first,
and sent every rival headline to the player's own page.

Fixed at the source: the engine attributes every event it emits, `runDay`
stamps `player` on whatever is left (correct, because rival training and
delivery events go to a separate list the player's feed never sees), and
`resolveFeedLab` prefers that. Text is a fallback for rows saved before it;
a model id is used only when exactly one lab owns it; an ambiguous row
renders as plain text, never as the player. Test fixtures are real messages
captured from a running game (`tests/ui/feed-lab-resolution.spec.ts`).

## Lab profiles — `labProfile.ts`

Every lab name in the game is a door: the comparison board, the standings
and field rows of the drill-downs, the rival cards, the three leaderboards,
the share-chart legend, and The Wire. One profile per lab, built the same
way for the player as for a rival — asymmetry would contradict four cycles
of action parity.

Contents: overview (fleet incl. rented and in transit, cash, live mark,
founder %, hype, ecosystem, sentiment, momentum, runway, assets), the
Market-tab columns for that lab alone, the live program card with its
evidence, the full catalogue (release day, params, cap/knowledge/alignment,
current price, capability per dollar, launch price, status), and this lab's
slice of the timeline, newest first.

A drawer fixed BELOW the sticky playhead and never over it. Everything is
visible for now; the espionage gate goes in `buildLabProfile` — one place,
so no surface can leak what the builder withheld.

## Event markers — `eventMarkers.ts`

Two axes of filtering, composed: each lab has two switches (its series and
its markers, settable apart or together via `both`), each event TYPE has
one, and an event is marked only if both are on.

Defaults differ per chart on purpose:

| | releases | post-trains | exits | funding | pricing |
|---|---|---|---|---|---|
| share stack | on | off | on | on | **off** |
| capability per dollar | on | **on** | on | off | **on** |
| GPU supply/demand | off | off | on | on | off |

Same-day events cluster into one flag with a count badge, coloured by the
lab when the day belongs to one lab and neutral when it does not. Clicking a
single-event flag opens that lab's profile; a cluster pins a strip listing
the day, every name a door. Hovering previews the same strip and fills a
native tooltip.

**Flags live in a dedicated gutter** — the charts' top margin
(`MARKER_GUTTER_HEIGHT`) is reserved for them, so a flag never covers the
bands it annotates. "Fit them in the headroom" is not available: a
percentage stack reaches 100%. Flags closer than 3% of the plotted window
stagger onto a second row; tighter than that is what clustering handles.

### Legend order — the batch-1 test pinned the bug

Bands stack bottom-up from `labs[0]`, and the legend rendered that same
array top-down, so it named the market upside down. `ShareSeries` now hands
out `labs` (draw order, stable day to day so bands never weave), `bands`
(minus anything switched off) and `legendOrder` (`labs` reversed — the order
the stack READS). Verified geometrically in the live DOM, not by reasoning:
band paths sampled by rendered y-extent, sorted screen-top first, compared
against legend DOM order. They match in % mode, tokens mode and all three
segment tabs.

A hidden lab stays in the legend with a hollow swatch rather than
disappearing — you cannot switch back on an entry that has vanished.

### One axis for all four token views

`axisMax` is the whole market's peak over the window / 0.75, in every view.
Rescaling each segment to its own peak makes a segment serving an eighth of
the market look exactly like the market. Measured live: ALL, DEVELOPERS,
ENTERPRISE and MASS MARKET all read `0M / 3.5B / 7.0B / 10.5B / 13.3B tok`.

## Day-0 dashboard prefill — `previewDay` + `todayVitals.ts`

`previewDay(state)` returns the `DayStats` the next tick would produce and
throws the state away. `runDay` already clones before it writes, so this
names an existing guarantee rather than adding one — pinned by a
`structuredClone` equality test.

The store computes it once per game start (and on a save loaded before its
first tick), never per render, and drops it the moment a real day exists. A
save too broken to project still loads. `useToday()` is the single read, so
the KPI strip, the vitals, the drill-downs, the comparison board and the
Market tab cannot disagree about which day is on screen. Projected figures
are marked `PROJECTED` on the panel and `projected` under every number.

## Served figures are doors

`VITAL_FOR_FIGURE` maps the dashboard cells that are not vitals of their own
— Served, Degradation — onto the drill-down that already answers them
(demand: delivered against asked, per model, plus the field). Wiring, not a
second breakdown free to disagree with the first.

## Compute tab: the market's orders, and live run ETAs

`fleetOrders.ts` puts **every lab's** in-transit GPU orders above the
supply/demand chart, soonest landing first: units, day ordered, arrival day
and days remaining, each lab name a door. The empty state is a visible line,
not a hidden section, so the affordance is learnable. This reframes a
private logistics note as market intelligence — the chart below explains why
the price moved, this says who is about to move it next.

`trainingEta.ts` gives every active run an estimated finish from the GPUs
actually feeding it: the reservation while manual (capped at what the run
can still absorb, so the estimate re-derives the instant the slider moves),
`lastInvestedGpus` while automatic, and `— stalled, no idle GPUs` instead of
the `∞` the post-train panel used to print.

## Live verification (D237-D354, seed from a fresh named run)

- Day 0, before any unpause: DEMAND 346M tok, SERVED 346M tok, GPUS
  12 serving / 88 idle / 100, NET -$20K, SHARE 10.7%, all marked PROJECTED;
  the comparison board fully populated on the same projection.
- Legend vs geometry, % mode: bands top-down `#d975d0, #5ccfe6, #ffb454,
  #ff5c5c, #3ddc84`; legend `EnterpriseAI, OpenForge, CheapMind,
  FrontierMax, Aurora Labs`. Identical in tokens mode and every segment tab.
- Flags: plot rect top 652.3; flag rows at 640.3 and 627.3 — zero
  intersections, desktop and mobile (375x812, 6 flags, 0 overlapping).
- Filters: PRICING on took the share stack from 4 flags to 38; switching
  CheapMind's markers off dropped it to 25 with its band still drawn.
- Hover then click the same flag: tooltip `DAY 204 · 2 EVENTS / OpenForge
  opened the weights of OF-3 / OpenForge released OF-3 · capability 71 ·
  $12.9/1M tok`, then the click opens the profile.
- CheapMind's profile: catalogue CM-3 `released D188 · cap 35 · $2.02/1M tok
  · 17.15 cap/$ · $1.73 at launch`; history from D0 to D234 including
  `D208 FrontierMax post-trained FM-3 · alignment 57 → 65`.
