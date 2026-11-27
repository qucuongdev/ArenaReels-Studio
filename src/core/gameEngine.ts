import { createMutableFighter, type MutableFighter, toFighterSnapshot } from '../entities/fighter.ts';
import {
  type BodyHitCandidate,
  computeKnockbackSpeed,
  type FighterEffectiveStats,
  stepPhysicsSubsteps,
} from '../physics/solver.ts';
import { MetricsTracker } from '../systems/metrics.ts';
import type {
  EnginePhase,
  FighterId,
  GameEngine,
  GameEvent,
  GameSnapshot,
  MatchMetrics,
  OrbSnapshot,
  OrbType,
  Outcome,
  SimulationConfig,
  Vec2,
} from '../types/contracts.ts';
import { clamp, EPSILON, normalizeVec } from '../utils/math.ts';
import { SeededRNG } from './prng.ts';

interface MutableOrb {
  id: number;
  type: OrbType;
  x: number;
  y: number;
  radius: number;
  remainingTicks: number;
  totalTicks: number;
}

const ORB_RADIUS = 22;
const ORB_TYPES: readonly OrbType[] = ['twin-blade', 'overdrive', 'heal'];

export class DeterministicGameEngine implements GameEngine {
  private config!: SimulationConfig;
  private rng!: SeededRNG;
  private matchId = 'match-1';
  private phase: EnginePhase = 'RUNNING';
  private pacingTick = 0;
  private physicsTimeSec = 0;
  private timeScale = 1.0;
  private eventSequence = 0;

  private blue!: MutableFighter;
  private red!: MutableFighter;
  private activeOrb: MutableOrb | null = null;
  private nextOrbId = 1;
  private spawnedOrbSlots = new Set<number>();

  private arenaRadius = 500;
  private shrinkAnnounced = false;
  private suddenDeathAnnounced = false;

  private hitStopRemainingTicks = 0;
  private hitStopCooldownTicks = 0;
  private hitStopUsedTicks = 0;

  private clashCooldownTicks = 0;
  private clashLatchedPairs: [boolean, boolean, boolean, boolean] = [false, false, false, false];

  private finalCinematicRemainingTicks = 0;
  private outcome: Outcome | null = null;
  private focusPoint: Vec2 | null = null;
  private boundaryRecoveries = 0;
  private closeClinchTicks = 0;
  private lastHitAttacker: FighterId | null = null;
  private hitsDealt: Record<FighterId, number> = { blue: 0, red: 0 };

  private metricsTracker!: MetricsTracker;
  private matchStartedEmitted = false;
  private disposed = false;

  constructor(config: SimulationConfig, matchId = 'match-1') {
    this.reset(config, matchId);
  }

  reset(config: SimulationConfig, matchId = 'match-1'): void {
    this.config = config;
    this.matchId = matchId;
    this.rng = new SeededRNG(config.seed);
    this.phase = 'RUNNING';
    this.pacingTick = 0;
    this.physicsTimeSec = 0;
    this.timeScale = 1.0;
    this.eventSequence = 0;

    this.arenaRadius = config.physics.arenaRadius;
    this.shrinkAnnounced = false;
    this.suddenDeathAnnounced = false;

    this.hitStopRemainingTicks = 0;
    this.hitStopCooldownTicks = 0;
    this.hitStopUsedTicks = 0;
    this.clashCooldownTicks = 0;
    this.clashLatchedPairs = [false, false, false, false];
    this.finalCinematicRemainingTicks = 0;
    this.outcome = null;
    this.focusPoint = null;
    this.boundaryRecoveries = 0;
    this.closeClinchTicks = 0;
    this.lastHitAttacker = null;
    this.hitsDealt = { blue: 0, red: 0 };
    this.activeOrb = null;
    this.nextOrbId = 1;
    this.spawnedOrbSlots.clear();
    this.matchStartedEmitted = false;
    this.disposed = false;

    // Symmetric spawn distance/axis with independent seeded offsets to prevent lockstep mirroring
    const spawnDist = this.rng.range(
      config.physics.initialSpawnMinDist,
      config.physics.initialSpawnMaxDist
    );
    const spawnAxisAngle = this.rng.range(0, Math.PI * 2);
    const cosA = Math.cos(spawnAxisAngle);
    const sinA = Math.sin(spawnAxisAngle);

    const blueLateral = this.rng.range(-0.18, 0.18);
    const redLateral = this.rng.range(-0.18, 0.18);
    const blueVelAngle = spawnAxisAngle + blueLateral;
    const redVelAngle = spawnAxisAngle + Math.PI + redLateral;
    const initSpeed = config.physics.initialMoveSpeed * config.physics.speedMultiplier;

    const blueDir = this.rng.sign();
    const redDir = this.rng.sign();
    const blueWeaponAngle = spawnAxisAngle - blueDir * this.rng.range(0.35, 1.55);
    const redWeaponAngle = spawnAxisAngle + Math.PI - redDir * this.rng.range(0.35, 1.55);
    const blueSwirl = this.rng.sign();
    const redSwirl = this.rng.sign();

    this.blue = createMutableFighter({
      id: 'blue',
      x: -cosA * spawnDist,
      y: -sinA * spawnDist,
      vx: Math.cos(blueVelAngle) * initSpeed,
      vy: Math.sin(blueVelAngle) * initSpeed,
      bodyRadius: config.physics.bodyRadius,
      weaponAngle: blueWeaponAngle,
      weaponDir: blueDir,
      weaponReach: config.physics.weaponReach,
      weaponThickness: config.physics.weaponThickness,
      angularSpeed: config.physics.baseAngularSpeed * config.physics.speedMultiplier,
      startingPoints: config.startingPoints,
      swirlSign: blueSwirl,
      steerPhase: this.rng.range(0, Math.PI * 2),
    });

    this.red = createMutableFighter({
      id: 'red',
      x: cosA * spawnDist,
      y: sinA * spawnDist,
      vx: Math.cos(redVelAngle) * initSpeed,
      vy: Math.sin(redVelAngle) * initSpeed,
      bodyRadius: config.physics.bodyRadius,
      weaponAngle: redWeaponAngle,
      weaponDir: redDir,
      weaponReach: config.physics.weaponReach,
      weaponThickness: config.physics.weaponThickness,
      angularSpeed: config.physics.baseAngularSpeed * config.physics.speedMultiplier,
      startingPoints: config.startingPoints,
      swirlSign: redSwirl,
      steerPhase: this.rng.range(0, Math.PI * 2),
    });

    this.metricsTracker = new MetricsTracker(config);
  }

