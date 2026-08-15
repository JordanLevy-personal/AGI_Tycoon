# AGI Tycoon finish-game program

Status: active implementation program. v0.3.1 through v0.7 are validated and
tagged on the experiment branch. v0.8 operations and company strategy are the
next implementation slice.

Branch: `codex/finish-game-experiment`.

Base: annotated tag `v0.3.0`, commit `42ce5ac`.

Target: a feature-complete `v0.9.x` release candidate. `v1.0.0` stays reserved
for a version that Jordan has played, compared, and approved.

## 1. Product outcome

AGI Tycoon must become a complete strategy game about building an AI startup.
The player must make linked decisions about models, users, data, research,
talent, finance, compute, and safety. These decisions must create the AGI race.
The game must not treat AGI as one final research button.

The main loop is:

1. Raise limited capital and secure compute.
2. Choose a model, data mix, training plan, and market position.
3. Release the model and win users from autonomous rivals.
4. Convert use into revenue, loyalty, learning data, or some mixture of them.
5. Fund research programs that improve data, token efficiency, architecture,
   and research methods. Relevant talent limits each program.
6. Reinvest the gains into the next model generation.
7. Automate more AI research, enter takeoff, and manage alignment risk before
   another lab does.

The intended strategic tension is simple: growth creates more money and data,
but growth also creates compute load, privacy costs, investor pressure, and
safety risk. A fast company can fail. A safe company can lose the race. A
capital-rich incumbent can be disrupted by a focused startup.

## 2. Current position at v0.3.0

The game already has a large playable foundation:

- deterministic daily simulation with a seeded random generator;
- training, post-training, deployment, inference, and model pricing;
- autonomous rival policies that use canonical actions;
- per-segment contested demand and model portfolios;
- a producer queue, shared GPU purchases, hyperscaler pools, and auto-rent;
- revenue, cost, financing, valuation, dilution, failure, and crown endings;
- research, data-source, trust, momentum, sentiment, and guidance systems;
- event history, charts, lab profiles, model demand, and a Pareto view;
- a headless policy harness, telemetry exports, anomaly checks, and detailed
  attribution traces;
- 1,106 passing tests at the `v0.3.0` integration checkpoint.

The main risks are also clear:

- `src/engine/simulation.ts` and `src/engine/types.ts` are large conflict
  points. New systems must not make them larger without an extraction plan.
- Some balance rules still bypass the visible economy. Rivals receive free
  scalar capability, small models are too strong, and CheapMind does not apply
  its intended margin pressure to actual model prices.
- The market allocates tokens, but it does not yet model users, retention,
  loyalty, contracts, or switching behavior in enough depth.
- Research is still close to a flat upgrade tree. It does not express funded
  programs, talent capacity, or the model-to-research feedback loop.
- Saves and telemetry do not yet have a durable public schema and migration
  boundary for a long series of experimental releases.
- Browser smoke testing found two small defects: a deployed model can leave a
  stale model-ready banner, and the desktop Market view can create a document
  horizontal scrollbar.

## 3. Priority rules

Use these rules when scope conflicts appear:

1. Preserve deterministic simulation, trace reconciliation, and save safety.
2. Make model creation and release the best-developed player decision.
3. Add users, loyalty, and data before the AGI arc because they feed it.
4. Add aggregate talent before named employees. The first talent layer must
   unblock research without creating a second game too early.
5. Make startup finance affect the opening and mid-game. Do not let finance
   replace model and market decisions.
6. Build the AGI takeoff from the existing model, data, research, compute, and
   alignment systems. Do not add an isolated victory meter.
7. Add content only after its underlying choice is legible in telemetry and in
   the interface.
8. Do not keep a feature because it is already coded. Keep it only if it
   creates a useful decision or explains a consequence.

## 4. Scope for the first complete game

### Required for v0.9.x

- Three difficulty presets with visible rule differences.
- A deep model-development flow with uncertain projections and real tradeoffs.
- Cohort-based users, usage, retention, loyalty, switching, WAU, and MAU.
- A data economy with consent choices, corpus quality, and synthetic data.
- Funded research programs gated by aggregate talent domains.
- A startup funding lifecycle with dilution, terms, runway, and an incumbent
  that has a different capital structure.
- A deeper compute and operations market with useful contract choices.
- An AGI takeoff that can happen to the player or to a rival.
- Several AGI outcomes that depend on alignment, control, and company state.
- Save migrations, versioned telemetry, accessibility, performance checks, and
  complete browser paths.

### Important stretch scope before v1.0

- Named employees, employee loyalty, status needs, and talent poaching.
- Espionage-based distillation and progressive competitor intelligence.
- Hardware generations, VRAM limits, and a full latency benchmark.
- Marketing campaigns, attack ads, and endogenous TAM growth.
- Subscription plans and detailed rate limits.
- Historical Pareto ghosts, more headlines, investor memos, and ending
  epilogues.

These items can ship before v1.0 if their foundations are stable. They must not
delay a complete model-to-AGI loop.

### Out of scope for this program

- A simulation of every individual customer.
- A simulation of every employee before the aggregate talent layer works.
- Multiplayer, live services, or a server requirement.
- Unseeded randomness inside `src/engine/`.
- A full rewrite of the engine.

