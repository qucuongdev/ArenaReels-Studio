export type ThemeId = 'football' | 'multiverse' | 'tech' | 'custom';
export type ModeId = 'standard' | 'battle-royale' | 'snowball';
export type AspectRatio = '9:16' | '16:9' | '1:1';
export type FighterId = 'blue' | 'red';
export type QualityPreset = 'high' | 'balanced' | 'compatibility';
export type WeaponVisualStyle = 'energy-sword' | 'lightsaber' | 'laser-blade' | 'studio-blade';
export type OrbType = 'twin-blade' | 'overdrive' | 'heal';
export type StartingPoints = 10 | 20 | 50;

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface Outcome {
  readonly winner: FighterId | null;
  readonly reason: 'ko' | 'timeout' | 'draw';
}

export interface PacingConfig {
  readonly fixedHz: number;
  readonly hardDeadlineTicks: number;
  readonly finalCinematicTicks: number;
  readonly finalSlowMoScale: number;
  readonly timeoutTransitionTicks: number;
  readonly resultHoldTicks: number;
  readonly orbSpawnTicks: readonly number[];
  readonly orbTtlTicks: number;
  readonly shrinkStartTicks: number;
  readonly shrinkEndTicks: number;
  readonly suddenDeathStartTicks: number;
  readonly comboWindowTicks: number;
  readonly hitStopTicks: number;
  readonly hitStopCooldownTicks: number;
  readonly hitStopBudgetTicks: number;
  readonly hitCooldownTicks: number;
  readonly clashCooldownTicks: number;
}

export interface PhysicsConfig {
  readonly bodyRadius: number;
  readonly arenaRadius: number;
  readonly minArenaRadius: number;
  readonly initialSpawnMinDist: number;
  readonly initialSpawnMaxDist: number;
  readonly initialMoveSpeed: number;
  readonly baseMoveSpeed: number;
  readonly maxMoveSpeed: number;
  readonly suddenDeathSpeedMult: number;
  readonly steeringSeekWeight: number;
  readonly steeringTangentWeight: number;
  readonly steeringNoiseAmplitude: number;
  readonly weaponOffset: number;
  readonly weaponReach: number;
  readonly weaponThickness: number;
  readonly baseAngularSpeed: number;
  readonly maxAngularSpeed: number;
  readonly bodyRestitution: number;
  readonly wallRestitution: number;
  readonly minBodyBounceSpeed: number;
  readonly separationTicks: number;
  readonly knockbackMin: number;
  readonly knockbackMax: number;
  readonly strongHitClosingSpeed: number;
  readonly rearmSeparationMargin: number;
  readonly clashRearmSeparationMargin: number;
  readonly maxSubsteps: number;
  readonly minBodyGap: number;
  readonly speedMultiplier: number;
}

export interface RulesConfig {
  readonly enableOrbs: boolean;
  readonly enableArenaShrink: boolean;
  readonly enableSpeedBoost: boolean;
  readonly rageThreshold: number;
  readonly rageSpeedMult: number;
  readonly rageAngularMult: number;
  readonly rageReachMult: number;
  readonly twinBladeDurationTicks: number;
  readonly overdriveDurationTicks: number;
  readonly overdriveAngularMult: number;
  readonly healAmount: number;
  readonly snowballBodyGrowthPerHit: number;
  readonly snowballReachGrowthPerHit: number;
  readonly snowballBodyCapMult: number;
  readonly snowballReachGrowthCapMult: number;
  readonly totalReachCapMult: number;
}

export interface SimulationConfig {
  readonly schemaVersion: number;
  readonly engineVersion: string;
  readonly seed: string;
  readonly mode: ModeId;
  readonly startingPoints: StartingPoints;
  readonly pacing: PacingConfig;
  readonly physics: PhysicsConfig;
  readonly rules: RulesConfig;
}

export interface FighterPresentation {
  readonly id: FighterId;
  readonly name: string;
  readonly color: string;
  readonly avatarId: string | null;
}

export interface PresentationConfig {
  readonly theme: ThemeId;
  readonly ratio: AspectRatio;
  readonly title: string;
  readonly hook: string;
  readonly scoreSymbol: string;
  readonly arenaColor: string;
  readonly weaponStyle: WeaponVisualStyle;
  readonly fighters: readonly [FighterPresentation, FighterPresentation];
  readonly quality: QualityPreset;
  readonly reducedEffects: boolean;
  readonly showSafeZones: boolean;
  readonly soundMonitorMuted: boolean;
  readonly monitorVolume: number;
  readonly captureAudio: boolean;
  readonly autoDownload: boolean;
  readonly strictDurationRange: boolean;
}

export interface MatchConfig {
  readonly simulation: SimulationConfig;
  readonly presentation: PresentationConfig;
}

export interface GameEventBase {
  readonly sequence: number;
  readonly tick: number;
  readonly matchId: string;
  readonly timeSec: number;
  readonly position?: Vec2;
}

export interface MatchStartedEvent extends GameEventBase {
  readonly type: 'match_started';
  readonly seed: string;
  readonly mode: ModeId;
  readonly startingPoints: StartingPoints;
}

export interface BodyHitEvent extends GameEventBase {
  readonly type: 'body_hit';
  readonly attacker: FighterId;
  readonly target: FighterId;
  readonly damage: number;
  readonly newScore: number;
  readonly combo: number;
  readonly strong: boolean;
  readonly position: Vec2;
  readonly normal: Vec2;
  readonly closingSpeed: number;
}

export interface WeaponClashEvent extends GameEventBase {
  readonly type: 'weapon_clash';
  readonly position: Vec2;
  readonly fighters: readonly [FighterId, FighterId];
}

