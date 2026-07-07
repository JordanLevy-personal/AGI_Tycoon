# Design: Market Segments + Demand Dynamics (v2.7)

The base layer everything else branches from (see ideas.md). Two stages,
implemented as two engine packets that can run in parallel with the UI packet
once types are pinned.

## Stage 1 — Segments

### The three segments (type `Segment` already exists in types.ts)
| segment | share of TAM | knowledge wt | alignment wt | price sensitivity |
|---|---|---|---|---|
| developers | 30% | 0.7 | 0.3 | high (elasticity 1.5) |
| enterprise | 30% | 0.35 | 0.65 | low (elasticity 0.7) |
| massMarket | 40% | 0.25 | 0.75 | highest (elasticity 1.8) |

- `MarketState.tamTokens` stays the total; segment pools are fixed fractions
  for now (eras/events can shift them later).
- Per-model, per-segment **appeal**: replace the single capability factor in
  `dailyDemandTokens` with, per segment s:
  `appeal_s = ((wK_s * knowledge + wA_s * alignment) / 50) ^ CAPABILITY_DEMAND_EXPONENT`
  and the price factor uses the segment's elasticity instead of the global
  PRICE_ELASTICITY. A model's demand = Σ over segments of its segment demand.
- `model.demandBase` becomes `demandBySegment: Record<Segment, number>`
  (sum = old demandBase; **save migration splits an old demandBase 30/30/40**).
  Churn/growth factors apply per segment.
- Data sources gain `segmentBias?: Partial<Record<Segment, number>>` —
  multiplies appeal for models trained after acquisition (the hooks the cards
  already describe: code archive → developers, publisher deal → enterprise,
  interaction logs → massMarket, etc.).
- **Post-training becomes targeting**: alignment gains shift a model toward
  enterprise/massMarket appeal while the alignment tax (below) bleeds
  developer appeal — "who is this model for?"
- **Alignment tax** (approved): posttrain completion applies
  `knowledge -= ALIGNMENT_TAX * alignmentGain` (start 0.1). capability stays
  `(knowledge + alignment) / 2`, so post-train aggregate gain shrinks — the
  Sid Meier fix, paired with segment upside.
- Leaderboards/endings keep using aggregate capability (unchanged).
- DayModelStats gains `demandBySegment`; Market tab gets a SEGMENTS panel
  (per-segment share + which models win where); Models tab pulse chips say
  which segment a model is winning/losing.

### Contract-preservation trick
The quiet fixture (knowledge 60 / alignment 40, price = reference) must
produce exactly the old numbers: with the weights above,
developers appeal = (0.7·60+0.3·40)/50 = 1.08, enterprise = 0.94,
massMarket = 0.97 — NOT 1. So the fixture-preserving form normalizes each
segment's appeal by its value at K=60/A=40... NO — simpler and honest:
this feature deliberately re-tunes demand. Accept a one-time re-baseline of
the affected specs (like the live-trust change), keep the balance harness
green by retuning policies, and pin new exact numbers in segments.spec.

## Stage 2 — Demand dynamics (momentum + sentiment)

- `Company.sentiment` (0-100, start 50) and `Company.momentum` (-1..1,
  start 0). Rivals get scalar momentum too.
- **Sentiment movers** (booked as trace contributions, like trust):
  price hike on a serving model: −2·(increase%/10); price cut: +1·(cut%/10);
  flawless serving day: +0.02/day; degradation day: −0.1·degradation;
  open release: +5; deprecation: −3; release priced above the
  price/performance frontier: −4 one-time.
- **Momentum**: decays ×0.97/day toward 0; kicks: model release +0.3,
  benchmark rank gain +0.2, 30 flawless days +0.1, degradation streak −0.2/wk,
  sentiment > 60 drifts momentum up (+0.005/day), < 40 down.
- Demand growth per segment gains factor `(1 + momentum · MOMENTUM_WEIGHT)^(1/90)`
  (MOMENTUM_WEIGHT ~0.15) and a sentiment term mirroring the trust term.
- **Launch ramp**: deploy seeds `pendingLaunchDemand` instead of instant
  demandBase; it transfers into demandBySegment over 21 days with a logistic
  schedule (slow-fast-slow ≈ the gaussian ramp Jordan described). Same for
  the open-weights demand drop: retention loss ramps out over ~10 days.
- Rival momentum makes labs gain/lose steam semi-independently of capability
  (their share weights multiply by (1 + momentum·0.3)).
- New pulse chips: `MOMENTUM ↑`, `SENTIMENT SOUR`, `LAUNCH RAMPING`.

## Packet plan (parallel codex once Fable pins types + Red tests)
- E-SEG (engine, segments) → E-DYN (engine, dynamics; depends on E-SEG) —
  sequential engine packets.
- U-SEG (UI: segments panel, pulse chips, launch-ramp indicators) — parallel
  with E-DYN after E-SEG lands.
- Balance harness retune is Fable's job, evidence from telemetry/runs.db.
