# UI/UX pass — dashboard drill-downs, stacked share, live valuation

Jordan's spec (2026-07-27), for the UI cycle on fable/deeper-replayable.

## Dashboard: every vital is clickable

Clicking a vitals card opens a drill-down (expandable panel below the vitals
grid or a drawer — pick what reads best with the sticky playhead; it must not
cover the playhead). Breakdown per metric:

- **Demand** → per-model demand: requested vs served tokens/day for every
  serving model (and rival aggregate context where cheap to show).
- **GPUs / Served** → allocation table: per-model serving GPUs, training-run
  reservations, idle, rented vs owned.
- **Revenue** → revenue items: per-model rev/day (list, sortable by value).
- **Today / Cost** → all expense items: opex, rentals, serving cost per
  model, training spend — the daily cash attribution trace already exists,
  surface it (WhyPopover machinery / accrual contributions).
- **Share** → stacked area graph over time (see below) + per-segment stacked
  breakdowns.
- **Valuation** → make valuation a REALTIME (daily) metric, not
  quarter-frozen; drill-down shows the basis (multiple × revenue run-rate,
  last mark, delta since funding round).

## Market share: stacked area, not lines

- One stacked area chart (all labs incl. player, distinct stable colors,
  served-share basis) replacing/augmenting the current lined-up display.
- Per-segment stacked charts (developers / enterprise / massMarket) —
  tab or small-multiples under the main chart.
- Needs per-actor per-day share history in the store (engine already
  produces actor operating rows daily; extend HistoryPoint or a parallel
  series, capped like DAILY_SERIES_CAP).

## GPU market: supply vs demand over time (Jordan, mid-pass addition)

In the Compute tab (and/or the GPUs vital drill-down): a chart showing how
price responds to the market — trailing ~30-day moving demand (units bought
+ net new rentals per day) vs supply coming online (production trickle +
restocks), with the spot price series overlaid. Needs a small daily history
of gpuMarket state + transaction volumes in the store (cap like other
series). Cycle 3 already computes all inputs daily; this is surfacing, not
simulation. Pick the clearest form — dual-line demand/supply with price on a
second axis, or shelf-level area with price line; prototype both if cheap.

## Capability per dollar

Jordan: "i don't know what happened before but it looks like we got rid of
that graph or pushed it to end of quarter only." Investigate git history for
the old capability-per-dollar chart; restore it as a live chart (per-lab
best-model capability/price over time) in the Market tab.

## Market tab: me vs competitors, lined up

One comparison table: rows = You + each rival, columns = best capability,
price, served tokens/day, share, est. revenue/day, GPUs, trust, momentum.
Player row visually distinguished. This is the at-a-glance "how am I doing
against the field" view.

## Constraints

- Respect existing visual language (dark, mono chips, panel grid).
- No store-subscription regressions: new components use selectors (the
  no-selector re-render issue is known tech debt — don't add to it).
- Tests: this repo has no DOM renderer; keep UI tests to view-model modules
  (pure functions over state → drilldown rows / chart series) with real
  executed tests, NOT source-greps. Extract view-models deliberately.
