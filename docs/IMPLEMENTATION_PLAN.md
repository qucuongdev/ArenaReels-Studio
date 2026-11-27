# Implementation Plan (`docs/IMPLEMENTATION_PLAN.md`)

Reference: [ArenaReels-Studio-MASTER-SPEC.md](../ArenaReels-Studio-MASTER-SPEC.md)

## Milestone 1 — Core Engine & Video Production (Gate G1)

| ID | Task | Dependencies | Gate | Tests / Verification | Status |
|---|---|---|---|---|---|
| M1-01 | Repo scaffold, Vite vanilla-ts, strict TS, ESLint, Vitest, Playwright, docs/ADRs | — | G1 | `typecheck`, `lint`, `build` | Done |
| M1-02 | Shared contracts, config validation, seeded PRNG (Mulberry32), canonical hash | M1-01 | G1 | Unit tests: PRNG, hash, config validation | Done |
| M1-03 | Physics engine: 120Hz fixed tick, disk-disk, disk-wall, swept capsule-circle & weapon-weapon, latch/cooldown, symmetric batch hit resolution | M1-02 | G1 | Unit tests + corner-case fixtures (tunneling, spam, coincident, tie) | Done |
| M1-04 | Standard 20 gameplay: Rage (<=5), Chaos Orbs (4s), Twin Blade/Overdrive/Heal, hit-stop, arena shrink, sudden death, 19.5s hard deadline, metrics | M1-03 | G1 | Unit + integration tests; 1,000-seed sweep & tuning | Done |
| M1-05 | Canvas 2D 1080x1920 Football Arena renderer, original badge avatars, tug-of-war HUD, 20-trophy orbit, pooled VFX, camera shake/zoom, result hold | M1-04 | G1 | Integration (no state mutation) + screenshot inspection | Done |
| M1-06 | Web Audio procedural synth, combo pitch escalation, limiter/compressor, monitor vs capture bus, gesture unlock, cleanup | M1-04 | G1 | Unit/integration + real Chromium Opus stream capture | Done |
| M1-07 | SessionController state machine, MediaRecorder MIME probe, stream capture, Blob validation, download fallback, WebM duration patcher | M1-05, M1-06 | G1 | Integration (state machine, error/cancel/late callback) + 50-cycle soak | Done |
| M1-08 | Gate G1 verification: 1,000-seed sweep, Chromium real E2E recording, ffmpeg/EBML inspection, `docs/ACCEPTANCE-G1.md` | M1-07 | G1 | Full G1 AC matrix | Done |

## Milestone 2 — Professional Studio & Content Customization (Gate G2)

| ID | Task | Dependencies | Gate | Tests / Verification | Status |
|---|---|---|---|---|---|
| M2-01 | Dark Creative Studio two-column shell, design tokens, ResizeObserver preview scaling, responsive layout, accessibility | M1-08 | G2 | E2E viewports (1920x1080, 1440x900, 1280x720, 390x844) + screenshots | Done |
| M2-02 | Theme registry (`themes.ts`): Football, Multiverse, Tech, Custom (title/hook/color/emoji/counts 10/20/50), cached backgrounds | M2-01 | G2 | Unit (theme config, grapheme sanitize) + determinism hash invariance | Done |
| M2-03 | Fighter customization & safe local avatar upload (PNG/JPEG/WebP, 10MB/16MP cap, downsample 512x512, EXIF/transparency/error handling) | M2-01 | G2 | Unit + E2E invalid SVG rejection, PNG upload & real recording | Done |
| M2-04 | Aspect ratios (`aspectRatios.ts`): 9:16 (1080x1920), 16:9 (1920x1080), 1:1 (1080x1080), safe zones, ratio lock during recording | M2-02 | G2 | Unit + real recordings per ratio + 12 theme x ratio screenshots | Done |
| M2-05 | Extended modes: Battle Royale & Snowball strategy/configs, 10/20/50 points, 1,000-seed sweep per mode, fairness | M1-08 | G2 | Unit + 3,000-seed all-modes sweep + Standard regression | Done |
| M2-06 | Creator controls: persisted config/reset, quality profile (60/30 FPS), seed copy/input, Replay/New Match, MatchMetrics & manifest copy, ContentScoring | M2-04, M2-05 | G2 | Integration + unit (scoring range/monotonicity, localStorage validation) | Done |
| M2-07 | Visual polish, `docs/CREATOR_GUIDE.md`, `docs/CONTENT_SCORING.md`, G1+G2 full regression, sample pack, `docs/ACCEPTANCE-G2.md` | M2-03, M2-06 | G2 | Full G1+G2 AC matrix + screenshot/media verification | Done |
