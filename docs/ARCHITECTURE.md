# Architecture (`docs/ARCHITECTURE.md`)

Reference: [ArenaReels-Studio-MASTER-SPEC.md](../ArenaReels-Studio-MASTER-SPEC.md)

## 1. Layer Boundaries & Dependency Direction

```text
Studio UI (src/studio/)
  └──► SessionController (src/app/)
         ├──► DeterministicGameEngine (src/core/) ──► Physics (src/physics/) + Entities (src/entities/) + Metrics (src/systems/)
         ├──► CanvasRenderer (src/rendering/)      [read-only snapshot + events]
         ├──► WebAudioEngine (src/audio/)          [read-only event stream]
         └──► RecorderSession (src/recording/)     [canvas.captureStream + WebAudio MediaStream]
```

- **Pure Simulation (`core`, `physics`, `systems`, `entities`, `analytics`):** Zero browser globals, zero DOM/Canvas/WebAudio/MediaRecorder imports (enforced via ESLint `no-restricted-globals`, `no-restricted-imports`, and `no-restricted-properties`).
- **Presentation (`rendering`, `audio`):** Consumes immutable `GameSnapshot` and `GameEvent[]` by sequence number; never mutates gameplay state.
- **Orchestration (`SessionController`):** Sole owner of `sessionId` generation token, RAF loop, timer cleanup, `MediaRecorder` lifecycle, and `ObjectURL` disposal.

## 2. Three-Clock Model
1. **Pacing Clock:** 120 Hz fixed integer tick (`1/120 s` per tick). Drives orb schedule (`4, 8, 12, 16 s`), orb TTL (`3.5 s`), cooldowns, arena shrink timeline, and `19.5 s` hard deadline (`2340` ticks).
2. **Physics Clock:** `dt * timeScale` accumulated per tick (`timeScale = 0` during hit-stop, `0.3` during final KO slow-motion).
3. **Media / Wall Clock:** `performance.now()` and `AudioContext.currentTime` in `SessionController` and `WebAudioEngine` for RAF catch-up (capped at 8 ticks/callback), visibility/stall abort, FPS diagnostics, and audio scheduling.

## 3. Session Lifecycle State Machine
`IDLE -> PREPARING -> RUNNING -> FINISHING -> RESULT (1.5 s hold) -> EXPORTING -> COMPLETED`
- Cancelable from `PREPARING`..`RESULT` -> `CANCELLED` (idempotent track/RAF/timer teardown).
- Any media/visibility/stall failure -> `ERROR` with actionable message and deterministic retry/replay.

## 4. Audio & Recording Media Pipeline
- **Web Audio:** `oscillators/noise -> sfxBus -> DynamicsCompressor -> monitorGain -> AudioContext.destination` AND `DynamicsCompressor -> captureGain -> MediaStreamAudioDestinationNode`.
- **MediaRecorder:** Runtime codec probe (`MP4 H.264/AAC -> WebM VP9/Opus -> WebM VP8/Opus -> WebM`) with constructor/start fallback. Captures only the `<canvas>` video stream and Web Audio destination stream; never captures DOM UI or microphone/screen.
