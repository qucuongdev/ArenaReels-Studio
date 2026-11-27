# ArenaReels Studio

Deterministic 2D 1v1 Battle Simulation & Short-form Video Production Studio built with Vite, strict TypeScript, Vanilla DOM/CSS, HTML5 Canvas 2D, Web Audio API, and MediaRecorder.

Single source of truth: [ArenaReels-Studio-MASTER-SPEC.md](./ArenaReels-Studio-MASTER-SPEC.md).

## Features (Milestones M1 + M2)
- **Deterministic 120 Hz Core Engine:** Pure TypeScript physics and combat solver (`src/core/`, `src/physics/`, `src/systems/`, `src/entities/`) with zero DOM/browser dependencies, adaptive substepping, contact/clash anti-spam latches, symmetric batch hit resolution, and seeded PRNG replay.
- **Game Modes:** `Standard` (shrink from 11s), `Battle Royale` (early/tighter ring from 7s down to 200 wu), and `Snowball` (attacker grows +2% body / +3% reach per hit up to caps).
- **4 Broadcast Themes:** `Football Arena`, `Multiverse Battle`, `Tech Clash`, and `Custom Studio` (custom title, hook, ring color, score emoji, blade style, 10/20/50 point counts).
- **3 Aspect Ratios:** `9:16` (`1080×1920`), `16:9` (`1920×1080`), and `1:1` (`1080×1080`) with uniform world scaling and safe-zone overlays (preview-only).
- **Safe Local Avatars:** PNG/JPEG/WebP local file upload & drag/drop with 10 MB / 16 MP / 4096px caps, EXIF orientation support, center cover crop, and `512×512` downsampling (zero remote fetches, zero SVG script execution).
- **Procedural Web Audio & Recording:** Original Web Audio synth with compressor/limiter, independent monitor vs capture routing, `MediaRecorder` codec probing (`WebM VP9/Opus`, `VP8/Opus`, `MP4` fallback), finite WebM EBML duration patching, automatic + manual download fallback, and JSON manifest export.

## Prerequisites & Browser Support
- **Node.js:** `v22+` (tested on `v22.12.0`), `npm` (`10.9.0+`).
- **Recommended Browsers:** Desktop Google Chrome or Microsoft Edge (60 FPS target). Firefox/Safari operate on compatibility tier depending on `MediaRecorder` codec availability; if `MediaRecorder` is unavailable, `Preview Only` remains functional.

## Commands

```bash
npm ci
npm run typecheck
npm run lint
npm run test:unit
npm run test:integration
npm run test:seeds
npm run bench:render
npm run build
npm run preview
npm run test:e2e
```

## Usage, Replay & Troubleshooting
1. Open the studio via `npm run dev` (or `npm run preview` after `npm run build`).
2. Choose a **Theme**, customize **Fighters / Avatars / Hook**, pick **Mode**, **Aspect Ratio**, and **Quality Profile**.
3. Click **Start & Record** (or **Preview Only**). Settings lock automatically while active; keep the browser tab in the foreground during recording.
4. Once finished, the clip auto-downloads (or use **Download Video** / **Watch Export** / **Copy Manifest**).
5. Use **Replay Same Seed** to reproduce the exact simulation outcome, or **New Match** to generate a fresh seed. Changing theme or aspect ratio does not alter gameplay simulation hashes for the same simulation config.
6. **Troubleshooting:** If encoding drops frames on weaker CPUs, switch Quality Profile to `Compatibility (30 FPS · 8 Mbps)` or enable `Reduced Effects`.