  tick(): readonly GameEvent[] {
    if (this.disposed || this.phase === 'FINISHED') {
      return [];
    }

    const events: GameEvent[] = [];
    const hz = this.config.pacing.fixedHz;
    const baseDt = 1 / hz;

    if (!this.matchStartedEmitted) {
      this.matchStartedEmitted = true;
      events.push(
        this.makeEvent({
          type: 'match_started',
          seed: this.config.seed,
          mode: this.config.mode,
          startingPoints: this.config.startingPoints,
        })
      );
    }

    // 1. Advance pacing clock
    this.pacingTick += 1;

    if (this.phase === 'FINISHING') {
      this.timeScale =
        this.outcome?.reason === 'ko' ||
        (this.outcome?.reason === 'draw' && (this.blue.score === 0 || this.red.score === 0))
          ? this.config.pacing.finalSlowMoScale
          : 0.45;
      const dtPhysics = baseDt * this.timeScale;
      this.physicsTimeSec += dtPhysics;

      this.savePreviousPose();
      stepPhysicsSubsteps({
        blue: this.blue,
        red: this.red,
        blueStats: this.computeEffectiveStats(this.blue),
        redStats: this.computeEffectiveStats(this.red),
        dt: dtPhysics,
        arenaRadius: this.arenaRadius,
        physics: this.config.physics,
        clashCooldownTicks: this.clashCooldownTicks,
        clashLatchedPairs: this.clashLatchedPairs,
        allowCombat: false,
      });

      this.finalCinematicRemainingTicks = Math.max(0, this.finalCinematicRemainingTicks - 1);
      if (this.finalCinematicRemainingTicks === 0 && this.outcome) {
        this.phase = 'FINISHED';
        events.push(
          this.makeEvent({
            type: 'match_finished',
            outcome: this.outcome,
            finalScores: {
              blue: this.blue.score,
              red: this.red.score,
            },
          })
        );
      }

      this.metricsTracker.recordEvents(events);
      return events;
    }

    // RUNNING phase
    this.updateTimersAndModifiers(events);
    this.updateArenaShrinkAndPressure(events);
    this.updateOrbsSchedule(events);

    // Hit-stop pauses physics time while pacing clock keeps advancing
    if (this.hitStopRemainingTicks > 0) {
      this.hitStopRemainingTicks -= 1;
      this.timeScale = 0;
      this.savePreviousPose();
      if (
        this.config.pacing.hardDeadlineTicks > 0 &&
        this.pacingTick >= this.config.pacing.hardDeadlineTicks
      ) {
        this.hitStopRemainingTicks = 0;
        this.enterTimeoutTerminal(events);
      }
      this.metricsTracker.recordEvents(events);
      return events;
    }

    this.timeScale = 1.0;
    const dtPhysics = baseDt * this.timeScale;
    this.physicsTimeSec += dtPhysics;

    // 2. Compute symmetric steering from pre-step positions
    this.savePreviousPose();
    this.applySymmetricSteering(dtPhysics, events);

    // 3. Substepped physics & contact candidate detection
    const blueStats = this.computeEffectiveStats(this.blue);
    const redStats = this.computeEffectiveStats(this.red);

    const stepRes = stepPhysicsSubsteps({
      blue: this.blue,
      red: this.red,
      blueStats,
      redStats,
      dt: dtPhysics,
      arenaRadius: this.arenaRadius,
      physics: this.config.physics,
      clashCooldownTicks: this.clashCooldownTicks,
      clashLatchedPairs: this.clashLatchedPairs,
      allowCombat: true,
    });

    for (const rec of stepRes.recoveries) {
      this.boundaryRecoveries += 1;
      events.push(
        this.makeEvent({
          type: 'boundary_recovery',
          fighter: rec.fighter,
          reason: rec.reason,
        })
      );
    }

    if (stepRes.clashCooldownTriggered) {
      this.clashCooldownTicks = this.config.pacing.clashCooldownTicks;
    }

    // On outer wall bounce, reflect cleanly back through the interior chord with slight seeded scatter
    // (zero attraction toward opponent; purely circular bumper-wall geometry)
    for (const f of [this.blue, this.red]) {
      if (stepRes.wallCollided[f.id]) {
        f.separationTicks = 0;
        const jitter = this.rng.range(-0.18, 0.18);
        const inward = normalizeVec({ x: -f.x, y: -f.y }, { x: 1, y: 0 });
        const reflectDir = normalizeVec({ x: f.vx, y: f.vy }, inward);
        const baseDir = normalizeVec(
          { x: inward.x * 0.78 + reflectDir.x * 0.22, y: inward.y * 0.78 + reflectDir.y * 0.22 },
          inward
        );
        const cosJ = Math.cos(jitter);
        const sinJ = Math.sin(jitter);
        const dir = normalizeVec(
          { x: baseDir.x * cosJ - baseDir.y * sinJ, y: baseDir.x * sinJ + baseDir.y * cosJ },
          inward
        );
        const rageMult = f.rageActive && this.config.rules.enableSpeedBoost ? 1.15 : 1.0;
        const suddenMult =
          this.suddenDeathAnnounced && this.config.rules.enableSpeedBoost
            ? this.config.physics.suddenDeathSpeedMult
            : 1.0;
        const targetSpd =
          this.config.physics.baseMoveSpeed *
          this.config.physics.speedMultiplier *
          rageMult *
          suddenMult;
        f.vx = dir.x * targetSpd;
        f.vy = dir.y * targetSpd;
      }
    }

    // Anti-clinch guard: prevent sustained hugging (< 92 wu for >= 0.3s)
    const centerDist = Math.hypot(this.red.x - this.blue.x, this.red.y - this.blue.y);
    if (centerDist < this.blue.bodyRadius + this.red.bodyRadius + 16) {
      this.closeClinchTicks += 1;
      if (this.closeClinchTicks >= 36) {
        this.closeClinchTicks = 0;
        const n = normalizeVec(
          { x: this.red.x - this.blue.x, y: this.red.y - this.blue.y },
          { x: 1, y: 0 }
        );
        this.blue.vx -= n.x * 260;
        this.blue.vy -= n.y * 260;
        this.red.vx += n.x * 260;
        this.red.vy += n.y * 260;
        this.blue.separationTicks = Math.max(this.blue.separationTicks, 20);
        this.red.separationTicks = Math.max(this.red.separationTicks, 20);
      }
    } else {
      this.closeClinchTicks = 0;
    }

    for (const clash of stepRes.clashes) {
      events.push(
        this.makeEvent({
          type: 'weapon_clash',
          position: clash.point,
          fighters: ['blue', 'red'],
        })
      );
    }

    // 4. Apply simultaneous body hits in batch without array-order bias
    this.applyBodyHitsBatch(stepRes.bodyHits, events);

    // 5. Check KO terminal condition
    if (this.blue.score <= 0 || this.red.score <= 0) {
      this.enterKoTerminal(stepRes.bodyHits, events);
      this.metricsTracker.recordEvents(events);
      return events;
    }

    // 6. Resolve Chaos Orb pickup if still RUNNING
    this.resolveOrbPickup(events);

    // 7. Check optional hard deadline timeout only when explicitly configured (> 0)
    if (
      this.config.pacing.hardDeadlineTicks > 0 &&
      this.pacingTick >= this.config.pacing.hardDeadlineTicks
    ) {
      this.enterTimeoutTerminal(events);
    }

    this.metricsTracker.recordEvents(events);
    return events;
  }

