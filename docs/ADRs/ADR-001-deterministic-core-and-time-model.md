# ADR-001: Deterministic Core, Three-Clock Separation, and Seeded PRNG

## Status
Accepted

## Context
ArenaReels Studio requires deterministic simulation and replay across headless seed sweeps, live preview, and browser MediaRecorder capture, while keeping presentation effects (camera shake, particles, audio) decoupled from gameplay outcomes.

## Decision
1. **Pure Core Isolation:** `src/core/`, `src/physics/`, `src/systems/`, `src/entities/`, and `src/analytics/` are pure TypeScript with zero imports of DOM, Canvas, Web Audio, MediaRecorder, or browser globals.
2. **Three-Clock Architecture:**
   - **Pacing clock:** Integer tick count at fixed 120 Hz (`1 / 120 s` per tick). Drives orb schedule (`t = 4, 8, 12, 16 s`), buff durations, shrink timeline, and hard deadline (`19.5 s = 2340 ticks`).
   - **Physics clock:** Scaled by `timeScale` (paused during hit-stop, slowed during final KO cosmetic phase). Drives movement and rotation integration.
   - **Media/wall clock:** Owned by `SessionController` via `performance.now()` and `AudioContext.currentTime` for RAF scheduling, lag/visibility detection, and recording diagnostics.
3. **PRNG:** Seed strings are hashed with FNV-1a + Murmur-style mixing into a `Mulberry32` generator. Gameplay RNG is isolated inside `GameEngine`; presentation/VFX uses an independent RNG instance so changing quality, theme, or aspect ratio never alters gameplay event hashes.

## Consequences
- Headless simulation runs at thousands of matches per second in Node/Vitest.
- Replay from the same `SimulationConfig` snapshot reproduces identical event traces and canonical hashes within the supported runtime.
