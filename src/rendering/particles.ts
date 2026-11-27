import { SeededRNG } from '../core/prng.ts';
import type { QualityPreset } from '../types/contracts.ts';

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'spark' | 'ring' | 'burst';
}

export interface ShockRing {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
  lineWidth: number;
}

const QUALITY_CAPS: Readonly<Record<QualityPreset, number>> = {
  high: 220,
  balanced: 120,
  compatibility: 60,
};

export class VfxPool {
  private particles: Particle[] = [];
  private rings: ShockRing[] = [];
  private cursor = 0;
  private cap: number;
  private rng = new SeededRNG('vfx-presentation');

  constructor(quality: QualityPreset, reducedEffects: boolean) {
    const baseCap = QUALITY_CAPS[quality];
    this.cap = reducedEffects ? Math.max(24, Math.floor(baseCap * 0.45)) : baseCap;
    this.allocatePool();
  }

  private allocatePool(): void {
    this.particles = Array.from({ length: this.cap }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      size: 3,
      color: '#ffffff',
      kind: 'spark',
    }));
    this.rings = Array.from({ length: 24 }, () => ({
      active: false,
      x: 0,
      y: 0,
      radius: 10,
      maxRadius: 80,
      life: 0,
      maxLife: 1,
      color: '#ffffff',
      lineWidth: 4,
    }));
    this.cursor = 0;
  }

  configure(quality: QualityPreset, reducedEffects: boolean): void {
    const nextCap = reducedEffects
      ? Math.max(24, Math.floor(QUALITY_CAPS[quality] * 0.45))
      : QUALITY_CAPS[quality];
    if (nextCap !== this.cap) {
      this.cap = nextCap;
      this.allocatePool();
    }
  }

  clear(seed = 'vfx-presentation'): void {
    this.rng = new SeededRNG(seed);
    for (const p of this.particles) p.active = false;
    for (const r of this.rings) r.active = false;
    this.cursor = 0;
  }

  spawnSparks(
    x: number,
    y: number,
    nx: number,
    ny: number,
    count: number,
    colors: readonly string[],
    speedMin = 180,
    speedMax = 520
  ): void {
    const baseAngle = Math.atan2(ny, nx);
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % this.particles.length;
      if (!p) continue;

      const spread = (this.rng.next() - 0.5) * 1.9;
      const angle = baseAngle + spread;
      const speed = this.rng.range(speedMin, speedMax);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.maxLife = this.rng.range(0.18, 0.42);
      p.life = p.maxLife;
      p.size = this.rng.range(3, 7);
      p.color = this.rng.pick(colors);
      p.kind = 'spark';
    }
  }

  spawnRing(x: number, y: number, maxRadius: number, color: string, lineWidth = 5, maxLife = 0.28): void {
    const slot = this.rings.find((r) => !r.active) ?? this.rings[0];
    if (!slot) return;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.radius = 12;
    slot.maxRadius = maxRadius;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.color = color;
    slot.lineWidth = lineWidth;
  }

  update(dt: number): void {
    const drag = Math.pow(0.06, dt);
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy *= drag;
    }

    for (const r of this.rings) {
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        continue;
      }
      const progress = 1 - r.life / r.maxLife;
      r.radius = 12 + (r.maxRadius - 12) * (1 - Math.pow(1 - progress, 3));
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    // Draw expanding shock rings
    for (const r of this.rings) {
      if (!r.active) continue;
      const alpha = Math.max(0, r.life / r.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = r.lineWidth * alpha;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Draw particles
    for (const p of this.particles) {
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