  private savePreviousPose(): void {
    this.blue.prevX = this.blue.x;
    this.blue.prevY = this.blue.y;
    this.blue.prevWeaponAngle = this.blue.weaponAngle;
    this.red.prevX = this.red.x;
    this.red.prevY = this.red.y;
    this.red.prevWeaponAngle = this.red.weaponAngle;
  }

  private updateTimersAndModifiers(events: GameEvent[]): void {
    if (this.hitStopCooldownTicks > 0) this.hitStopCooldownTicks -= 1;
    if (this.clashCooldownTicks > 0) this.clashCooldownTicks -= 1;

    for (const f of [this.blue, this.red]) {
      if (f.hitCooldownTicks > 0) f.hitCooldownTicks -= 1;
      if (f.lastHitFlashTicks > 0) f.lastHitFlashTicks -= 1;
      if (f.separationTicks > 0) f.separationTicks -= 1;
      if (f.comboTimerTicks > 0) {
        f.comboTimerTicks -= 1;
        if (f.comboTimerTicks === 0) {
          f.comboCount = 0;
        }
      }
      if (f.twinBladeTicks > 0) {
        f.twinBladeTicks -= 1;
        if (f.twinBladeTicks === 0) {
          f.bladeBodyLatched[1] = false;
          events.push(
            this.makeEvent({
              type: 'powerup_expired',
              fighter: f.id,
              powerup: 'twin-blade',
            })
          );
        }
      }
      if (f.overdriveTicks > 0) {
        f.overdriveTicks -= 1;
        if (f.overdriveTicks === 0) {
          events.push(
            this.makeEvent({
              type: 'powerup_expired',
              fighter: f.id,
              powerup: 'overdrive',
            })
          );
        }
      }
    }
  }

