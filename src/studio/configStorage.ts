import { resolvePresentationConfig, resolveSimulationConfig } from '../config/defaults.ts';
import { getThemeDefinition } from '../config/themes.ts';
import type {
  AspectRatio,
  ModeId,
  QualityPreset,
  StartingPoints,
  ThemeId,
  WeaponVisualStyle,
} from '../types/contracts.ts';

import { clamp } from '../utils/math.ts';

export const STUDIO_STORAGE_KEY = 'arenareels.studio.config.v4';
export const STUDIO_CONFIG_SCHEMA_VERSION = 4;

export interface ThemeDraft {
  title: string;
  hook: string;
  arenaColor: string;
  scoreSymbol: string;
  weaponStyle: WeaponVisualStyle;
  startingPoints: StartingPoints;
}

export interface PersistedStudioState {
  schemaVersion: number;
  seed: string;
  mode: ModeId;
  theme: ThemeId;
  ratio: AspectRatio;
  quality: QualityPreset;
  speedMultiplier: number;
  enableOrbs: boolean;
  enableArenaShrink: boolean;
  enableSpeedBoost: boolean;
  reducedEffects: boolean;
  showSafeZones: boolean;
  soundMonitorMuted: boolean;
  monitorVolume: number;
  autoDownload: boolean;
  strictDurationRange: boolean;
  blueName: string;
  blueColor: string;
  redName: string;
  redColor: string;
  themeDrafts: Record<ThemeId, ThemeDraft>;
}

export function createDefaultThemeDrafts(): Record<ThemeId, ThemeDraft> {
  const mk = (id: ThemeId): ThemeDraft => {
    const t = getThemeDefinition(id);
    return {
      title: t.defaultTitle,
      hook: t.defaultHook,
      arenaColor: t.defaultArenaColor,
      scoreSymbol: t.scoreSymbol,
      weaponStyle: t.defaultWeaponStyle,
      startingPoints: 20,
    };
  };
  return {
    football: mk('football'),
    multiverse: mk('multiverse'),
    tech: mk('tech'),
    custom: mk('custom'),
  };
}

