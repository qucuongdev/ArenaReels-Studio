import type {
  AspectRatio,
  FighterPresentation,
  MatchConfig,
  ModeId,
  PacingConfig,
  PhysicsConfig,
  PresentationConfig,
  QualityPreset,
  RulesConfig,
  SimulationConfig,
  StartingPoints,
  ThemeId,
} from '../types/contracts.ts';
import { clamp } from '../utils/math.ts';
import { sanitizeSingleGrapheme, truncateGraphemes } from '../utils/text.ts';
import { getGameModeProfile } from './gameModes.ts';
import { getThemeDefinition } from './themes.ts';

export const ENGINE_SCHEMA_VERSION = 1;
export const ENGINE_VERSION = '0.1.0';
export const FIXED_HZ = 120;

export const DEFAULT_PACING_CONFIG: PacingConfig = {
  fixedHz: FIXED_HZ,
  hardDeadlineTicks: 0, // 0 = no time limit; play until KO
  finalCinematicTicks: Math.round(0.75 * FIXED_HZ), // 90 ticks (0.75s)
  finalSlowMoScale: 0.3,
  timeoutTransitionTicks: Math.round(0.35 * FIXED_HZ), // 42 ticks
  resultHoldTicks: Math.round(1.5 * FIXED_HZ), // 180 ticks (1.5s)
  orbSpawnTicks: [4 * FIXED_HZ, 8 * FIXED_HZ, 12 * FIXED_HZ],
  orbTtlTicks: Math.round(3.5 * FIXED_HZ), // 420 ticks (3.5s)
  shrinkStartTicks: 11 * FIXED_HZ,
  shrinkEndTicks: 16 * FIXED_HZ,
  suddenDeathStartTicks: 14 * FIXED_HZ,
  comboWindowTicks: Math.round(1.2 * FIXED_HZ), // 144 ticks
  hitStopTicks: 5, // ~42ms at 120Hz
  hitStopCooldownTicks: 36, // 300ms
  hitStopBudgetTicks: 60, // 0.5s/match
  hitCooldownTicks: 10, // ~83ms
  clashCooldownTicks: 28, // ~233ms prevents continuous blade ping-pong
};

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  bodyRadius: 38,
  arenaRadius: 500,
  minArenaRadius: 240,
  initialSpawnMinDist: 150,
  initialSpawnMaxDist: 168,
  initialMoveSpeed: 340,
  baseMoveSpeed: 320,
  maxMoveSpeed: 620,
  suddenDeathSpeedMult: 1.38,
  steeringSeekWeight: 0,
  steeringTangentWeight: 0,
  steeringNoiseAmplitude: 0.35,
  weaponOffset: 4,
  weaponReach: 116,
  weaponThickness: 8,
  baseAngularSpeed: 5.2,
  maxAngularSpeed: 12.0,
  bodyRestitution: 0.96,
  wallRestitution: 0.98,
  minBodyBounceSpeed: 350,
  separationTicks: 0,
  knockbackMin: 150,
  knockbackMax: 220,
  strongHitClosingSpeed: 340,
  rearmSeparationMargin: 8,
  clashRearmSeparationMargin: 6,
  maxSubsteps: 12,
  minBodyGap: 20,
  speedMultiplier: 1.0,
};

