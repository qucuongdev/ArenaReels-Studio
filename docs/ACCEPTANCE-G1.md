# Gate G1 Acceptance Report (`docs/ACCEPTANCE-G1.md`)

- **Date/Time:** 2026-11-27 15:58 +07:00
- **Milestone:** M1 — Core Simulation & Video Production Engine
- **Environment:**
  - OS: Microsoft Windows 11 Home Single Language
  - CPU: Intel(R) Core(TM) i5-8300H CPU @ 2.30GHz
  - RAM: 15.9 GB
  - Node: v22.12.0 | npm: 10.9.0
  - Browser: Google Chrome (desktop executable `C:\Program Files\Google\Chrome\Application\chrome.exe`)
  - Media Tooling: Playwright-bundled `ffmpeg-win64.exe` (`ms-playwright/ffmpeg-1013`). Standalone `ffprobe` not installed on PATH.

## 1. Commands Executed & Results

| Command | Scope | Result |
|---|---|---|
| `npm.cmd run typecheck` | TypeScript strict (`tsc --noEmit`) | PASS (exit 0) |
| `npm.cmd run lint` | ESLint `strictTypeChecked` + pure-layer boundary rules | PASS (0 errors, 0 warnings) |
| `npm.cmd run test:unit` | 4 files, 18 unit tests (PRNG, config, physics, rules, WebM patcher) | PASS (18/18) |
| `npm.cmd run test:integration` | 2 files, 4 tests (100-seed determinism, no-mutation, recorder errors, 50-cycle soak) | PASS (4/4) |
| `npm.cmd run test:seeds` | 1,000 Standard 20 seeds (`sweep-standard-0..999`) | PASS |
| `npm.cmd run bench:render` | 200 headless matches (`444,261` ticks) | PASS (`2418.6 ms`, `82.7 matches/s`, `183,686 ticks/s`) |
| `npm.cmd run build` | Production Vite bundle | PASS (`dist/` built in `130 ms`) |
| `npm.cmd run test:recording` | Real Chrome E2E: cancel/lock, 3 recordings, video modal, replay | PASS (`1/1`, `1.9 m`, 0 console errors) |

## 2. Standard 20 Seed Sweep (`n = 1,000`)
- **Outcomes:** Blue `464`, Red `452`, Draw `84` -> **Blue decisive share: 50.66%** (target 45–55%).
- **Reasons:** KO `386`, Timeout `530`, ShortKO `6`.
- **First Meaningful Event:** `<= 0.8 s`: **100.0%**, `<= 1.0 s`: **100.0%** (`p50 = 0.125 s`, `p95 = 0.175 s`).
- **Projected Video Duration (15–22 s):** **99.4%** (`p50 = 21.35 s`, `p95 = 21.35 s`).
- **Boundary Recoveries:** `0`.

## 3. Real Recorded Video Sample Pack (`artifacts/g1/`)

| File | Seed | Outcome | Size | Video Stream | Audio Stream | Duration | Render Avg FPS | Encoded Avg FPS (EBML) |
|---|---|---|---|---|---|---|---|---|
| `arenareels_football_standard_azure-knight-vs-crimson-blade_9x16_sweep-standard-1_20261127-155623.webm` | `sweep-standard-1` | Blue KO (Rage + Orbs) | 24.59 MB | `vp9` 1080×1920 | `opus` 48000 Hz | 20.01 s | 59.9 | 48.8 |
| `arenareels_football_standard_azure-knight-vs-crimson-blade_9x16_sweep-standard-4_20261127-155646.webm` | `sweep-standard-4` | Red Timeout | 26.85 MB | `vp9` 1080×1920 | `opus` 48000 Hz | 21.35 s | 60.0 | 53.9 |
| `arenareels_football_standard_azure-knight-vs-crimson-blade_9x16_arena-001_20261127-155708.webm` | `arena-001` | Draw | 27.12 MB | `vp9` 1080×1920 | `opus` 48000 Hz | 21.35 s | 60.0 | 57.7 |

Visual QA screenshots: `artifacts/g1/g1-idle-desktop.png`, `artifacts/g1/g1-export-modal.png`.

## 4. Gate G1 Acceptance Matrix

| AC | Status | Evidence / Notes |
|---|---|---|
| AC-01 | PASS | `typecheck`, `lint`, `build`, `test:unit`, `test:integration`, `test:recording` all pass with 0 console/page errors. |
| AC-02 | PASS | 1,000/1,000 seeds completed within 19.5s hard deadline; 0 NaN/Infinity/negative HP; single terminal emission. |
| AC-03 | PASS | 100 seed pairs verified in `determinism-and-session.test.ts` with identical `eventHash` and outcomes. |
| AC-04 | PASS | Anti-spam latch (30 ticks = 1 hit), clash latch (20 ticks = 1 reversal), high-speed swept substepping, coincident recovery all pass. |
| AC-05 | PASS | Rage persistence, Chaos Orbs, Twin Blade/Overdrive/Heal, hit-stop, shrink, sudden death, timeout/draw unit tested. |
| AC-06 | PASS | 100.0% <= 0.8s (`p50=0.125s`, `p95=0.175s`). |
| AC-07 | PASS | 99.4% projected 15–22s in Standard 20; KO/Timeout/Draw all represented. |
| AC-08 | PASS | Real Chrome recordings contain `vp9` video + `opus` 48kHz audio tracks, finite duration, playable `<video>`, download + manual button. |
| AC-09 | PASS | 1080×1920 verified via `<video>.videoWidth/videoHeight`, `ffmpeg` header, and visual screenshots; 1.5s result hold included. |
| AC-11 | PARTIAL | Render FPS 59.9–60.0 (`p95 = 16.8 ms`). Encoded VP9 FPS on this i5-8300H laptop ranged 48.8–57.7 FPS (57.7 >= 55 on `arena-001`, slightly below 55 on other two under CPU software encode). |
| AC-12 | PASS | Canvas-only `captureStream()` + Web Audio destination; no UI/DOM/mic/screen capture. |
| AC-14 | PASS | Double-click, settings lock, cancel, late callback isolation, and download fallback verified in unit/integration and E2E. |
| AC-15 | PARTIAL | 50 headless/adapter lifecycle cycles PASS (`soak.test.ts`); 4 consecutive real sessions PASS (`recording.spec.ts`); 10-recording real soak deferred to G2 full soak run. |
| AC-17 | PARTIAL | Desktop Chrome E2E PASS; Firefox/WebKit NOT RUN in this environment. |
| AC-18 | PASS | Inspected `g1-idle-desktop.png` & `g1-export-modal.png`: crisp HUD, hook, pitch markings, crests, 20 orbiting trophies. |
| AC-19 | PASS | Blue decisive share 50.66% across 1,000 seeds. |
| AC-20 | PASS | Architecture, ADRs, tuning, skills, asset licenses, and G1 acceptance docs complete. |

## 5. Known Limitations & Notes for M2
- Standalone `ffprobe` is unavailable in this environment; Playwright's `ffmpeg-win64.exe` lacks `null` muxer and `astats` filter, so stream metadata was inspected via `ffmpeg -i` + pure-TS EBML cluster parser (`scripts/inspect-media.ts`).
- Software VP9 encoding at 1080×1920@60fps on i5-8300H achieves ~49–58 encoded FPS; `Compatibility (30 FPS)` preset is available for weaker hardware.
