import { describe, expect, it } from 'vitest';
import { resolveSimulationConfig } from '../../src/config/defaults.ts';
import { DeterministicGameEngine, runHeadlessMatch } from '../../src/core/gameEngine.ts';
import type { GameEvent } from '../../src/types/contracts.ts';

describe('Gameplay Rules, Rage, Orbs, Modes & Terminal Semantics', () => {
  it('completes by KO with zero time limit and preserves score/finite invariants', () => {
    const cfg = resolveSimulationConfig({ seed: 'rules-invariant-1', mode: 'standard' });
    const engine = new DeterministicGameEngine(cfg);
    const allEvents: GameEvent[] = [];

    for (let i = 0; i < 20000; i++) {
      const evs = engine.tick();
      allEvents.push(...evs);
      const snap = engine.snapshot();
      for (const f of snap.fighters) {
        expect(Number.isFinite(f.position.x)).toBe(true);
        expect(Number.isFinite(f.position.y)).toBe(true);
        expect(Number.isFinite(f.velocity.x)).toBe(true);
        expect(Number.isFinite(f.velocity.y)).toBe(true);
        expect(Number.isFinite(f.weaponAngle)).toBe(true);
        expect(f.score).toBeGreaterThanOrEqual(0);
        expect(f.score).toBeLessThanOrEqual(cfg.startingPoints);
      }
      if (snap.phase === 'FINISHED') break;
    }

    const finalSnap = engine.snapshot();
    expect(finalSnap.phase).toBe('FINISHED');
    expect(finalSnap.outcome?.reason).toBe('ko');
    expect(finalSnap.outcome?.winner).not.toBeNull();
    const finishedEvents = allEvents.filter((e) => e.type === 'match_finished');
    expect(finishedEvents).toHaveLength(1);
    const finalHitEvents = allEvents.filter((e) => e.type === 'final_hit');
    expect(finalHitEvents).toHaveLength(1);
    // Tick after finished emits zero events
    expect(engine.tick()).toHaveLength(0);
    engine.dispose();
  });

  it('enforces Rage persistence even if healed back above threshold', () => {
    // Run across deterministic seeds to verify rage invariants across any match that triggers Rage
    let foundRage = false;
    for (let i = 0; i < 60; i++) {
      const cfg = resolveSimulationConfig({ seed: `rage-check-${i}` });
      const engine = new DeterministicGameEngine(cfg);
      const announced = new Set<string>();

      for (let t = 0; t < 20000; t++) {
        const evs = engine.tick();
        for (const ev of evs) {
          if (ev.type === 'rage_entered') {
            foundRage = true;
            expect(ev.score).toBeGreaterThanOrEqual(1);
            expect(ev.score).toBeLessThanOrEqual(5);
            expect(announced.has(ev.fighter)).toBe(false);
            announced.add(ev.fighter);
          }
        }
        const snap = engine.snapshot();
        for (const f of snap.fighters) {
          if (announced.has(f.id) && snap.phase === 'RUNNING') {
            expect(f.rageActive).toBe(true);
          }
        }
        if (snap.phase === 'FINISHED') break;
      }
      engine.dispose();
    }
    expect(foundRage).toBe(true);
  });

  it('supports timeout and draw outcomes deterministically without faking KO', () => {
    // Very short hard deadline forces timeout/draw deterministically
    const cfg = resolveSimulationConfig({
      seed: 'timeout-fixture-1',
      pacingOverrides: {
        hardDeadlineTicks: 30, // 0.25s timeout
      },
    });
    const m = runHeadlessMatch(cfg);
    expect(['timeout', 'draw']).toContain(m.outcome.reason);
    expect(m.durationSec).toBeCloseTo(0.25, 2);
  });

  it('applies Snowball growth caps without exceeding limits', () => {
    const cfg = resolveSimulationConfig({
      seed: 'snowball-cap-check',
      mode: 'snowball',
      startingPoints: 50,
    });
    const engine = new DeterministicGameEngine(cfg);
    for (let t = 0; t < 20000; t++) {
      engine.tick();
      const snap = engine.snapshot();
      for (const f of snap.fighters) {
        expect(f.bodyRadius).toBeLessThanOrEqual(cfg.physics.bodyRadius * 1.5 + 1e-6);
        expect(f.weaponReach).toBeLessThanOrEqual(cfg.physics.weaponReach * 1.8 + 1e-6);
      }
      if (snap.phase === 'FINISHED') break;
    }
    engine.dispose();
  });

  it('enforces zero draws and anti-sticking separation across 150 seeds', () => {
    for (let i = 0; i < 150; i++) {
      const cfg = resolveSimulationConfig({ seed: `anti-stick-${i}`, mode: 'standard' });
      const engine = new DeterministicGameEngine(cfg);
      let streak = 0;
      let maxStreak = 0;
      for (let t = 0; t < 20000; t++) {
        engine.tick();
        const s = engine.snapshot();
        const d = Math.hypot(
          s.fighters[0].position.x - s.fighters[1].position.x,
          s.fighters[0].position.y - s.fighters[1].position.y
        );
        if (d < 92) {
          streak += 1;
          if (streak > maxStreak) maxStreak = streak;
        } else {
          streak = 0;
        }
        if (s.phase === 'FINISHED') break;
      }
      const m = engine.metrics();
      expect(maxStreak).toBeLessThan(120); // Never glued together >= 1.0s
      expect(m.outcome.winner).not.toBeNull();
      expect(m.outcome.reason).toBe('ko');
      engine.dispose();
    }
  });

  it('Battle Royale shrinks arena earlier (at 7s) down to 200 wu', () => {
    const cfg = resolveSimulationConfig({
      seed: 'br-shrink-check',
      mode: 'battle-royale',
      startingPoints: 50,
    });
    const engine = new DeterministicGameEngine(cfg);
    let sawShrinkAt7s = false;
    for (let t = 0; t < 2600; t++) {
      const evs = engine.tick();
      for (const ev of evs) {
        if (ev.type === 'pressure_started' && ev.phase === 'shrink') {
          expect(ev.timeSec).toBeCloseTo(7.0, 2);
          sawShrinkAt7s = true;
        }
      }
      if (engine.snapshot().phase === 'FINISHED') break;
    }
    expect(sawShrinkAt7s).toBe(true);
    engine.dispose();
  });
});
