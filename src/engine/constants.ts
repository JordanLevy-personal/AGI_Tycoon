// Every tunable number in the economy lives here — the balance harness
// (Phase 5) iterates on this file only.

/** Capability points gained per 10x of effective training compute. */
export const SCALING_K = 20;

/** Post-train ceiling = baseCapability * (1 + postTrainHeadroom). */
export const BASE_POST_TRAIN_HEADROOM = 0.15;

/** Exponential saturation rate of post-train gains per invested compute unit.
 * Halved in the v2.6 balance pass — post-training was OP (playtest evidence). */
export const POST_TRAIN_RATE = 0.0025;

/** Bench split: capability is ALWAYS (knowledge + alignment) / 2. A fresh
 * pretrain lands alignment at this fraction of the aggregate (knowledge gets
 * the mirror 2 - ratio): raw base models know a lot but behave badly. */
export const PRETRAIN_ALIGNMENT_RATIO = 0.8;

/** Fraction of a posttrain's aggregate capability gain that lands on
 * knowledge; the rest is alignment. RL mostly buys behavior, not smarts. */
export const POSTTRAIN_KNOWLEDGE_SHARE = 0.15;

/** Rivals publish one capability number; their split boards are derived:
 * knowledge = capability * 1.05, alignment = capability * 0.95. */
export const RIVAL_KNOWLEDGE_RATIO = 1.05;
export const RIVAL_ALIGNMENT_RATIO = 0.95;

/** Days per quarter: the engine ticks daily, reports quarterly. */
export const DAYS_PER_QUARTER = 90;

// --- The compute market (Cycle 3, rebuilt as v2) -----------------------------
//
// Cycle 3 put one *shelf* on `GameState`: a finite stock every lab drew from,
// with a scarcity number driving price, lead time and rent. Compute market v2
// replaces the shelf with the two institutions a real GPU market has.
//
// **The producer** (`_producer.ts`) makes GPUs and nothing else. You do not buy
// from stock, you place an order in a shared FIFO queue against *future*
// production — including production that does not exist yet, which is what
// "backordered for years" means. Lead time is therefore never a curve or a
// dial: it is derived from your position in that queue. Orders ship
// ATOMICALLY — production accrues against the head of the queue and that order
// ships whole or not at all — which is what makes order *sizing* a decision:
// one big order waits as a lump, three small ones stage capacity earlier but
// hold three queue positions and pay three backlog-depth prices.
//
// **Hyperscalers** (`_hyperscalers.ts`) own fleets and rent them out. Rent is
// not a market-wide band any more; each hyperscaler quotes its own rate off
// its own utilization, and renting draws down that specific pool.

/** Base market $ per GPU (H100-equivalent) with an empty order book, Q1. */
export const GPU_PRICE = 60_000;

/** Days from "your order shipped" to "the GPUs are online" — trucks, racking,
 * burn-in. The irreducible floor under every ETA, however clear the queue. */
export const GPU_SHIPPING_FLOOR_DAYS = 10;

/** Units the fabs make per quarter on day one, before the order book has told
 * them anything. Sized against the market's opening appetite: the four rivals'
 * ramping rentals plus a frontier player's own build-out. */
export const GPU_PRODUCTION_BASE_PER_QUARTER = 110;

/** The fabs never tool down below this, whatever the order book says. */
export const GPU_PRODUCTION_MIN_PER_QUARTER = 80;

/** Fraction of the gap to observed demand that capacity closes each quarter.
 * Capacity is a factory, not a dial: it moves, but it moves slowly. */
export const GPU_PRODUCTION_CHASE = 0.45;

/** Quarters of lag between demand being *observed* and capacity answering it.
 * Two: a fab commitment made this quarter serves the quarter after next, which
 * is why a demand spike is a price spike first and a supply answer much later. */
export const GPU_PRODUCTION_LAG_QUARTERS = 2;

/** Ceiling on capacity growth in one quarter. Without it a single enormous
 * order teaches the fabs to double, and the backlog evaporates a quarter later. */
export const GPU_PRODUCTION_MAX_GROWTH = 1.25;

/** Seeded +/- variance on a quarter's production. Fab output is not a promise,
 * and this is the producer's contribution to seed-to-seed spread. */
export const GPU_RESTOCK_VARIANCE = 0.15;

/** Backlog depth, in quarters of production, at which the spot price pins to
 * the top of its band. 1.5 quarters of queue is a market in genuine shortage. */
export const GPU_BACKLOG_PRESSURE_QUARTERS = 1.5;

