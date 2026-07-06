# AGI Tycoon — Ideas Queue

Living backlog. Consult at the start of every working session; move items to
"In flight" when started and delete when shipped. Add new ideas here the
moment they come up so nothing is lost between sessions.

## In flight
- **Compute market: rent vs own** (feat/compute-market) — hyperscaler rental:
  no capex, no lead time, ~$15K/GPU/qtr vs owning ($60K + $6K/qtr, 15-day
  delivery). Rent-for-a-training-run flow with auto-release on completion.
- **Benchmark split: knowledge vs alignment** (feat/bench-split) — pretrain
  drives KNOWLEDGE, RL post-training drives ALIGNMENT (and knowledge only
  slightly); the existing capability bench becomes the aggregate
  (= (knowledge + alignment) / 2, preserving every current number). Pretrains
  can pre-allocate post-train compute that auto-chains on completion.

## Next up
- **Market segments / multi-dimensional demand** — developers, enterprise,
  massMarket segments weighting knowledge/alignment/latency differently;
  data sources bias models toward segments (the cards already carry hooks).
- **Balance pass** — evidence from playtest 2026-07-06: net/day negative the
  whole run (−$22K→−$12K) while share climbed 21%→53% (winning doesn't pay);
  60-day action lull D18–D78; pace "feels too slow". Tune after next
  telemetry export (post-waterfill).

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
