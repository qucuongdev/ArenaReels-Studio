import { hashCanonicalString } from '../core/prng.ts';
import type {
  FighterId,
  GameEvent,
  MatchMetrics,
  Outcome,
  SimulationConfig,
} from '../types/contracts.ts';

export class MetricsTracker {
  private readonly config: SimulationConfig;
  private eventsSummary: string[] = [];
  private firstEventSec: number | null = null;
  private firstBodyHitSec: number | null = null;
  private lastMeaningfulSec = 0;
  private maxQuietGapSec = 0;
  private validHits = 0;
  private hitsByFighter: Record<FighterId, number> = { blue: 0, red: 0 };
  private weaponClashes = 0;
  private maxCombo = 0;
  private rageTriggers = 0;
  private orbsSpawned = 0;
  private orbsCollected = 0;
  private pressureEntered = false;
  private suddenDeathEntered = false;
  private boundaryRecoveries = 0;

  private scores: Record<FighterId, number>;
  private leader: FighterId | null = null;
  private leadChanges = 0;
  private maxDeficitBlue = 0;
  private maxDeficitRed = 0;
  private matchDurationSec = 0;
  private outcome: Outcome = { winner: null, reason: 'draw' };

  constructor(config: SimulationConfig) {
    this.config = config;
    this.scores = {
      blue: config.startingPoints,
      red: config.startingPoints,
    };
  }

  recordEvents(events: readonly GameEvent[]): void {
    for (const ev of events) {
      this.recordSingleEvent(ev);
    }
  }

  private recordSingleEvent(ev: GameEvent): void {
    // Build canonical event fingerprint without matchId (matchId may vary across runs)
    const posStr = ev.position
      ? `@${Math.round(ev.position.x * 10)},${Math.round(ev.position.y * 10)}`
      : '';
    let entry = `${ev.tick}:${ev.type}${posStr}`;

    switch (ev.type) {
      case 'body_hit': {
        this.validHits += 1;
        this.hitsByFighter[ev.attacker] += 1;
        if (ev.combo > this.maxCombo) {
          this.maxCombo = ev.combo;
        }
        this.recordMeaningfulTime(ev.timeSec);
        if (this.firstBodyHitSec === null) {
          this.firstBodyHitSec = ev.timeSec;
        }
        entry += `:${ev.attacker}->${ev.target}=${ev.newScore}`;
        break;
      }
      case 'weapon_clash': {
        this.weaponClashes += 1;
        this.recordMeaningfulTime(ev.timeSec);
        break;
      }
      case 'score_changed': {
        this.scores[ev.fighter] = ev.newScore;
        const diff = this.scores.blue - this.scores.red;
        if (diff < 0) {
          this.maxDeficitBlue = Math.max(this.maxDeficitBlue, -diff);
        } else if (diff > 0) {
          this.maxDeficitRed = Math.max(this.maxDeficitRed, diff);
        }
        // Ignore intermediate tied states for lead changes
        if (diff > 0) {
          if (this.leader === 'red') {
            this.leadChanges += 1;
          }
          this.leader = 'blue';
        } else if (diff < 0) {
          if (this.leader === 'blue') {
            this.leadChanges += 1;
          }
          this.leader = 'red';
        }
        break;
      }
      case 'rage_entered': {
        this.rageTriggers += 1;
        entry += `:${ev.fighter}`;
        break;
      }
      case 'orb_spawned': {
        this.orbsSpawned += 1;
        entry += `:${ev.orbType}`;
        break;
      }
      case 'orb_collected': {
        this.orbsCollected += 1;
        entry += `:${ev.fighter}:${ev.orbType}`;
        break;
      }
      case 'pressure_started': {
        if (ev.phase === 'shrink') {
          this.pressureEntered = true;
        } else {
          this.suddenDeathEntered = true;
        }
        break;
      }
      case 'boundary_recovery': {
        this.boundaryRecoveries += 1;
        break;
      }
      case 'final_hit': {
        this.matchDurationSec = ev.timeSec;
        this.outcome = ev.outcome;
        break;
      }
      case 'match_finished': {
        this.outcome = ev.outcome;
        this.scores = { ...ev.finalScores };
        if (this.matchDurationSec === 0) {
          this.matchDurationSec = ev.timeSec;
        }
        break;
      }
      default:
        break;
    }

    this.eventsSummary.push(entry);
  }

  private recordMeaningfulTime(timeSec: number): void {
    if (this.firstEventSec === null) {
      this.firstEventSec = timeSec;
    }
    const gap = timeSec - this.lastMeaningfulSec;
    if (gap > this.maxQuietGapSec) {
      this.maxQuietGapSec = gap;
    }
    this.lastMeaningfulSec = timeSec;
  }

  buildMetrics(currentElapsedSec: number): MatchMetrics {
    const durationSec = this.matchDurationSec > 0 ? this.matchDurationSec : currentElapsedSec;
    const tailGap = Math.max(0, durationSec - this.lastMeaningfulSec);
    const maxQuietGapSec = Math.max(this.maxQuietGapSec, tailGap);

    const cinematicSec =
      this.outcome.reason === 'ko' ||
      (this.outcome.reason === 'draw' && (this.scores.blue === 0 || this.scores.red === 0))
        ? this.config.pacing.finalCinematicTicks / this.config.pacing.fixedHz
        : this.config.pacing.timeoutTransitionTicks / this.config.pacing.fixedHz;
    const resultHoldSec = this.config.pacing.resultHoldTicks / this.config.pacing.fixedHz;
    const projectedVideoSec = durationSec + cinematicSec + resultHoldSec;

    const maxDeficit = Math.max(this.maxDeficitBlue, this.maxDeficitRed);
    let comebackAmount: number;
    if (this.outcome.winner === 'blue') {
      comebackAmount = this.maxDeficitBlue;
    } else if (this.outcome.winner === 'red') {
      comebackAmount = this.maxDeficitRed;
    } else {
      comebackAmount = Math.max(this.maxDeficitBlue, this.maxDeficitRed);
    }

    const totalCombatEvents = this.validHits + this.weaponClashes;
    const eventsPerSec = durationSec > 0 ? totalCombatEvents / durationSec : 0;
    const shortKo = this.outcome.reason === 'ko' && projectedVideoSec < 15.0;

    return {
      schemaVersion: this.config.schemaVersion,
      engineVersion: this.config.engineVersion,
      seed: this.config.seed,
      mode: this.config.mode,
      startingPoints: this.config.startingPoints,
      durationSec,
      projectedVideoSec,
      firstEventSec: this.firstEventSec,
      firstBodyHitSec: this.firstBodyHitSec,
      validHits: this.validHits,
      hitsByFighter: { ...this.hitsByFighter },
      weaponClashes: this.weaponClashes,
      eventsPerSec,
      maxQuietGapSec,
      leadChanges: this.leadChanges,
      maxDeficit,
      comebackAmount,
      minFinalScoreGap: Math.abs(this.scores.blue - this.scores.red),
      maxCombo: this.maxCombo,
      rageTriggers: this.rageTriggers,
      orbsSpawned: this.orbsSpawned,
      orbsCollected: this.orbsCollected,
      pressureEntered: this.pressureEntered,
      suddenDeathEntered: this.suddenDeathEntered,
      boundaryRecoveries: this.boundaryRecoveries,
      outcome: this.outcome,
      finalScores: { ...this.scores },
      shortKo,
      eventHash: hashCanonicalString(this.eventsSummary.join('|')),
    };
  }
}