/** Quarterly multiplicative secular drift of the base GPU price. */
export const GPU_PRICE_DRIFT = 1.02;

/** Exponent applied to a normalized pressure (backlog depth, hyperscaler
 * utilization) before price reads it. Above 1, so a mild backlog is a mild
 * inconvenience and a deep one is the story of the quarter. */
export const GPU_SCARCITY_CURVE = 1.5;

/** Spot price band as a multiple of the drifted base price: floor with an
 * empty order book, ceiling at `GPU_BACKLOG_PRESSURE_QUARTERS` of backlog. */
export const GPU_PRICE_BAND_MIN = 0.85;
export const GPU_PRICE_BAND_MAX = 1.9;

// --- Legacy Cycle 3 shelf constants -----------------------------------------
//
// Retained because the save-normalize path still has to read a Cycle 3 save
// and because `GpuMarketState.availableSupply` / `.leadTimeDays` survived v2
// with new meanings (rentable hyperscaler capacity; the queue wait a new order
// would be quoted). Nothing in the live simulation draws a shelf any more.

/** Best-case delivery quote a Cycle 3 save was written with. */
export const GPU_LEAD_TIME_DAYS = 15;

/** Worst-case Cycle 3 delivery quote. v2 has no such ceiling — a deep enough
 * backlog really does mean years — so this survives only for old saves. */
export const GPU_LEAD_TIME_MAX_DAYS = 45;

/** The Cycle 3 shelf size, still the fallback a save without one normalizes to. */
export const GPU_MARKET_SUPPLY_BASE = 480;

/** The Cycle 3 shelf growth rate. */
export const GPU_SUPPLY_GROWTH = 1.08;

/** Fraction of the gap to today's target that the spot price closes each day.
 * 0.06 is an ~11-day half-life: fast enough to read on the Compute tab within
 * a couple of weeks, slow enough that one big order is a trend, not a spike. */
export const GPU_PRICE_ADJUST_PER_DAY = 0.06;

/** Parameter count (B) at which serving throughput and the scaling law are calibrated. */
export const REFERENCE_PARAMS_B = 10;

/** Effective-compute exponent on (paramsB / REFERENCE_PARAMS_B) in the scaling law. */
export const PARAMS_CAPABILITY_EXPONENT = 0.5;

/** Distilled students shrink to this fraction of the teacher's parameters. */
export const DISTILL_PARAMS_FACTOR = 0.25;

/** $ per owned GPU per quarter (power, ops, depreciation). */
export const GPU_OPEX_PER_QUARTER = 6_000;

/** Reference $ per rented GPU per quarter. Zero capex and online instantly,
 * versus owning at $60K capex + $6K/qtr opex + a queue you cannot see the end
 * of — breakeven ≈ 7 quarters ($60K / ($15K − $6K)), so rent for bursts, own
 * for the long haul. Each hyperscaler's own base rate is a multiple of this. */
export const GPU_RENT_PER_QUARTER = 15_000;

/** Rental rate band as a multiple of a hyperscaler's own base rate. Retained
 * for the Cycle 3 save-normalize path; the live quote comes off the
 * utilization curve below. */
export const GPU_RENT_BAND_MIN = 0.9;
export const GPU_RENT_BAND_MAX = 1.35;

// --- Hyperscalers (compute market v2) ---------------------------------------
//
// Two to three pools, simple state machines rather than agents: fleet,
// rented-out units, standing orders with the producer, and one pricing rule.
// They compete with labs for the same production queue, so purchase prices
// move even in a quarter when no lab buys a single GPU.

/** Utilization below which a pool is visibly under-booked and discounts hard;
 * above it the curve turns convex and the quote climbs fast. */
export const HYPERSCALER_UTILIZATION_KNEE = 0.7;

/** Quote multiple on the pool's base rate at zero utilization. */
export const HYPERSCALER_RATE_FLOOR = 0.85;

/** Quote multiple at exactly the knee — the "list price" of the pool. */
export const HYPERSCALER_RATE_KNEE = 1;

/** Quote multiple at 100% utilization. A fully booked pool is expensive, not
 * unavailable: the last rack always has a price. */
export const HYPERSCALER_RATE_CEILING = 2;

/** Convexity above the knee. Squared, so the last 10% of a pool costs far more
 * than the first 10% — the shape that makes shopping between pools matter. */
export const HYPERSCALER_RATE_CURVE = 2;

/** Smoothing constant for the trailing utilization a pool expands on. ~1/30:
 * roughly a month of memory, so one busy Tuesday does not order a datacentre. */
