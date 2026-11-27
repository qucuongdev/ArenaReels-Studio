import { performance } from 'node:perf_hooks';
import { resolveSimulationConfig } from '../src/config/defaults.ts';
import { runHeadlessMatch } from '../src/core/gameEngine.ts';

const count = 200;
const t0 = performance.now();
let totalTicks = 0;

for (let i = 0; i < count; i++) {
  const cfg = resolveSimulationConfig({ seed: `bench-${i}` });
  const m = runHeadlessMatch(cfg, `bench-${i}`);
  totalTicks += Math.round(m.durationSec * 120);
}

const elapsedMs = performance.now() - t0;
const matchesPerSec = (count / elapsedMs) * 1000;
const ticksPerSec = (totalTicks / elapsedMs) * 1000;

console.log(
  `Headless Benchmark: ${count} matches (${totalTicks} ticks) in ${elapsedMs.toFixed(1)} ms | ${matchesPerSec.toFixed(1)} matches/s | ${Math.round(ticksPerSec)} ticks/s`
);
