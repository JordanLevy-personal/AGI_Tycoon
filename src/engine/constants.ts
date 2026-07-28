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

// --- The shared compute market (Cycle 3) ------------------------------------
//
// One shelf, contested by every lab. Before Cycle 3 the player and each rival
// carried a private `gpuMarket` with its own 150-unit quarterly allowance, so
// no order any lab placed was ever visible to any other lab. Now purchases
// draw the one shelf down permanently and rentals hold units off it until
// released; `gpuMarketScarcity` (`_market.ts`) turns what is left into the one
// signal that the spot price, the delivery lead time, and the rental rate all
// read, and it is recomputed every day.

/** Base market $ per GPU (H100-equivalent) at a full shelf in quarter 1. */
export const GPU_PRICE = 60_000;

/** Delivery lead time in days when the shelf is full — the best case. */
export const GPU_LEAD_TIME_DAYS = 15;

/** Delivery lead time in days when the shelf is sold out. Three times the
 * best case: a sold-out market does not refuse your order, it queues it. */
export const GPU_LEAD_TIME_MAX_DAYS = 45;

/** Units on the shared shelf on day one, and the shelf level at which scarcity
 * reads zero in quarter 1. Sized so the four rivals' opening rentals (104) plus
 * a frontier player's opening move (100 bought + 150 rented) together clear
 * most of it: the first quarter is where compute decisions are supposed to
 * hurt. Was 150 *per lab*, which is why nothing was ever contested. */
export const GPU_MARKET_SUPPLY_BASE = 480;

/** Quarterly multiplicative growth of that reference shelf. Deliberately equal
 * to `TAM_GROWTH_PER_QUARTER` + 1: fabs scale with the market they feed, so
 * compute stays a live constraint for the whole run rather than going free.
 * (Was 1.2, which outgrew every lab's appetite before Q4.) */
export const GPU_SUPPLY_GROWTH = 1.08;

/** New units the fabs make each quarter, as a fraction of the reference shelf:
 * 48 units in Q1, 112 by Q12. This is a *flow*, deliberately of the same order
 * as the labs' net new appetite (~50-90/quarter) — which is the whole reason
 * the shelf stays scarce after a big order instead of refilling by Tuesday.
 * Units already in someone's fleet are not on the shelf and are not remade. */
export const GPU_SUPPLY_PRODUCTION_SHARE = 0.12;

/** Share of a quarter's production that arrives as a daily trickle; the rest
 * lands as one batch at the quarter close. A sold-out shelf therefore recovers
 * a little every day and a lot every ninety. */
export const GPU_SUPPLY_TRICKLE_SHARE = 0.5;

/** Seeded +/- variance on the quarterly production batch. Fab output is not a
 * promise, and this is the market's own contribution to seed-to-seed spread. */
export const GPU_RESTOCK_VARIANCE = 0.15;

/** Quarterly multiplicative secular drift of the base GPU price. */
export const GPU_PRICE_DRIFT = 1.02;

/** Exponent applied to scarcity before price, lead time, and rent read it.
 * Above 1, so a half-empty shelf is a mild inconvenience and a nearly sold-out
 * one is the story of the quarter. */
export const GPU_SCARCITY_CURVE = 1.5;

/** Spot price band as a multiple of the drifted base price: floor on a full
 * shelf, ceiling when it is sold out. */
export const GPU_PRICE_BAND_MIN = 0.85;
export const GPU_PRICE_BAND_MAX = 1.9;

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

/** Reference $ per rented GPU per quarter (hyperscaler rate). Zero capex and
 * online instantly, versus owning at $60K capex + $6K/qtr opex + a 15-day
 * lead — breakeven ≈ 7 quarters ($60K / ($15K − $6K)), so rent for bursts, own
 * for the long haul. Since Cycle 3 the live rate moves inside the band below;
 * this is the number the band is a multiple of. */
export const GPU_RENT_PER_QUARTER = 15_000;

/** Rental rate band as a multiple of the reference rate. Narrower than the
 * spot band on purpose: a hyperscaler re-prices a contract, it does not
 * auction one. Renting stays the answer to a burst even in a tight market —
 * it just stops being cheap. */
export const GPU_RENT_BAND_MIN = 0.9;
export const GPU_RENT_BAND_MAX = 1.35;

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
 * more tokens at the same price, not just grow faster. */
export const CAPABILITY_DEMAND_EXPONENT = 2;

/** The demand segments (v2.7). Each weights knowledge vs alignment
 * differently and has its own price elasticity; tamShare splits the TAM.
 * Segment score = wK*knowledge + wA*alignment; appeal = (score/50)^CDE. */
export const SEGMENTS: Record<
  import('./types').Segment,
  { tamShare: number; knowledgeWeight: number; alignmentWeight: number; elasticity: number }
> = {
  developers: { tamShare: 0.3, knowledgeWeight: 0.7, alignmentWeight: 0.3, elasticity: 1.5 },
  enterprise: { tamShare: 0.3, knowledgeWeight: 0.35, alignmentWeight: 0.65, elasticity: 0.7 },
  massMarket: { tamShare: 0.4, knowledgeWeight: 0.25, alignmentWeight: 0.75, elasticity: 1.8 },
};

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