export const HYPERSCALER_UTILIZATION_SMOOTHING = 1 / 30;

/**
 * The utilization a pool builds toward.
 *
 * Superseded HYPERSCALER_EXPANSION_UTILIZATION (0.72) on 2026-07-28. A pool
 * that only builds once it is nearly sold out is a pool that is out of the
 * producer's queue for most of a year, which is what made compute feel
 * abundant: nobody was ever ahead of the player in line. A hyperscaler is a
 * capacity planner — it builds toward a booking rate it is comfortable with,
 * continuously and ahead of demand, and stops when the racks stop renting.
 */
export const HYPERSCALER_TARGET_UTILIZATION = 0.62;

/**
 * The most of its own fleet a pool commits to in one order.
 *
 * Deliberately small. One place in the producer's line per buyer means a big
 * order is a long silence: a pool that ordered a third of itself at once would
 * be out of the queue for a quarter and the queue would empty behind it. Small
 * orders, placed again the day they clear, are what keep somebody standing in
 * front of the player on most days. Measured at a third: 2.5x pool growth and
 * an empty queue through Q2-Q4.
 */
export const HYPERSCALER_BUILD_MAX_FRACTION = 0.1;

/**
 * Trailing utilization every pool opens the game holding.
 *
 * The market did not start on day one. Booking the pools in at zero meant the
 * fabs opened with an empty book and the first player order was quoted its own
 * build time and nothing else. This is what makes the opening queue real.
 */
export const HYPERSCALER_OPENING_UTILIZATION = 0.8;

// A pool with anything on order does not order again, however hot it runs: one
// place in the producer's line per buyer, pools included. That rule superseded
// HYPERSCALER_MAX_ORDER_BOOK_FRACTION on 2026-07-28.

// --- Auto-rent ---------------------------------------------------------------

/** Headroom multiple auto-rent sizes the fleet to. Renting to exactly today's
 * need means renting again tomorrow; 1.05 buys a day of slack. */
export const AUTO_RENT_HEADROOM = 1.05;

/** Auto-rent only releases capacity once the fleet exceeds the need by this
 * multiple. Hysteresis: without it a fleet oscillates every single day. */
export const AUTO_RENT_RELEASE_SLACK = 1.25;

/** Default price cap when a player switches auto-rent on without naming one:
 * the reference rate, which is what "don't overpay" means before you have an
 * opinion. */
export const AUTO_RENT_DEFAULT_MAX_RATE = GPU_RENT_PER_QUARTER;

/** Default ceiling on auto-rented units. A safety rail, not a target: an
 * auto-renter that has quietly taken 400 racks is a bug report, not a feature. */
export const AUTO_RENT_DEFAULT_MAX_GPUS = 200;

// --- Rival GPU allocation sanity --------------------------------------------

/** The largest share of its fleet a rival will hold on training while its
 * serving book is going unserved. A competent operator keeps training — it
 * does not park the whole cluster on a run and drop every paying request. */
export const RIVAL_TRAINING_HOLD_FLOOR_FRACTION = 0.2;

/**
 * The share of its requested book a solvent rival with demand is expected to
 * deliver on any given day — the serve-first contract.
 *
 * Jordan, 2026-07-28: "far too often in my playtests cheapmind will spend all
 * their compute on training and just not serve anyone, this shouldn't happen
 * that often, unless they are truly cash strapped." The floor is deliberately
 * well under 1: a contested market hands a lab more than its fleet can carry
 * most days, and losing the *tail* of a book to capacity is the game working.
 * Losing all of it while GPUs sit on a training reservation is not.
 *
 * Measured rather than guessed — see docs/design/compute-market-v2.md, "Rivals
 * buy compute". With the serving forecast fixed, the worst single day any
 * solvent rival posted across the 21-run balance sweep (90,720 lab-days) was
 * 50.1% of its book delivered, and the 0.1st percentile was 56%. 0.40 sits
 * clear of that by a fifth — loose enough that ordinary seed churn does not
 * trip it, tight enough that a slide back toward zero-serving does, immediately.
 * Before the fix the same sweep produced days at 0%.
 */
export const RIVAL_SERVE_FLOOR_SHARE = 0.4;

/** $ of R&D budget that buys one research point. $300K/qtr ≈ 25 pts/qtr. */
export const RESEARCH_DOLLARS_PER_POINT = 12_000;

/** Fixed salaries/rent per quarter. */
export const BASE_OPEX = 1_500_000;