### Backlog disposition

This table maps the open ideas into the program. It does not delete the detail
from `docs/ideas.md`.

| Existing idea | Program destination | Reason for its position |
| --- | --- | --- |
| stale ready banner, Market overflow, lint warning | v0.3.1 | Small defects should not follow every later browser pass. |
| save safety and stable experimental versions | v0.3.1 | Large state changes require migrations first. |
| free rival capability, small-model exponent, CheapMind margins | v0.4 | Correct the economy before adding new compounding resources. |
| difficulty presets and smoother market halos | v0.4 | These define the base race used by every later test matrix. |
| training allocation, Chinchilla guidance, capability range | v0.5 | These are the core model-planning decision. |
| dataset selection, loss curves, model identity | v0.5 | They make model outcomes distinct and explain later user choices. |
| rival multi-model ladders | v0.5 | Rivals need the same richer model portfolio. |
| retention, switching, momentum, sentiment, loyalty | v0.6 | They depend on a user-cohort state model. |
| users, WAU, MAU, usage tails, user-based valuation | v0.6 and v0.7 | User state ships first; funding consumes its metrics next. |
| user data, privacy policy, synthetic data, collapse risk | v0.6 | This creates the data flywheel needed by research and AGI. |
| funded research and aggregate talent | v0.7 | They consume the stable model and data contracts. |
| Series A, later rounds, dilution, incumbent asymmetry | v0.7 | Company finance must use real traction and research assets. |
| compute contracts, priority auctions, rent-versus-buy planning | v0.8 | These complete the established shared compute market. |
| rival compute visibility and capex rationale | v0.8 | The rule should be stable before the explanation layer expands. |
| marketing, subscriptions, contracts, TAM changes | v0.8 | They consume awareness, cohort, and loyalty systems. |
| alignment incidents and enterprise gating | v0.8 | They prepare safety state before takeoff. |
| AGI automation and intelligence explosion | v0.9 | This is the final composition of all core resource loops. |
| named employees, employee loyalty, poaching | optional v0.8 or after v0.9 | They replace aggregate talent only after it proves its contract. |
| espionage distillation and competitor intelligence | optional v0.8 | They need model identity, provenance, and risk systems. |
| GPU generations, VRAM, latency | optional v0.8 | They add operational depth but do not block the AGI loop. |
| retired Pareto ghosts | optional v0.8 or v0.9.x | Useful history, but not a core simulation dependency. |
| flavor, navigation, epilogues | v0.9.x | Content follows stable systems and ending reasons. |

## 5. Target architecture

The implementation must use a gradual extraction. First add parity tests around
an existing behavior. Then move that behavior out of `simulation.ts`. Do not
replace the whole simulation in one change.

### 5.1 Engine kernel

Add `src/engine/core/` with these focused contracts:

```ts
export type SimulationPhase =
  | "opening"
  | "planning"
  | "market"
  | "operations"
  | "finance"
  | "research"
  | "resolution";

export interface EngineContext {
  readonly rules: Ruleset;
  readonly rng: SeededRng;
  readonly trace: TraceBooker;
}

export interface SimulationSystem {
  readonly id: string;
  readonly phase: SimulationPhase;
  advance(state: Readonly<GameState>, context: EngineContext): SystemResult;
}

export interface SystemResult {
  readonly state: GameState;
  readonly events: readonly GameEvent[];
  readonly contributions: readonly Contribution[];
}

export interface ActionHandler<TAction extends PlayerAction> {
  validate(state: Readonly<GameState>, action: TAction): ActionValidation;
  apply(state: Readonly<GameState>, action: TAction,
    context: EngineContext): SystemResult;
}
```

`EngineKernel` owns the stable order of systems. It runs validation, advances
one day, and checks invariants. A small registry maps action types and system
identifiers to implementations. Do not add a dependency-injection framework.

The first extraction candidates are daily research, daily demand, and ending
resolution because each already has a clear boundary. The compute producer and
rival policy modules are already close to the target shape.

### 5.2 Rules, difficulty, and content

Add these structures:

```ts
export type DifficultyId = "founder" | "challenger" | "frontier";

export interface Ruleset {
  readonly difficulty: DifficultyId;
  readonly market: MarketRules;
  readonly training: TrainingRules;
  readonly compute: ComputeRules;
  readonly finance: FinanceRules;
  readonly research: ResearchRules;
  readonly agi: AgiRules;
}

export interface DifficultyPreset {
  readonly id: DifficultyId;
  readonly label: string;
  readonly description: string;
  apply(base: Ruleset): Ruleset;
}
```

Keep base content in typed records. A preset applies an explicit overlay. Do
not read global constants from new systems when the value belongs in `Ruleset`.
Tests must be able to inject a small ruleset.

### 5.3 Model laboratory

Add `src/engine/training/` and `src/engine/models/`.

Core data:

