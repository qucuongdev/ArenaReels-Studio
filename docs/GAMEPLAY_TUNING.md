# Gameplay Tuning & Seed Statistics (`docs/GAMEPLAY_TUNING.md`)

## 1. Baseline vs Tuned Parameters (`src/config/defaults.ts`)

| Parameter | Spec Baseline | Tuned Value | Reason |
|---|---|---|---|
| `fixedHz` | 120 Hz | 120 Hz | Unchanged |
| `bodyRadius` | 38 wu | 38 wu | Unchanged (Snowball cap 57 wu) |
| `arenaRadius` / `minArenaRadius` | 500 / 240 wu (BR 200 wu) | 500 / 240 wu (BR 200 wu) | Unchanged |
| `initialMoveSpeed` / `baseMoveSpeed` / `maxMoveSpeed` | 480 / 380 / 760 wu/s | 340 / 320 / 620 wu/s | Calmer Normal (`1.0×`) inertial travel scaled by user `speedMultiplier` (`0.5×–2.0×`) |
| `baseAngularSpeed` | 5.0 rad/s | 5.2 rad/s (12.0 cap) | Smooth, readable blade swing scaled by `speedMultiplier` |
| `steeringSeekWeight` / `TangentWeight` | — | `0` / `0` | Zero magnetic attraction between fighters; pure wall-to-wall rebounds |
| `minBodyBounceSpeed` | — | 350 wu/s (scaled by `speedMultiplier * ringRatio`) | Elastic body-body rebound sending fighters back to the outer rim |
| `knockbackMin` / `Max` | 140–220 wu/s | 150–220 wu/s | Physical impulse along impact normal |
| `hitCooldownTicks` / `clashCooldownTicks` | ~160 / 120 ms | 10 ticks (83 ms) / 28 ticks (233 ms) | Crisp swordplay without continuous clash ping-pong |
| `hardDeadlineTicks` | 2,340 ticks (19.5 s) | `0` (Unlimited) | No match time limit; every match plays until KO (`0` HP) |

## 2. All-Modes Seed Sweep Results (`n = 3,000`, `speedMultiplier = 1.0×`, `hardDeadlineTicks = 0`)

| Mode | Point Counts | Blue / Red / Draw | Blue Decisive Share | KO / Timeout | First Event `<= 0.8s` | Projected Video Duration |
|---|---|---|---:|---|---:|---:|
| Standard (`n=1000`) | 20 | 500 / 500 / **0** | 50.00% | 1000 KO / 0 Timeout | 100.0% (`p50=0.150s`, `p95=0.225s`) | `p50=39.33s`, `p95=48.96s` |
| Battle Royale (`n=1000`) | 10 / 20 / 50 | 482 / 518 / **0** | 48.20% | 1000 KO / 0 Timeout | 100.0% (`p50=0.150s`, `p95=0.225s`) | `p50=35.01s`, `p95=88.17s` |
| Snowball (`n=1000`) | 10 / 20 / 50 | 499 / 501 / **0** | 49.90% | 1000 KO / 0 Timeout | 100.0% (`p50=0.150s`, `p95=0.225s`) | `p50=34.74s`, `p95=72.33s` |