/** $ per 1M tokens at which demandBase is defined. */
export const REFERENCE_PRICE = 10;

/** Price elasticity exponent: demand scales by (REFERENCE_PRICE/price)^ELASTICITY. */
export const PRICE_ELASTICITY = 1.2;

/** M tokens served per free GPU per quarter at efficiency 50 (daily = /90).
 * Calibration: 40 GPUs ≈ 100,000 M tokens ≈ $1M/quarter at the reference price. */
export const TOKENS_PER_GPU_QUARTER = 2_500;

/** Fraction of unserved demand that permanently churns out of demandBase. */
export const CHURN_PER_UNSERVED = 0.2;

/** Trust points lost at 100% unserved demand. */
export const TRUST_PENALTY_UNSERVED = 15;

/** Multiplicative hype retention per quarter (hype decays toward 0). */
export const HYPE_DECAY = 0.85;

/** Hype spike when a pretraining run completes. */
export const HYPE_ON_MODEL_COMPLETE = 15;

/** Organic demandBase growth rate per quarter per point of capability edge over 50.
 * Kept moderate so a reliable low-capability utility can survive on trust. */
export const DEMAND_GROWTH_PER_CAPABILITY = 0.0025;

/** Demand level scales with (segment score/50)^this: appealing models serve
 * more tokens at the same price, not just grow faster. The default a segment
 * without its own `capabilityExponent` falls back to, and still massMarket's
 * own number. */
export const CAPABILITY_DEMAND_EXPONENT = 2;

// === BALANCE PASS 2 — capability matters (2026-07-29) ========================
//
// Everything between this marker and its closing one is the block ranked
// problem #10 was answered in, kept together so the queued difficulty presets
// (docs/ideas.md, "Difficulty levels") can overlay it as one unit rather than
// hunting individual constants out of the file.
//
// The finding, confirmed in Jordan's 2026-07-28 playtest: price dominated
// capability in every segment, so a capability-28 model at $4 out-sold a
// capability-70 model at $15 to *enterprise buyers*. Enterprises and developers
// do not shop that way — they buy the best thing that clears their bar and
// argue about the invoice later. massMarket does shop that way, and keeps
// doing so on purpose.
//
// Fixture evidence (tests/engine/balance2-capability-matters.spec.ts), utility
// of cap-70-at-$15 / cap-50-at-$8 / cap-28-at-$4:
//
//   segment      before (rank)                  after (rank)
//   developers   1.07 / 1.40 / 1.24  (MID)      1.67 / 1.22 / 0.51  (FRONTIER)
//   enterprise   1.48 / 1.17 / 0.60  (FRONTIER) 2.10 / 1.12 / 0.31  (FRONTIER)
//   massMarket   0.94 / 1.49 / 1.63  (BUDGET)   unchanged           (BUDGET)
//
// Enterprise already preferred the frontier model but only by 1.26x over the
// mid one; at 2.8/0.5 it is 1.87x, which is a preference a player can steer by.

/** The demand segments (v2.7). Each weights knowledge vs alignment
 * differently and has its own price elasticity and capability exponent;
 * tamShare splits the TAM. Segment score = wK*knowledge + wA*alignment;
 * appeal = (score/50)^capabilityExponent x (REFERENCE_PRICE/price)^elasticity.
 *
 * Balance pass 2 moved two numbers per professional segment:
 *   developers  elasticity 1.5 -> 0.9, capabilityExponent 2 -> 2.6
 *   enterprise  elasticity 0.7 -> 0.5, capabilityExponent 2 -> 2.8
 *   massMarket  unchanged (1.8 / 2) — Jordan endorses a price-hungry consumer.
 */
export const SEGMENTS: Record<
  import('./types').Segment,
  {
    tamShare: number;
    knowledgeWeight: number;
    alignmentWeight: number;
    elasticity: number;
    capabilityExponent: number;
  }
> = {
  developers: {
    tamShare: 0.3,
    knowledgeWeight: 0.7,
    alignmentWeight: 0.3,
    elasticity: 0.9,
    capabilityExponent: 2.6,
  },
  enterprise: {
    tamShare: 0.3,
    knowledgeWeight: 0.35,
    alignmentWeight: 0.65,
    elasticity: 0.5,
    capabilityExponent: 2.8,
  },
  massMarket: {
    tamShare: 0.4,
    knowledgeWeight: 0.25,
    alignmentWeight: 0.75,
    elasticity: 1.8,
    capabilityExponent: CAPABILITY_DEMAND_EXPONENT,
  },
};

