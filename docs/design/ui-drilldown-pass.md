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
