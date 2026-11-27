import { describe, expect, it } from 'vitest';
import { ASPECT_RATIOS, computeViewportTransform } from '../../src/config/aspectRatios.ts';
import { resolveSimulationConfig } from '../../src/config/defaults.ts';
import { DeterministicGameEngine, runHeadlessMatch } from '../../src/core/gameEngine.ts';
import type { GameEvent } from '../../src/types/contracts.ts';
import { MAX_AVATAR_BYTES, validateAvatarFileMeta } from '../../src/studio/avatarLoader.ts';
import {
  areFighterColorsSimilar,
  createDefaultStudioState,
  sanitizeStudioState,
  STUDIO_CONFIG_SCHEMA_VERSION,
} from '../../src/studio/configStorage.ts';

describe('M2 Studio Controls, Avatars, Ratios & Modes', () => {
  it('validates local avatar file metadata safely (rejects SVG, GIF, empty, >10MB)', () => {
    expect(validateAvatarFileMeta({ name: 'badge.png', type: 'image/png', size: 1024 })).toBeNull();
    expect(validateAvatarFileMeta({ name: 'photo.jpg', type: 'image/jpeg', size: 2048 })).toBeNull();
    expect(validateAvatarFileMeta({ name: 'pic.webp', type: 'image/webp', size: 4096 })).toBeNull();

    expect(validateAvatarFileMeta({ name: 'xss.svg', type: 'image/svg+xml', size: 512 })).not.toBeNull();
    expect(validateAvatarFileMeta({ name: 'anim.gif', type: 'image/gif', size: 512 })).not.toBeNull();
    expect(validateAvatarFileMeta({ name: 'empty.png', type: 'image/png', size: 0 })).not.toBeNull();
    expect(
      validateAvatarFileMeta({
        name: 'huge.png',
        type: 'image/png',
        size: MAX_AVATAR_BYTES + 1,
      })
    ).not.toBeNull();
  });

  it('sanitizes persisted studio config against malformed JSON and schema mismatch', () => {
    const def = createDefaultStudioState();
    expect(sanitizeStudioState(null)).toEqual(def);
    expect(sanitizeStudioState({ schemaVersion: 999 })).toEqual(def);

    const valid = sanitizeStudioState({
      schemaVersion: STUDIO_CONFIG_SCHEMA_VERSION,
      theme: 'custom',
      mode: 'snowball',
      ratio: '16:9',
      quality: 'compatibility',
      speedMultiplier: 1.5,
      enableOrbs: false,
      enableArenaShrink: false,
      enableSpeedBoost: false,
      seed: 'custom-seed-7',
      blueColor: '#112233',
      redColor: 'bad-color',
      themeDrafts: {
        custom: {
          title: 'MY ARENA',
          hook: 'WHO WINS?',
          arenaColor: '#00ff88',
          scoreSymbol: '🔥💎',
          weaponStyle: 'lightsaber',
          startingPoints: 50,
        },
      },
    });

    expect(valid.theme).toBe('custom');
    expect(valid.mode).toBe('snowball');
    expect(valid.ratio).toBe('16:9');
    expect(valid.quality).toBe('compatibility');
    expect(valid.speedMultiplier).toBe(1.5);
    expect(valid.enableOrbs).toBe(false);
    expect(valid.enableArenaShrink).toBe(false);
    expect(valid.enableSpeedBoost).toBe(false);
    expect(def.enableOrbs).toBe(true);
    expect(def.enableArenaShrink).toBe(true);
    expect(def.enableSpeedBoost).toBe(true);
    expect(valid.redColor).toBe('#ef4444');
    expect(valid.themeDrafts.custom.scoreSymbol).toBe('🔥');
    expect(valid.themeDrafts.custom.startingPoints).toBe(50);
  });

  it('detects overly similar fighter colors', () => {
    expect(areFighterColorsSimilar('#3b82f6', '#3c85f5')).toBe(true);
    expect(areFighterColorsSimilar('#3b82f6', '#ef4444')).toBe(false);
  });

  it('computes uniform non-stretched viewport transforms for all 3 aspect ratios', () => {
    expect(ASPECT_RATIOS['9:16'].width).toBe(1080);
    expect(ASPECT_RATIOS['9:16'].height).toBe(1920);
    expect(ASPECT_RATIOS['16:9'].width).toBe(1920);
    expect(ASPECT_RATIOS['16:9'].height).toBe(1080);
    expect(ASPECT_RATIOS['1:1'].width).toBe(1080);
    expect(ASPECT_RATIOS['1:1'].height).toBe(1080);

    for (const r of ['9:16', '16:9', '1:1'] as const) {
      const vp = computeViewportTransform(r, 500);
      expect(vp.scale).toBeGreaterThan(0);
      expect(vp.safeRight).toBeGreaterThan(vp.safeLeft);
      expect(vp.safeBottom).toBeGreaterThan(vp.safeTop);
    }
  });

  it('clamps speedMultiplier to [0.5, 2.0] and stays deterministic', () => {
    const fast = resolveSimulationConfig({ seed: 'spd-1', physicsOverrides: { speedMultiplier: 9.9 } });
    const slow = resolveSimulationConfig({ seed: 'spd-1', physicsOverrides: { speedMultiplier: 0.1 } });
    expect(fast.physics.speedMultiplier).toBe(2.0);
    expect(slow.physics.speedMultiplier).toBe(0.5);
    expect(runHeadlessMatch(fast).eventHash).toBe(runHeadlessMatch(fast).eventHash);
  });

  it('runs Battle Royale and Snowball deterministically across 10/20/50 point counts', () => {
    for (const mode of ['standard', 'battle-royale', 'snowball'] as const) {
      for (const pts of [10, 20, 50] as const) {
        const cfg = resolveSimulationConfig({ seed: `m2-${mode}-${pts}`, mode, startingPoints: pts });
        const m1 = runHeadlessMatch(cfg, 'a');
        const m2 = runHeadlessMatch(cfg, 'b');
        expect(m1.eventHash).toBe(m2.eventHash);
        expect(m1.outcome.reason).toBe('ko');
        expect(m1.outcome.winner).not.toBeNull();
      }
    }
  });

  it('disables Orbs, Arena Shrink, and Mid-Game Speed-Up cleanly when toggled off', () => {
    const cfg = resolveSimulationConfig({
      seed: 'normal-rules-off-1',
      mode: 'standard',
      startingPoints: 10,
      rulesOverrides: {
        enableOrbs: false,
        enableArenaShrink: false,
        enableSpeedBoost: false,
      },
    });
    const engine = new DeterministicGameEngine(cfg);
    const events: GameEvent[] = [];
    for (let t = 0; t < 30000; t++) {
      events.push(...engine.tick());
      const snap = engine.snapshot();
      expect(snap.arenaRadius).toBe(cfg.physics.arenaRadius);
      for (const f of snap.fighters) {
        expect(Math.abs(f.angularSpeed)).toBeLessThanOrEqual(cfg.physics.baseAngularSpeed + 1e-6);
      }
      if (snap.phase === 'FINISHED') break;
    }
    expect(events.some((e) => e.type === 'orb_spawned')).toBe(false);
    expect(events.some((e) => e.type === 'pressure_started')).toBe(false);
    const snap = engine.snapshot();
    expect(snap.phase).toBe('FINISHED');
    expect(snap.outcome?.reason).toBe('ko');
    engine.dispose();
  });
});