// --- Balance pass 2: rival ambition -----------------------------------------
//
// Jordan: "CheapMind retrains the same 10B model forever... FrontierMax sits on
// cash and idle GPUs and under-invests in training." A rival's `TrainingProfile`
// now carries a parameter size, and these three numbers are what turn that size
// and a fleet into a decision.

/** Fleet, in GPUs, at which a doctrine trains exactly its nominal model size.
 * A lab only builds a model it can afford to serve, so parameter count scales
 * with the racks it actually owns — between the doctrine's own floor and its
 * ambition. 200 is roughly the opening fleet of the two mid labs. */
export const RIVAL_PARAMS_FLEET_REFERENCE = 200;

/** Capability points a doctrine adds to its target when the player's best model
 * is ahead of it. Losing the bench is evidence, and evidence should change the
 * size of the next run — not only whether there is one. */
export const RIVAL_BENCH_PRESSURE_BONUS = 3;

/** Idle racks — fleet beyond what yesterday's book asked for — at which a lab
 * with an open training slot starts a run it had not scheduled. Serving is
 * never robbed: the reservation is still sized against the same serving
 * forecast, and `_enforceRivalServeFirst` still outranks it. */
export const RIVAL_IDLE_TRAINING_GPUS = 40;

/** Cash a lab wants in the bank before it spends idle capacity on an
 * unscheduled run. A run is a quarter of opex it cannot get back. */
export const RIVAL_IDLE_TRAINING_MIN_CASH = 2_000_000;

/** Quarters since a lab's last release before idle racks may pull its next run
 * forward. What the idle rule buys is a cadence — ship the quarter after you
 * shipped, instead of waiting out the doctrine's two — not a licence to train
 * continuously. Measured: without this clock FrontierMax finished a run every
 * ten days and held capability 85 by the end of Q1. */
export const RIVAL_IDLE_TRAINING_MIN_QUARTERS = 1;

// --- Balance pass 2: competitive pricing -------------------------------------

/** Share of the gap to the competitive anchor a *dominated* lab closes at one
 * decision. Deliberately far larger than `RIVAL_PRICE_REANCHOR_FRACTION`: being
 * strictly beaten on both price and capability is not a slow drift away from
 * doctrine, it is a product nobody rational buys, and it is answered now. */
export const RIVAL_PRICE_UNDERCUT_FRACTION = 0.5;

/** How far under a dominating offer's price a lab aims when it answers. Just
 * enough to leave the dominated set — undercutting is an escape, not a war. */
export const RIVAL_PRICE_UNDERCUT_MARGIN = 0.95;

// === END BALANCE PASS 2 =======================================================

/** Demand dynamics (v2.7 stage 2). Sentiment 50 and momentum 0 are exactly
 * neutral, so the quiet fixture stays numerically quiet. */
export const SENTIMENT_DEMAND_GROWTH = 0.004; // per point above/below 50, quarterly
export const MOMENTUM_DEMAND_WEIGHT = 0.15;   // quarterly growth at momentum 1
export const MOMENTUM_DECAY_DAILY = 0.97;
export const MOMENTUM_ON_RELEASE = 0.3;       // player pretrain completes / rival releases
export const MOMENTUM_ON_RANK_GAIN = 0.2;     // benchmark rank improved at quarter close
export const MOMENTUM_SENTIMENT_DRIFT = 0.005; // per day while sentiment > 60 (mirror < 40)
export const MOMENTUM_ON_DEGRADED_DAY = -0.01;
export const MOMENTUM_RIVAL_SHARE_WEIGHT = 0.3; // rival share weight x (1 + momentum * this)
export const SENTIMENT_PRICE_HIKE = 2;  // points lost per +10% price on a serving model
export const SENTIMENT_PRICE_CUT = 1;   // points gained per -10% price
export const SENTIMENT_DEGRADATION_DAY = 0.1; // points lost per day x degradation
export const SENTIMENT_OPEN_RELEASE = 5;
export const SENTIMENT_DEPRECATION = -3;
export const SENTIMENT_BAD_VALUE_RELEASE = -4; // deployed pricier-per-capability than every rival
export const LAUNCH_RAMP_DAYS = 21;     // launch demand arrives slow-fast-slow (sin^2 weights)
export const OPEN_WEIGHTS_RAMP_DAYS = 10; // the open-weights demand loss drains gradually