  private updateArenaShrinkAndPressure(events: GameEvent[]): void {
    const { shrinkStartTicks, shrinkEndTicks, suddenDeathStartTicks } = this.config.pacing;
    const { arenaRadius: initialR, minArenaRadius: minR } = this.config.physics;
    const { enableArenaShrink, enableSpeedBoost } = this.config.rules;

    if (enableArenaShrink && this.pacingTick >= shrinkStartTicks) {
      if (!this.shrinkAnnounced) {
        this.shrinkAnnounced = true;
        events.push(
          this.makeEvent({
            type: 'pressure_started',
            phase: 'shrink',
            arenaRadius: this.arenaRadius,
          })
        );
      }

      const span = Math.max(1, shrinkEndTicks - shrinkStartTicks);
      const t = clamp((this.pacingTick - shrinkStartTicks) / span, 0, 1);
      // Monotonic linear shrink clamped safely
      const nextR = initialR + (minR - initialR) * t;
      this.arenaRadius = Math.max(minR, Math.min(this.arenaRadius, nextR));
    }

    if (
      (enableArenaShrink || enableSpeedBoost) &&
      this.pacingTick >= suddenDeathStartTicks &&
      !this.suddenDeathAnnounced
    ) {
      this.suddenDeathAnnounced = true;
      events.push(
        this.makeEvent({
          type: 'pressure_started',
          phase: 'sudden-death',
          arenaRadius: this.arenaRadius,
        })
      );
    }
  }

