import type { MatchMetrics } from '../types/contracts.ts';
import { clamp } from '../utils/math.ts';

export const CONTENT_SCORE_VERSION = 'v1';

export interface ContentScoreBreakdown {
  readonly version: string;
  readonly total: number; // 0..100
  readonly passesHardGate: boolean;
  readonly gateReasons: readonly string[];
  readonly components: {
    readonly hookSpeed: number; // 0..20
    readonly pacingContinuity: number; // 0..20
    readonly competitiveTension: number; // 0..20
    readonly comebackDrama: number; // 0..15
    readonly finale: number; // 0..15
    readonly variation: number; // 0..10
  };
}

/**
 * Deterministic, versioned highlight heuristic (M3 foundation contract).
 * Evaluates event density, hook speed, tension, comeback, finale, and variety
 * purely from observed MatchMetrics without modifying match outcomes.
 */
export function evaluateContentScore(
  metrics: MatchMetrics,
  options: { strictDurationRange?: boolean } = {}
): ContentScoreBreakdown {
  const gateReasons: string[] = [];

  if (!Number.isFinite(metrics.durationSec) || metrics.durationSec <= 0) {
    gateReasons.push('invalid_duration');
  }
  if (metrics.firstEventSec === null) {
    gateReasons.push('no_combat_events');
  }
  if (
    options.strictDurationRange &&
    (metrics.projectedVideoSec < 15.0 || metrics.projectedVideoSec > 22.0)
  ) {
    gateReasons.push('outside_15_22s_window');
  }

  // 1. Hook speed (weight 20): full 1.0 if <= 0.8s, linear down to 0 at 2.0s
  let hookNorm = 0;
  if (metrics.firstEventSec !== null) {
    if (metrics.firstEventSec <= 0.8) {
      hookNorm = 1;
    } else if (metrics.firstEventSec < 2.0) {
      hookNorm = 1 - (metrics.firstEventSec - 0.8) / 1.2;
    }
  }
  const hookSpeed = Math.round(clamp(hookNorm, 0, 1) * 20);

  // 2. Pacing continuity (weight 20): ideal combat density ~2.0..4.5/s and quiet gap <= 2.0s
  const densityScore = clamp(metrics.eventsPerSec / 3.0, 0, 1);
  const gapPenalty =
    metrics.maxQuietGapSec <= 1.8 ? 0 : clamp((metrics.maxQuietGapSec - 1.8) / 3.0, 0, 0.7);
  const pacingNorm = clamp(densityScore - gapPenalty, 0, 1);
  const pacingContinuity = Math.round(pacingNorm * 20);

  // 3. Competitive tension (weight 20): lead changes (capped at 4) + close final gap
  const leadNorm = clamp(metrics.leadChanges / 4, 0, 1);
  const closenessNorm = clamp(1 - metrics.minFinalScoreGap / Math.max(4, metrics.startingPoints * 0.4), 0, 1);
  const competitiveTension = Math.round((leadNorm * 0.6 + closenessNorm * 0.4) * 20);

  // 4. Comeback / drama (weight 15): deficit overcome + rage triggers
  const deficitNorm = clamp(metrics.comebackAmount / Math.max(3, metrics.startingPoints * 0.25), 0, 1);
  const rageNorm = clamp(metrics.rageTriggers / 2, 0, 1);
  const comebackDrama = Math.round((deficitNorm * 0.7 + rageNorm * 0.3) * 15);

  // 5. Finale (weight 15): decisive KO or tight timeout/draw (draws are not penalized)
  let finaleNorm = 0.65;
  if (metrics.outcome.reason === 'ko') {
    finaleNorm = metrics.shortKo ? 0.7 : 1.0;
  } else if (metrics.outcome.reason === 'draw') {
    finaleNorm = 0.9;
  } else if (metrics.minFinalScoreGap <= 2) {
    finaleNorm = 0.85;
  }
  const finale = Math.round(finaleNorm * 15);

  // 6. Variation (weight 10): clashes + orbs + pressure
  const clashNorm = clamp(metrics.weaponClashes / 6, 0, 1);
  const orbNorm = clamp(metrics.orbsCollected / 3, 0, 1);
  const pressureNorm = metrics.pressureEntered ? 1 : 0;
  const variation = Math.round((clashNorm * 0.4 + orbNorm * 0.4 + pressureNorm * 0.2) * 10);

  const total = clamp(
    hookSpeed + pacingContinuity + competitiveTension + comebackDrama + finale + variation,
    0,
    100
  );

  return {
    version: CONTENT_SCORE_VERSION,
    total,
    passesHardGate: gateReasons.length === 0,
    gateReasons,
    components: {
      hookSpeed,
      pacingContinuity,
      competitiveTension,
      comebackDrama,
      finale,
      variation,
    },
  };
}