/** Demand substitution (v2.7 stage 3): each day this fraction/quarter of
 * every segment pool re-evaluates and drifts toward the serving model with
 * the best utility for that segment (appeal x price x bias). Old models decay
 * unless they defend on price; releasing many models splits demand instead
 * of multiplying it. */
export const DEMAND_SWITCH_RATE = 0.35;

/** Sharpness of the switching preference: target share ∝ utility^this. */
export const DEMAND_SWITCH_SHARPNESS = 2;

/** Rivals racing from behind: quarterly capability growth is multiplied by
 * (1 + this x max(0, playerBest - rivalCap) / 50) — nobody stays leapfrogged
 * for long (v2.7 difficulty slice). */
export const RIVAL_CATCHUP_WEIGHT = 0.8;

/** RL bleeds a little raw knowledge (the alignment tax, a real phenomenon):
 * post-train knowledge gain -= this fraction of the alignment gain. */
export const ALIGNMENT_TAX = 0.1;

/** Demand multiplier from hype: (1 + hype/100 * HYPE_DEMAND_WEIGHT). */
export const HYPE_DEMAND_WEIGHT = 0.5;

/** Trust points lost when deprecating a model that carries 100% of demand. */
export const TRUST_PENALTY_DEPRECATION = 8;

/** Fraction of a deprecated model's demand that migrates to surviving models. */
export const DEPRECATION_MIGRATION_RATE = 0.5;

/** Hype spike when releasing open weights. */
export const HYPE_ON_OPEN_RELEASE = 10;

/** Ecosystem points gained per open-weights release at capability 50. */
export const ECOSYSTEM_ON_OPEN_RELEASE = 25;

/** Adoption a fresh deployment starts with, scaled by hype and capability. */
export const LAUNCH_DEMAND_BASE = 30_000;

/** Fraction of API demand a model retains after its weights go open. */
export const OPEN_WEIGHTS_DEMAND_RETENTION = 0.4;

/** Demand multiplier from ecosystem: (1 + ecosystem/100 * ECOSYSTEM_DEMAND_WEIGHT). */
export const ECOSYSTEM_DEMAND_WEIGHT = 0.3;

/** Rival capability growth per quarter, by archetype.
 * Tuned so a fully-committed player pretrain can catch the frontier by Q12. */
export const RIVAL_GROWTH: Record<'frontier' | 'cheap' | 'open' | 'enterprise', number> = {
  frontier: 1.8,
  cheap: 1.2,
  open: 1.5,
  enterprise: 1.4,
};

/** Quarters between rival model releases (version bump + headline).
 * 3 -> 2 (v2.6) -> 1 (v2.7): every rival ships every quarter, like you do. */
export const RIVAL_RELEASE_INTERVAL = 1;

/** Multiplicative quarterly price cut by the cheap archetype. */
export const CHEAP_RIVAL_PRICE_CUT = 0.95;

/** First benchmark saturates at this capability. */
export const BENCHMARK_CEILING_START = 75;

/** Each replacement benchmark is this much harder. */
export const BENCHMARK_CEILING_STEP = 25;

/** Quarterly hype bonus for holding benchmark rank 1, 2, or 3. */
export const HYPE_RANK_BONUS = [8, 5, 2] as const;

/**
 * Distillation is OFF this build (Jordan, 2026-07-28).
 *
 * The playtest verdict: a distilled student reaches ~90-95% of a much larger
 * teacher at a quarter of the serving cost once the RL upgrades are on it, for
 * 10% of the teacher's compute. That is not a strategy, it is a free seat on
 * the price/performance frontier — every identity's best move became "train a
 * teacher, then distill it", which makes the other three identities worse
 * versions of the cheap one.
 *
 * The mechanic is parked, not deleted: the action, the compute law, the bench
 * inheritance and the research node all stay, unreachable, until the espionage
 * rework lands (distill your own models safely, or pull from a rival's API and
 * risk getting caught). See docs/ideas.md, "Distillation rework: espionage
 * distillation". Flip this to `true` and the whole mechanic comes back.
 */
export const DISTILLATION_ENABLED = false;

/** Distilled models cost this fraction of the source pretrain compute. */
export const DISTILL_COMPUTE_FRACTION = 0.1;

/** Distilled models keep this fraction of the source capability. */
export const DISTILL_CAPABILITY_FACTOR = 0.75;

/** Distilled models serve cheaply: their efficiency stat. */
export const DISTILL_EFFICIENCY = 75;

/** Valuation = annualized revenue x this multiple x hype factor. */
export const REVENUE_MULTIPLE = 8;