  private updateOrbsSchedule(events: GameEvent[]): void {
    if (!this.config.rules.enableOrbs) {
      this.activeOrb = null;
      return;
    }

    if (this.activeOrb) {
      this.activeOrb.remainingTicks -= 1;
      if (this.activeOrb.remainingTicks <= 0) {
        this.activeOrb = null;
      }
    }

    const deadline = this.config.pacing.hardDeadlineTicks;
    if (deadline > 0 && this.pacingTick >= deadline - 120) {
      return;
    }

    const intervalTicks = 4 * this.config.pacing.fixedHz;
    const isScheduledTick =
      this.config.pacing.orbSpawnTicks.includes(this.pacingTick) ||
      (deadline === 0 && this.pacingTick > 0 && this.pacingTick % intervalTicks === 0);

    if (isScheduledTick && !this.spawnedOrbSlots.has(this.pacingTick)) {
      this.spawnedOrbSlots.add(this.pacingTick);
      if (this.activeOrb !== null) {
        return; // Max 1 active orb at a time; skip if previous is still active
      }

      const spawnRadius = Math.min(this.arenaRadius * 0.2, Math.max(20, this.arenaRadius - 90));
      let candidatePos: Vec2 | null = null;
      for (let attempt = 0; attempt < 12; attempt++) {
        const r = Math.sqrt(this.rng.next()) * spawnRadius;
        const ang = this.rng.range(0, Math.PI * 2);
        const cx = Math.cos(ang) * r;
        const cy = Math.sin(ang) * r;
        const minBlue = this.blue.bodyRadius + ORB_RADIUS + 16;
        const minRed = this.red.bodyRadius + ORB_RADIUS + 16;
        const dBlue = Math.hypot(cx - this.blue.x, cy - this.blue.y);
        const dRed = Math.hypot(cx - this.red.x, cy - this.red.y);
        if (dBlue >= minBlue && dRed >= minRed) {
          candidatePos = { x: cx, y: cy };
          break;
        }
      }

      if (!candidatePos) {
        return;
      }

      // After Sudden Death begins, omit Heal orbs so KO finishes decisively.
      // When mid-game speed boost is disabled, also omit Overdrive from orb spawns.
      const basePool: readonly OrbType[] = this.suddenDeathAnnounced
        ? ['twin-blade', 'overdrive']
        : ORB_TYPES;
      const pool: readonly OrbType[] = this.config.rules.enableSpeedBoost
        ? basePool
        : basePool.filter((t) => t !== 'overdrive');
      const safePool: readonly OrbType[] = pool.length > 0 ? pool : ['twin-blade'];
      const orbType = this.rng.pick(safePool);
      const orbId = this.nextOrbId++;
      this.activeOrb = {
        id: orbId,
        type: orbType,
        x: candidatePos.x,
        y: candidatePos.y,
        radius: ORB_RADIUS,
        remainingTicks: this.config.pacing.orbTtlTicks,
        totalTicks: this.config.pacing.orbTtlTicks,
      };
      events.push(
        this.makeEvent({
          type: 'orb_spawned',
          orbId,
          orbType,
          position: candidatePos,
        })
      );
    }
  }

  private computeEffectiveStats(f: MutableFighter): FighterEffectiveStats {
    const { physics, rules } = this.config;

    // Snowball growth: base -> Snowball -> Rage -> timed powerup -> caps
    const growthBodyMult =
      this.config.mode === 'snowball'
        ? Math.min(rules.snowballBodyCapMult, 1 + f.snowballHits * rules.snowballBodyGrowthPerHit)
        : 1;
    f.bodyRadius = f.baseBodyRadius * growthBodyMult;

    const growthReachMult =
      this.config.mode === 'snowball'
        ? Math.min(
            rules.snowballReachGrowthCapMult,
            1 + f.snowballHits * rules.snowballReachGrowthPerHit
          )
        : 1;

    const rageReachMult = f.rageActive ? rules.rageReachMult : 1;
    const totalReachMult = Math.min(rules.totalReachCapMult, growthReachMult * rageReachMult);
    f.weaponReach = f.baseWeaponReach * totalReachMult;

    const speedMult = physics.speedMultiplier;
    const allowBoost = rules.enableSpeedBoost;
    const suddenDeathMult = this.suddenDeathAnnounced && allowBoost ? physics.suddenDeathSpeedMult : 1;
    const rageSpeedMult = f.rageActive && allowBoost ? rules.rageSpeedMult : 1;
    const moveMaxSpeed = Math.min(
      physics.maxMoveSpeed *
        speedMult *
        (f.rageActive && allowBoost ? 1.25 : 1) *
        (this.suddenDeathAnnounced && allowBoost ? 1.1 : 1),
      physics.maxMoveSpeed * speedMult * rageSpeedMult * suddenDeathMult
    );

    const rageAngularMult = f.rageActive && allowBoost ? rules.rageAngularMult : 1;
    const overdriveAngularMult =
      f.overdriveTicks > 0 && allowBoost ? rules.overdriveAngularMult : 1;
    const suddenAngularMult = this.suddenDeathAnnounced && allowBoost ? 1.35 : 1;
    const angularSpeed = Math.min(
      physics.maxAngularSpeed * Math.max(1, speedMult),
      physics.baseAngularSpeed * speedMult * rageAngularMult * overdriveAngularMult * suddenAngularMult
    );
    f.angularSpeed = angularSpeed;

    return { moveMaxSpeed, angularSpeed };
  }