export const DEFAULT_RULES_CONFIG: RulesConfig = {
  enableOrbs: true,
  enableArenaShrink: true,
  enableSpeedBoost: true,
  rageThreshold: 5,
  rageSpeedMult: 1.5,
  rageAngularMult: 1.5,
  rageReachMult: 1.2,
  twinBladeDurationTicks: 4 * FIXED_HZ,
  overdriveDurationTicks: 3 * FIXED_HZ,
  overdriveAngularMult: 1.6,
  healAmount: 2,
  snowballBodyGrowthPerHit: 0.02,
  snowballReachGrowthPerHit: 0.03,
  snowballBodyCapMult: 1.5,
  snowballReachGrowthCapMult: 1.5,
  totalReachCapMult: 1.8,
};

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function validateHexColor(color: string, fallback: string): string {
  const trimmed = color.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export function resolveSimulationConfig(input: {
  seed?: string;
  mode?: ModeId;
  startingPoints?: StartingPoints;
  pacingOverrides?: Partial<PacingConfig>;
  physicsOverrides?: Partial<PhysicsConfig>;
  rulesOverrides?: Partial<RulesConfig>;
}): SimulationConfig {
  const mode: ModeId = input.mode ?? 'standard';
  const modeProfile = getGameModeProfile(mode);

  const startingPoints: StartingPoints =
    mode === 'standard'
      ? 20
      : input.startingPoints === 10 || input.startingPoints === 20 || input.startingPoints === 50
        ? input.startingPoints
        : 20;

  // Custom startingPoints can also be overridden explicitly for test/custom setups
  const finalStartingPoints: StartingPoints =
    input.startingPoints === 10 || input.startingPoints === 20 || input.startingPoints === 50
      ? input.startingPoints
      : startingPoints;

  const seed = (input.seed ?? 'arena-004').trim() || 'arena-004';

  const pacing: PacingConfig = {
    ...DEFAULT_PACING_CONFIG,
    ...modeProfile.pacingOverrides,
    ...input.pacingOverrides,
    fixedHz: FIXED_HZ,
  };

  const rawPhysics: PhysicsConfig = {
    ...DEFAULT_PHYSICS_CONFIG,
    ...modeProfile.physicsOverrides,
    ...input.physicsOverrides,
  };

  const rules: RulesConfig = {
    ...DEFAULT_RULES_CONFIG,
    ...modeProfile.rulesOverrides,
    ...input.rulesOverrides,
  };

  const maxBodyRadius =
    mode === 'snowball'
      ? rawPhysics.bodyRadius * rules.snowballBodyCapMult
      : rawPhysics.bodyRadius;
  const minimumSafeArenaRadius = Math.ceil(maxBodyRadius * 2 + rawPhysics.minBodyGap + 16);

  const physics: PhysicsConfig = {
    ...rawPhysics,
    bodyRadius: clamp(rawPhysics.bodyRadius, 18, 64),
    arenaRadius: clamp(rawPhysics.arenaRadius, 260, 800),
    minArenaRadius: clamp(rawPhysics.minArenaRadius, minimumSafeArenaRadius, rawPhysics.arenaRadius),
    initialSpawnMinDist: clamp(rawPhysics.initialSpawnMinDist, 80, 300),
    initialSpawnMaxDist: clamp(
      rawPhysics.initialSpawnMaxDist,
      rawPhysics.initialSpawnMinDist,
      360
    ),
    initialMoveSpeed: clamp(rawPhysics.initialMoveSpeed, 150, 900),
    baseMoveSpeed: clamp(rawPhysics.baseMoveSpeed, 120, 800),
    maxMoveSpeed: clamp(rawPhysics.maxMoveSpeed, 300, 1400),
    weaponOffset: clamp(rawPhysics.weaponOffset, 0, 20),
    weaponReach: clamp(rawPhysics.weaponReach, 40, 200),
    weaponThickness: clamp(rawPhysics.weaponThickness, 3, 20),
    baseAngularSpeed: clamp(rawPhysics.baseAngularSpeed, 1.5, 12),
    maxAngularSpeed: clamp(rawPhysics.maxAngularSpeed, 4, 18),
    bodyRestitution: clamp(rawPhysics.bodyRestitution, 0.2, 1.0),
    wallRestitution: clamp(rawPhysics.wallRestitution, 0.2, 1.0),
    knockbackMin: clamp(rawPhysics.knockbackMin, 40, 400),
    knockbackMax: clamp(rawPhysics.knockbackMax, rawPhysics.knockbackMin, 600),
    maxSubsteps: Math.round(clamp(rawPhysics.maxSubsteps, 1, 24)),
    speedMultiplier: clamp(rawPhysics.speedMultiplier, 0.5, 2.0),
  };

  return {
    schemaVersion: ENGINE_SCHEMA_VERSION,
    engineVersion: ENGINE_VERSION,
    seed,
    mode,
    startingPoints: finalStartingPoints,
    pacing,
    physics,
    rules,
  };
}

export function resolvePresentationConfig(
  input: Partial<PresentationConfig> = {}
): PresentationConfig {
  const theme: ThemeId = input.theme ?? 'football';
  const themeDef = getThemeDefinition(theme);
  const ratio: AspectRatio = input.ratio ?? '9:16';
  const quality: QualityPreset = input.quality ?? 'high';

  const defaultBlue: FighterPresentation = {
    id: 'blue',
    name: 'AZURE KNIGHT',
    color: '#3b82f6',
    avatarId: null,
  };
  const defaultRed: FighterPresentation = {
    id: 'red',
    name: 'CRIMSON BLADE',
    color: '#ef4444',
    avatarId: null,
  };

  const inBlue = input.fighters?.[0];
  const inRed = input.fighters?.[1];

  const fighters: readonly [FighterPresentation, FighterPresentation] = [
    {
      id: 'blue',
      name: truncateGraphemes(inBlue?.name ?? defaultBlue.name, 24, defaultBlue.name),
      color: validateHexColor(inBlue?.color ?? defaultBlue.color, defaultBlue.color),
      avatarId: inBlue?.avatarId ?? null,
    },
    {
      id: 'red',
      name: truncateGraphemes(inRed?.name ?? defaultRed.name, 24, defaultRed.name),
      color: validateHexColor(inRed?.color ?? defaultRed.color, defaultRed.color),
      avatarId: inRed?.avatarId ?? null,
    },
  ];

  return {
    theme,
    ratio,
    title: truncateGraphemes(input.title ?? themeDef.defaultTitle, 48, themeDef.defaultTitle),
    hook: truncateGraphemes(input.hook ?? themeDef.defaultHook, 48, themeDef.defaultHook),
    scoreSymbol: sanitizeSingleGrapheme(
      input.scoreSymbol ?? themeDef.scoreSymbol,
      themeDef.scoreSymbol
    ),
    arenaColor: validateHexColor(
      input.arenaColor ?? themeDef.defaultArenaColor,
      themeDef.defaultArenaColor
    ),
    weaponStyle: input.weaponStyle ?? themeDef.defaultWeaponStyle,
    fighters,
    quality,
    reducedEffects: Boolean(input.reducedEffects),
    showSafeZones: Boolean(input.showSafeZones),
    soundMonitorMuted: Boolean(input.soundMonitorMuted),
    monitorVolume: clamp(input.monitorVolume ?? 0.65, 0, 1),
    captureAudio: input.captureAudio ?? true,
    autoDownload: input.autoDownload ?? true,
    strictDurationRange: Boolean(input.strictDurationRange),
  };
}

export function createDefaultMatchConfig(seed = 'arena-004'): MatchConfig {
  return {
    simulation: resolveSimulationConfig({ seed, mode: 'standard', startingPoints: 20 }),
    presentation: resolvePresentationConfig({ theme: 'football', ratio: '9:16', quality: 'high' }),
  };
}
