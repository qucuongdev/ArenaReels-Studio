# Gate G2 Acceptance Report (`docs/ACCEPTANCE-G2.md`)

- **Date/Time:** 2026-11-27 17:48 +07:00
- **Milestone:** M2 — Professional Studio & Content Customization (including Gate G1 regression, Pure Newtonian Wall-Bounce Physics, Normal/Slow/Fast Speed Presets, Chaos Orbs/Shrink/Speed-Up Toggles, Zero Draws & Unlimited-Time KO)
- **Environment:**
  - OS: Microsoft Windows 11 Home Single Language
  - CPU: Intel(R) Core(TM) i5-8300H CPU @ 2.30GHz | RAM: 15.9 GB
  - Node: v22.12.0 | npm: 10.9.0
  - Browser: Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`)
  - Media Tooling: Playwright-bundled `ffmpeg-win64.exe` (`ms-playwright/ffmpeg-1013`) + pure-TS EBML parser (`scripts/inspect-media.ts`)

## 1. Commands Executed & Results (Final Tree)

| Command | Scope | Result |
|---|---|---|
| `npm.cmd run typecheck` | TypeScript strict (`tsc --noEmit`) | PASS (exit 0) |
| `npm.cmd run lint` | ESLint `strictTypeChecked` + pure-layer boundary rules | PASS (0 errors, 0 warnings) |
| `npm.cmd run test:unit` | 5 files, 26 unit tests (core, physics, rules, anti-sticking/0-draw, WebM patcher, M2 studio/toggles/speed) | PASS (26/26) |
| `npm.cmd run test:integration` | 2 files, 4 tests (100-seed determinism, no-mutation, recorder errors, 50-cycle soak) | PASS (4/4) |
| `npx.cmd tsx scripts/run-seed-sweep.ts --all-modes` | 3,000 seeds total (1,000 per mode; 10/20/50 distribution for BR & Snowball; asserts `100% KO`, `0 draws`, `0 timeouts`) | PASS |
| `npm.cmd run build` | Production Vite bundle | PASS (`128 ms`) |
| `npm.cmd run test:e2e` | G1 regression + G2 12 theme×ratio screenshots, 4 viewports, avatar upload, Orbs/Shrink/Speed-Up toggles & presets, 6 real KO recordings | PASS (`3/3`, `4.3 m`, 0 console errors) |

## 2. All-Modes Seed Sweep Summary (`n = 3,000` total, `hardDeadlineTicks = 0`)

| Mode | Point Counts | Blue / Red / Draw | Blue Decisive Share | KO / Timeout | First Event `<= 0.8s` | Projected Duration | Boundary Recoveries |
|---|---|---|---:|---|---:|---:|---:|
| Standard (`n=1000`) | 20 | 500 / 500 / 0 | 50.00% | 1000 / 0 | 100.0% (`p50=0.150s`) | `p50=39.33s`, `p95=48.96s` | 0 |
| Battle Royale (`n=1000`) | 10 / 20 / 50 | 482 / 518 / 0 | 48.20% | 1000 / 0 | 100.0% (`p50=0.150s`) | `p50=35.01s`, `p95=88.17s` | 0 |
| Snowball (`n=1000`) | 10 / 20 / 50 | 499 / 501 / 0 | 49.90% | 1000 / 0 | 100.0% (`p50=0.150s`) | `p50=34.74s`, `p95=72.33s` | 0 |

## 3. G1 Regression & M2 Real Video Sample Pack (`artifacts/g1/`, `artifacts/g2/`, recorded at `2.0×` speed)

| Sample | Dimension | Video / Audio | Duration | Encoded Avg FPS | Notes |
|---|---|---|---:|---:|---|
| `artifacts/g1/...arena-004...webm` | 1080×1920 | `vp9` / `opus 48kHz` | 21.83 s | 50.4 | Football 9:16 Standard 20 KO |
| `artifacts/g1/...sweep-standard-5...webm` | 1080×1920 | `vp9` / `opus 48kHz` | 30.11 s | 50.2 | Football 9:16 Standard 20 KO |
| `artifacts/g1/...arena-001...webm` | 1080×1920 | `vp9` / `opus 48kHz` | 27.59 s | 49.0 | Football 9:16 Standard 20 KO (previously 10:10 draw) |
| `artifacts/g2/...m2-br-16x9...webm` | 1920×1080 | `vp9` / `opus 48kHz` | 27.43 s | 47.2 | Multiverse 16:9 Battle Royale KO + uploaded PNG avatar |
| `artifacts/g2/...m2-snow-1x1...webm` | 1080×1080 | `vp9` / `opus 48kHz` | 25.02 s | 55.4 | Tech 1:1 Snowball KO + uploaded PNG avatar |
| `artifacts/g2/...m2-custom-50-30fps...webm` | 1080×1920 | `vp9` / `opus 48kHz` | 44.87 s | 30.0 | Custom 9:16, 50 points KO, 30 FPS Compatibility preset |

Screenshots generated & visually inspected (`artifacts/g2/screenshots/`):
- All 12 `theme-<football|multiverse|tech|custom>_ratio-<9x16|16x9|1x1>.png` screenshots.
- All 4 responsive viewport screenshots (`1920x1080`, `1440x900`, `1280x720`, `390x844-mobile`) with `scrollWidth <= innerWidth + 2`.

## 4. Gate G2 Acceptance Matrix Summary

| AC | Status | Evidence / Notes |
|---|---|---|
| AC-01..07 | PASS | Clean strict TS/lint/build, 26/26 unit, 4/4 integration, 3,000-seed sweep (100% KO, 0 draws across all modes). |
| AC-08, AC-09, AC-12 | PASS | Real Chrome WebM exports with `vp9` + `opus 48kHz`, finite patched duration, exact canvas dimensions, no UI captured. |
| AC-10 | PASS | All 3 aspect ratios verified (`1080x1920`, `1920x1080`, `1080x1080`), uniform non-stretched world transform, 12 screenshots + real videos per ratio. |
| AC-11 | PARTIAL | Compatibility 30 FPS achieved exact `30.0` encoded FPS; 60 FPS target achieved `47.2–55.4` encoded FPS across 16:9/1:1/9:16 under CPU software VP9 encoding on this i5-8300H laptop. |
| AC-13 | PASS | SVG rejected with clear error; valid PNG decoded locally, cropped to `512×512`, rendered cleanly, and exported in video without tainting canvas. |
| AC-14 | PASS | Double-click, settings lock, cancel, late callback isolation, and download fallback verified. |
| AC-15 | PARTIAL | 50 headless/adapter lifecycle cycles PASS (`soak.test.ts`); 6 consecutive real KO recordings across G1+G2 E2E PASS with zero errors; dedicated 10-session & 50-session extended recording stress runs NOT RUN separately. |
| AC-16 | PASS | 4 themes, 3 modes, Custom 10/20/50 counts, Orbs/Shrink/Speed-Up toggles, Speed presets (`0.7×`/`1.0×`/`1.5×`) & range (`0.5×–2.0×`), `localStorage` persistence/reset, ResizeObserver fit, keyboard tabs, error states all verified. |
| AC-17 | PARTIAL | Desktop Chrome E2E PASS; Firefox/WebKit NOT RUN in this environment. |
| AC-18 | PASS | Visual QA of 12 theme×ratio screenshots and mobile responsive viewports completed; clear hierarchy, legible scores, distinct themes. |
| AC-19 | PASS | Blue decisive share: Standard `50.00%`, Battle Royale `48.20%`, Snowball `49.90%` (all strictly within 45–55%, `0%` draws). |
| AC-20 | PASS | All required docs (`README.md`, `AGENTS.md`, `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`, `AGENT_SKILLS.md`, `ADRs/`, `GAMEPLAY_TUNING.md`, `ASSET_LICENSES.md`, `CREATOR_GUIDE.md`, `CONTENT_SCORING.md`, `ACCEPTANCE-G1.md`, `ACCEPTANCE-G2.md`) complete. |

## 5. Known Limitations & Next Step (M3 Roadmap)
- Standalone `ffprobe` and `astats` audio-level analysis remain `NOT RUN / BLOCKED` due to missing full `ffmpeg`/`ffprobe` binaries (supplemented by Playwright `ffmpeg -i` + pure-TS EBML inspection).
- Extended 10/50-recording real-browser soak and cross-browser Firefox/Safari runtime tests are recommended on a reference desktop GPU machine before production release.
- **Recommended Next Step:** Milestone M3 (Seed scouting using `evaluateContentScore`, sequential batch export queue, thumbnail PNG generator, and multi-preset packs) as a separate milestone.