  private applySymmetricSteering(_dt: number, events: GameEvent[]): void {
    const { physics, rules } = this.config;

    // Pure Newtonian inertial glide: zero magnetic attraction toward opponent between wall bounces
    for (const f of [this.blue, this.red]) {
      const targetSpeed =
        physics.baseMoveSpeed *
        physics.speedMultiplier *
        (f.rageActive && rules.enableSpeedBoost ? 1.15 : 1.0) *
        (this.suddenDeathAnnounced && rules.enableSpeedBoost ? physics.suddenDeathSpeedMult : 1.0);

      const speed = Math.hypot(f.vx, f.vy);
      const minCruise = targetSpeed * 0.72;
      if (speed < EPSILON) {
        const inward = normalizeVec({ x: -f.x, y: -f.y }, { x: f.id === 'blue' ? 1 : -1, y: 0 });
        f.vx = inward.x * minCruise;
        f.vy = inward.y * minCruise;
      } else if (speed < minCruise) {
        const s = minCruise / speed;
        f.vx *= s;
        f.vy *= s;
      }

      if (speed < 40) {
        f.stagnantTicks += 1;
        if (f.stagnantTicks >= 30) {
          f.stagnantTicks = 0;
          const inward = normalizeVec({ x: -f.x, y: -f.y }, { x: 1, y: 0 });
          f.vx += inward.x * 240;
          f.vy += inward.y * 240;
          this.boundaryRecoveries += 1;
          events.push(
            this.makeEvent({
              type: 'boundary_recovery',
              fighter: f.id,
              reason: 'stagnation',
            })
          );
        }
      } else {
        f.stagnantTicks = 0;
      }
    }
  }

  private applyBodyHitsBatch(hits: readonly BodyHitCandidate[], events: GameEvent[]): void {
    if (hits.length === 0) return;

    const { pacing, physics, rules } = this.config;
    const damageDelta: Record<FighterId, number> = { blue: 0, red: 0 };
    const knockbackVec: Record<FighterId, { vx: number; vy: number }> = {
      blue: { vx: 0, vy: 0 },
      red: { vx: 0, vy: 0 },
    };

    let triggerStrongHitStop = false;

    for (const hit of hits) {
      const attacker = hit.attacker === 'blue' ? this.blue : this.red;
      const target = hit.target === 'blue' ? this.blue : this.red;

      damageDelta[target.id] += 1;
      const kbSpeed = computeKnockbackSpeed(hit.closingSpeed, physics);
      knockbackVec[target.id].vx += hit.normal.x * kbSpeed;
      knockbackVec[target.id].vy += hit.normal.y * kbSpeed;
      // Pure physical knockback along impact normal
      knockbackVec[attacker.id].vx -= hit.normal.x * kbSpeed * 0.35;
      knockbackVec[attacker.id].vy -= hit.normal.y * kbSpeed * 0.35;

      // Combo update for attacker
      attacker.comboCount = attacker.comboTimerTicks > 0 ? attacker.comboCount + 1 : 1;
      attacker.comboTimerTicks = pacing.comboWindowTicks;
      this.hitsDealt[attacker.id] += 1;
      this.lastHitAttacker = attacker.id;

      if (this.config.mode === 'snowball') {
        attacker.snowballHits += 1;
      }

      if (hit.closingSpeed >= physics.strongHitClosingSpeed) {
        triggerStrongHitStop = true;
      }
    }

    // Apply target damage, cooldowns, combo reset on target, and emit events
    for (const hit of hits) {
      const target = hit.target === 'blue' ? this.blue : this.red;
      const attacker = hit.attacker === 'blue' ? this.blue : this.red;
      const prevScore = target.score;
      target.score = Math.max(0, target.score - 1);
      target.hitCooldownTicks = this.suddenDeathAnnounced
        ? Math.max(5, Math.floor(pacing.hitCooldownTicks * 0.55))
        : pacing.hitCooldownTicks;
      target.lastHitFlashTicks = 10;
      target.comboCount = 0;
      target.comboTimerTicks = 0;

      const strong = hit.closingSpeed >= physics.strongHitClosingSpeed;

      events.push(
        this.makeEvent({
          type: 'body_hit',
          attacker: attacker.id,
          target: target.id,
          damage: 1,
          newScore: target.score,
          combo: attacker.comboCount,
          strong,
          position: hit.point,
          normal: hit.normal,
          closingSpeed: hit.closingSpeed,
        })
      );

      events.push(
        this.makeEvent({
          type: 'score_changed',
          fighter: target.id,
          delta: target.score - prevScore,
          newScore: target.score,
          reason: 'hit',
        })
      );

      // Rage trigger: crossing from > 5 down into 1..5, max once per fighter, never at 0
      if (
        !target.rageAnnounced &&
        prevScore > rules.rageThreshold &&
        target.score >= 1 &&
        target.score <= rules.rageThreshold
      ) {
        target.rageActive = true;
        target.rageAnnounced = true;
        events.push(
          this.makeEvent({
            type: 'rage_entered',
            fighter: target.id,
            score: target.score,
          })
        );
      }
    }

    // Apply accumulated velocity impulses
    for (const f of [this.blue, this.red]) {
      f.vx += knockbackVec[f.id].vx;
      f.vy += knockbackVec[f.id].vy;
      const stats = this.computeEffectiveStats(f);
      const sp = Math.hypot(f.vx, f.vy);
      if (sp > stats.moveMaxSpeed) {
        const s = stats.moveMaxSpeed / sp;
        f.vx *= s;
        f.vy *= s;
      }
    }

    // Trigger hit-stop if strong hit and budget remains (skip if already terminal KO)
    if (
      triggerStrongHitStop &&
      this.blue.score > 0 &&
      this.red.score > 0 &&
      this.hitStopCooldownTicks <= 0 &&
      this.hitStopUsedTicks + pacing.hitStopTicks <= pacing.hitStopBudgetTicks
    ) {
      this.hitStopRemainingTicks = pacing.hitStopTicks;
      this.hitStopCooldownTicks = pacing.hitStopCooldownTicks;
      this.hitStopUsedTicks += pacing.hitStopTicks;
    }
  }

