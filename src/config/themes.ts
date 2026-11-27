import type { ThemeId, WeaponVisualStyle } from '../types/contracts.ts';

export interface ThemePalette {
  readonly bgTop: string;
  readonly bgBottom: string;
  readonly bgAccent: string;
  readonly arenaFill: string;
  readonly arenaRing: string;
  readonly arenaGlow: string;
  readonly pressureRing: string;
  readonly hudBg: string;
  readonly hudBorder: string;
  readonly hudText: string;
  readonly hudMuted: string;
  readonly sparkCore: string;
  readonly sparkAccent: string;
}

export interface ThemeDefinition {
  readonly id: ThemeId;
  readonly label: string;
  readonly shortLabel: string;
  readonly badgeIcon: string;
  readonly defaultTitle: string;
  readonly defaultHook: string;
  readonly scoreSymbol: string;
  readonly scoreVectorKind: 'trophy' | 'heart' | 'gem' | 'custom';
  readonly defaultWeaponStyle: WeaponVisualStyle;
  readonly defaultArenaColor: string;
  readonly palette: ThemePalette;
  readonly hooks: readonly string[];
}

export const THEMES: Readonly<Record<ThemeId, ThemeDefinition>> = {
  football: {
    id: 'football',
    label: 'Football Arena',
    shortLabel: 'Football',
    badgeIcon: '⚽',
    defaultTitle: 'CHAMPIONS SHOWDOWN',
    defaultHook: 'WHO IS THE CHAMPION?',
    scoreSymbol: '🏆',
    scoreVectorKind: 'trophy',
    defaultWeaponStyle: 'energy-sword',
    defaultArenaColor: '#fbbf24',
    palette: {
      bgTop: '#071b14',
      bgBottom: '#030d09',
      bgAccent: '#134e35',
      arenaFill: '#0b2c1f',
      arenaRing: '#fbbf24',
      arenaGlow: 'rgba(251, 191, 36, 0.35)',
      pressureRing: '#f97316',
      hudBg: 'rgba(6, 17, 13, 0.86)',
      hudBorder: 'rgba(251, 191, 36, 0.32)',
      hudText: '#f8fafc',
      hudMuted: '#cbd5e1',
      sparkCore: '#fef08a',
      sparkAccent: '#f59e0b',
    },
    hooks: [
      'WHO IS THE CHAMPION?',
      'AI SẼ TRỤ LẠI?',
      '20 ĐIỂM. 1 NGƯỜI THẮNG?',
      '{BLUE} vs {RED}',
    ],
  },
  multiverse: {
    id: 'multiverse',
    label: 'Multiverse Battle',
    shortLabel: 'Multiverse',
    badgeIcon: '🌌',
    defaultTitle: 'MULTIVERSE CLASH',
    defaultHook: 'WHO WILL SURVIVE?',
    scoreSymbol: '❤️',
    scoreVectorKind: 'heart',
    defaultWeaponStyle: 'lightsaber',
    defaultArenaColor: '#a855f7',
    palette: {
      bgTop: '#120826',
      bgBottom: '#05020d',
      bgAccent: '#4c1d95',
      arenaFill: '#0e0720',
      arenaRing: '#c084fc',
      arenaGlow: 'rgba(168, 85, 247, 0.4)',
      pressureRing: '#f43f5e',
      hudBg: 'rgba(13, 7, 29, 0.88)',
      hudBorder: 'rgba(192, 132, 252, 0.36)',
      hudText: '#f8fafc',
      hudMuted: '#c4b5fd',
      sparkCore: '#fdf4ff',
      sparkAccent: '#e879f9',
    },
    hooks: [
      'WHO WILL SURVIVE?',
      '20 ĐIỂM. 1 NGƯỜI THẮNG?',
      '{BLUE} vs {RED}',
    ],
  },
  tech: {
    id: 'tech',
    label: 'Tech Clash',
    shortLabel: 'Tech',
    badgeIcon: '⚡',
    defaultTitle: 'CYBER CORE DUEL',
    defaultHook: 'WHICH SIDE WINS?',
    scoreSymbol: '💎',
    scoreVectorKind: 'gem',
    defaultWeaponStyle: 'laser-blade',
    defaultArenaColor: '#22d3ee',
    palette: {
      bgTop: '#07131f',
      bgBottom: '#03070e',
      bgAccent: '#0e7490',
      arenaFill: '#081726',
      arenaRing: '#22d3ee',
      arenaGlow: 'rgba(34, 211, 238, 0.38)',
      pressureRing: '#ec4899',
      hudBg: 'rgba(7, 17, 29, 0.88)',
      hudBorder: 'rgba(34, 211, 238, 0.35)',
      hudText: '#f8fafc',
      hudMuted: '#94a3b8',
      sparkCore: '#ecfeff',
      sparkAccent: '#22d3ee',
    },
    hooks: [
      'WHICH SIDE WINS?',
      'AI SẼ TRỤ LẠI?',
      '{BLUE} vs {RED}',
    ],
  },
  custom: {
    id: 'custom',
    label: 'Custom Studio',
    shortLabel: 'Custom',
    badgeIcon: '✦',
    defaultTitle: 'ARENA DUEL',
    defaultHook: 'AI SẼ TRỤ LẠI?',
    scoreSymbol: '🔥',
    scoreVectorKind: 'custom',
    defaultWeaponStyle: 'studio-blade',
    defaultArenaColor: '#8b5cf6',
    palette: {
      bgTop: '#11131a',
      bgBottom: '#07080c',
      bgAccent: '#2e1065',
      arenaFill: '#12151f',
      arenaRing: '#8b5cf6',
      arenaGlow: 'rgba(139, 92, 246, 0.35)',
      pressureRing: '#f97316',
      hudBg: 'rgba(15, 17, 24, 0.88)',
      hudBorder: 'rgba(139, 92, 246, 0.36)',
      hudText: '#f8fafc',
      hudMuted: '#94a3b8',
      sparkCore: '#f8fafc',
      sparkAccent: '#a78bfa',
    },
    hooks: [
      'AI SẼ TRỤ LẠI?',
      '20 ĐIỂM. 1 NGƯỜI THẮNG?',
      '{BLUE} vs {RED}',
    ],
  },
};

export function getThemeDefinition(themeId: ThemeId): ThemeDefinition {
  return THEMES[themeId];
}