```ts
export interface TrainingPlan {
  readonly id: string;
  readonly architectureId: string;
  readonly parameterCountB: number;
  readonly tokenBudgetB: number;
  readonly computeBudgetGpuDays: number;
  readonly dataset: DatasetSelection;
  readonly objectiveWeights: BenchmarkWeights;
  readonly allocationPolicyId: string;
}

export interface DatasetSelection {
  readonly slices: readonly CorpusAllocation[];
  readonly totalTokensB: number;
  readonly syntheticShare: number;
}

export interface CapabilityRange {
  readonly p10: BenchmarkVector;
  readonly p50: BenchmarkVector;
  readonly p90: BenchmarkVector;
  readonly confidence: number;
  readonly reasons: readonly ProjectionReason[];
}

export interface ModelIdentity {
  readonly benchmarks: BenchmarkVector;
  readonly architectureTraits: readonly ModelTrait[];
  readonly earnedPerceptions: ModelPerceptions;
  readonly provenance: ModelProvenance;
}
```

Focused interfaces:

```ts
export interface ScalingLaw {
  project(plan: TrainingPlan, inputs: ScalingInputs): ScalingProjection;
}

export interface CapabilityEstimator {
  estimate(plan: TrainingPlan, lab: LabCapabilities): CapabilityRange;
}

export interface TrainingCostModel {
  quote(plan: TrainingPlan, market: ComputeMarketState): TrainingQuote;
}

export interface ModelIdentityGenerator {
  create(run: CompletedTrainingRun, rng: SeededRng): ModelIdentity;
}
```

The UI must display a range before training and the realized result after
training. The result can vary only through the seeded generator. Loss curves
must be derived from stored run checkpoints so a save and reload gives the same
curve.

Training allocation must use an explicit `TrainingAllocation` record per run.
All active allocations must sum to at most 100 percent of assignable GPUs.
When a run ends, the allocator must release and redistribute its capacity by a
documented policy. It must never silently stall another run.

### 5.4 Users, demand, loyalty, and data

Add `src/engine/users/` and extend `src/engine/data/`.

Do not store millions of users. Store deterministic cohorts:

```ts
export interface UserCohort {
  readonly id: string;
  readonly segmentId: SegmentId;
  readonly labId: LabId;
  readonly modelId: ModelId;
  readonly acquiredDay: number;
  users: number;
  active7d: number;
  active30d: number;
  loyalty: number;
  satisfaction: number;
  awareness: number;
  switchingFriction: number;
  usage: UsageDistribution;
}

export interface UsageDistribution {
  readonly medianTokensPerActiveUser: number;
  readonly tailShape: number;
  readonly maximumTokensPerUser: number;
}

export interface SubscriptionPlan {
  readonly id: string;
  readonly pricePerMonth: number;
  readonly includedTokens: number;
  readonly overagePrice: number;
  readonly dataPolicyId: string;
}
```

The engine aggregates cohorts for speed. A seeded, bounded distribution
creates power-user demand without one random user changing the whole market.
`DemandAllocator` allocates new and switching users. `RetentionModel` updates
activity. `LoyaltyModel` turns reliability, value, trust, model identity, and
price history into retention. These are separate interfaces because allocation
and retention answer different questions.

Data structures:

```ts
export interface DataCorpus {
  readonly labId: LabId;
  readonly slices: readonly CorpusSlice[];
  readonly policy: DataPolicy;
}

export interface CorpusSlice {
  readonly sourceId: string;
  readonly provenance: "licensed" | "public" | "user" | "synthetic";
  readonly domain: DataDomain;
  readonly tokensB: number;
  readonly quality: number;
  readonly freshness: number;
  readonly consentQuality: number;
}

export interface SyntheticDataProgram {
  readonly generatorModelId: ModelId;
  readonly computePerDay: number;
  readonly cashPerDay: number;
  readonly curationProgramId?: string;
}
```

`CorpusQualityModel` computes usable quality and collapse risk. A synthetic
program consumes real compute. Its output depends on generator quality and
curation. A high synthetic share without enough fresh real data or curation
must reduce marginal quality. The interface must explain this result to the
player through reason codes.

### 5.5 Research and talent

Add `src/engine/research/` and `src/engine/talent/`.

```ts
export type TalentDomain =
  | "architectures"
  | "data"
  | "efficiency"
  | "alignment"
  | "automation"
  | "systems";

export interface TalentSupply {
  readonly domain: TalentDomain;
  readonly capacity: number;
  readonly quality: number;
}

export interface TalentDemand {
  readonly domain: TalentDomain;
  readonly minimumCapacity: number;
  readonly usefulCapacity: number;
}

export interface TalentProvider {
  getSupply(state: Readonly<GameState>, labId: LabId): readonly TalentSupply[];
}

export interface ResearchProgram {
  readonly id: string;
  readonly domain: TalentDomain;
  readonly level: number;
  readonly demand: TalentDemand;
  readonly cashBudgetPerDay: number;
  readonly computeBudgetPerDay: number;
  progress: number;
  status: "planned" | "active" | "talent-limited" | "funding-limited" |
    "compute-limited" | "complete";
}
```

The first implementation is `AggregateTalentProvider`. It reads domain-level
headcount, quality, and allocation. A later `EmployeeRosterTalentProvider`
must be a substitutable implementation. Research code must not know if the
supply came from a number or from named people.