  private resolveOrbPickup(events: GameEvent[]): void {
    if (!this.activeOrb) return;

    const orb = this.activeOrb;
    const blueDist = Math.hypot(this.blue.x - orb.x, this.blue.y - orb.y);
    const redDist = Math.hypot(this.red.x - orb.x, this.red.y - orb.y);
    const blueTouch = blueDist <= this.blue.bodyRadius + orb.radius;
    const redTouch = redDist <= this.red.bodyRadius + orb.radius;

    if (!blueTouch && !redTouch) return;

    let picker: MutableFighter;
    if (blueTouch && !redTouch) {
      picker = this.blue;
    } else if (redTouch && !blueTouch) {
      picker = this.red;
    } else {
      // Both touched in same tick: pick closer penetration; exact tie skips pickup this tick
      const bluePen = this.blue.bodyRadius + orb.radius - blueDist;
      const redPen = this.red.bodyRadius + orb.radius - redDist;
      if (Math.abs(bluePen - redPen) <= 1e-4) {
        return;
      }
      picker = bluePen > redPen ? this.blue : this.red;
    }

    const orbPos: Vec2 = { x: orb.x, y: orb.y };
    const orbId = orb.id;
    const orbType = orb.type;
    this.activeOrb = null;

    let healApplied = 0;
    if (orbType === 'twin-blade') {
      picker.twinBladeTicks = this.config.rules.twinBladeDurationTicks;
    } else if (orbType === 'overdrive') {
      picker.overdriveTicks = this.config.rules.overdriveDurationTicks;
    } else {
      const prev = picker.score;
      picker.score = Math.min(picker.startingPoints, picker.score + this.config.rules.healAmount);
      healApplied = picker.score - prev;
      if (healApplied > 0) {
        events.push(
          this.makeEvent({
            type: 'score_changed',
            fighter: picker.id,
            delta: healApplied,
            newScore: picker.score,
            reason: 'heal',
          })
        );
      }
    }

    events.push(
      this.makeEvent({
        type: 'orb_collected',
        orbId,
        fighter: picker.id,
        orbType,
        position: orbPos,
        healApplied,
      })
    );
  }

  private enterKoTerminal(hits: readonly BodyHitCandidate[], events: GameEvent[]): void {
    const blueZero = this.blue.score <= 0;
    const redZero = this.red.score <= 0;

    let outcome: Outcome;
    if (blueZero && redZero) {
      // Zero-draw lethal priority: stronger closing strike survives at 1 HP and wins KO
      const blueHit = hits.find((h) => h.attacker === 'blue');
      const redHit = hits.find((h) => h.attacker === 'red');
      let winner: FighterId;
      if (blueHit && redHit && Math.abs(blueHit.closingSpeed - redHit.closingSpeed) > 1e-3) {
        winner = blueHit.closingSpeed > redHit.closingSpeed ? 'blue' : 'red';
      } else if (this.hitsDealt.blue !== this.hitsDealt.red) {
        winner = this.hitsDealt.blue > this.hitsDealt.red ? 'blue' : 'red';
      } else {
        winner = this.rng.sign() === 1 ? 'blue' : 'red';
      }
      if (winner === 'blue') {
        this.blue.score = 1;
      } else {
        this.red.score = 1;
      }
      outcome = { winner, reason: 'ko' };
    } else if (redZero) {
      outcome = { winner: 'blue', reason: 'ko' };
    } else {
      outcome = { winner: 'red', reason: 'ko' };
    }

    const focus: Vec2 =
      hits.length > 0
        ? {
            x: hits.reduce((acc, h) => acc + h.point.x, 0) / hits.length,
            y: hits.reduce((acc, h) => acc + h.point.y, 0) / hits.length,
          }
        : {
            x: (this.blue.x + this.red.x) * 0.5,
            y: (this.blue.y + this.red.y) * 0.5,
          };

    this.outcome = outcome;
    this.focusPoint = focus;
    this.phase = 'FINISHING';
    this.finalCinematicRemainingTicks = this.config.pacing.finalCinematicTicks;
    this.hitStopRemainingTicks = 0;
    this.activeOrb = null;

    events.push(
      this.makeEvent({
        type: 'final_hit',
        outcome,
        position: focus,
        attackers: hits.map((h) => h.attacker),
      })
    );
  }

