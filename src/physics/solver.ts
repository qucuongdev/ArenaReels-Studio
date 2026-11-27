import type { MutableFighter } from '../entities/fighter.ts';
import type { FighterId, PhysicsConfig, Vec2 } from '../types/contracts.ts';
import { clamp, EPSILON, normalizeVec } from '../utils/math.ts';
import {
  closestPointOnSegment,
  closestPointsBetweenSegments,
  getBladeSegment,
} from './geometry.ts';

export interface BodyHitCandidate {
  readonly attacker: FighterId;
  readonly target: FighterId;
  readonly bladeIndex: 0 | 1;
  readonly point: Vec2;
  readonly normal: Vec2;
  readonly closingSpeed: number;
}

export interface ClashCandidate {
  readonly point: Vec2;
  readonly pairKey: number;
  readonly blueBladeIndex: 0 | 1;
  readonly redBladeIndex: 0 | 1;
}

export interface SubstepResult {
  readonly clashes: readonly ClashCandidate[];
  readonly bodyHits: readonly BodyHitCandidate[];
  readonly recoveries: readonly { fighter: FighterId; reason: 'coincident' | 'wall-clamp' }[];
}

export interface FighterEffectiveStats {
  readonly moveMaxSpeed: number;
  readonly angularSpeed: number;
}

export function computeSubstepCount(
  blue: MutableFighter,
  red: MutableFighter,
  blueStats: FighterEffectiveStats,
  redStats: FighterEffectiveStats,
  dt: number,
  maxSubsteps: number
): number {
  const maxLinearDisp =
    Math.max(
      Math.hypot(blue.vx, blue.vy),
      Math.hypot(red.vx, red.vy),
      blueStats.moveMaxSpeed,
      redStats.moveMaxSpeed
    ) * dt;
  const maxAngularDisp = Math.max(blueStats.angularSpeed, redStats.angularSpeed) * dt;

  const linearSteps = Math.ceil(maxLinearDisp / 5.5);
  const angularSteps = Math.ceil(maxAngularDisp / 0.055);
  return Math.max(1, Math.min(maxSubsteps, Math.max(linearSteps, angularSteps)));
}