Programs create typed `ResearchEffect` values. Systems consume these effects
through a `ResearchEffectReader`; they do not read arbitrary research nodes.
This keeps new programs additive and testable.

Named employees add these records later:

```ts
export interface Employee {
  readonly id: string;
  readonly name: string;
  readonly skills: readonly EmployeeSkill[];
  compensation: CompensationPackage;
  statusNeed: number;
  missionFit: number;
  teamAttachment: number;
  loyalty: number;
}

export interface RecruitingOffer {
  readonly targetEmployeeId: string;
  readonly compensation: CompensationPackage;
  readonly title: string;
  readonly missionPitch: MissionPitch;
  readonly resourcePromise: ResourcePromise;
}
```

The poaching decision compares money, title, mission, available compute,
prestige, team attachment, and current loyalty. It must not use one hidden
probability.

### 5.6 Company and finance

Add `src/engine/company/` and migrate the existing offer logic into it by
parity-tested steps.

```ts
export type CompanyStage =
  | "founder"
  | "series-a"
  | "series-b"
  | "growth"
  | "public-incumbent";

export interface CapTable {
  readonly founderPct: number;
  readonly employeePoolPct: number;
  readonly investorHoldings: readonly InvestorHolding[];
}

export interface TermSheet {
  readonly roundId: string;
  readonly preMoneyValuation: number;
  readonly investment: number;
  readonly dilutionPct: number;
  readonly liquidationPreference: number;
  readonly boardControlDelta: number;
  readonly milestones: readonly FundingMilestone[];
}

export interface FundingRound {
  readonly stage: CompanyStage;
  readonly openedDay: number;
  readonly offers: readonly TermSheet[];
  status: "preparing" | "open" | "accepted" | "failed";
}
```

`ValuationModel` calculates a transparent range from revenue, margin, growth,
WAU, MAU, retention, frontier position, research assets, and risk. A
`FundingPolicy` creates term sheets for the player or a rival. The existing
canonical `acceptFunding` action remains the only route that changes cash and
ownership.

The startup begins with small founder funds and a short Series A preparation
window. The player must show a model plan, early traction, or research value.
The incumbent starts with cash flow and infrastructure, but it has slower
decision cycles, legacy product obligations, and a wider cost base. These are
different constraints, not a direct cash handicap followed by hidden bonuses.

### 5.7 Compute, operations, and monetization

Extend the existing compute modules instead of replacing them:

```ts
export interface ComputeSupplier {
  quote(request: ComputeRequest, state: Readonly<GameState>): ComputeQuote;
  reserve(request: ComputeRequest, quote: ComputeQuote): ComputeReservation;
}

export interface ComputeContract {
  readonly supplierId: string;
  readonly startDay: number;
  readonly endDay: number;
  readonly reservedGpus: number;
  readonly ratePerGpuDay: number;
  readonly takeOrPayPct: number;
  readonly priorityClass: string;
}

export interface HardwareSku {
  readonly generation: number;
  readonly vramGb: number;
  readonly trainingThroughput: number;
  readonly inferenceThroughput: number;
  readonly powerCostPerDay: number;
}
```

The producer, each hyperscaler, and a future sublet market can implement
`ComputeSupplier`. Queue priority, contracts, and spot rentals must remain
visible in the one shared market. Every cash flow must use the accrual helpers.

Marketing and subscriptions must use canonical actions and typed campaigns.
They can change awareness, momentum, loyalty, or segment TAM. They cannot write
directly to demand without a traceable contribution.

### 5.8 AGI and endings

Add `src/engine/agi/`.

```ts
export type TakeoffPhase =
  | "manual-research"
  | "assisted-research"
  | "automated-research"
  | "takeoff"
  | "superintelligence";

export interface AutomationState {
  readonly phase: TakeoffPhase;
  readonly bestResearchModelId?: ModelId;
  readonly automatedResearchShare: number;
  readonly iterationMultiplier: number;
  readonly computeBottleneck: number;
  readonly dataBottleneck: number;
  readonly talentBottleneck: number;
}

export interface AlignmentRisk {
  readonly capabilityRisk: number;
  readonly controlConfidence: number;
  readonly deploymentExposure: number;
  readonly incidentPressure: number;
}

export interface AutomationModel {
  project(state: Readonly<GameState>, labId: LabId): AutomationProjection;
  advance(state: Readonly<GameState>, labId: LabId,
    context: EngineContext): AutomationResult;
}

export interface EndingRule {
  readonly id: string;
  evaluate(state: Readonly<GameState>): EndingCandidate | null;
}
```

Automation improves experiment throughput and research efficiency. It still
consumes talent, data, and compute. The player must see each bottleneck. Rivals
use the same `AutomationModel` and the same phase rules.

At minimum, support these terminal outcomes:

- aligned player takeoff;
- uncontrolled or catastrophic player takeoff;
- rival takeoff before the player;
- regulated or stalled race;
- durable non-AGI company crown;
- insolvency or forced wind-down.

`EndingResolver` evaluates small `EndingRule` implementations in a documented
priority order. An ending must include a reason ledger that cites the state
which caused it.

### 5.9 Saves, telemetry, and UI read models

Add an outer save boundary. The simulation must not know the wall clock.

