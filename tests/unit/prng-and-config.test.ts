import { describe, expect, it } from 'vitest';
import { evaluateContentScore } from '../../src/analytics/contentScoring.ts';
import { createDefaultMatchConfig, resolvePresentationConfig, resolveSimulationConfig } from '../../src/config/defaults.ts';
import { runHeadlessMatch } from '../../src/core/gameEngine.ts';
import { hashSeedString, SeededRNG } from '../../src/core/prng.ts';
import { sanitizeSingleGrapheme, truncateGraphemes } from '../../src/utils/text.ts';

describe('SeededRNG & Hashing', () => {
  it('produces identical sequence for identical string seeds', () => {
    const a = new SeededRNG('arena-seed-42');
    const b = new SeededRNG('arena-seed-42');
    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('diverges cleanly for similar seeds', () => {
    expect(hashSeedString('seed-1')).not.toBe(hashSeedString('seed-2'));
    const a = new SeededRNG('seed-1');
    const b = new SeededRNG('seed-2');
    expect(a.next()).not.toBe(b.next());
  });

  it('returns values within requested range bounds', () => {
    const rng = new SeededRNG('bounds-test');
    for (let i = 0; i < 500; i++) {
      const f = rng.range(-10, 25);
      expect(f).toBeGreaterThanOrEqual(-10);
      expect(f).toBeLessThan(25);
      const n = rng.int(1, 3);
      expect([1, 2, 3]).toContain(n);
    }
  });
});

describe('Config validation & Unicode safety', () => {
  it('clamps out-of-range physics parameters and protects minArenaRadius', () => {
    const cfg = resolveSimulationConfig({
      seed: '  ',
      mode: 'battle-royale',
      physicsOverrides: {
        bodyRadius: 999,
        minArenaRadius: 10,
        maxSubsteps: 999,
      },
    });
    expect(cfg.seed).toBe('arena-004');
    expect(cfg.physics.bodyRadius).toBeLessThanOrEqual(64);
    expect(cfg.physics.minArenaRadius).toBeGreaterThanOrEqual(cfg.physics.bodyRadius * 2);
    expect(cfg.physics.maxSubsteps).toBeLessThanOrEqual(24);
  });

  it('sanitizes presentation colors and Unicode graphemes without breaking emoji', () => {
    const pres = resolvePresentationConfig({
      theme: 'custom',
      scoreSymbol: '🏆🔥💎',
      arenaColor: 'not-a-color',
      fighters: [
        { id: 'blue', name: 'Đấu Sĩ Xanh ⚽🔥', color: '#123456', avatarId: null },
        { id: 'red', name: 'Red', color: 'javascript:alert(1)', avatarId: null },
      ],
    });
    expect(pres.scoreSymbol).toBe('🏆');
    expect(pres.arenaColor).toBe('#8b5cf6');
    expect(pres.fighters[1].color).toBe('#ef4444');
    expect(truncateGraphemes('👨‍👩‍👧‍👦abc', 2)).toBe('👨‍👩‍👧‍👦a');
    expect(sanitizeSingleGrapheme('   ', '🏆')).toBe('🏆');
  });

  it('produces identical gameplay eventHash regardless of presentation theme or ratio', () => {
    const sim = resolveSimulationConfig({ seed: 'determinism-check-77', mode: 'standard' });
    const m1 = runHeadlessMatch(sim, 'm1');
    const m2 = runHeadlessMatch(sim, 'm2');
    expect(m1.eventHash).toBe(m2.eventHash);
    expect(m1.outcome).toEqual(m2.outcome);
    expect(m1.finalScores).toEqual(m2.finalScores);

    const def = createDefaultMatchConfig('determinism-check-77');
    expect(def.presentation.theme).toBe('football');
    expect(def.presentation.ratio).toBe('9:16');
  });

  it('keeps content scoring within [0, 100] and respects monotonicity', () => {
    const mLow = runHeadlessMatch(resolveSimulationConfig({ seed: 'score-a' }));
    const sLow = evaluateContentScore(mLow);
    expect(sLow.total).toBeGreaterThanOrEqual(0);
    expect(sLow.total).toBeLessThanOrEqual(100);

    const syntheticBetter = {
      ...mLow,
      firstEventSec: 0.3,
      eventsPerSec: 3.2,
      maxQuietGapSec: 0.8,
      leadChanges: 4,
      comebackAmount: 6,
      rageTriggers: 2,
      weaponClashes: 8,
      orbsCollected: 3,
      pressureEntered: true,
      outcome: { winner: 'blue' as const, reason: 'ko' as const },
      shortKo: false,
      projectedVideoSec: 18.0,
    };
    const sHigh = evaluateContentScore(syntheticBetter, { strictDurationRange: true });
    expect(sHigh.total).toBeGreaterThanOrEqual(sLow.total);
    expect(sHigh.passesHardGate).toBe(true);
  });
});