export function resolveDiskDiskAndWall(
  blue: MutableFighter,
  red: MutableFighter,
  arenaRadius: number,
  physics: PhysicsConfig
): {
  recoveries: readonly { fighter: FighterId; reason: 'coincident' | 'wall-clamp' }[];
  bodyCollided: boolean;
  wallCollided: Record<FighterId, boolean>;
} {
  const recoveries: { fighter: FighterId; reason: 'coincident' | 'wall-clamp' }[] = [];
  let bodyCollided = false;
  const wallCollided: Record<FighterId, boolean> = { blue: false, red: false };

  // 1. Symmetric disk-disk separation & elastic + minimum bounce-off impulse
  const dx = red.x - blue.x;
  const dy = red.y - blue.y;
  const dist = Math.hypot(dx, dy);
  const minDist = blue.bodyRadius + red.bodyRadius;

  if (dist < minDist) {
    bodyCollided = true;
    let nx = 1;
    let ny = 0;
    if (dist > EPSILON) {
      nx = dx / dist;
      ny = dy / dist;
    } else {
      // Exact coincident center fallback (symmetric opposite push)
      recoveries.push({ fighter: 'blue', reason: 'coincident' });
      recoveries.push({ fighter: 'red', reason: 'coincident' });
    }

    const overlap = minDist - dist;
    const halfPush = overlap * 0.5 + 0.15;
    blue.x -= nx * halfPush;
    blue.y -= ny * halfPush;
    red.x += nx * halfPush;
    red.y += ny * halfPush;

    const rvx = red.vx - blue.vx;
    const rvy = red.vy - blue.vy;
    const velAlongNormal = rvx * nx + rvy * ny;

    // Guarantee clean elastic disk-disk bounce so pucks never lose energy and stick together
    const speedScale = clamp(physics.speedMultiplier, 0.5, 2.0);
    const ringRatio = clamp(arenaRadius / Math.max(1, physics.arenaRadius), 0.45, 1.0);
    const scaledMinBounce = physics.minBodyBounceSpeed * speedScale * ringRatio;
    const targetSepSpeed =
      velAlongNormal < 0
        ? Math.max(-velAlongNormal * physics.bodyRestitution, scaledMinBounce)
        : scaledMinBounce;

    if (velAlongNormal < targetSepSpeed) {
      const halfDelta = (targetSepSpeed - velAlongNormal) * 0.5;
      blue.vx -= halfDelta * nx;
      blue.vy -= halfDelta * ny;
      red.vx += halfDelta * nx;
      red.vy += halfDelta * ny;
    }
  }

  // 2. Circular wall projection & physical reflection for both fighters
  for (const f of [blue, red]) {
    const maxR = Math.max(1, arenaRadius - f.bodyRadius);
    const r = Math.hypot(f.x, f.y);
    if (r > maxR) {
      wallCollided[f.id] = true;
      const n = normalizeVec({ x: f.x, y: f.y }, { x: f.id === 'blue' ? -1 : 1, y: 0 });
      f.x = n.x * maxR;
      f.y = n.y * maxR;

      const vn = f.vx * n.x + f.vy * n.y;
      if (vn > 0) {
        const speedBefore = Math.hypot(f.vx, f.vy);
        f.vx -= (1 + physics.wallRestitution) * vn * n.x;
        f.vy -= (1 + physics.wallRestitution) * vn * n.y;

        // Ensure reflection angle cannot skim endlessly along circular perimeter (min inward radial fraction)
        const inward = -(f.vx * n.x + f.vy * n.y);
        const minInward = Math.max(140, speedBefore * 0.48);
        if (inward < minInward) {
          const boost = minInward - inward;
          f.vx -= boost * n.x;
          f.vy -= boost * n.y;
        }
      }

      if (r - maxR > f.bodyRadius * 0.5) {
        recoveries.push({ fighter: f.id, reason: 'wall-clamp' });
      }
    }
  }

  // 3. Second pass disk-disk separation in case wall push compressed them together
  const dx2 = red.x - blue.x;
  const dy2 = red.y - blue.y;
  const dist2 = Math.hypot(dx2, dy2);
  if (dist2 < minDist && dist2 > EPSILON) {
    bodyCollided = true;
    const nx = dx2 / dist2;
    const ny = dy2 / dist2;
    const overlap = (minDist - dist2) * 0.5;
    blue.x -= nx * overlap;
    blue.y -= ny * overlap;
    red.x += nx * overlap;
    red.y += ny * overlap;

    // Re-clamp to wall safely without creating NaN
    for (const f of [blue, red]) {
      const maxR = Math.max(1, arenaRadius - f.bodyRadius);
      const r = Math.hypot(f.x, f.y);
      if (r > maxR) {
        f.x = (f.x / r) * maxR;
        f.y = (f.y / r) * maxR;
      }
    }
  }

  return { recoveries, bodyCollided, wallCollided };
}

function getActiveBladeIndices(f: MutableFighter): readonly (0 | 1)[] {
  return f.twinBladeTicks > 0 ? [0, 1] : [0];
}