export function createDefaultStudioState(): PersistedStudioState {
  return {
    schemaVersion: STUDIO_CONFIG_SCHEMA_VERSION,
    seed: 'arena-004',
    mode: 'standard',
    theme: 'football',
    ratio: '9:16',
    quality: 'high',
    speedMultiplier: 1.0,
    enableOrbs: true,
    enableArenaShrink: true,
    enableSpeedBoost: true,
    reducedEffects: false,
    showSafeZones: false,
    soundMonitorMuted: false,
    monitorVolume: 0.65,
    autoDownload: true,
    strictDurationRange: false,
    blueName: 'AZURE KNIGHT',
    blueColor: '#3b82f6',
    redName: 'CRIMSON BLADE',
    redColor: '#ef4444',
    themeDrafts: createDefaultThemeDrafts(),
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const VALID_THEMES = new Set<ThemeId>(['football', 'multiverse', 'tech', 'custom']);
const VALID_MODES = new Set<ModeId>(['standard', 'battle-royale', 'snowball']);
const VALID_RATIOS = new Set<AspectRatio>(['9:16', '16:9', '1:1']);
const VALID_QUALITY = new Set<QualityPreset>(['high', 'balanced', 'compatibility']);
const VALID_WEAPONS = new Set<WeaponVisualStyle>([
  'energy-sword',
  'lightsaber',
  'laser-blade',
  'studio-blade',
]);

export function sanitizeStudioState(raw: unknown): PersistedStudioState {
  const base = createDefaultStudioState();
  if (!isRecord(raw)) return base;
  if (raw['schemaVersion'] !== STUDIO_CONFIG_SCHEMA_VERSION) return base;

  const theme = VALID_THEMES.has(raw['theme'] as ThemeId)
    ? (raw['theme'] as ThemeId)
    : base.theme;
  const mode = VALID_MODES.has(raw['mode'] as ModeId) ? (raw['mode'] as ModeId) : base.mode;
  const ratio = VALID_RATIOS.has(raw['ratio'] as AspectRatio)
    ? (raw['ratio'] as AspectRatio)
    : base.ratio;
  const quality = VALID_QUALITY.has(raw['quality'] as QualityPreset)
    ? (raw['quality'] as QualityPreset)
    : base.quality;

  const drafts = createDefaultThemeDrafts();
  if (isRecord(raw['themeDrafts'])) {
    for (const tid of ['football', 'multiverse', 'tech', 'custom'] as const) {
      const rawDraft = raw['themeDrafts'][tid];
      if (!isRecord(rawDraft)) continue;
      const ptsRaw = rawDraft['startingPoints'];
      const pts: StartingPoints =
        tid === 'custom' && (ptsRaw === 10 || ptsRaw === 20 || ptsRaw === 50) ? ptsRaw : 20;
      const resolvedPres = resolvePresentationConfig({
        theme: tid,
        title: typeof rawDraft['title'] === 'string' ? rawDraft['title'] : undefined,
        hook: typeof rawDraft['hook'] === 'string' ? rawDraft['hook'] : undefined,
        arenaColor:
          typeof rawDraft['arenaColor'] === 'string' ? rawDraft['arenaColor'] : undefined,
        scoreSymbol:
          typeof rawDraft['scoreSymbol'] === 'string' ? rawDraft['scoreSymbol'] : undefined,
        weaponStyle: VALID_WEAPONS.has(rawDraft['weaponStyle'] as WeaponVisualStyle)
          ? (rawDraft['weaponStyle'] as WeaponVisualStyle)
          : undefined,
      });
      drafts[tid] = {
        title: resolvedPres.title,
        hook: resolvedPres.hook,
        arenaColor: resolvedPres.arenaColor,
        scoreSymbol: resolvedPres.scoreSymbol,
        weaponStyle: resolvedPres.weaponStyle,
        startingPoints: pts,
      };
    }
  }

  const simCheck = resolveSimulationConfig({
    seed: typeof raw['seed'] === 'string' ? raw['seed'] : base.seed,
    mode,
  });
  const presCheck = resolvePresentationConfig({
    theme,
    ratio,
    quality,
    reducedEffects: Boolean(raw['reducedEffects']),
    showSafeZones: Boolean(raw['showSafeZones']),
    soundMonitorMuted: Boolean(raw['soundMonitorMuted']),
    monitorVolume:
      typeof raw['monitorVolume'] === 'number' ? raw['monitorVolume'] : base.monitorVolume,
    autoDownload:
      typeof raw['autoDownload'] === 'boolean' ? raw['autoDownload'] : base.autoDownload,
    strictDurationRange: Boolean(raw['strictDurationRange']),
    fighters: [
      {
        id: 'blue',
        name: typeof raw['blueName'] === 'string' ? raw['blueName'] : base.blueName,
        color: typeof raw['blueColor'] === 'string' ? raw['blueColor'] : base.blueColor,
        avatarId: null,
      },
      {
        id: 'red',
        name: typeof raw['redName'] === 'string' ? raw['redName'] : base.redName,
        color: typeof raw['redColor'] === 'string' ? raw['redColor'] : base.redColor,
        avatarId: null,
      },
    ],
  });

  return {
    schemaVersion: STUDIO_CONFIG_SCHEMA_VERSION,
    seed: simCheck.seed,
    mode,
    theme,
    ratio,
    quality,
    speedMultiplier:
      typeof raw['speedMultiplier'] === 'number'
        ? Math.round(clamp(raw['speedMultiplier'], 0.5, 2.0) * 10) / 10
        : base.speedMultiplier,
    enableOrbs: typeof raw['enableOrbs'] === 'boolean' ? raw['enableOrbs'] : base.enableOrbs,
    enableArenaShrink:
      typeof raw['enableArenaShrink'] === 'boolean'
        ? raw['enableArenaShrink']
        : base.enableArenaShrink,
    enableSpeedBoost:
      typeof raw['enableSpeedBoost'] === 'boolean'
        ? raw['enableSpeedBoost']
        : base.enableSpeedBoost,
    reducedEffects: presCheck.reducedEffects,
    showSafeZones: presCheck.showSafeZones,
    soundMonitorMuted: presCheck.soundMonitorMuted,
    monitorVolume: presCheck.monitorVolume,
    autoDownload: presCheck.autoDownload,
    strictDurationRange: presCheck.strictDurationRange,
    blueName: presCheck.fighters[0].name,
    blueColor: presCheck.fighters[0].color,
    redName: presCheck.fighters[1].name,
    redColor: presCheck.fighters[1].color,
    themeDrafts: drafts,
  };
}

export function loadPersistedStudioState(): PersistedStudioState {
  if (typeof localStorage === 'undefined') {
    return createDefaultStudioState();
  }
  try {
    const raw = localStorage.getItem(STUDIO_STORAGE_KEY);
    if (!raw) return createDefaultStudioState();
    return sanitizeStudioState(JSON.parse(raw));
  } catch {
    return createDefaultStudioState();
  }
}

export function savePersistedStudioState(state: PersistedStudioState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STUDIO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or private-mode errors gracefully
  }
}

export function clearPersistedStudioState(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(STUDIO_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors
  }
}

/** Simple RGB distance helper to warn if fighter colors are nearly indistinguishable */
export function areFighterColorsSimilar(hexA: string, hexB: string): boolean {
  const parse = (h: string): [number, number, number] => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
  ];
  if (!/^#[0-9a-fA-F]{6}$/.test(hexA) || !/^#[0-9a-fA-F]{6}$/.test(hexB)) return false;
  const [r1, g1, b1] = parse(hexA);
  const [r2, g2, b2] = parse(hexB);
  const dist = Math.hypot(r1 - r2, g1 - g2, b1 - b2);
  return dist < 75;
}
