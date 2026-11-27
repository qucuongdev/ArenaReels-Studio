# ADR-005: Anti-Sticking Arcade Bounce & Zero-Draw Tiebreak Policy

## Status
Accepted (User Product Directive + Physics Calibration)

## Context
During live QA on `arena-001`, two defects were identified:
1. Continuous inward steering (`steeringSeekWeight = 2.25` at 120 Hz) combined with low relative collision bounce speed caused both fighters to press nose-to-nose (`dist ~ 76–83 wu`) for up to `6.77 s` (`300/300` seeds had `>= 1.0 s` hugging streaks).
2. Matches frequently timed out at `19.5 s` with tied scores (`10:10` on `arena-001`) or ended in simultaneous double-KO draws (~15–24% draw rate across sweeps). The product owner explicitly specified a `0%` draw target.

## Decision
1. **Pure Newtonian Wall-to-Wall Rebounds (Zero Magnetic Attraction) + Anti-Sticking:**
   - Removed fighter-to-fighter magnetic attraction (`steeringSeekWeight = 0`, `steeringTangentWeight = 0`); fighters move along straight inertial paths scaled by `speedMultiplier` (`0.5×–2.0×`).
   - Disk-disk collisions apply elastic normal separation (`minBodyBounceSpeed = 440 wu/s` scaled by `speedMultiplier * ringRatio`), launching fighters out toward the arena rim.
   - Outer circular wall impacts reflect fighters symmetrically inward (`wallReboundMinInwardSpeed = 300 wu/s`) with slight deterministic scatter across the ring interior.
2. **Unlimited-Time KO + Zero-Draw Symmetric Tiebreak:**
   - Default `hardDeadlineTicks = 0` removes match time limits so every match plays until KO (`0` HP); Sudden Death spawns Chaos Orbs (`twin-blade`, `overdrive`) every `4 s` until a winner emerges.
   - Simultaneous `0:0` KO resolves deterministically to the stronger strike (`closingSpeed` -> `hitsDealt` -> `rng.sign()`), preserving the winner at `1 HP` (`reason: 'ko'`).
   - If an explicit `hardDeadlineTicks > 0` override is configured in tests, equal-score timeouts resolve deterministically by `hitsDealt` -> `lastHitAttacker` -> speed -> `rng.sign()`.
3. **Default Seed & Storage Schema:** Changed initial studio seed from `arena-001` to `arena-004` and bumped `STUDIO_STORAGE_KEY` to `v3` (`speedMultiplier` persisted cleanly).

## Consequences
- `stuckSeeds` dropped from `300/300` to `0/300`.
- Across `3,000` seeds (`Standard`, `Battle Royale`, `Snowball`), `KO = 3,000 / 3,000 (100%)`, `Timeout = 0`, `Draw = 0 (0.0%)`, while Blue decisive share stays balanced (`48.70%`, `50.10%`, `49.40%`).