/** Hype's weight in the valuation factor (1 + hype/100 * weight). */
export const HYPE_VALUATION_WEIGHT = 0.5;

/** Valuation never drops below this floor. */
export const MIN_VALUATION = 5_000_000;

/** A funding offer appears when hype exceeds this... */
export const OFFER_HYPE_THRESHOLD = 60;

/** ...or when runway (cash / burn) falls below this many quarters. */
export const OFFER_RUNWAY_THRESHOLD = 4;

/** Equity fraction demanded by the standing offer. */
export const OFFER_EQUITY_FRACTION = 0.15;

/** Distressed rounds an investor base will write before it stops answering.
 * Three is a rescue, a bridge, and a last bridge — after that, a lab that is
 * still burning is a lab nobody will refinance. */
export const INVESTOR_PATIENCE_RAISES = 3;

/** Each distressed round re-marks the next round's valuation by this factor.
 * Rescue capital is not priced like growth capital: the cheque shrinks and the
 * same 15% costs the founders far more. */
export const INVESTOR_PATIENCE_VALUATION_DECAY = 0.6;

/** Days between an insolvency announcement and the lab actually leaving.
 * One month: long enough for the player to read The Wire, notice the share
 * coming loose, and price into it before it lands. */
export const RIVAL_WIND_DOWN_DAYS = 30;

/** Fraction of book value a fire-sold GPU fleet recovers. Everyone knows why
 * the fleet is for sale. */
export const RIVAL_FIRE_SALE_FRACTION = 0.35;

// --- Seeded variance (Cycle 3) ----------------------------------------------
//
// Cycle 0's baseline finding: `state.seed` reached exactly one consumer (the
// opt-in event deck), so a seed sweep with the deck out replayed one identical
// game. These four bounds are the fix. They are deliberately small — the point
// is that two runs of the same strategy feel different, not that a strategy
// stops working on an unlucky seed. Every draw goes through `rng.ts`, keyed by
// stream tag so no two subsystems correlate.

/** Days a rival's next review may slip early or late. A competitor's board
 * meeting does not run on a metronome, and a player should not be able to time
 * one to the day. */
export const RIVAL_CADENCE_JITTER_DAYS = 2;

/** Bound on the multiplier applied to a rival's capability gain from a
 * completed run. Training is not a spreadsheet: two labs spending the same
 * compute do not land in the same place. */
export const RIVAL_TRAINING_NOISE = 0.05;

/** Bound on the mean-preserving day-over-day wobble applied to each segment's
 * addressable pool. Customers arrive in a lumpy stream; the long-run average
 * is untouched, so Cycle 1's conservation contract is untouched with it. */
export const SEGMENT_DEMAND_WOBBLE = 0.03;

/** Ceiling on a rival's price repair drift, as a multiple of its strategy's
 * doctrine price. Repair is emergency margin defence, not a new identity: a
 * cheap lab may charge 60% over its doctrine price in a crisis and no more. */
export const RIVAL_PRICE_REPAIR_CEILING = 1.6;

/** Floor on how far a pivot may move a lab's price anchor, as a multiple of
 * its core strategy's doctrine price. A frontier lab that opens a cheap
 * recovery program can halve its price — a dramatic, readable move — but it
 * does not become a different company, and a capability-91 model does not get
 * sold at a distilled utility model's price tag. */
export const RIVAL_PRICE_PIVOT_FLOOR = 0.5;

/** Consecutive healthy serving days before a lab re-anchors toward doctrine.
 * A third of a quarter of clean service is the evidence that the emergency is
 * over. */
export const RIVAL_PRICE_REANCHOR_HEALTHY_DAYS = 30;

/** Share of the gap to the doctrine anchor closed by one re-anchor step.
 * Gradual, so the player watches a competitor's posture change over weeks
 * instead of teleporting between price tags. */
export const RIVAL_PRICE_REANCHOR_FRACTION = 0.25;

/** Demand growth per point of trust above (or below) 50 — the enterprise lever.
 * Deliberately stronger than the capability term: reliability compounds. */
export const DEMAND_GROWTH_PER_TRUST = 0.006;

/** Starting TAM in M tokens/quarter. Player's opening demand is ~10% of it. */
export const TAM_START = 1_000_000;

/** Quarterly TAM growth as AI adoption spreads (compounded daily). */
export const TAM_GROWTH_PER_QUARTER = 0.08;

/** M tokens/day represented by a neutral rival portfolio. Four live labs now
 * compound real segment, trust, and ecosystem advantages; 950 preserves a
 * recoverable opening while keeping them stronger than the old three-scalar
 * proxy through the full run. */
