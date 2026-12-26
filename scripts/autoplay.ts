/**
 * Headless autoplay CLI — the balance instrument.
 *
 *   npm run autoplay -- --seeds 5 --policies all --difficulties all --days 1080
 *   npm run autoplay -- --seeds 1,7,13 --policies frontier,cheap --runstamp v2.7
 *   npm run autoplay -- --seeds 10 --events   # deal in the experimental deck
 *
 * Writes legacy v0.6 to telemetry/autoplay/<runstamp>/ and isolates every
 * other ruleset under <runstamp>/ruleset-<id>/. Artifact filenames stay
 * stable inside each directory. Every directory also gets one aggregate
 * report.md designed to be diffed across engine versions.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { createAutoplayCache } from './autoplayCache';
import {
  renderAutoplayReport,
  runAutoplay,
  type AutoplayRun,
} from '../src/harness/autoplay';
import {
  AUTOPLAY_HELP,
  autoplayArtifactDirectory,
  autoplayArtifactName,
  parseAutoplayCli,
  type AutoplayCliOptions,
} from '../src/harness/autoplayCli';

function _log(options: AutoplayCliOptions, message: string): void {
  if (!options.quiet) console.log(message);
}

function main(): void {
  const options = parseAutoplayCli(process.argv.slice(2), {
    cwd: process.cwd(),
    nowIso: new Date().toISOString(),
  });
  if (options.help) {
    process.stdout.write(AUTOPLAY_HELP);
    return;
  }
  const dir = autoplayArtifactDirectory(
    options.outDir,
    options.runstamp,
    options.rulesetId,
  );
  mkdirSync(dir, { recursive: true });

  const runs: AutoplayRun[] = [];
  const started = Date.now();
  const cache = options.reuse ? createAutoplayCache() : undefined;
  let reused = 0;
  for (const difficultyId of options.difficulties) {
    for (const policy of options.policies) {
      for (const seed of options.seeds) {
        const cell = {
          seed,
          policyId: policy,
          difficultyId,
          rulesetId: options.rulesetId,
          days: options.days,
          eventsEnabled: options.eventsEnabled,
        };
        const slot = cache?.(cell);
        const cached = slot?.read();
        const run = cached ?? runAutoplay(cell);
        const json = `${JSON.stringify(run, null, 2)}\n`;
        if (cached) reused += 1;
        else slot?.write(json);
        runs.push(run);
        writeFileSync(
          `${dir}/${autoplayArtifactName(difficultyId, policy, seed)}`,
          json,
        );
        _log(
          options,
          `${difficultyId.padEnd(10)} ${policy.padEnd(16)} seed ${String(seed).padStart(3)}  ` +
            `${(run.ending?.primary ?? 'unfinished').padEnd(18)} day ${run.endingDay ?? options.days}`,
        );
      }
    }
  }

  const report = renderAutoplayReport(runs, { runstamp: options.runstamp });
  writeFileSync(`${dir}/report.md`, report);
  _log(
    options,
    `\n${runs.length} runs${cache ? ` (${reused} reused)` : ''} in ${((Date.now() - started) / 1000).toFixed(1)}s -> ${dir}/report.md`,
  );
}

main();
