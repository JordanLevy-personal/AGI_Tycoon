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
- **Post-train as an interesting decision (design session with Jordan)** —
  today it is a free button: tiny GPU cost, pure capability upside ("not an
  interesting decision" — Sid Meier test failed). Directions to explore:
  (a) fold into SEGMENTS — post-training aims a model at a market
  (knowledge sells to developers/research, alignment to consumer/enterprise)
  instead of buying free aggregate; (b) alignment tax — RL pushes alignment
  up but bleeds a little knowledge (real phenomenon), so maxing has a cost;
  (c) post-train compute requirement scaled way up (~30-50% of pretrain for
  the full ceiling). Probably (a)+(b) together.
- **Difficulty overhaul** — frontier training is too fast, rivals never
  catch up, nothing pushes archetype choice ("I just always go frontier").
  Levers: compute constrained EARLY (fewer starting GPUs, tighter supply,
  pricier), scaling law steepened so frontier costs real compute, rival
  rubber-banding / reactive releases and price wars, archetype-specific
  pressures (frontier burn vs cheap margin vs enterprise trust demands).
- **Dynamic rent autoscale** — a toggle: automatically rent hyperscaler
  GPUs beyond the owned fleet whenever serving demand needs them (burst
  autoscaling at the rent premium).
- **Compute market alive** — rivals visibly buy/rent compute, prices climb
  day over day with demand, lead times stretch as supply thins.
- **Claude playtest** — Fable plays a full run and files mechanical/UI
  findings (Jordan's request 2026-07-06).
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
