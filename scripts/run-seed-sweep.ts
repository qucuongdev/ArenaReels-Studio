import { resolveSimulationConfig } from '../src/config/defaults.ts';
import { runHeadlessMatch } from '../src/core/gameEngine.ts';
import type { ModeId, StartingPoints } from '../src/types/contracts.ts';

interface SweepOptions {
  mode: ModeId;
  count: number;
  pointsList: readonly StartingPoints[];
  prefix: string;
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx] ?? 0;
}

function runSweep(opts: SweepOptions): {
  mode: ModeId;
  total: number;
  blueWins: number;
  redWins: number;
  draws: number;
  koCount: number;
  timeoutCount: number;
  firstEventLe08: number;
  firstEventLe10: number;
  projected15to22: number;
  shortKoCount: number;
  boundaryRecoveries: number;
  blueDecisiveRate: number;
  firstEventP50: number;
  firstEventP95: number;
  durationP50: number;
  durationP95: number;
} {
  let blueWins = 0;
  let redWins = 0;
  let draws = 0;
  let koCount = 0;
  let timeoutCount = 0;
  let firstEventLe08 = 0;
  let firstEventLe10 = 0;
  let projected15to22 = 0;
  let shortKoCount = 0;
  let boundaryRecoveries = 0;

  const firstEvents: number[] = [];
  const durations: number[] = [];

  for (let i = 0; i < opts.count; i++) {
    const startingPoints = opts.pointsList[i % opts.pointsList.length] ?? 20;
    const cfg = resolveSimulationConfig({
      seed: `${opts.prefix}-${opts.mode}-${i}`,
      mode: opts.mode,
      startingPoints,
    });
    const m = runHeadlessMatch(cfg, `${opts.prefix}-${i}`);

    if (m.outcome.winner === 'blue') blueWins += 1;
    else if (m.outcome.winner === 'red') redWins += 1;
    else draws += 1;

    if (m.outcome.reason === 'ko') koCount += 1;
    if (m.outcome.reason === 'timeout') timeoutCount += 1;

    if (m.firstEventSec !== null) {
      firstEvents.push(m.firstEventSec);
      if (m.firstEventSec <= 0.8 + 1e-9) firstEventLe08 += 1;
      if (m.firstEventSec <= 1.0 + 1e-9) firstEventLe10 += 1;
    }

    durations.push(m.projectedVideoSec);
    if (m.projectedVideoSec >= 15.0 && m.projectedVideoSec <= 22.0) {
      projected15to22 += 1;
    }
    if (m.shortKo) shortKoCount += 1;
    boundaryRecoveries += m.boundaryRecoveries;
  }

  firstEvents.sort((a, b) => a - b);
  durations.sort((a, b) => a - b);

  const decisive = blueWins + redWins;
  const blueDecisiveRate = decisive > 0 ? blueWins / decisive : 0.5;

  return {
    mode: opts.mode,
    total: opts.count,
    blueWins,
    redWins,
    draws,
    koCount,
    timeoutCount,
    firstEventLe08,
    firstEventLe10,
    projected15to22,
    shortKoCount,
    boundaryRecoveries,
    blueDecisiveRate,
    firstEventP50: percentile(firstEvents, 50),
    firstEventP95: percentile(firstEvents, 95),
    durationP50: percentile(durations, 50),
    durationP95: percentile(durations, 95),
  };
}

const args = process.argv.slice(2);
const modeArg = args.includes('--all-modes') ? 'all' : 'standard';
const countArg = Number(args.find((a) => a.startsWith('--count='))?.split('=')[1] ?? '1000');

const sweeps: SweepOptions[] =
  modeArg === 'all'
    ? [
        { mode: 'standard', count: countArg, pointsList: [20], prefix: 'sweep' },
        { mode: 'battle-royale', count: countArg, pointsList: [10, 20, 50], prefix: 'sweep' },
        { mode: 'snowball', count: countArg, pointsList: [10, 20, 50], prefix: 'sweep' },
      ]
    : [{ mode: 'standard', count: countArg, pointsList: [20], prefix: 'sweep' }];

let hasFailure = false;

for (const s of sweeps) {
  const res = runSweep(s);
  const firstLe08Pct = ((res.firstEventLe08 / res.total) * 100).toFixed(1);
  const firstLe10Pct = ((res.firstEventLe10 / res.total) * 100).toFixed(1);
  const durPct = ((res.projected15to22 / res.total) * 100).toFixed(1);
  const fairnessPct = (res.blueDecisiveRate * 100).toFixed(2);

  console.log(`\n=== Seed Sweep (${res.mode}, n=${res.total}) ===`);
  console.log(
    `Outcomes: Blue=${res.blueWins}, Red=${res.redWins}, Draw=${res.draws} | Blue decisive share=${fairnessPct}%`
  );
  console.log(`Reasons: KO=${res.koCount}, Timeout=${res.timeoutCount}, ShortKO=${res.shortKoCount}`);
  console.log(
    `First Event: <=0.8s: ${firstLe08Pct}%, <=1.0s: ${firstLe10Pct}%, p50=${res.firstEventP50.toFixed(3)}s, p95=${res.firstEventP95.toFixed(3)}s`
  );
  console.log(
    `Projected Video Duration: 15-22s=${durPct}%, p50=${res.durationP50.toFixed(2)}s, p95=${res.durationP95.toFixed(2)}s`
  );
  console.log(`Boundary recoveries total: ${res.boundaryRecoveries}`);

  if (res.draws > 0) {
    console.error(`FAIL [Zero-Draw Policy]: ${res.mode} produced ${res.draws} draws (expected 0).`);
    hasFailure = true;
  }
  if (res.koCount !== res.total) {
    console.error(`FAIL [No Time Limit KO]: ${res.mode} had ${res.koCount}/${res.total} KOs (expected 100%).`);
    hasFailure = true;
  }
  if (res.blueDecisiveRate < 0.45 || res.blueDecisiveRate > 0.55) {
    console.error(`FAIL [AC-19]: Fairness out of [45%, 55%] for ${res.mode}: ${fairnessPct}%`);
    hasFailure = true;
  }
  if (res.mode === 'standard') {
    if (res.firstEventLe08 / res.total < 0.9 || res.firstEventLe10 / res.total < 0.95) {
      console.error(
        `FAIL [AC-06]: First event target missed (<=0.8s=${firstLe08Pct}%, <=1.0s=${firstLe10Pct}%)`
      );
      hasFailure = true;
    }
  }
}

if (hasFailure) {
  process.exit(1);
}
