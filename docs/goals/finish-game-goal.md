# Persistent goal: finish AGI Tycoon

Use the text in the next section as the objective for a persistent Codex goal.
Do not add a token budget unless Jordan chooses one.

## Goal text

Turn AGI Tycoon from the validated `v0.3.0` checkpoint into a feature-complete,
tested, and documented `v0.9.x` release candidate on the experimental branch.
Build the complete strategy arc from startup funding and model development to
users, loyalty, data, research, aggregate talent, compute, autonomous rivals,
and an AGI takeoff. Keep `main` stable. Do not merge or push to `main` unless
Jordan explicitly approves a validated milestone.

Treat `docs/design/finish-game-program.md` as the program specification and
`docs/ideas.md` as the live backlog. Execute the milestone sequence in the
program: v0.3.1 stability, v0.4 economic laws and difficulty, v0.5 model
laboratory, v0.6 users/loyalty/data, v0.7 research/talent/funding, v0.8
operations and company depth, v0.9 AGI takeoff, then the v0.9.x release pass.
Change the sequence only when test or play evidence shows that a dependency is
wrong. Record the reason before changing it.

The product goal is a detailed but legible simulation. The player must build
models, win and retain users, choose how to collect and create data, fund
talent-limited research, survive dilution and compute scarcity, and use the
resulting lab to enter or resist an intelligence takeoff. Rivals must use the
same core systems. Safe AGI, unsafe AGI, rival AGI, durable company success,
and financial failure must all be possible and explained.

Readable charts are a core game language, not a late polish task. When a
mechanic changes through time, give the player a clear trend or comparison
chart backed by canonical state or telemetry. The user system must show user
acquisition, churn, active users, WAU/MAU, and customer/product mix over time;
later mechanics need the charts that make their decisions legible. Use pure
view projections, shared event markers, accessible text or table equivalents,
and responsive layouts. React must not reimplement simulation or billing law.

Prioritize aggregate talent. Define a small `TalentProvider` contract and ship
an aggregate implementation before the named-employee game. Named employees,
employee loyalty, and poaching are a later substitutable provider. Implement
them only after the model, user/data, research, and funding loops are stable,
unless Jordan changes this priority.

Preserve these non-negotiable constraints:

- Use test-driven development. Add contract tests first and confirm the Red
  result. Then implement Green. Never weaken tests to accept a defect.
- Keep `src/engine/` pure TypeScript with no React, wall clock, unseeded random
  call, network access, or storage access.
- Use only the seeded random generator for simulation variance.
- Preserve the attribution invariant for every traced metric:
  `before + sum(contributions) = after`.
- Treat charts as part of acceptance, not optional decoration. Each
  player-visible slice must identify the history or comparison that the player
  needs, chart it when a time series materially improves a decision, and test
  its data mapping, empty state, accessibility, and responsive rendering.
- Route player and rival decisions through canonical actions. Do not let a
  policy mutate state or receive hidden capability, money, users, compute, or
  research progress.
- Add a versioned save envelope, explicit migrations, and versioned telemetry
  before large state changes. Never destroy a source save during migration.
- Protect unrelated user changes, including local `.claude` files.
- Keep `main` available for play. Perform feature work only in experimental
  branches and worktrees.
- Use pre-1.0 semantic versions. Create annotated prerelease tags only after a
  complete experimental milestone passes. Update `docs/versions.md`. A final
  release tag on `main` requires Jordan's approval.
- Do not push any branch without explicit approval.

Use a gradual engine extraction. Do not rewrite the simulation. Add parity
tests, then move one domain at a time behind small contracts. Use the module,
interface, and data-structure boundaries in the program specification. Apply
SOLID principles through focused responsibilities, typed extension points,
substitutable strategies/providers, small interfaces, and dependencies on
contracts. Do not add an abstraction unless it clarifies responsibility or has
a real alternate implementation or test use.

Use `codex/finish-game-experiment` as the integration branch. Complete and
freeze the v0.3.1 shared contracts before parallel feature work. Then, when the
contracts make the split safe, use up to three feature worktrees at one time:

- `codex/finish-model-lab` owns training and model modules;
- `codex/finish-user-data` owns user and data modules;
- `codex/finish-company` owns company and talent modules.

The integration owner alone edits the central type/state/simulation files, the
app shell, package files, schema registries, `docs/ideas.md`, and `progress.md`.
Feature lanes add modules and focused tests, and provide small typed wiring
requests. Merge one lane at a time and run all gates after each integration.
Do not create a lane before it has a bounded contract and an independent useful
work package.

For every vertical slice:

1. Read and update `docs/ideas.md`.
2. Write acceptance examples and the domain contract.
3. Add the failing tests and confirm the intended failure.
4. Implement the smallest complete player-visible slice. When the mechanic
   changes over time, include its readable chart or record a scoped reason to
   defer it.
5. Add attribution, telemetry, save migration, and rival behavior as required.
6. Run focused tests and the complete suite.
7. Run build, lint, telemetry-catalog parse, and diff checks.
8. Run the relevant seeded autoplay matrix. Preserve before/after evidence for
   all balance changes.
9. Use the bundled in-app browser to play the complete affected flow. Inspect
   screenshots, responsive geometry, and console output.
10. Update the design note, `progress.md`, and backlog.
11. Commit a reviewable vertical slice. Tag only the complete milestone.

Use these standard gates, after checking current script help where applicable:

```sh
npx vitest run --testTimeout=30000 --exclude '.claude/**'
npm run build
npm run lint
node -e "JSON.parse(require('fs').readFileSync('docs/playtest-data-catalog.json','utf8'))"
git diff --check
npm run autoplay -- --help
```

For balance gates, run at least 20 seeds for every maintained scripted policy
and every difficulty preset before a milestone is final. Do not force a target
outcome with share caps or scripted winners. Explain changes with resource,
decision, market, and attribution evidence.

Pause for Jordan's product review at the milestone checkpoints in the program
specification. A checkpoint does not authorize a merge to `main`. Continue
safe implementation work that does not depend on the review, but do not guess
when the missing choice would materially change player-facing design.

Do not mark this goal complete until all feature-complete conditions in
`docs/design/finish-game-program.md` are true. In particular, the complete
twelve-quarter game, all required systems, all ending families, all difficulty
presets, save migrations, telemetry, seeded balance matrix, full automated
gates, browser paths, readable major-domain charts, accessibility checks,
performance checks, and current documentation must pass. Near-completion, a
low budget, or one successful run is not completion.

Start with v0.3.1. Verify the experimental worktree is clean and based on
`v0.3.0`. Write the save/ruleset/kernel contracts and their Red tests before
changing gameplay. Fix the stale model-ready banner and Market overflow as the
first small player-visible slice. Produce a validated v0.3.1 prerelease
checkpoint before creating the parallel feature worktrees.

## Expected final handoff

When the goal is genuinely complete, provide:

- the final experimental branch and exact commit;
- all annotated experimental tags and the version comparison commands;
- the complete validation summary and balance-matrix artifact paths;
- browser evidence for the major flows and ending families;
- the save and telemetry schema history;
- a list of any stretch items left for v1.0;
- the exact proposed merge range into `main`;
- an explicit request for Jordan's approval before merge or push.
