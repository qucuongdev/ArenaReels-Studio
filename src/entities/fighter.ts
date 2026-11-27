import type { FighterId, FighterSnapshot, Vec2 } from '../types/contracts.ts';

export interface MutableFighter {
  readonly id: FighterId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  bodyRadius: number;
  baseBodyRadius: number;
  weaponAngle: number;
  prevWeaponAngle: number;
  weaponDir: 1 | -1;
  weaponReach: number;
  baseWeaponReach: number;
  weaponThickness: number;
  angularSpeed: number;
  score: number;
  startingPoints: number;
  rageActive: boolean;
  rageAnnounced: boolean;
  twinBladeTicks: number;
  overdriveTicks: number;
  comboCount: number;
  comboTimerTicks: number;
  snowballHits: number;
  lastHitFlashTicks: number;
  hitCooldownTicks: number; // Cooldown before this fighter can take another body hit
  bladeBodyLatched: [boolean, boolean]; // Per-blade latch against opponent body
  swirlSign: 1 | -1;
  steerPhase: number;
  stagnantTicks: number;
  separationTicks: number;
}

export function createMutableFighter(params: {
  id: FighterId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bodyRadius: number;
  weaponAngle: number;
  weaponDir: 1 | -1;
  weaponReach: number;
  weaponThickness: number;
  angularSpeed: number;
  startingPoints: number;
  swirlSign: 1 | -1;
  steerPhase: number;
}): MutableFighter {
  return {
    id: params.id,
    x: params.x,
    y: params.y,
    prevX: params.x,
    prevY: params.y,
    vx: params.vx,
    vy: params.vy,
    bodyRadius: params.bodyRadius,
    baseBodyRadius: params.bodyRadius,
    weaponAngle: params.weaponAngle,
    prevWeaponAngle: params.weaponAngle,
    weaponDir: params.weaponDir,
    weaponReach: params.weaponReach,
    baseWeaponReach: params.weaponReach,
    weaponThickness: params.weaponThickness,
    angularSpeed: params.angularSpeed,
    score: params.startingPoints,
    startingPoints: params.startingPoints,
    rageActive: false,
    rageAnnounced: false,
    twinBladeTicks: 0,
    overdriveTicks: 0,
    comboCount: 0,
    comboTimerTicks: 0,
    snowballHits: 0,
    lastHitFlashTicks: 0,
    hitCooldownTicks: 0,
    bladeBodyLatched: [false, false],
    swirlSign: params.swirlSign,
    steerPhase: params.steerPhase,
    stagnantTicks: 0,
    separationTicks: 0,
  };
}

export function toFighterSnapshot(f: MutableFighter): FighterSnapshot {
  const position: Vec2 = { x: f.x, y: f.y };
  const prevPosition: Vec2 = { x: f.prevX, y: f.prevY };
  const velocity: Vec2 = { x: f.vx, y: f.vy };
  return {
    id: f.id,
    position,
    prevPosition,
    velocity,
    bodyRadius: f.bodyRadius,
    weaponAngle: f.weaponAngle,
    prevWeaponAngle: f.prevWeaponAngle,
    weaponDir: f.weaponDir,
    weaponReach: f.weaponReach,
    weaponThickness: f.weaponThickness,
    angularSpeed: f.angularSpeed,
    score: f.score,
    startingPoints: f.startingPoints,
    rageActive: f.rageActive,
    rageAnnounced: f.rageAnnounced,
    twinBladeTicks: f.twinBladeTicks,
    overdriveTicks: f.overdriveTicks,
    comboCount: f.comboCount,
    comboTimerTicks: f.comboTimerTicks,
    snowballHits: f.snowballHits,
    lastHitFlashTicks: f.lastHitFlashTicks,
  };
}