export function stepPhysicsSubsteps(params: {
  blue: MutableFighter;
  red: MutableFighter;
  blueStats: FighterEffectiveStats;
  redStats: FighterEffectiveStats;
  dt: number;
  arenaRadius: number;
  physics: PhysicsConfig;
  clashCooldownTicks: number;
  clashLatchedPairs: [boolean, boolean, boolean, boolean];
  allowCombat: boolean;
}): {
  clashes: ClashCandidate[];
  bodyHits: BodyHitCandidate[];
  recoveries: { fighter: FighterId; reason: 'coincident' | 'wall-clamp' }[];
  clashCooldownTriggered: boolean;
  bodyCollided: boolean;
  wallCollided: Record<FighterId, boolean>;
} {
  const {
    blue,
    red,
    blueStats,
    redStats,
    dt,
    arenaRadius,
    physics,
    clashLatchedPairs,
    allowCombat,
  } = params;

  const substeps = computeSubstepCount(blue, red, blueStats, redStats, dt, physics.maxSubsteps);
  const subDt = dt / substeps;

  const clashes: ClashCandidate[] = [];
  const bodyHits: BodyHitCandidate[] = [];
  const recoveries: { fighter: FighterId; reason: 'coincident' | 'wall-clamp' }[] = [];

  let localClashCooldown = params.clashCooldownTicks;
  let clashCooldownTriggered = false;
  let bodyCollided = false;
  const wallCollided: Record<FighterId, boolean> = { blue: false, red: false };
  let localBlueHitCooldown = blue.hitCooldownTicks;
  let localRedHitCooldown = red.hitCooldownTicks;

  for (let step = 0; step < substeps; step++) {
    // Integrate positions & blade angles
    for (const [f, stats] of [
      [blue, blueStats],
      [red, redStats],
    ] as const) {
      const speed = Math.hypot(f.vx, f.vy);
      if (speed > stats.moveMaxSpeed) {
        const s = stats.moveMaxSpeed / speed;
        f.vx *= s;
        f.vy *= s;
      }
      f.x += f.vx * subDt;
      f.y += f.vy * subDt;
      f.weaponAngle += f.weaponDir * stats.angularSpeed * subDt;
    }

    const stepResolve = resolveDiskDiskAndWall(blue, red, arenaRadius, physics);
    if (stepResolve.bodyCollided) {
      bodyCollided = true;
    }
    if (stepResolve.wallCollided.blue) wallCollided.blue = true;
    if (stepResolve.wallCollided.red) wallCollided.red = true;
    if (stepResolve.recoveries.length > 0) {
      recoveries.push(...stepResolve.recoveries);
    }

    if (!allowCombat) {
      continue;
    }

    const blueBlades = getActiveBladeIndices(blue).map((idx) =>
      getBladeSegment(
        blue.x,
        blue.y,
        blue.bodyRadius,
        physics.weaponOffset,
        blue.weaponReach,
        blue.weaponAngle,
        idx
      )
    );
    const redBlades = getActiveBladeIndices(red).map((idx) =>
      getBladeSegment(
        red.x,
        red.y,
        red.bodyRadius,
        physics.weaponOffset,
        red.weaponReach,
        red.weaponAngle,
        idx
      )
    );

    const clashThreshold = blue.weaponThickness + red.weaponThickness;
    const clashThresholdSq = clashThreshold * clashThreshold;
    const clashRearmThreshold = clashThreshold + physics.clashRearmSeparationMargin;
    const clashRearmThresholdSq = clashRearmThreshold * clashRearmThreshold;

    const clashingBlueBlades = new Set<0 | 1>();
    const clashingRedBlades = new Set<0 | 1>();

    // Check weapon-weapon clashes across all active blade pairs
    for (const bSeg of blueBlades) {
      for (const rSeg of redBlades) {
        const pairKey = bSeg.bladeIndex * 2 + rSeg.bladeIndex;
        const segDist = closestPointsBetweenSegments(bSeg.a, bSeg.b, rSeg.a, rSeg.b);

        if (segDist.distSq <= clashThresholdSq) {
          if (!clashLatchedPairs[pairKey] && localClashCooldown <= 0) {
            clashLatchedPairs[pairKey] = true;
            clashingBlueBlades.add(bSeg.bladeIndex);
            clashingRedBlades.add(rSeg.bladeIndex);
            clashes.push({
              point: {
                x: (segDist.pointA.x + segDist.pointB.x) * 0.5,
                y: (segDist.pointA.y + segDist.pointB.y) * 0.5,
              },
              pairKey,
              blueBladeIndex: bSeg.bladeIndex,
              redBladeIndex: rSeg.bladeIndex,
            });
          }
        } else if (segDist.distSq >= clashRearmThresholdSq) {
          clashLatchedPairs[pairKey] = false;
        }
      }
    }

    // Apply clash reversal once per substep if any clash occurred
    if (clashingBlueBlades.size > 0 || clashingRedBlades.size > 0) {
      blue.weaponDir = blue.weaponDir === 1 ? -1 : 1;
      red.weaponDir = red.weaponDir === 1 ? -1 : 1;
      localClashCooldown = 1; // Block additional clash triggers for remaining substeps of this tick
      clashCooldownTriggered = true;
    }

    // Evaluate weapon-body hits symmetrically BEFORE mutating scores/velocities
    const evaluateAttack = (
      attacker: MutableFighter,
      attackerStats: FighterEffectiveStats,
      target: MutableFighter,
      targetCooldown: number,
      clashingBlades: Set<0 | 1>
    ): BodyHitCandidate | null => {
      const activeBlades = getActiveBladeIndices(attacker);
      let candidate: BodyHitCandidate | null = null;
      const hitDist = attacker.weaponThickness + target.bodyRadius;
      const hitDistSq = hitDist * hitDist;
      const rearmDist = hitDist + physics.rearmSeparationMargin;
      const rearmDistSq = rearmDist * rearmDist;

      for (const bladeIndex of activeBlades) {
        const seg = getBladeSegment(
          attacker.x,
          attacker.y,
          attacker.bodyRadius,
          physics.weaponOffset,
          attacker.weaponReach,
          attacker.weaponAngle,
          bladeIndex
        );
        const res = closestPointOnSegment({ x: target.x, y: target.y }, seg.a, seg.b);

        if (res.distSq <= hitDistSq) {
          // If this blade clashed in the same substep, clash takes precedence
          if (clashingBlades.has(bladeIndex)) {
            attacker.bladeBodyLatched[bladeIndex] = true;
            continue;
          }
          if (!attacker.bladeBodyLatched[bladeIndex] && targetCooldown <= 0 && candidate === null) {
            attacker.bladeBodyLatched[bladeIndex] = true;

            const normal = normalizeVec(
              { x: target.x - res.closest.x, y: target.y - res.closest.y },
              normalizeVec({ x: target.x - attacker.x, y: target.y - attacker.y }, { x: 1, y: 0 })
            );

            // Compute blade point tangential velocity + attacker translational velocity
            const rx = res.closest.x - attacker.x;
            const ry = res.closest.y - attacker.y;
            const omega = attacker.weaponDir * attackerStats.angularSpeed;
            const bladePointVx = attacker.vx - omega * ry;
            const bladePointVy = attacker.vy + omega * rx;
            const relVx = bladePointVx - target.vx;
            const relVy = bladePointVy - target.vy;
            const closingSpeed = Math.max(0, relVx * normal.x + relVy * normal.y);

            candidate = {
              attacker: attacker.id,
              target: target.id,
              bladeIndex,
              point: res.closest,
              normal,
              closingSpeed,
            };
          }
        } else if (res.distSq >= rearmDistSq) {
          attacker.bladeBodyLatched[bladeIndex] = false;
        }
      }
      return candidate;
    };

    const blueHit = evaluateAttack(blue, blueStats, red, localRedHitCooldown, clashingBlueBlades);
    const redHit = evaluateAttack(red, redStats, blue, localBlueHitCooldown, clashingRedBlades);

    if (blueHit) {
      bodyHits.push(blueHit);
      localRedHitCooldown = 1;
    }
    if (redHit) {
      bodyHits.push(redHit);
      localBlueHitCooldown = 1;
    }
  }

  return {
    clashes,
    bodyHits,
    recoveries,
    clashCooldownTriggered,
    bodyCollided,
    wallCollided,
  };
}

export function computeKnockbackSpeed(closingSpeed: number, physics: PhysicsConfig): number {
  const ratio = clamp(closingSpeed / Math.max(1, physics.strongHitClosingSpeed * 1.35), 0, 1);
  return physics.knockbackMin + (physics.knockbackMax - physics.knockbackMin) * ratio;
}