```ts
export interface SaveEnvelope {
  readonly schemaVersion: number;
  readonly gameVersion: string;
  readonly createdAtIso: string;
  readonly state: GameState;
}

export interface SaveMigration {
  readonly from: number;
  readonly to: number;
  migrate(input: unknown): unknown;
}

export interface TelemetryEnvelope<T> {
  readonly schemaVersion: number;
  readonly gameVersion: string;
  readonly runId: string;
  readonly payload: T;
}
```

The persistence adapter can call `Date`; the engine cannot. Each schema step
has fixture tests from the prior tagged release. A failed migration leaves the
source save unchanged and shows a useful error.

UI components must read selectors or view-model builders. They must not
recalculate market, research, finance, or ending rules. Use focused view
models, such as `TrainingPlanView`, `CohortSummaryView`,
`ResearchPortfolioView`, and `FundingRoundView`. This boundary makes browser
work parallel to engine work after the contract is stable.

## 6. SOLID design checks

- **Single responsibility:** a system advances one domain. An estimator makes
  one projection. A view-model builder prepares one screen. Persistence does
  not run simulation rules.
- **Open/closed:** typed registries add a difficulty preset, benchmark,
  research effect, supplier, rival strategy, or ending without editing a large
  conditional chain.
- **Liskov substitution:** `AggregateTalentProvider` and
  `EmployeeRosterTalentProvider` must produce the same `TalentSupply`
  semantics. Compute suppliers, scaling laws, allocation strategies, and
  ending rules must also be substitutable under their contract tests.
- **Interface segregation:** use the small interfaces in this document. Do not
  make one service expose training, demand, finance, and UI operations.
- **Dependency inversion:** the kernel depends on `SimulationSystem`, the
  research system depends on `TalentProvider`, and UI code depends on read
  models. Concrete providers stay at composition boundaries.

Polymorphism is useful only where at least two real implementations or one
implementation plus a necessary test double exist. Do not create abstract base
classes for data records. Prefer pure functions and typed records when no
behavior varies.

## 7. Release sequence

Each milestone is playable. Each milestone gets a prerelease tag on the
experimental branch only after all gates pass. Use tags such as
`v0.4.0-alpha.1`. When Jordan approves a milestone for `main`, merge it and
create the final annotated tag such as `v0.4.0`.

### v0.3.1 — stability and integration floor

Purpose: make repeated experimental releases safe.

Work:

1. Fix the stale model-ready banner and Market horizontal overflow.
2. Remove the existing unused test-helper lint warning.
3. Add `SaveEnvelope`, schema version 1, a migration registry, and fixtures
   that load a `v0.3.0` save shape.
4. Add the game version and telemetry schema version to exports.
5. Add invariant helpers for finite numbers, legal ownership totals, legal
   allocations, non-negative cohorts, and trace reconciliation.
6. Add `Ruleset` and `DifficultyPreset` contracts without changing balance.
7. Extract one low-risk daily system behind parity tests to prove the kernel
   approach.
8. Record a standard browser smoke script for a new run, training, deployment,
   save, reload, and market inspection.

Exit gates:

- old save fixture loads and advances 30 days;
- a save/reload replay reaches the same state hash as uninterrupted play;
- no fresh browser console warnings or errors;
- no document horizontal overflow at 320, 768, 1280, and 1920 CSS pixels;
- full tests, build, lint, catalog parse, and diff checks pass.

### v0.4.0 — economic laws and difficulty

Purpose: make the base race credible before adding more compounding systems.

Vertical slices:

1. Remove free daily rival capability. Rivals improve through real training
   and research only.
2. Rework `PARAMS_CAPABILITY_EXPONENT` with before/after telemetry. Large and
   small models must have distinct valid roles.
3. Make CheapMind change actual deployed-model margins through canonical price
   actions.
4. Smooth benchmark and trust halos so a one-point crossing cannot move the
   whole market in one tick.
5. Ship Founder, Challenger, and Frontier difficulty presets.
6. Make rival ambition, decision cadence, compute scarcity, opening fleet,
   opening cash, and contest sharpness visible preset rules.
7. Add difficulty and ruleset identifiers to saves and telemetry.

Exit gates:

- no policy receives capability, money, compute, users, or research progress
  outside a traced system;
- at least four scripted strategies have a plausible success path on
  Challenger, and the mediocre policy remains a useful failure gradient;
- Frontier punishes long idle periods and can regain the benchmark lead;
- Founder permits recovery from at least one early bad model;
- the final balance matrix covers at least 20 seeds x 5 policies x 3 presets;
- changes are explained by metrics, not by forced share or outcome caps.

Jordan checkpoint: compare the three openings and one complete Challenger run.

### v0.5.0 — model laboratory

Purpose: make every model release a specific, uncertain, and strategic bet.

Vertical slices:

1. Introduce `TrainingPlan`, `DatasetSelection`, and the scaling-law service.
2. Show compute-optimal parameter and token guidance in plain language.
3. Replace exact pre-run capability with a p10/p50/p90 range and reason list.
4. Add per-run GPU allocation controls and automatic capacity release.
5. Add dataset selection with benchmark and segment biases.
6. Add multi-dimensional benchmarks and architecture traits.
7. Add earned perceptions from reliability, usage, pricing, and incidents.
8. Add deterministic training checkpoints and loss curves.
9. Let rivals maintain real multi-model price ladders.
10. Prepare the model provenance contract needed by later espionage
    distillation. Keep distillation disabled until its full risk loop exists.

