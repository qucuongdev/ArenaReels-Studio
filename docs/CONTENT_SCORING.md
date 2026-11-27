# Content Scoring Heuristic (`docs/CONTENT_SCORING.md`)

Implementation: [contentScoring.ts](../src/analytics/contentScoring.ts)  
Version: `v1`

## Purpose
`evaluateContentScore(metrics, options)` assigns a deterministic `0–100` highlight rank to headless `MatchMetrics` for future seed scouting (M3). It **never** modifies match outcomes, RNG, or physics.

## Two-Layer Evaluation
1. **Hard Quality Gate (`passesHardGate`):**
   - `invalid_duration`: `durationSec <= 0` or non-finite.
   - `no_combat_events`: `firstEventSec === null`.
   - `outside_15_22s_window` (only when `strictDurationRange` is enabled): `projectedVideoSec` outside `[15.0, 22.0]` s.
2. **Weighted Score Breakdown (`0–100`):**
   - **Hook Speed (0–20):** Full `20` when `firstEventSec <= 0.8 s`; linear decay to `0` at `2.0 s`.
   - **Pacing Continuity (0–20):** Rewards active combat event density (`eventsPerSec / 3.0`, capped at `1.0`) minus penalty for `maxQuietGapSec > 1.8 s`.
   - **Competitive Tension (0–20):** `60%` lead changes (`leadChanges / 4`, capped) + `40%` close final score gap.
   - **Comeback / Drama (0–15):** `70%` normalized `comebackAmount` + `30%` `rageTriggers / 2`.
   - **Finale (0–15):** `1.0` for standard KO, `0.9` for draw (draws are not penalized), `0.85` for tight timeout (`gap <= 2`), `0.7` for `shortKo` (`< 15s`), `0.65` otherwise.
   - **Variation (0–10):** `40%` weapon clashes (`weaponClashes / 6`) + `40%` orb pickups (`orbsCollected / 3`) + `20%` pressure phase reached.

## Known Limits
- This is a structural pacing heuristic, not a virality predictor. Viewer retention depends on hooks, avatars, audio, and external platform distribution.
