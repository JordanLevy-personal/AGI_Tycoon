# AGI endgame — the intelligence explosion arc

Draft 2026-07-28; updated 2026-08-06 from Jordan's research/talent notes.
Status: DESIGN ONLY.
Jordan: "the name AGI Tycoon implies that we are racing towards AGI, and the
singularity... models smart enough to improve themselves... exponentially
iterate faster and faster." He asked for reality-grounding; corrections and
grounding notes are inline.

## Reality check on Jordan's premises (asked for explicitly)

- **Self-improvement threshold: directionally right, with one correction.**
  The realistic mechanism isn't models rewriting themselves in place — it's
  models doing an increasing share of AI R&D (writing training code,
  designing experiments, curating data, evaluating runs). Acceleration is
  gradual-then-sharp, and it stays **compute-bounded**: automated
  researchers make each FLOP count for more, but FLOPs still come from the
  GPU queue. This is a gift for the game — our compute market stays the
  brake on the explosion, so the endgame reuses the machinery we just
  built instead of obsoleting it.
- **User-data flywheel: real.** Usage data (preference signals, hard
  prompts, failure cases) genuinely improves models; free tiers are partly
  data acquisition; enterprises demand zero-retention; retention defaults
  are reputationally live. Trust/sentiment costs for aggressive retention
  are realistic, not just game balance.
- **Synthetic data: Jordan is right that it's more than a research item.**
  Post-2023 frontier practice leans heavily on synthetic/self-generated
  data (reasoning traces, self-play, model-curated corpora). Two real
  constraints make it a great mechanic rather than a free lunch:
  (1) **generator quality gates output quality** — you need a strong model
  to make data that improves the next one; (2) **model collapse** — naive
  recursive training on your own outputs degrades; curation/filtering (and
  fresh real data) is what keeps the loop healthy.
- **Cheap-model economics (from the distillation discussion): it's a mix,
  as Jordan suspected** — some low prices are margin compression, some are
  genuine efficiency (architecture, distillation, serving stack). And
  crucially: distilled models' *benchmark* parity overstates their true
  parity — they lose depth/robustness that benches don't measure. That's
  the realistic nerf lever when distillation returns (bench number stays,
  hidden quality/segment appeal doesn't), and it motivates the
  model-identity work.

## The arc (three phases, one resource loop)

**Phase 1 — the data economy (mid-game layer).** New demand-side choices:
- Free tier / data-for-tokens: convert some served demand into DATA
  instead of revenue (users pay in signal). Grows a per-lab `dataCorpus`
  quality-weighted pool.
- API retention toggle: retained-by-default earns corpus from paid traffic
  but bleeds trust/sentiment (enterprise segment especially); zero
  retention is the trust play.
- Corpus feeds training as a data-quality multiplier (hooks exist:
  dataQuality is already in the scaling math).

**Phase 2 — synthetic data at scale.** A budget pool (like research
budget): allocate GPU-days + cash to synthetic generation. Output quality
scales with your best model's capability (the recursive seed); effective
corpus growth = f(spend, generator capability, curation research). Risks:
diminishing/negative returns if synthetic fraction of corpus exceeds a
curation-dependent ceiling (model collapse, in-game as a dataQuality
penalty with a visible warning). This is where "scaling this up may be a
key" plays out — but it EATS COMPUTE, competing with training and serving
for the same fleet. Real tension, existing systems.

**Research programs are the bridge, not a shop of instant bonuses.** Funded
programs improve data quality, curation, token efficiency, architecture, and
the methods used to automate research. Cash and compute set the possible pace,
but relevant talent sets the effective ceiling. The first implementation can
use aggregate talent domains/capacity; a later employee system can supply the
same interface through named hires, loyalty, and poaching. This keeps the AGI
arc dependent on building a capable lab without making the full employee
sub-game a prerequisite for the core model-development loop.

**Phase 3 — automated research / the explosion.** At a capability
threshold (research-gated, not free): models join your R&D. Mechanically:
research throughput and training efficiency gain multipliers proportional
to (best capability − threshold), compounding each generation — each run
completes faster than the last, visibly (training ETAs shrink, release
cadence accelerates: the PLAYER FEELS the takeoff in the existing UI).
Bounded by: compute (the queue), data (corpus quality), and alignment
(below). Rivals past the threshold accelerate too — the race is real, and
being second into takeoff is the new losing condition.

**The singularity ending(s).** Reaching runaway capability is not
automatically the win. Sketch: crossing the final threshold with strong
alignment bench + trust = the AGI crown (new ending above the four
identity crowns). Crossing it while badly aligned = catastrophe ending
(the alignment stat finally carries endgame weight, as codex's original
bench split always implied). Racing rivals can trigger THEIR endings —
watching FrontierMax take off while you hold the safer book should be a
possible (and legible) loss.

## Sequencing honestly

Requires first: model identity work (phase whatever — vibes/benches),
difficulty pass (a contested frontier makes the race mean something),
probably the user-count demand model (data-for-tokens wants users, not
just tokens), and a small aggregate talent layer for research gates. The full
individual-employee/poaching game is not a prerequisite. This is the LAST major
arc, not the next cycle. Everything above is written to reuse existing systems
(compute market, research, dataQuality, alignment bench, trust) rather than
bolt on a new game.
