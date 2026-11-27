# ADR-002: Custom 2D Swept Physics & Symmetric Batch Hit Resolution

## Status
Accepted

## Context
The arena contains exactly two circular disk fighters, rotating energy blades (capsules/segments), a circular shrinking wall, and at most one Chaos Orb. Under Rage (`1.5x` speed/angular) and Overdrive (`1.6x` angular), linear speed approaches `~1140 wu/s` and blade angular velocity reaches `12 rad/s`. Standard single-step overlap checks would tunnel or double-count hits.

## Decision
1. **Custom Physics (No Heavy Engine):** Implement a dedicated 2D kinematic/impulse solver in `src/physics/` without Matter.js/Planck/Box2D overhead.
2. **Adaptive Substepping:** Each 120 Hz tick (`dt = 1/120 s`) subdivides into `N` substeps (up to `MAX_SUBSTEPS = 12`) bounded so maximum linear displacement per substep is `<= 6 wu` and maximum angular sweep per substep is `<= 0.06 rad`.
3. **Contact Latch & Cooldown:**
   - Body hits require both `cooldownTicks <= 0` (160 ms) AND separation beyond a hysteresis threshold before re-arming, preventing multi-frame or multi-substep damage spam.
   - Weapon-weapon clashes reverse both fighters' blade angular direction once per encounter using a clash latch + 120 ms cooldown + separation hysteresis.
4. **Symmetric Resolution:** Evaluate both blades against both bodies and each other before mutating health or velocities; apply simultaneous hits and clashes in batch without array-order bias.

## Consequences
- Zero tunneling at buff caps, zero multi-hit spam on prolonged contact, and verified 45–55% side symmetry across 1,000+ seeds.
