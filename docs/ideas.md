# AGI Tycoon — Ideas Queue

Living backlog. Consult at the start of every working session; move items to
"In flight" when started and delete when shipped. Add new ideas here the
moment they come up so nothing is lost between sessions.

## In flight
- **v2.6 integration awaiting Jordan's test-drive** (feat/v2.6-integration,
  worktree ../AGI_Tycoon-v26): compute rent-vs-own, knowledge/alignment
  bench split, balance first pass (capability^0.5 demand, post-train rate
  halved, rival demand rides TAM, trust-recovery credibility bar >= cap 40),
  PROFIT/DAY with %, EXPORT RUN on the ending screen.
- **Auto-telemetry to SQLite** — dev-server plugin collects every run into
  telemetry/runs.db automatically (no manual export).

## Next up
- **Market segments / multi-dimensional demand** — developers, enterprise,
  massMarket segments weighting knowledge/alignment/latency differently;
  data sources bias models toward segments (the cards already carry hooks).
- **Balance pass, round 2** — validate the v2.6 first pass against Jordan's
  next run (auto-telemetry). Remaining evidence: winning-doesn't-pay
  (net/day negative all run), 60-day action lull D18–D78, "too easy to
  reach frontier" (may need scaling-law or rival-growth tuning beyond the
  post-train nerf).

## Queued
- **GPU generations + VRAM + latency bench** — multiple GPU generations,
  latency bench from model size vs the GPUs it's served on, VRAM gating for
  hosting larger models, per-model hardware allocation. (Jordan 2026-07-06:
  "a bit more complicated, put in our ideas queue".)
- **Dynamic compute market** — rent prices move with demand/supply; rival
  labs buy/rent from the same pools; demand/supply curves per market.
- **Alignment gameplay hooks** — alignment feeding trust recovery, enterprise
  demand gating, or incident risk (today it is bench-only).
- **Mid-game decision pressure** — events, mid-quarter rival releases, demand
  shocks, GPU price spikes to fill the action lull.
- **Navigation overhaul** — Jordan: "navigation still sucks"; rethink tab
  layout / information architecture after the feature set stabilizes.
- **Subscription plans + rate limits** — post-MVP monetization layer
  (deliberately cut from MVP).
- **TAM eras via events** — adoption booms/winters that swing
  tamGrowthPerQuarter.
- **Flavor pass** — headlines, investor memos, ending epilogues
  (taste-gated: Fable writes copy).