export interface ScoreChangedEvent extends GameEventBase {
  readonly type: 'score_changed';
  readonly fighter: FighterId;
  readonly delta: number;
  readonly newScore: number;
  readonly reason: 'hit' | 'heal';
}

export interface RageEnteredEvent extends GameEventBase {
  readonly type: 'rage_entered';
  readonly fighter: FighterId;
  readonly score: number;
}

export interface OrbSpawnedEvent extends GameEventBase {
  readonly type: 'orb_spawned';
  readonly orbId: number;
  readonly orbType: OrbType;
  readonly position: Vec2;
}

export interface OrbCollectedEvent extends GameEventBase {
  readonly type: 'orb_collected';
  readonly orbId: number;
  readonly fighter: FighterId;
  readonly orbType: OrbType;
  readonly position: Vec2;
  readonly healApplied: number;
}

export interface PowerupExpiredEvent extends GameEventBase {
  readonly type: 'powerup_expired';
  readonly fighter: FighterId;
  readonly powerup: 'twin-blade' | 'overdrive';
}

export interface PressureStartedEvent extends GameEventBase {
  readonly type: 'pressure_started';
  readonly phase: 'shrink' | 'sudden-death';
  readonly arenaRadius: number;
}

export interface FinalHitEvent extends GameEventBase {
  readonly type: 'final_hit';
  readonly outcome: Outcome;
  readonly position: Vec2;
  readonly attackers: readonly FighterId[];
}

export interface MatchFinishedEvent extends GameEventBase {
  readonly type: 'match_finished';
  readonly outcome: Outcome;
  readonly finalScores: Readonly<Record<FighterId, number>>;
}

export interface BoundaryRecoveryEvent extends GameEventBase {
  readonly type: 'boundary_recovery';
  readonly fighter: FighterId;
  readonly reason: 'coincident' | 'wall-clamp' | 'stagnation';
}

export type GameEvent =
  | MatchStartedEvent
  | BodyHitEvent
  | WeaponClashEvent
  | ScoreChangedEvent
  | RageEnteredEvent
  | OrbSpawnedEvent
  | OrbCollectedEvent
  | PowerupExpiredEvent
  | PressureStartedEvent
  | FinalHitEvent
  | MatchFinishedEvent
  | BoundaryRecoveryEvent;

export interface FighterSnapshot {
  readonly id: FighterId;
  readonly position: Vec2;
  readonly prevPosition: Vec2;
  readonly velocity: Vec2;
  readonly bodyRadius: number;
  readonly weaponAngle: number;
  readonly prevWeaponAngle: number;
  readonly weaponDir: 1 | -1;
  readonly weaponReach: number;
  readonly weaponThickness: number;
  readonly angularSpeed: number;
  readonly score: number;
  readonly startingPoints: number;
  readonly rageActive: boolean;
  readonly rageAnnounced: boolean;
  readonly twinBladeTicks: number;
  readonly overdriveTicks: number;
  readonly comboCount: number;
  readonly comboTimerTicks: number;
  readonly snowballHits: number;
  readonly lastHitFlashTicks: number;
}

export interface OrbSnapshot {
  readonly id: number;
  readonly type: OrbType;
  readonly position: Vec2;
  readonly radius: number;
  readonly remainingTicks: number;
  readonly totalTicks: number;
}

export type EnginePhase = 'RUNNING' | 'FINISHING' | 'FINISHED';

export interface GameSnapshot {
  readonly matchId: string;
  readonly seed: string;
  readonly mode: ModeId;
  readonly phase: EnginePhase;
  readonly pacingTick: number;
  readonly elapsedSec: number;
  readonly physicsTimeSec: number;
  readonly timeScale: number;
  readonly hitStopRemainingTicks: number;
  readonly finalCinematicRemainingTicks: number;
  readonly arenaRadius: number;
  readonly initialArenaRadius: number;
  readonly shrinkActive: boolean;
  readonly suddenDeathActive: boolean;
  readonly fighters: readonly [FighterSnapshot, FighterSnapshot];
  readonly activeOrb: OrbSnapshot | null;
  readonly outcome: Outcome | null;
  readonly focusPoint: Vec2 | null;
  readonly boundaryRecoveries: number;
}

export interface MatchMetrics {
  readonly schemaVersion: number;
  readonly engineVersion: string;
  readonly seed: string;
  readonly mode: ModeId;
  readonly startingPoints: StartingPoints;
  readonly durationSec: number;
  readonly projectedVideoSec: number;
  readonly firstEventSec: number | null;
  readonly firstBodyHitSec: number | null;
  readonly validHits: number;
  readonly hitsByFighter: Readonly<Record<FighterId, number>>;
  readonly weaponClashes: number;
  readonly eventsPerSec: number;
  readonly maxQuietGapSec: number;
  readonly leadChanges: number;
  readonly maxDeficit: number;
  readonly comebackAmount: number;
  readonly minFinalScoreGap: number;
  readonly maxCombo: number;
  readonly rageTriggers: number;
  readonly orbsSpawned: number;
  readonly orbsCollected: number;
  readonly pressureEntered: boolean;
  readonly suddenDeathEntered: boolean;
  readonly boundaryRecoveries: number;
  readonly outcome: Outcome;
  readonly finalScores: Readonly<Record<FighterId, number>>;
  readonly shortKo: boolean;
  readonly eventHash: string;
}

export interface GameEngine {
  reset(config: SimulationConfig, matchId?: string): void;
  tick(): readonly GameEvent[];
  snapshot(): Readonly<GameSnapshot>;
  metrics(): Readonly<MatchMetrics>;
  dispose(): void;
}
