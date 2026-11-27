import type { Vec2 } from '../types/contracts.ts';
import { clamp, EPSILON } from '../utils/math.ts';

export interface SegmentCircleResult {
  readonly distSq: number;
  readonly closest: Vec2;
  readonly t: number;
}

export interface SegmentSegmentResult {
  readonly distSq: number;
  readonly pointA: Vec2;
  readonly pointB: Vec2;
  readonly tA: number;
  readonly tB: number;
}

export function closestPointOnSegment(p: Vec2, a: Vec2, b: Vec2): SegmentCircleResult {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abLenSq = abx * abx + aby * aby;

  if (abLenSq <= EPSILON) {
    const dx = p.x - a.x;
    const dy = p.y - a.y;
    return {
      distSq: dx * dx + dy * dy,
      closest: { x: a.x, y: a.y },
      t: 0,
    };
  }

  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const t = clamp((apx * abx + apy * aby) / abLenSq, 0, 1);
  const cx = a.x + abx * t;
  const cy = a.y + aby * t;
  const dx = p.x - cx;
  const dy = p.y - cy;

  return {
    distSq: dx * dx + dy * dy,
    closest: { x: cx, y: cy },
    t,
  };
}

/**
 * Exact 2D segment-to-segment closest points (Ericson, Real-Time Collision Detection).
 * Handles degenerate zero-length and parallel segments without NaN.
 */
export function closestPointsBetweenSegments(
  p1: Vec2,
  q1: Vec2,
  p2: Vec2,
  q2: Vec2
): SegmentSegmentResult {
  const d1x = q1.x - p1.x;
  const d1y = q1.y - p1.y;
  const d2x = q2.x - p2.x;
  const d2y = q2.y - p2.y;
  const rx = p1.x - p2.x;
  const ry = p1.y - p2.y;

  const a = d1x * d1x + d1y * d1y;
  const e = d2x * d2x + d2y * d2y;
  const f = d2x * rx + d2y * ry;

  let s: number;
  let t: number;

  if (a <= EPSILON && e <= EPSILON) {
    const dx = p1.x - p2.x;
    const dy = p1.y - p2.y;
    return {
      distSq: dx * dx + dy * dy,
      pointA: { x: p1.x, y: p1.y },
      pointB: { x: p2.x, y: p2.y },
      tA: 0,
      tB: 0,
    };
  }

  if (a <= EPSILON) {
    s = 0;
    t = clamp(f / e, 0, 1);
  } else {
    const c = d1x * rx + d1y * ry;
    if (e <= EPSILON) {
      t = 0;
      s = clamp(-c / a, 0, 1);
    } else {
      const b = d1x * d2x + d1y * d2y;
      const denom = a * e - b * b;

      if (denom > EPSILON) {
        s = clamp((b * f - c * e) / denom, 0, 1);
      } else {
        s = 0;
      }

      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = clamp((b - c) / a, 0, 1);
      }
    }
  }

  const c1x = p1.x + d1x * s;
  const c1y = p1.y + d1y * s;
  const c2x = p2.x + d2x * t;
  const c2y = p2.y + d2y * t;
  const dx = c1x - c2x;
  const dy = c1y - c2y;

  return {
    distSq: dx * dx + dy * dy,
    pointA: { x: c1x, y: c1y },
    pointB: { x: c2x, y: c2y },
    tA: s,
    tB: t,
  };
}

export interface BladeSegment {
  readonly a: Vec2;
  readonly b: Vec2;
  readonly angle: number;
  readonly bladeIndex: 0 | 1;
}

export function getBladeSegment(
  x: number,
  y: number,
  bodyRadius: number,
  weaponOffset: number,
  weaponReach: number,
  weaponAngle: number,
  bladeIndex: 0 | 1
): BladeSegment {
  const angle = bladeIndex === 0 ? weaponAngle : weaponAngle + Math.PI;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const inner = bodyRadius + weaponOffset;
  const outer = inner + weaponReach;
  return {
    a: { x: x + cos * inner, y: y + sin * inner },
    b: { x: x + cos * outer, y: y + sin * outer },
    angle,
    bladeIndex,
  };
}
