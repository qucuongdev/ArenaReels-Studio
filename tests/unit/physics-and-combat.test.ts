import { describe, expect, it } from 'vitest';
import { resolveSimulationConfig } from '../../src/config/defaults.ts';
import { createMutableFighter } from '../../src/entities/fighter.ts';
import {
  closestPointOnSegment,
  closestPointsBetweenSegments,
} from '../../src/physics/geometry.ts';
import {
  resolveDiskDiskAndWall,
  stepPhysicsSubsteps,
} from '../../src/physics/solver.ts';

describe('Physics Geometry & Substepped Collision', () => {
  it('handles zero-length and parallel segments without NaN', () => {
    const resZero = closestPointOnSegment({ x: 5, y: 5 }, { x: 2, y: 2 }, { x: 2, y: 2 });
    expect(Number.isFinite(resZero.distSq)).toBe(true);
    expect(resZero.distSq).toBeCloseTo(18, 6);

    const parallel = closestPointsBetweenSegments(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 4 },
      { x: 10, y: 4 }
    );
    expect(Number.isFinite(parallel.distSq)).toBe(true);
    expect(parallel.distSq).toBeCloseTo(16, 6);
  });

  it('separates exact coincident bodies symmetrically without NaN', () => {
    const cfg = resolveSimulationConfig({ seed: 'coincident' });
    const blue = createMutableFighter({
      id: 'blue',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      bodyRadius: 38,
      weaponAngle: 0,
      weaponDir: 1,
      weaponReach: 100,
      weaponThickness: 8,
      angularSpeed: 5,
      startingPoints: 20,
      swirlSign: 1,
      steerPhase: 0,
    });
    const red = createMutableFighter({
      id: 'red',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      bodyRadius: 38,
      weaponAngle: Math.PI,
      weaponDir: -1,
      weaponReach: 100,
      weaponThickness: 8,
      angularSpeed: 5,
      startingPoints: 20,
      swirlSign: -1,
      steerPhase: 0,
    });

    const rec = resolveDiskDiskAndWall(blue, red, 500, cfg.physics);
    expect(rec.recoveries.length).toBeGreaterThan(0);
    expect(rec.bodyCollided).toBe(true);
    expect(Number.isFinite(blue.x)).toBe(true);
    expect(Number.isFinite(red.x)).toBe(true);
    expect(Math.hypot(red.x - blue.x, red.y - blue.y)).toBeGreaterThanOrEqual(75.9);
  });

  it('registers exactly one body hit over 30 consecutive overlapping contact ticks (anti-spam latch)', () => {
    const cfg = resolveSimulationConfig({ seed: 'anti-spam' });
    // Blue blade overlaps Red body continuously with zero movement/rotation
    const blue = createMutableFighter({
      id: 'blue',
      x: -50,
      y: 0,
      vx: 0,
      vy: 0,
      bodyRadius: 38,
      weaponAngle: 0,
      weaponDir: 1,
      weaponReach: 100,
      weaponThickness: 8,
      angularSpeed: 0,
      startingPoints: 20,
      swirlSign: 1,
      steerPhase: 0,
    });
    const red = createMutableFighter({
      id: 'red',
      x: 50,
      y: 0,
      vx: 0,
      vy: 0,
      bodyRadius: 38,
      weaponAngle: Math.PI / 2,
      weaponDir: 1,
      weaponReach: 100,
      weaponThickness: 8,
      angularSpeed: 0,
      startingPoints: 20,
      swirlSign: -1,
      steerPhase: 0,
    });

    const clashLatched: [boolean, boolean, boolean, boolean] = [false, false, false, false];
    let totalHits = 0;

    for (let t = 0; t < 30; t++) {
      const res = stepPhysicsSubsteps({
        blue,
        red,
        blueStats: { moveMaxSpeed: 760, angularSpeed: 0 },
        redStats: { moveMaxSpeed: 760, angularSpeed: 0 },
        dt: 1 / 120,
        arenaRadius: 500,
        physics: cfg.physics,
        clashCooldownTicks: 0,
        clashLatchedPairs: clashLatched,
        allowCombat: true,
      });
      totalHits += res.bodyHits.length;
    }

    expect(totalHits).toBe(1);
  });

  it('reverses both blades once per clash encounter while overlap persists', () => {
    const cfg = resolveSimulationConfig({ seed: 'clash-latch' });
    const blue = createMutableFighter({
      id: 'blue',
      x: -100,
      y: 0,
      vx: 0,
      vy: 0,
      bodyRadius: 38,
      weaponAngle: 0,
      weaponDir: 1,
      weaponReach: 100,
      weaponThickness: 8,
      angularSpeed: 0,
      startingPoints: 20,
      swirlSign: 1,
      steerPhase: 0,
    });
    const red = createMutableFighter({
      id: 'red',
      x: 100,
      y: 0,
      vx: 0,
      vy: 0,
      bodyRadius: 38,
      weaponAngle: Math.PI,
      weaponDir: -1,
      weaponReach: 100,
      weaponThickness: 8,
      angularSpeed: 0,
      startingPoints: 20,
      swirlSign: -1,
      steerPhase: 0,
    });

    const clashLatched: [boolean, boolean, boolean, boolean] = [false, false, false, false];
    let totalClashes = 0;

    for (let t = 0; t < 20; t++) {
      const res = stepPhysicsSubsteps({
        blue,
        red,
        blueStats: { moveMaxSpeed: 760, angularSpeed: 0 },
        redStats: { moveMaxSpeed: 760, angularSpeed: 0 },
        dt: 1 / 120,
        arenaRadius: 500,
        physics: cfg.physics,
        clashCooldownTicks: 0,
        clashLatchedPairs: clashLatched,
        allowCombat: true,
      });
      totalClashes += res.clashes.length;
    }

    expect(totalClashes).toBe(1);
    expect(blue.weaponDir).toBe(-1);
    expect(red.weaponDir).toBe(1);
  });

  it('prevents high-speed angular/linear blade tunneling via adaptive substeps', () => {
    const cfg = resolveSimulationConfig({ seed: 'no-tunnel' });
    // Blue blade sweeps across Red at max angular speed (12 rad/s) and high translational speed
    const blue = createMutableFighter({
      id: 'blue',
      x: -85,
      y: 0,
      vx: 900,
      vy: 0,
      bodyRadius: 38,
      weaponAngle: -0.05,
      weaponDir: 1,
      weaponReach: 100,
      weaponThickness: 8,
      angularSpeed: 12,
      startingPoints: 20,
      swirlSign: 1,
      steerPhase: 0,
    });
    const red = createMutableFighter({
      id: 'red',
      x: 50,
      y: 20,
      vx: -600,
      vy: 0,
      bodyRadius: 38,
      weaponAngle: Math.PI / 2,
      weaponDir: 1,
      weaponReach: 100,
      weaponThickness: 8,
      angularSpeed: 12,
      startingPoints: 20,
      swirlSign: -1,
      steerPhase: 0,
    });

    const clashLatched: [boolean, boolean, boolean, boolean] = [false, false, false, false];
    let hitDetected = false;
    for (let t = 0; t < 10; t++) {
      const res = stepPhysicsSubsteps({
        blue,
        red,
        blueStats: { moveMaxSpeed: 1100, angularSpeed: 12 },
        redStats: { moveMaxSpeed: 1100, angularSpeed: 12 },
        dt: 1 / 120,
        arenaRadius: 500,
        physics: cfg.physics,
        clashCooldownTicks: 0,
        clashLatchedPairs: clashLatched,
        allowCombat: true,
      });
      if (res.bodyHits.some((h) => h.attacker === 'blue' && h.target === 'red')) {
        hitDetected = true;
        break;
      }
    }

    expect(hitDetected).toBe(true);
  });
});