export const RIVAL_DEMAND_SCALE = 950;

/** Appeal halo for the benchmark leader. Holding the public frontier ranking
 * puts a lab on every shortlist. Cycle 1: this is real demand for whoever
 * holds it — player or rival — not a display-only share estimate. */
export const MARKET_LEADER_SHARE_MULTIPLIER = 1.75;

/** Reliability leaders retain enterprise accounts even when cheaper models
 * appear. Like the frontier halo, Cycle 1 makes this real contested demand
 * for every actor that clears TRUST_WIN_THRESHOLD. */
export const TRUSTED_LAB_SHARE_MULTIPLIER = 1.35;

/** Winner-take-most curvature of the contested market: inside a segment,
 * requested share is proportional to appeal^this. 1 would be plain
 * proportional allocation; above 1 the strongest offer takes more than its
 * raw appeal, so leadership compounds and second place is a real loss.
 *
 * The Cycle 1 review proposed 1.2-1.6. The harness disagreed: at 1.2 the
 * scripted frontier policy bankrupts on day 449 (it burns four quarters
 * before Titan lands, and a thinner early book shrinks every funding
 * valuation on the way), and 1.3 is no better at any pool size. 1.15 still
 * pays the leader super-proportionally while leaving the frontier plan
 * survivable — the harness numbers are in the Cycle 1 commit. */
export const MARKET_CONTEST_SHARPNESS = 1.15;

/** How much of a segment's TAM is actually addressable today:
 * adoption = quality / (quality + this), where quality 1.0 is a capability-50
 * model at the reference price. The pie grows when the frontier advances.
 * Lower means a larger market at the same product quality. At 1.6 the opening
 * board addresses 41% of the TAM (more than the labs actually ask for, so the
 * opening economy carries over unchanged) and 78% by day 1080 (less than they
 * ask for, so the late game is genuinely scarce and every token is contested). */
export const SEGMENT_ADOPTION_HALF_QUALITY = 1.6;

/** Adoption ratchets. Customers who arrived do not evaporate when the
 * frontier slips: adoption jumps to a new high the day it is earned, and
 * gives back at most this fraction of the gap per day (~30%/quarter). */
export const SEGMENT_ADOPTION_RELEASE_PER_DAY = 0.004;

/** A run ends after this many quarters (bankruptcy ends it early). */
export const GAME_LENGTH_QUARTERS = 12;

/** A technical or reputation crown only counts once the lab has material
 * adoption. This keeps benchmark wins from rewarding unused products. */
export const MEANINGFUL_ADOPTION_SHARE = 0.03;

/** A surviving lab below this share after Q12 has failed to find a market. */
export const MARKET_IRRELEVANCE_SHARE_THRESHOLD = 0.025;

/** Operating collapse is deliberately delayed so a weak opening remains
 * recoverable, but sustained low trust and adoption eventually end the run.
 *
 * The trust bar moved 35 -> 40 in Cycle 1. In a contested market the customers
 * leave before the outage can finish the job: the scripted starve-inference
 * run sheds trust 50 -> 36 over its first two quarters, then serves its
 * shrunken book perfectly and freezes there. Against the old bar of 35 that
 * run reads as "irrelevant" rather than "broken", and the margin was one
 * point. At 40 a starved lab is 4 points clear of collapse and an idle one
 * (trust 50, never dropped a request) is 10 points clear of it. */
export const OPERATING_COLLAPSE_MIN_QUARTER = 6;
export const OPERATING_COLLAPSE_TRUST_THRESHOLD = 40;
export const OPERATING_COLLAPSE_SHARE_THRESHOLD = 0.005;

/** Trust rebuilt per quarter of flawless serving (no unserved demand, no deprecations). */
export const TRUST_RECOVERY_NO_OUTAGE = 2;

/** Uptime only builds trust when the product is credible: no recovery while
 * the best serving model's capability sits below this bar (v2.6 — AFK play
 * was drifting into the trustedEnterprise ending on the TAM tailwind). */
export const TRUST_RECOVERY_MIN_CAPABILITY = 40;

/** Ecosystem points needed for the open-ecosystem victory. */
export const ECOSYSTEM_WIN_THRESHOLD = 40;

/** Trust needed for the enterprise victory (plus a profitable run rate). */
export const TRUST_WIN_THRESHOLD = 70;

/** Immediate credibility earned by licensing auditable publisher provenance. */
export const PROVENANCE_TRUST_GAIN = 4;
