# Compute market v2 — hyperscalers + dynamic rent

Next engine cycle on fable/deeper-replayable. Jordan approved the direction
2026-07-27 ("first i think we want hyperscalers as a separate entity from
the frontier labs" + "lets plan the next engine cycle with hyperscalers
added and dynamic rent"). Builds on Cycle 3's single shared market and
absorbs three queued ideas: "Hyperscalers as market actors", "GPU order
backlog + production ramp", "Dynamic rent autoscale", plus the
"Rival GPU allocation sanity" bug-flavored item (rivals sizing compute is
core to this cycle).

## Entities

**The producer** (NVIDIA-like, one). Owns manufacturing:
- `productionPerQuarter` chases trailing total demand (labs + hyperscalers)
  with a ≥2-quarter lag; daily trickle delivery (Cycle 3's flow survives).
- **True backorders** (Jordan 2026-07-27, supersedes Cycle 3's lead-time
  curve entirely): all purchases join a FIFO order queue, and you can order
  GPUs that are NOT in stock — the order is a committed purchase placed in
  line against future production, real-life "backordered for years" style.
  Lead time is never a curve or a dial: it is DERIVED — units queued ahead
  of you ÷ current production rate (+ fixed shipping floor). It therefore
  *continues to move after you order*: production ramping up pulls your ETA
  in, a hyperscaler placing a giant order behind you doesn't touch you, but
  a backlog that grew before you ordered means you waited longer from the
  start. The displayed ETA per order is exactly this estimate, recomputed
  daily. **Atomic fulfillment** (Jordan 2026-07-27): an order ships only
  when ALL its units are covered by accumulated production — never
  partially. Production accrues daily against the queue head; when it
  covers the whole head order, it ships as a lump and the queue advances.
  Order sizing becomes a decision: one 300-GPU order is one long wait;
  3×100 stages capacity earlier but holds three queue positions at three
  order-time prices. Spot price from a supply/demand curve on backlog depth (replaces
  the Cycle 3 scarcity band as the *purchase* price driver). Cash is
  committed at order time (that is what "committed to purchase" means);
  cancellation, deposits, and secondary-market resale are explicitly
  out of scope for v2 (queued ideas if wanted).

**Hyperscalers** (2-3, simple state machines — NOT full agents):
- State: `fleet`, `rentedOut`, `standingOrders`, `pricingRule`.
- Rent quote = base × convex utilization curve (cheap below ~70%
  utilization, steep above). Each hyperscaler quotes independently; labs
  rent from the cheapest with capacity (one "pool" per hyperscaler).
- Expansion rule: trailing utilization above threshold → place producer
  orders sized to demand growth (they compete with labs for the same
  backlog — purchase prices move even when no lab buys).
- v1 keeps them unkillable (no bankruptcy); light flavor differentiation
  at most (e.g. one premium-reliable, one cheap-spotty) — optional, cut if
  it complicates balance.

**Labs** (player + rivals, unchanged agency): buy via backlog or rent from
hyperscaler pools through the same canonical actions. Rival parity is a
hard requirement.

## Mechanics

1. **Dynamic rent**: rate re-derives daily from utilization (replaces the
   Cycle 3 scarcity-band rental quote). Renting draws down a specific
   hyperscaler's capacity; releasing returns it.
2. **Auto-rent toggle (player)**: rent automatically when serving needs
   exceed owned+rented fleet, bounded by a player-set max rate ($/GPU/qtr
   cap). Rivals get the same mechanism through their service-recovery
   rules (replacing bespoke rental ramp logic where it conflicts).
3. **Rival GPU allocation sanity**: rivals rebalance train/serve splits
   like competent operators (no idle-fleet-while-training, no
   100%-training-zero-serving), and rent when the marginal token pays for
   it. Verify against actor_days telemetry.
4. **Stretch (cut first if the cycle runs long): compute contracts** —
   lock rate + reserved capacity for N quarters, take-or-pay. If cut, it
   is the headline of the following cycle (Jordan wants it; realism is
   well-established).

## Contract tests (Red first)

- Backlog: FIFO ETA math; ETA lengthens with queue depth; production lag
  (capacity responds to demand from ≥2 quarters ago, not today's).
- Pricing: purchase price monotone in backlog depth; rent monotone in
  utilization; both bounded; recovery when demand fades.
- Conservation: every GPU is in exactly one place (producer inventory,
  backlog-in-transit, hyperscaler fleet, lab fleet) every day — trace
  invariant on all transfers.
- Auto-rent: triggers only when serving exceeds fleet; respects the price
  cap; releases when demand fades; parity between player toggle and rival
  behavior.
- Rival allocation sanity: constructed states where a rival has demand +
  idle fleet while training → it serves; all-training states rebalance
  within a bounded number of days.
- Seeded variance: restock/production noise still flows from state.seed;
  same-seed determinism; cross-seed divergence tests stay green.
- Balance gate: seven-way pattern holds across seeds 1-3 (retunes need
  harness evidence); player-not-starved gate extends to backlog ETAs
  (frontier's Q5 second generation arrives within a bounded delay).

## UI (mechanical surfacing only — no redesign)

Compute tab: hyperscaler cards (fleet, utilization, today's quote), order
list with ETAs, auto-rent toggle + rate cap. The supply-vs-demand chart
gains backlog depth. Big Compute tab UX work stays out of scope.

## Validation

Harness before/after (computev2-before/-after), including per-seed spread;
report GPU purchase price + rent + backlog ETA trajectories for a frontier
run; browser check that Compute tab numbers move daily and ETAs count down.
