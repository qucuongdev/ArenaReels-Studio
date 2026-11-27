# ArenaReels Studio — Agent Guardrails

Single source of truth: [ArenaReels-Studio-MASTER-SPEC.md](./ArenaReels-Studio-MASTER-SPEC.md).

## Non-Negotiable Rules
1. **Strict Layer Boundaries:**
   - `src/core/`, `src/physics/`, `src/systems/`, `src/entities/`, `src/analytics/` MUST NOT import DOM, Canvas, Web Audio, MediaRecorder, CSS, `localStorage`, or browser globals.
   - Renderer and Audio are read-only consumers of immutable snapshots and `GameEvent` streams; they never mutate gameplay state.
   - `SessionController` (`src/app/`) is the sole owner of lifecycle, RAF loop, audio context lifecycle, and recording session.
2. **Determinism:**
   - Never use `Math.random()` or wall-clock time (`Date.now()`, `performance.now()`) inside core simulation.
   - Gameplay RNG and presentation RNG streams must be strictly separated.
   - Simultaneous contacts and hits must resolve symmetrically by batch without array-order bias.
3. **Truthfulness & Gate Discipline:**
   - Never fake FPS, duration, PASS statuses, or test outputs.
   - Never skip assertions, hard-code winners, or pad KO durations.
   - Gate G2 cannot pass if G1 regressions fail.
4. **Security & Asset Safety:**
   - Render user-provided text in DOM via `textContent` only (never `innerHTML`).
   - Local avatar uploads only (PNG/JPEG/WebP, size & pixel budget enforced, decoded locally). No remote fetches, no SVG upload execution.
   - Never commit `artifacts/` or push/deploy unless explicitly requested.