Exit gates:

- at least three model plans can be rational for different segments;
- projection uncertainty is calibrated across the headless result set;
- concurrent runs cannot over-allocate GPUs or remain stalled after a release;
- model identity affects demand through explained terms;
- the player and rivals use the same scaling and identity contracts;
- the Models flow passes keyboard, narrow-screen, save/reload, and console
  checks.

Jordan checkpoint: plan and release three different model types without using
the command guide.

### v0.6.0 — users, loyalty, and the data economy

Purpose: turn market share into people, relationships, and a learning asset.

Vertical slices:

1. Add segment population and deterministic user cohorts.
2. Derive token demand from active users and bounded right-tailed usage.
3. Add WAU, MAU, acquisition, retention, churn, and switching flows.
4. Add earned loyalty and satisfaction. Reliability, value, trust, and model
   identity build them; outages, abrupt price changes, and harmful data policy
   spend them.
5. Add awareness and launch ramp behavior. Remove day-one demand cliffs.
6. Add free-tier, paid API, and enterprise contract choices.
7. Add data-retention and zero-retention policies with segment-specific trust
   and corpus effects.
8. Add provenance-aware corpora and per-run data selection.
9. Add synthetic data programs that consume cash and compute.
10. Add curation limits, collapse risk, and a visible quality explanation.
11. Move valuation toward revenue plus user quality metrics.

Exit gates:

- all token demand reconciles to active cohorts and their usage;
- cohort additions, transfers, churn, WAU, and MAU reconcile daily;
- loyalty creates inertia but never makes a cohort impossible to win;
- aggressive data collection creates a measurable short-term gain and a
  measurable trust or retention cost;
- synthetic data is useful only with a capable generator and enough curation;
- the simulation remains within the agreed daily performance budget.

Jordan checkpoint: compare a privacy-first enterprise lab with a free-tier
consumer data flywheel.

Technical comparison evidence is complete. It shows higher trust for privacy
and more corpus plus synthetic output for the flywheel in all 60 matched cells.
Jordan's product review remains pending; the matrix does not replace it.

### v0.7.0 — research, aggregate talent, and startup finance

Purpose: make organizational capability and capital structure shape the race.

Vertical slices:

1. Complete a short source-backed design study of startup rounds, term sheets,
   dilution, preferences, board control, down rounds, and incumbent finance.
   Prefer current primary or institutional sources. Record every simplification
   that the game makes.
2. Replace instant research upgrades with funded `ResearchProgram` records.
3. Add aggregate talent supply for architecture, data, efficiency, alignment,
   automation, and systems domains.
4. Add talent allocation and visible cash, compute, and talent bottlenecks.
5. Convert old research nodes into prerequisites, program unlocks, or remove
   them when they duplicate a program.
6. Add research effects for corpus quality, curation, token efficiency,
   architecture, evaluation, alignment, and automation methods.
7. Add founder funds, Series A preparation, multiple term sheets, dilution,
   milestones, down rounds, and later rounds.
8. Include WAU, MAU, retention, margins, research assets, and risk in the
   valuation explanation.
9. Make financing rules symmetric where company stage is the same.
10. Give the incumbent cash flow, legacy obligations, slower decisions, and a
   high cost base. Do not give it free capability.
11. Let rivals fund and staff programs through canonical actions.

Exit gates:

- money alone cannot complete a talent-limited program;
- idle talent and overcommitted talent are both visible;
- research effects reconcile to the exact metrics they change;
- every funding offer shows valuation, ownership, key terms, and runway effect;
- ownership always sums to 100 percent within rounding tolerance;
- the startup can win through focus and compounding, while the incumbent can
  win through capital and distribution.

Jordan checkpoint: play the Series A opening and compare at least two term
sheets. Decide whether named employees enter v0.8 or stay a post-v0.9 stretch.

Release-candidate checkpoint: complete. The explicit v0.7 balance matrix
passed all 540 cells at pre-public-build commit `82c0c24`. Exact candidate
commit `0d3d808` then passed 272 files and 2,151 tests, Node 26 performance,
production build, zero-warning lint, catalog, purity, CLI, and the bundled
browser. The browser covered the public research, aggregate-hiring, Series A,
incumbent-capital, save/reload, schema-five export, responsive, and
accessibility paths. It also reproduced Jordan's Q2 storage-full state and
proved that compact atomic autosaves recover it without removing protected
saves. The reported autosave defect is fixed, while GPU use, CheapMind model
progression, a longer horizon, and onboarding remain queued for later slices.
Jordan's product checkpoint remains open: compare at least two Series A term
sheets and decide whether named employees enter v0.8 or remain a post-v0.9
stretch. The local experimental tag records the engineering checkpoint; it
does not claim product approval.

### v0.8.0 — operations, company strategy, and competitive depth

Purpose: complete the mid-game and expose the consequences of scale.

