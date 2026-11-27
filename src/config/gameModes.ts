import type { ModeId, PacingConfig, PhysicsConfig, RulesConfig } from '../types/contracts.ts';

export interface GameModeProfile {
  readonly id: ModeId;
  readonly label: string;
  readonly description: string;
  readonly pacingOverrides: Partial<PacingConfig>;
  readonly physicsOverrides: Partial<PhysicsConfig>;
  readonly rulesOverrides: Partial<RulesConfig>;
}

export const GAME_MODES: Readonly<Record<ModeId, GameModeProfile>> = {
  standard: {
    id: 'standard',
    label: 'Standard',
    description: 'Classic 1v1 duel. Rage at 5, Chaos Orbs every 4s, shrink starts at 11s.',
    pacingOverrides: {
      shrinkStartTicks: 11 * 120,
      shrinkEndTicks: 16 * 120,
      suddenDeathStartTicks: 14 * 120,
    },
    physicsOverrides: {
      minArenaRadius: 240,
    },
    rulesOverrides: {},
  },
  'battle-royale': {
    id: 'battle-royale',
    label: 'Battle Royale',
    description: 'Early & tighter ring pressure from 7s down to 200 wu.',
    pacingOverrides: {
      shrinkStartTicks: 7 * 120,
      shrinkEndTicks: 14 * 120,
      suddenDeathStartTicks: 12 * 120,
    },
    physicsOverrides: {
      minArenaRadius: 200,
    },
    rulesOverrides: {},
  },
  snowball: {
    id: 'snowball',
    label: 'Snowball',
    description: 'Each hit grows attacker body (+2%) & blade reach (+3%) up to caps.',
    pacingOverrides: {
      shrinkStartTicks: 11 * 120,
      shrinkEndTicks: 16 * 120,
      suddenDeathStartTicks: 14 * 120,
    },
    physicsOverrides: {
      minArenaRadius: 240,
    },
    rulesOverrides: {
      snowballBodyGrowthPerHit: 0.02,
      snowballReachGrowthPerHit: 0.03,
      snowballBodyCapMult: 1.5,
      snowballReachGrowthCapMult: 1.5,
      totalReachCapMult: 1.8,
    },
  },
};

export function getGameModeProfile(mode: ModeId): GameModeProfile {
  return GAME_MODES[mode];
}