  private enterTimeoutTerminal(events: GameEvent[]): void {
    let outcome: Outcome;
    if (this.blue.score > this.red.score) {
      outcome = { winner: 'blue', reason: 'timeout' };
    } else if (this.red.score > this.blue.score) {
      outcome = { winner: 'red', reason: 'timeout' };
    } else {
      // Zero-draw tiebreaker: total hits dealt -> last attacker -> higher speed -> seeded coin flip
      let winner: FighterId;
      if (this.hitsDealt.blue !== this.hitsDealt.red) {
        winner = this.hitsDealt.blue > this.hitsDealt.red ? 'blue' : 'red';
      } else if (this.lastHitAttacker !== null) {
        winner = this.lastHitAttacker;
      } else {
        const bSpd = Math.hypot(this.blue.vx, this.blue.vy);
        const rSpd = Math.hypot(this.red.vx, this.red.vy);
        if (Math.abs(bSpd - rSpd) > 1e-3) {
          winner = bSpd > rSpd ? 'blue' : 'red';
        } else {
          winner = this.rng.sign() === 1 ? 'blue' : 'red';
        }
      }
      outcome = { winner, reason: 'timeout' };
    }

    const focus: Vec2 = { x: 0, y: 0 };
    this.outcome = outcome;
    this.focusPoint = focus;
    this.phase = 'FINISHING';
    this.finalCinematicRemainingTicks = this.config.pacing.timeoutTransitionTicks;
    this.activeOrb = null;

    events.push(
      this.makeEvent({
        type: 'final_hit',
        outcome,
        position: focus,
        attackers: [],
      })
    );
  }

  private makeEvent<T extends Omit<GameEvent, 'sequence' | 'tick' | 'matchId' | 'timeSec'>>(
    payload: T
  ): T & { sequence: number; tick: number; matchId: string; timeSec: number } {
    return {
      ...payload,
      sequence: ++this.eventSequence,
      tick: this.pacingTick,
      matchId: this.matchId,
      timeSec: this.pacingTick / this.config.pacing.fixedHz,
    };
  }

  snapshot(): Readonly<GameSnapshot> {
    const activeOrbSnap: OrbSnapshot | null = this.activeOrb
      ? {
          id: this.activeOrb.id,
          type: this.activeOrb.type,
          position: { x: this.activeOrb.x, y: this.activeOrb.y },
          radius: this.activeOrb.radius,
          remainingTicks: this.activeOrb.remainingTicks,
          totalTicks: this.activeOrb.totalTicks,
        }
      : null;

    return {
      matchId: this.matchId,
      seed: this.config.seed,
      mode: this.config.mode,
      phase: this.phase,
      pacingTick: this.pacingTick,
      elapsedSec: this.pacingTick / this.config.pacing.fixedHz,
      physicsTimeSec: this.physicsTimeSec,
      timeScale: this.timeScale,
      hitStopRemainingTicks: this.hitStopRemainingTicks,
      finalCinematicRemainingTicks: this.finalCinematicRemainingTicks,
      arenaRadius: this.arenaRadius,
      initialArenaRadius: this.config.physics.arenaRadius,
      shrinkActive: this.shrinkAnnounced,
      suddenDeathActive: this.suddenDeathAnnounced,
      fighters: [toFighterSnapshot(this.blue), toFighterSnapshot(this.red)],
      activeOrb: activeOrbSnap,
      outcome: this.outcome,
      focusPoint: this.focusPoint,
      boundaryRecoveries: this.boundaryRecoveries,
    };
  }

  metrics(): Readonly<MatchMetrics> {
    return this.metricsTracker.buildMetrics(this.pacingTick / this.config.pacing.fixedHz);
  }

  dispose(): void {
    this.disposed = true;
  }
}

export function runHeadlessMatch(config: SimulationConfig, matchId = 'headless'): MatchMetrics {
  const engine = new DeterministicGameEngine(config, matchId);
  const deadline = config.pacing.hardDeadlineTicks;
  const maxSafeTicks =
    deadline > 0
      ? deadline +
        Math.max(config.pacing.finalCinematicTicks, config.pacing.timeoutTransitionTicks) +
        120
      : 120_000; // Safety guard (~16.6 min) for unlimited KO mode including no-shrink duels

  for (let i = 0; i < maxSafeTicks; i++) {
    engine.tick();
    if (engine.snapshot().phase === 'FINISHED') {
      break;
    }
  }

  const m = engine.metrics();
  engine.dispose();
  return m;
}