Required slices:

1. Add multi-quarter compute contracts with reserved capacity and take-or-pay
   terms.
2. Add queue priority or a transparent auction. Rivals and hyperscalers use the
   same mechanism.
3. Add rival auto-rent and capex rationale to lab and queue views.
4. Add marketing campaigns for awareness, developer adoption, reputation, and
   attack risk.
5. Add subscription and contract controls needed by cohort economics.
6. Add progressive competitor intelligence in one profile-builder boundary.
7. Add alignment incidents and enterprise eligibility consequences.
8. Add endogenous market booms and winters from adoption, supply, investment,
   and incidents before restoring broad random event cards.

Optional slices if the required set is stable:

- hardware generations, VRAM, inference throughput, and latency;
- subletting unused compute;
- named employees, loyalty, and poaching through `TalentProvider`;
- espionage distillation with detection, mitigation cost, and provenance risk;
- historical Pareto ghosts.

Exit gates:

- contracts can beat spot supply in one state and lose to it in another;
- all campaigns have a cost, target, delay, and backfire or opportunity cost;
- hidden rival data cannot leak through another screen;
- at least four different mid-game strategies remain viable;
- optional systems do not bypass the action, trace, or telemetry contracts.

Jordan checkpoint: choose the optional slices for the v0.9 candidate.

### v0.9.0 — AGI race and takeoff

Purpose: deliver the promise in the title.

Vertical slices:

1. Add assisted-research eligibility from model capability, evaluation quality,
   and automation research.
2. Let a selected model perform a bounded share of research work.
3. Make automated research accelerate experiment throughput and training
   efficiency through traced effects.
4. Keep compute, data, talent, and alignment as visible bottlenecks.
5. Add phase transitions and clear forecasts without revealing exact hidden
   outcomes.
6. Let all active rivals enter the same takeoff system.
7. Add competitive signals, warnings, and response choices when a rival nears
   or enters takeoff.
8. Add control, evaluation, deployment, and pause decisions during takeoff.
9. Add the required ending rules and reason ledgers.
10. Add ending epilogues that use the run history, company identity, funding
    path, user policy, and safety record.

Exit gates:

- takeoff is a compounding result of prior systems, not a purchased ending;
- a player can identify the current bottleneck from the interface;
- a rival can win the AGI race through the same rules;
- alignment investment changes both risk and opportunity cost;
- save/reload is deterministic at every phase boundary;
- every ending has direct contract tests and complete browser coverage.

Jordan checkpoint: complete at least one safe and one unsafe takeoff path.

### v0.9.x — release candidate and content pass

Purpose: make the complete game understandable, stable, and replayable.

Work:

- tune all presets with the final headless matrix;
- remove dead mechanics and duplicate controls;
- finish onboarding, tooltips, warnings, and reason ledgers;
- add headlines, rival voice, investor memos, and ending epilogues;
- verify keyboard use, focus order, contrast, reduced motion, responsive layout,
  and text scaling;
- split or defer large UI bundles where it improves startup behavior;
- test long saves, migration failures, corrupted imports, and all endings;
- complete a fresh-run, middle-game, late-game, and terminal browser suite;
- update the version ledger and prepare a comparison report against `v0.3.0`.

`v1.0.0` requires Jordan's approval after a complete run. It is not an
automatic rename of `v0.9.x`.

## 8. Parallel branch and worktree design

Do not start all branches immediately. First complete the `v0.3.1` contracts
and freeze the shared types. Then create feature worktrees from the same tested
integration checkpoint.

The integration branch is:

- `codex/finish-game-experiment`

The first parallel lanes are:

| Lane | Suggested branch | Owns | Must not edit directly |
| --- | --- | --- | --- |
| Model laboratory | `codex/finish-model-lab` | `src/engine/training/`, `src/engine/models/`, focused tests | central state, simulation, app shell |
| Users and data | `codex/finish-user-data` | `src/engine/users/`, `src/engine/data/`, focused tests | central state, simulation, app shell |
| Company systems | `codex/finish-company` | `src/engine/company/`, `src/engine/talent/`, focused tests | central state, simulation, app shell |

The integration owner alone edits these conflict magnets:

- `src/engine/types.ts`;
- `src/engine/simulation.ts`;
- `src/engine/state.ts`;
- `src/engine/constants.ts`;
- `src/ui/store.ts`;
- `src/App.tsx`;
- save and telemetry schema registries;
- `package.json`, `package-lock.json`, `docs/ideas.md`, and `progress.md`.

Feature lanes submit small wiring requirements as a typed integration note or
an adapter file. The integration owner adds the central union member, state
field, system registration, selector export, or tab registration after the
feature branch tests pass.

Use at most three active feature worktrees plus the integration worktree. This
matches the available collaboration capacity and keeps review possible. A UI
lane can replace a finished engine lane after view-model contracts are frozen.

Dependency order:

```mermaid
flowchart LR
  A["v0.3.1 contracts and saves"] --> B["v0.4 rules and balance"]
  B --> C["v0.5 model laboratory"]
  B --> D["v0.6 user cohort foundation"]
  C --> E["data selection and model identity"]
  D --> E
  E --> F["v0.7 research and aggregate talent"]
  D --> G["v0.7 funding and valuation"]
  F --> H["v0.8 operations and company depth"]
  G --> H
  H --> I["v0.9 AGI takeoff"]
  C --> I
  D --> I
```

