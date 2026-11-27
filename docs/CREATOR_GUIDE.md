# ArenaReels Studio — Creator Guide (`docs/CREATOR_GUIDE.md`)

## 1. Preparing a Clip
- **Theme & Hook:** Pick `Football`, `Multiverse`, `Tech`, or `Custom`. Keep hooks short (under ~32 characters) so they stay crisp on mobile feeds (`360px` preview width). You can reference `{BLUE}` and `{RED}` in the hook template.
- **Fighters & Avatars:** Upload static PNG, JPEG, or WebP images (`<= 10 MB`, `<= 4096×4096`). Images are center-cropped to a circle locally inside your browser and never uploaded anywhere.
- **Aspect Ratios & Safe Zones:**
  - `9:16` (`1080×1920`) for Shorts / Reels / TikTok (conservative guide insets: 7% left, 16% right, 10% top, 20% bottom).
  - `16:9` (`1920×1080`) and `1:1` (`1080×1080`) use 6% insets.
  - Enable **Show Safe-Zone Guide** under *Seed, Audio & Safe Guides* while composing; the overlay is automatically excluded from recorded video files.

## 2. Modes, Speed & Pacing
- **Standard:** 20 points, Chaos Orbs every 4s (`Twin Blade`, `Overdrive`, `Heal +3`; offensive orbs continue in Sudden Death), Rage aura at `<= 5` points, arena shrink from 11s, sudden death at 14s, **no time limit** — matches run until KO (`0` HP).
- **Battle Royale:** Early ring shrink from 7s down to `200 wu` for faster late-game pressure until KO.
- **Snowball:** Each valid hit grows the attacker's body (`+2%`, cap `1.5×`) and blade reach (`+3%`, cap `1.5×` growth / `1.8×` total with Rage) until KO.
- **Custom Point Counts:** `10` (fast brawl), `20` (standard KO duel), or `50` (endurance KO marathon).
- **Match Mechanics (Toggle ON / OFF):**
  - **Chaos Orbs (`Twin Blade / Overdrive / Heal`):** Turn OFF to play clean 1-blade duels with no random item pickups.
  - **Arena Shrink:** Turn OFF to keep the circular arena full-size (`500 wu`) for the entire match.
  - **Mid-Game Speed-Up:** Turn OFF to disable Rage, Overdrive, and Sudden Death speed boosts so fighters stay at your chosen Speed throughout the entire fight.
- **Speed (`Slow 0.7×` / `Normal 1.0×` / `Fast 1.5×`, Range `0.5× – 2.0×`):** Calibrated to a calmer Normal (`1.0×`) baseline speed with one-click presets and fine slider/numeric control.

## 3. Recording Quality & Audio
- **High (60 FPS · 16 Mbps):** Best sharpness for desktop machines.
- **Balanced (60 FPS · 11 Mbps):** Slightly lighter bitrate.
- **Compatibility (30 FPS · 8 Mbps):** Recommended if your device drops frames at 60 FPS.
- **Mute Speaker Monitor:** Silences your local speakers while still recording the full game audio track into the exported video.
- **Important:** Keep the ArenaReels browser tab active and visible while recording; minimizing or switching tabs aborts the recording to prevent corrupted/missing frames.

## 4. Replay & Content QA Checklist
- Use **Copy** next to the seed or **Copy Manifest** after export to save the exact seed and match metrics.
- Watch your exported clip once **muted** and once **with sound** at mobile width before publishing: verify team distinction, legible scores, accurate hook, and unobstructed victory card.