Branch rules:

1. Each lane starts from the same passing integration commit.
2. Each lane writes contract tests before implementation.
3. Each lane owns new modules. It does not opportunistically refactor another
   lane.
4. A branch commits one complete vertical slice at a time.
5. A branch updates its design note and test evidence with each slice.
6. Before integration, re-run focused tests and merge or rebase the latest
   integration checkpoint if its contract changed.
7. The integration owner wires one lane at a time and runs the full gates after
   each merge.
8. Never merge or push to `main` without Jordan's approval.

## 9. Work cycle and evidence standard

Every feature slice follows this order:

1. Read `docs/ideas.md` and move the exact item to In flight.
2. Write the domain contract and explicit acceptance examples.
3. Add failing contract tests. Confirm that they fail for the intended reason.
4. Implement the smallest complete vertical slice.
5. Add attribution contributions for every changed cash or metric flow.
6. Add or update telemetry if the feature creates a new decision, resource,
   random input, or outcome.
7. Run focused tests, then the complete test suite with the long timeout.
8. Run production build, lint, telemetry-catalog parse, and `git diff --check`.
9. Run the relevant headless policy matrix. Store before/after evidence for a
   balance change.
10. Run the browser flow. Inspect the interface, responsive layout, and console.
11. Update `progress.md`, the design note, and `docs/ideas.md`.
12. Commit the slice. Tag only a complete validated milestone.

Standard repository commands:

```sh
npx vitest run --testTimeout=30000 --exclude '.claude/**'
npm run build
npm run lint
node -e "JSON.parse(require('fs').readFileSync('docs/playtest-data-catalog.json','utf8'))"
git diff --check
npm run autoplay -- --help
```

Use the harness command that matches the current milestone after checking its
current CLI help. Do not assume an old argument name.

## 10. Global invariants

These are release blockers:

- The engine has no React imports.
- The engine does not call `Date`, `Math.random`, a network API, or storage.
- The seeded random generator controls all simulation variance.
- For each traced metric, `before + sum(contributions) = after` within the
  stated tolerance.
- Cash, ownership, compute, user counts, allocations, and research progress
  remain finite and legal.
- The player and rivals use the same economy and action contracts when they
  are in the same company stage.
- No AI policy writes state directly.
- Saves have a schema version and a tested migration path.
- Telemetry identifies its schema, game version, seed, policy, and difficulty.
- Tests define the contract. Implementation work cannot weaken a test to make
  a feature pass.

## 11. Feature-complete definition of done

The program is complete only when all conditions are true:

### Game structure

- A new player can understand the first model and funding decisions without an
  external guide.
- A normal run covers twelve quarters and has meaningful early, middle, and
  late phases.
- The player can pursue at least four viable identities, such as frontier,
  low-cost, trusted enterprise, and efficient open ecosystem.
- A run can end through financial failure, company success, safe AGI, unsafe
  AGI, rival AGI, or a deliberate non-AGI path.

### System completeness

- Models, users, loyalty, data, research, talent, finance, compute, rivals, and
  AGI are connected through visible resources and canonical actions.
- Aggregate talent fully supports research. Named employees can remain a
  stretch only if the replacement interface and design are proven.
- Rivals use resources, face costs, and reach endings through the same core
  systems as the player.
- No major system is only a scalar bonus with no input, time, or opportunity
  cost.

### Balance and replayability

- The final matrix covers all presets, all maintained scripted policies, and at
  least 20 seeds per cell.
- No invariant or unexplained anomaly fails in that matrix.
- No one policy wins almost every seed on every difficulty.
- Founder is forgiving, Challenger is the intended baseline, and Frontier
  applies strong pressure without hidden resources.
- At least one real player run and one automated run reach every ending family.

### Quality

- Complete tests, build, lint, catalog parse, and diff checks pass.
- Fresh, migrated, mid-game, takeoff, and terminal saves load and advance.
- Browser tests cover new game, training, release, market, funding, research,
  data policy, save/reload, AGI, and each ending family.
- Tested screens have no fresh console error, blocking overflow, unreadable
  state, or inaccessible core control.
- The daily simulation and key screens stay within measured performance
  budgets on the target machine.
- `docs/ideas.md`, `progress.md`, telemetry catalog, design documents, and the
  version ledger match the shipped behavior.

## 12. Review points and scope control

The program is ambitious. Use milestone checkpoints to correct the game, not
only the code.

- After v0.4: choose the intended difficulty feel.
- After v0.5: confirm that planning and releasing a model is interesting.
- After v0.6: confirm that loyalty and data policy create real tradeoffs.
- After v0.7: confirm that funding and talent add pressure without hiding the
  model loop.
- After v0.8: select the optional company and operations systems for v0.9.
- After v0.9: compare safe takeoff, unsafe takeoff, and rival takeoff.

If a slice does not improve a decision, a consequence, or player
understanding, remove or defer it. Preserve its design in the backlog only when
it still has a clear dependency and value.
