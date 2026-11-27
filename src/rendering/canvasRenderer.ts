import { ASPECT_RATIOS, computeViewportTransform, type WorldViewportTransform } from '../config/aspectRatios.ts';
import { getThemeDefinition, type ThemeDefinition } from '../config/themes.ts';
import type {
  AspectRatio,
  FighterId,
  FighterPresentation,
  GameEvent,
  GameSnapshot,
  PresentationConfig,
  WeaponVisualStyle,
} from '../types/contracts.ts';
import { clamp, lerp, lerpAngle } from '../utils/math.ts';
import { renderDefaultCrestToCanvas } from './defaultAvatars.ts';
import { VfxPool } from './particles.ts';

interface TrailSample {
  x: number;
  y: number;
  angle: number;
  reach: number;
  bodyRadius: number;
  twin: boolean;
}

interface CalloutItem {
  text: string;
  color: string;
  life: number;
  maxLife: number;
  yOffset: number;
}

interface FlyingIcon {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface RenderAvatarMap {
  blue: HTMLCanvasElement | HTMLImageElement | ImageBitmap | null;
  red: HTMLCanvasElement | HTMLImageElement | ImageBitmap | null;
}

const FONT_STACK = '"Inter", "Segoe UI", system-ui, -apple-system, "Noto Sans", sans-serif';

export class CanvasRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private vfx: VfxPool;

  private bgCache: HTMLCanvasElement | null = null;
  private bgCacheKey = '';

  private defaultCrests: Record<FighterId, { key: string; canvas: HTMLCanvasElement } | null> = {
    blue: null,
    red: null,
  };
  private customAvatars: RenderAvatarMap = { blue: null, red: null };

  private trails: Record<FighterId, TrailSample[]> = { blue: [], red: [] };
  private callouts: CalloutItem[] = [];
  private flyingIcons: FlyingIcon[] = [];

  private shakeMagnitude = 0;
  private shakePhase = 0;
  private lastProcessedSequence = 0;
  private leaderForComeback: FighterId | null = null;
  private lastRenderTimeSec = 0;

  constructor(canvas: HTMLCanvasElement, presentation: PresentationConfig) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Failed to acquire 2D rendering context');
    }
    this.ctx = ctx;
    this.vfx = new VfxPool(presentation.quality, presentation.reducedEffects);
    this.syncCanvasResolution(presentation.ratio);
  }

  setCustomAvatars(avatars: RenderAvatarMap): void {
    this.customAvatars = { ...avatars };
  }

  syncCanvasResolution(ratio: AspectRatio): void {
    const spec = ASPECT_RATIOS[ratio];
    if (this.canvas.width !== spec.width || this.canvas.height !== spec.height) {
      this.canvas.width = spec.width;
      this.canvas.height = spec.height;
    }
  }

  resetMatchEffects(presentation: PresentationConfig, seed: string): void {
    this.vfx.configure(presentation.quality, presentation.reducedEffects);
    this.vfx.clear(`${seed}-vfx`);
    this.trails = { blue: [], red: [] };
    this.callouts = [];
    this.flyingIcons = [];
    this.shakeMagnitude = 0;
    this.shakePhase = 0;
    this.lastProcessedSequence = 0;
    this.leaderForComeback = null;
    this.lastRenderTimeSec = 0;
  }

  private getDefaultCrest(id: FighterId, color: string): HTMLCanvasElement {
    const key = `${id}:${color}`;
    const cached = this.defaultCrests[id];
    if (cached && cached.key === key) {
      return cached.canvas;
    }
    const created = renderDefaultCrestToCanvas(id, color, 256);
    this.defaultCrests[id] = { key, canvas: created };
    return created;
  }

  private getBackgroundLayer(
    theme: ThemeDefinition,
    ratio: AspectRatio,
    arenaColor: string
  ): HTMLCanvasElement {
    const spec = ASPECT_RATIOS[ratio];
    const key = `${theme.id}:${ratio}:${arenaColor}`;
    if (this.bgCache && this.bgCacheKey === key) {
      return this.bgCache;
    }

    const off = document.createElement('canvas');
    off.width = spec.width;
    off.height = spec.height;
    const g = off.getContext('2d', { alpha: false });
    if (!g) return off;

    // Base vertical gradient
    const bgGrad = g.createLinearGradient(0, 0, 0, spec.height);
    bgGrad.addColorStop(0, theme.palette.bgTop);
    bgGrad.addColorStop(0.5, theme.palette.bgAccent);
    bgGrad.addColorStop(1, theme.palette.bgBottom);
    g.fillStyle = bgGrad;
    g.fillRect(0, 0, spec.width, spec.height);

    // Soft radial stadium / ambient spotlight behind arena
    const vp = computeViewportTransform(ratio, 500);
    const spotR = Math.max(spec.width, spec.height) * 0.55;
    const spot = g.createRadialGradient(vp.centerX, vp.centerY, 40, vp.centerX, vp.centerY, spotR);
    spot.addColorStop(0, theme.palette.arenaGlow);
    spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = spot;
    g.fillRect(0, 0, spec.width, spec.height);

    // Theme-specific subtle static environment detail
    if (theme.id === 'football') {
      g.save();
      g.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      g.lineWidth = 3;
      const stripeW = spec.width / 8;
      g.fillStyle = 'rgba(255, 255, 255, 0.018)';
      for (let i = 0; i < 8; i += 2) {
        g.fillRect(i * stripeW, 0, stripeW, spec.height);
      }
      // Pitch halfway line
      g.beginPath();
      g.moveTo(0, vp.centerY);
      g.lineTo(spec.width, vp.centerY);
      g.stroke();
      g.restore();
    } else if (theme.id === 'multiverse') {
      g.save();
      // Deterministic procedural starfield
      let s = 0x13579bdf;
      const rand = () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
      };
      for (let i = 0; i < 110; i++) {
        const sx = rand() * spec.width;
        const sy = rand() * spec.height;
        const sr = 0.8 + rand() * 2.1;
        g.fillStyle = `rgba(244, 232, 255, ${(0.18 + rand() * 0.5).toFixed(2)})`;
        g.beginPath();
        g.arc(sx, sy, sr, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
    } else if (theme.id === 'tech') {
      g.save();
      g.strokeStyle = 'rgba(34, 211, 238, 0.07)';
      g.lineWidth = 1.5;
      const gridStep = 64;
      for (let x = 0; x <= spec.width; x += gridStep) {
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, spec.height);
        g.stroke();
      }
      for (let y = 0; y <= spec.height; y += gridStep) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(spec.width, y);
        g.stroke();
      }
      g.restore();
    } else {
      // Custom studio subtle radial vignette & rings
      g.save();
      g.strokeStyle = 'rgba(255, 255, 255, 0.04)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(vp.centerX, vp.centerY, 500 * vp.scale * 1.18, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    this.bgCache = off;
    this.bgCacheKey = key;
    return off;
  }

  ingestEvents(
    events: readonly GameEvent[],
    snapshot: Readonly<GameSnapshot>,
    presentation: PresentationConfig
  ): void {
    const theme = getThemeDefinition(presentation.theme);
    const bluePres = presentation.fighters[0];
    const redPres = presentation.fighters[1];
    const reduced = presentation.reducedEffects;

    for (const ev of events) {
      if (ev.sequence <= this.lastProcessedSequence) continue;
      this.lastProcessedSequence = ev.sequence;

      switch (ev.type) {
        case 'body_hit': {
          const attackerColor = ev.attacker === 'blue' ? bluePres.color : redPres.color;
          const targetColor = ev.target === 'blue' ? bluePres.color : redPres.color;
          const sparkCount = reduced ? (ev.strong ? 8 : 4) : ev.strong ? 18 : 10;
          this.vfx.spawnSparks(
            ev.position.x,
            ev.position.y,
            ev.normal.x,
            ev.normal.y,
            sparkCount,
            [attackerColor, '#ffffff', theme.palette.sparkCore],
            190,
            ev.strong ? 560 : 380
          );
          this.vfx.spawnRing(
            ev.position.x,
            ev.position.y,
            ev.strong ? 115 : 75,
            attackerColor,
            ev.strong ? 6 : 4,
            0.25
          );

          // Flying score icon burst from target
          const targetFighter = snapshot.fighters.find((f) => f.id === ev.target);
          if (targetFighter) {
            this.flyingIcons.push({
              x: targetFighter.position.x,
              y: targetFighter.position.y - targetFighter.bodyRadius,
              vx: ev.normal.x * 160 + (ev.target === 'blue' ? -40 : 40),
              vy: -240,
              life: 0.55,
              maxLife: 0.55,
              color: targetColor,
            });
          }

          if (!reduced) {
            this.shakeMagnitude = Math.max(this.shakeMagnitude, ev.strong ? 9.5 : 4.2);
          }

          if (ev.combo >= 2) {
            this.pushCallout(
              `COMBO ×${ev.combo}!`,
              attackerColor,
              0.95
            );
          }
          break;
        }
        case 'weapon_clash': {
          const count = reduced ? 5 : 11;
          this.vfx.spawnSparks(
            ev.position.x,
            ev.position.y,
            0,
            -1,
            count,
            ['#ffffff', '#fde047', theme.palette.sparkAccent],
            220,
            480
          );
          this.vfx.spawnRing(ev.position.x, ev.position.y, 64, '#fef08a', 3.5, 0.2);
          if (!reduced) {
            this.shakeMagnitude = Math.max(this.shakeMagnitude, 2.5);
          }
          break;
        }
        case 'score_changed': {
          const b = snapshot.fighters[0].score;
          const r = snapshot.fighters[1].score;
          if (b > r) {
            if (this.leaderForComeback === 'red') {
              this.pushCallout('COMEBACK!', bluePres.color, 1.15);
            }
            this.leaderForComeback = 'blue';
          } else if (r > b) {
            if (this.leaderForComeback === 'blue') {
              this.pushCallout('COMEBACK!', redPres.color, 1.15);
            }
            this.leaderForComeback = 'red';
          }
          break;
        }
        case 'rage_entered': {
          const color = ev.fighter === 'blue' ? bluePres.color : redPres.color;
          this.pushCallout('LAST 5! RAGE', color, 1.3);
          const f = snapshot.fighters.find((x) => x.id === ev.fighter);
          if (f) {
            this.vfx.spawnRing(f.position.x, f.position.y, 140, color, 7, 0.38);
          }
          break;
        }
        case 'orb_collected': {
          const color = ev.fighter === 'blue' ? bluePres.color : redPres.color;
          const label =
            ev.orbType === 'twin-blade'
              ? 'TWIN BLADE!'
              : ev.orbType === 'overdrive'
                ? 'OVERDRIVE!'
                : ev.healApplied > 0
                  ? `+${ev.healApplied} HEAL!`
                  : 'MAX HP!';
          this.pushCallout(label, '#fde047', 1.05);
          this.vfx.spawnRing(ev.position.x, ev.position.y, 95, color, 5, 0.3);
          break;
        }
        case 'pressure_started': {
          this.pushCallout(
            ev.phase === 'sudden-death' ? 'SUDDEN DEATH!' : 'ARENA SHRINKING!',
            theme.palette.pressureRing,
            1.2
          );
          break;
        }
        case 'final_hit': {
          if (ev.outcome.reason === 'ko') {
            this.vfx.spawnSparks(
              ev.position.x,
              ev.position.y,
              1,
              0,
              reduced ? 14 : 36,
              ['#ffffff', '#fde047', bluePres.color, redPres.color],
              240,
              680
            );
            this.vfx.spawnRing(ev.position.x, ev.position.y, 210, '#ffffff', 8, 0.5);
            if (!reduced) {
              this.shakeMagnitude = 11.5;
            }
          }
          break;
        }
        default:
          break;
      }
    }
  }

  private pushCallout(text: string, color: string, duration = 1.0): void {
    // Limit callouts on screen simultaneously so mobile preview remains crisp
    if (this.callouts.length >= 2) {
      this.callouts.shift();
    }
    this.callouts.push({
      text,
      color,
      life: duration,
      maxLife: duration,
      yOffset: 0,
    });
  }

  render(params: {
    snapshot: Readonly<GameSnapshot>;
    presentation: PresentationConfig;
    alpha: number;
    nowSec: number;
    showResultCard: boolean;
    isRecording: boolean;
  }): void {
    const { snapshot, presentation, alpha, nowSec, showResultCard, isRecording } = params;
    const dt =
      this.lastRenderTimeSec > 0 ? clamp(nowSec - this.lastRenderTimeSec, 0, 0.05) : 1 / 60;
    this.lastRenderTimeSec = nowSec;

    this.syncCanvasResolution(presentation.ratio);
    const theme = getThemeDefinition(presentation.theme);
    const spec = ASPECT_RATIOS[presentation.ratio];
    const vp = computeViewportTransform(presentation.ratio, snapshot.initialArenaRadius);

    // Update cosmetic animations
    const effectDt = dt * (snapshot.phase === 'FINISHING' ? 0.38 : 1.0);
    this.vfx.update(effectDt);
    this.updateCalloutsAndIcons(dt);
    this.shakeMagnitude *= Math.pow(0.0005, dt);
    if (this.shakeMagnitude < 0.15) this.shakeMagnitude = 0;
    this.shakePhase += dt * 52;

    // Update weapon trails
    for (const f of snapshot.fighters) {
      const ix = lerp(f.prevPosition.x, f.position.x, alpha);
      const iy = lerp(f.prevPosition.y, f.position.y, alpha);
      const iAngle = lerpAngle(f.prevWeaponAngle, f.weaponAngle, alpha);
      const list = this.trails[f.id];
      list.push({
        x: ix,
        y: iy,
        angle: iAngle,
        reach: f.weaponReach,
        bodyRadius: f.bodyRadius,
        twin: f.twinBladeTicks > 0,
      });
      const maxSamples = presentation.quality === 'compatibility' ? 5 : 9;
      while (list.length > maxSamples) list.shift();
    }

    const ctx = this.ctx;

    // 1. Draw cached background
    const bg = this.getBackgroundLayer(theme, presentation.ratio, presentation.arenaColor);
    ctx.drawImage(bg, 0, 0);

    // 2. World transform + camera shake + final KO zoom (HUD is drawn AFTER restoring transform!)
    ctx.save();
    let zoom = 1.0;
    let camTargetX = 0;
    let camTargetY = 0;

    if (snapshot.phase === 'FINISHING' || showResultCard) {
      const totalCinematic = 0.75;
      const remaining = snapshot.finalCinematicRemainingTicks / 120;
      const progress = clamp(1 - remaining / totalCinematic, 0, 1);
      const easeOut = 1 - Math.pow(1 - progress, 3);
      zoom = snapshot.outcome?.reason === 'ko' ? 1 + 0.09 * easeOut : 1 + 0.03 * easeOut;
      if (snapshot.focusPoint) {
        camTargetX = clamp(snapshot.focusPoint.x * 0.25, -140, 140) * easeOut;
        camTargetY = clamp(snapshot.focusPoint.y * 0.25, -140, 140) * easeOut;
      }
    }

    const shakeX =
      this.shakeMagnitude > 0 ? Math.sin(this.shakePhase * 1.3) * this.shakeMagnitude : 0;
    const shakeY =
      this.shakeMagnitude > 0 ? Math.cos(this.shakePhase * 1.7) * this.shakeMagnitude : 0;

    ctx.translate(vp.centerX + shakeX, vp.centerY + shakeY);
    ctx.scale(vp.scale * zoom, vp.scale * zoom);
    ctx.translate(-camTargetX, -camTargetY);

    this.drawArenaWorld(ctx, snapshot, presentation, theme, alpha, nowSec);
    ctx.restore();

    // 3. Draw crisp HUD (unaffected by camera zoom/shake)
    this.drawHud(ctx, snapshot, presentation, theme, vp, spec.width, spec.height);

    // 4. Draw floating callouts inside safe center top
    this.drawCallouts(ctx, vp, spec.width);

    // 5. Result Card Overlay (only during RESULT hold / FINISHED)
    if (showResultCard && snapshot.outcome) {
      this.drawResultCard(ctx, snapshot, presentation, theme, vp, spec.width, spec.height);
    }

    // 6. Safe zone guide overlay (NEVER drawn while recording!)
    if (presentation.showSafeZones && !isRecording) {
      this.drawSafeZoneGuide(ctx, vp, spec.width, spec.height);
    }
  }

  private updateCalloutsAndIcons(dt: number): void {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      if (!c) continue;
      c.life -= dt;
      c.yOffset -= dt * 28;
      if (c.life <= 0) {
        this.callouts.splice(i, 1);
      }
    }

    for (let i = this.flyingIcons.length - 1; i >= 0; i--) {
      const icon = this.flyingIcons[i];
      if (!icon) continue;
      icon.life -= dt;
      icon.x += icon.vx * dt;
      icon.y += icon.vy * dt;
      icon.vy += 520 * dt;
      if (icon.life <= 0) {
        this.flyingIcons.splice(i, 1);
      }
    }
  }

  private drawArenaWorld(
    ctx: CanvasRenderingContext2D,
    snapshot: Readonly<GameSnapshot>,
    presentation: PresentationConfig,
    theme: ThemeDefinition,
    alpha: number,
    nowSec: number
  ): void {
    const arenaColor =
      presentation.theme === 'custom' ? presentation.arenaColor : theme.palette.arenaRing;

    // Initial outer arena ghost ring when shrinking
    if (snapshot.arenaRadius < snapshot.initialArenaRadius - 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.setLineDash([14, 12]);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, snapshot.initialArenaRadius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Active arena floor fill
    ctx.save();
    ctx.fillStyle = theme.palette.arenaFill;
    ctx.beginPath();
    ctx.arc(0, 0, snapshot.arenaRadius, 0, Math.PI * 2);
    ctx.fill();

    // Football pitch markings inside circular arena
    if (presentation.theme === 'football') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, Math.min(snapshot.arenaRadius * 0.34, 160), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-snapshot.arenaRadius, 0);
      ctx.lineTo(snapshot.arenaRadius, 0);
      ctx.stroke();
    } else if (presentation.theme === 'tech') {
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, snapshot.arenaRadius * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crisp outer boundary ring + subtle pressure ring
    ctx.strokeStyle = snapshot.suddenDeathActive
      ? theme.palette.pressureRing
      : snapshot.shrinkActive
        ? theme.palette.pressureRing
        : arenaColor;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(0, 0, snapshot.arenaRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, snapshot.arenaRadius - 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Chaos Orb
    if (snapshot.activeOrb) {
      this.drawOrb(ctx, snapshot.activeOrb, nowSec);
    }

    // Weapon trails
    for (const f of snapshot.fighters) {
      const fPres = f.id === 'blue' ? presentation.fighters[0] : presentation.fighters[1];
      this.drawWeaponTrails(ctx, this.trails[f.id], fPres.color, f.rageActive);
    }

    // Score icon orbit & Fighters
    for (const f of snapshot.fighters) {
      const fPres = f.id === 'blue' ? presentation.fighters[0] : presentation.fighters[1];
      const ix = lerp(f.prevPosition.x, f.position.x, alpha);
      const iy = lerp(f.prevPosition.y, f.position.y, alpha);
      const iAngle = lerpAngle(f.prevWeaponAngle, f.weaponAngle, alpha);

      this.drawWeapon(
        ctx,
        ix,
        iy,
        f.bodyRadius,
        f.weaponReach,
        f.weaponThickness,
        iAngle,
        f.twinBladeTicks > 0,
        fPres.color,
        presentation.weaponStyle,
        f.rageActive
      );

      this.drawFighterBody(ctx, ix, iy, f, fPres, nowSec);
      this.drawScoreOrbit(
        ctx,
        ix,
        iy,
        f.bodyRadius,
        f.score,
        f.startingPoints,
        fPres.color,
        theme,
        presentation.scoreSymbol,
        nowSec
      );
    }

    // Flying broken score icons
    for (const icon of this.flyingIcons) {
      const a = Math.max(0, icon.life / icon.maxLife);
      ctx.save();
      ctx.globalAlpha = a;
      this.drawScoreIconShape(
        ctx,
        icon.x,
        icon.y,
        10,
        theme.scoreVectorKind,
        icon.color,
        presentation.scoreSymbol
      );
      ctx.restore();
    }

    // Pooled VFX particles & shock rings
    this.vfx.draw(ctx);
  }

  private drawOrb(
    ctx: CanvasRenderingContext2D,
    orb: NonNullable<GameSnapshot['activeOrb']>,
    nowSec: number
  ): void {
    const pulse = 1 + Math.sin(nowSec * 8) * 0.12;
    const ttlFraction = orb.remainingTicks / Math.max(1, orb.totalTicks);
    const orbColor =
      orb.type === 'twin-blade' ? '#38bdf8' : orb.type === 'overdrive' ? '#f59e0b' : '#4ade80';
    const label = orb.type === 'twin-blade' ? '×2' : orb.type === 'overdrive' ? '⚡' : '+3';

    ctx.save();
    ctx.translate(orb.position.x, orb.position.y);

    // Outer anticipation ring
    ctx.strokeStyle = orbColor;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, orb.radius * 1.45 * pulse, 0, Math.PI * 2);
    ctx.stroke();

    // TTL arc
    ctx.globalAlpha = 0.9;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, orb.radius * 1.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ttlFraction);
    ctx.stroke();

    // Core orb circle
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(0, 0, orb.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = orbColor;
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 18px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 1);
    ctx.restore();
  }

  private drawWeaponTrails(
    ctx: CanvasRenderingContext2D,
    samples: readonly TrailSample[],
    color: string,
    rageActive: boolean
  ): void {
    if (samples.length < 2) return;
    for (let i = 0; i < samples.length - 1; i++) {
      const s = samples[i];
      if (!s) continue;
      const frac = (i + 1) / samples.length;
      const blades: (0 | 1)[] = s.twin ? [0, 1] : [0];
      for (const bIdx of blades) {
        const ang = bIdx === 0 ? s.angle : s.angle + Math.PI;
        const inner = s.bodyRadius + 4;
        const outer = inner + s.reach;
        ctx.save();
        ctx.globalAlpha = frac * (rageActive ? 0.32 : 0.22);
        ctx.strokeStyle = color;
        ctx.lineCap = 'round';
        ctx.lineWidth = 10 * frac;
        ctx.beginPath();
        ctx.moveTo(s.x + Math.cos(ang) * inner, s.y + Math.sin(ang) * inner);
        ctx.lineTo(s.x + Math.cos(ang) * outer, s.y + Math.sin(ang) * outer);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private drawWeapon(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    bodyRadius: number,
    reach: number,
    thickness: number,
    angle: number,
    twinBlade: boolean,
    color: string,
    style: WeaponVisualStyle,
    rageActive: boolean
  ): void {
    const blades: (0 | 1)[] = twinBlade ? [0, 1] : [0];
    for (const bIdx of blades) {
      const ang = bIdx === 0 ? angle : angle + Math.PI;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const inner = bodyRadius + 4;
      const outer = inner + reach;
      const ax = x + cos * inner;
      const ay = y + sin * inner;
      const bx = x + cos * outer;
      const by = y + sin * outer;

      ctx.save();
      // Outer energy sheath
      ctx.lineCap = 'round';
      ctx.strokeStyle = color;
      ctx.globalAlpha = rageActive ? 0.72 : 0.52;
      ctx.lineWidth = thickness * (style === 'lightsaber' ? 2.5 : 2.2);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Core blade
      ctx.globalAlpha = 1;
      ctx.strokeStyle = style === 'laser-blade' ? '#e0f2fe' : '#ffffff';
      ctx.lineWidth = thickness * 0.95;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Hilt collar
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(ax, ay, thickness * 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawFighterBody(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    fighter: GameSnapshot['fighters'][number],
    pres: FighterPresentation,
    nowSec: number
  ): void {
    const hitFlash = fighter.lastHitFlashTicks > 0;
    const squash = hitFlash ? 1.07 : 1.0;

    ctx.save();
    ctx.translate(x, y);

    // Rage flame aura
    if (fighter.rageActive) {
      const pulse = 1 + Math.sin(nowSec * 14) * 0.08;
      ctx.save();
      ctx.strokeStyle = pres.color;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(0, 0, fighter.bodyRadius * 1.28 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Overdrive ring
    if (fighter.overdriveTicks > 0) {
      ctx.save();
      ctx.strokeStyle = '#fbbf24';
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, fighter.bodyRadius * 1.18, nowSec * 5, nowSec * 5 + Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.scale(squash, 2 - squash);

    // Clipped circular avatar
    const r = fighter.bodyRadius;
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r - 3, 0, Math.PI * 2);
    ctx.clip();

    const customAvatar = this.customAvatars[fighter.id];
    const avatarSource = customAvatar ?? this.getDefaultCrest(fighter.id, pres.color);
    ctx.drawImage(avatarSource, -(r - 3), -(r - 3), (r - 3) * 2, (r - 3) * 2);

    if (hitFlash) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
      ctx.fillRect(-r, -r, r * 2, r * 2);
    }
    ctx.restore();

    // Crisp geometric two-layer border (distinct even without color)
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = pres.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    // Subtle center score badge inside body bottom edge for instant mobile readability
    ctx.fillStyle = 'rgba(9, 13, 22, 0.86)';
    ctx.beginPath();
    ctx.roundRect(-18, r - 12, 36, 22, 11);
    ctx.fill();
    ctx.strokeStyle = pres.color;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 15px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(fighter.score), 0, r - 1);

    ctx.restore();
  }

  private drawScoreOrbit(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    bodyRadius: number,
    score: number,
    startingPoints: number,
    color: string,
    theme: ThemeDefinition,
    customSymbol: string,
    nowSec: number
  ): void {
    if (score <= 0) return;

    const useTwoRings = startingPoints > 25 && score > 20;
    const innerCount = useTwoRings ? Math.min(20, score) : score;
    const outerCount = useTwoRings ? score - innerCount : 0;

    const innerRadius = bodyRadius + 18;
    const outerRadius = bodyRadius + 31;
    const iconSize = startingPoints > 25 ? 5.2 : 6.4;

    const drawRing = (count: number, radius: number, speed: number) => {
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + nowSec * speed;
        const ix = x + Math.cos(ang) * radius;
        const iy = y + Math.sin(ang) * radius;
        this.drawScoreIconShape(
          ctx,
          ix,
          iy,
          iconSize,
          theme.scoreVectorKind,
          color,
          customSymbol
        );
      }
    };

    drawRing(innerCount, innerRadius, 0.9);
    if (outerCount > 0) {
      drawRing(outerCount, outerRadius, -0.65);
    }
  }

  private drawScoreIconShape(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    kind: ThemeDefinition['scoreVectorKind'],
    color: string,
    customSymbol: string
  ): void {
    ctx.save();
    ctx.translate(x, y);

    if (kind === 'trophy') {
      ctx.fillStyle = '#fbbf24';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-r * 0.7, -r * 0.7);
      ctx.lineTo(r * 0.7, -r * 0.7);
      ctx.lineTo(r * 0.4, r * 0.25);
      ctx.lineTo(-r * 0.4, r * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillRect(-r * 0.16, r * 0.25, r * 0.32, r * 0.35);
      ctx.fillRect(-r * 0.48, r * 0.58, r * 0.96, r * 0.2);
    } else if (kind === 'heart') {
      ctx.fillStyle = '#fb7185';
      ctx.beginPath();
      ctx.moveTo(0, r * 0.7);
      ctx.bezierCurveTo(-r * 1.1, r * 0.1, -r * 0.9, -r * 0.9, 0, -r * 0.3);
      ctx.bezierCurveTo(r * 0.9, -r * 0.9, r * 1.1, r * 0.1, 0, r * 0.7);
      ctx.fill();
    } else if (kind === 'gem') {
      ctx.fillStyle = '#22d3ee';
      ctx.strokeStyle = '#ecfeff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.lineTo(r * 0.75, 0);
      ctx.lineTo(0, r * 0.85);
      ctx.lineTo(-r * 0.75, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.font = `${Math.round(r * 2.1)}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(customSymbol, 0, 1);
    }

    ctx.restore();
  }

  private drawHud(
    ctx: CanvasRenderingContext2D,
    snapshot: Readonly<GameSnapshot>,
    presentation: PresentationConfig,
    theme: ThemeDefinition,
    vp: WorldViewportTransform,
    width: number,
    _height: number
  ): void {
    const blue = snapshot.fighters[0];
    const red = snapshot.fighters[1];
    const bluePres = presentation.fighters[0];
    const redPres = presentation.fighters[1];

    const safeW = vp.safeRight - vp.safeLeft;
    const hudW = Math.min(safeW, presentation.ratio === '16:9' ? 860 : safeW);
    const hudX = vp.safeLeft + (safeW - hudW) * 0.5;
    const hudY = vp.safeTop + 8;

    // 1. Compact Header Title + Timer Pill
    ctx.save();
    ctx.fillStyle = theme.palette.hudMuted;
    ctx.font = `700 ${presentation.ratio === '16:9' ? 22 : 24}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const titleText = this.fitText(ctx, presentation.title.toUpperCase(), hudW * 0.68);
    ctx.fillText(titleText, hudX, hudY);

    const elapsedLabel = snapshot.suddenDeathActive
      ? `SUDDEN DEATH · ${snapshot.elapsedSec.toFixed(1)}s`
      : `${snapshot.elapsedSec.toFixed(1)}s`;
    ctx.textAlign = 'right';
    ctx.fillStyle = snapshot.suddenDeathActive ? theme.palette.pressureRing : theme.palette.hudText;
    ctx.fillText(elapsedLabel, hudX + hudW, hudY);

    // 2. Tug-of-war scoreboard card
    const cardY = hudY + 34;
    const cardH = presentation.ratio === '16:9' ? 92 : 108;
    ctx.fillStyle = theme.palette.hudBg;
    ctx.strokeStyle = theme.palette.hudBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(hudX, cardY, hudW, cardH, 16);
    ctx.fill();
    ctx.stroke();

    // Fighter Names & Big Scores
    const padX = 20;
    ctx.font = `800 ${presentation.ratio === '16:9' ? 24 : 28}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = bluePres.color;
    const bName = this.fitText(ctx, bluePres.name, hudW * 0.36);
    ctx.fillText(bName, hudX + padX, cardY + 30);

    ctx.textAlign = 'right';
    ctx.fillStyle = redPres.color;
    const rName = this.fitText(ctx, redPres.name, hudW * 0.36);
    ctx.fillText(rName, hudX + hudW - padX, cardY + 30);

    // Center Score Readout ("20 — 20")
    ctx.textAlign = 'center';
    ctx.font = `900 ${presentation.ratio === '16:9' ? 38 : 44}px ${FONT_STACK}`;
    ctx.fillStyle = theme.palette.hudText;
    ctx.fillText(`${blue.score}  —  ${red.score}`, hudX + hudW * 0.5, cardY + 32);

    // Tug-of-war bar
    const barX = hudX + padX;
    const barY = cardY + cardH - 28;
    const barW = hudW - padX * 2;
    const barH = 14;

    const total = blue.score + red.score;
    const blueRatio = total > 0 ? blue.score / total : 0.5;
    const splitX = barX + barW * blueRatio;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 7);
    ctx.clip();

    ctx.fillStyle = total > 0 ? bluePres.color : '#64748b';
    ctx.fillRect(barX, barY, splitX - barX, barH);
    ctx.fillStyle = total > 0 ? redPres.color : '#475569';
    ctx.fillRect(splitX, barY, barX + barW - splitX, barH);

    // White divider tick
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(splitX - 2, barY, 4, barH);
    ctx.restore();

    // 3. Hook Banner (prominent early, subtle after 2s)
    const hookTextRaw = presentation.hook
      .replace(/\{BLUE\}/g, bluePres.name)
      .replace(/\{RED\}/g, redPres.name);
    if (hookTextRaw) {
      const hookScale = snapshot.elapsedSec < 2.0 ? 1.0 : 0.84;
      const hookAlpha = snapshot.elapsedSec < 2.0 ? 1.0 : 0.72;
      const hookY = cardY + cardH + 20;
      ctx.save();
      ctx.globalAlpha = hookAlpha;
      ctx.translate(width * 0.5, hookY);
      ctx.scale(hookScale, hookScale);
      ctx.font = `900 ${presentation.ratio === '16:9' ? 32 : 36}px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.78)';
      const fittedHook = this.fitText(ctx, hookTextRaw, hudW);
      ctx.strokeText(fittedHook, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(fittedHook, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawCallouts(
    ctx: CanvasRenderingContext2D,
    vp: WorldViewportTransform,
    width: number
  ): void {
    const baseY = vp.safeBottom - 44;
    for (let i = 0; i < this.callouts.length; i++) {
      const c = this.callouts[i];
      if (!c) continue;
      const alpha = clamp(c.life / Math.min(0.3, c.maxLife), 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `900 38px ${FONT_STACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      const y = baseY - i * 48 + c.yOffset;
      ctx.strokeText(c.text, width * 0.5, y);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, width * 0.5, y);
      ctx.restore();
    }
  }

  private drawResultCard(
    ctx: CanvasRenderingContext2D,
    snapshot: Readonly<GameSnapshot>,
    presentation: PresentationConfig,
    theme: ThemeDefinition,
    vp: WorldViewportTransform,
    width: number,
    height: number
  ): void {
    const outcome = snapshot.outcome;
    if (!outcome) return;

    const blue = snapshot.fighters[0];
    const red = snapshot.fighters[1];
    const bluePres = presentation.fighters[0];
    const redPres = presentation.fighters[1];

    const winnerPres =
      outcome.winner === 'blue' ? bluePres : outcome.winner === 'red' ? redPres : null;
    const accent = winnerPres ? winnerPres.color : '#a855f7';

    const reasonText =
      outcome.reason === 'ko'
        ? 'KNOCKOUT'
        : outcome.reason === 'timeout'
          ? 'TIME LIMIT'
          : 'DRAW MATCH';
    const headline = winnerPres ? `${winnerPres.name} WINS!` : 'DRAW MATCH!';

    ctx.save();
    ctx.fillStyle = 'rgba(3, 6, 14, 0.62)';
    ctx.fillRect(0, 0, width, height);

    const safeW = vp.safeRight - vp.safeLeft;
    const cardW = Math.min(safeW * 0.94, 720);
    const cardH = 310;
    const cardX = vp.safeLeft + (safeW - cardW) * 0.5;
    const cardY = vp.centerY - cardH * 0.5;

    ctx.fillStyle = 'rgba(11, 15, 25, 0.95)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 24);
    ctx.fill();
    ctx.stroke();

    // Reason pill
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.roundRect(cardX + cardW * 0.5 - 110, cardY + 26, 220, 38, 19);
    ctx.fill();
    ctx.fillStyle = '#090d16';
    ctx.font = `900 20px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(reasonText, cardX + cardW * 0.5, cardY + 46);

    // Winner Headline
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 44px ${FONT_STACK}`;
    const fittedWinner = this.fitText(ctx, headline, cardW - 48);
    ctx.fillText(fittedWinner, cardX + cardW * 0.5, cardY + 122);

    // Final Score Summary
    ctx.font = `800 36px ${FONT_STACK}`;
    ctx.fillStyle = theme.palette.hudMuted;
    ctx.fillText(
      `${blue.score}  —  ${red.score}`,
      cardX + cardW * 0.5,
      cardY + 190
    );

    // Seed & Mode footer
    ctx.font = `600 18px ${FONT_STACK}`;
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(
      `${presentation.theme.toUpperCase()} · ${snapshot.mode.toUpperCase()} · SEED: ${snapshot.seed}`,
      cardX + cardW * 0.5,
      cardY + 258
    );

    ctx.restore();
  }

  private drawSafeZoneGuide(
    ctx: CanvasRenderingContext2D,
    vp: WorldViewportTransform,
    width: number,
    height: number
  ): void {
    ctx.save();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
    ctx.fillRect(0, 0, width, vp.safeTop);
    ctx.fillRect(0, vp.safeBottom, width, height - vp.safeBottom);
    ctx.fillRect(0, vp.safeTop, vp.safeLeft, vp.safeBottom - vp.safeTop);
    ctx.fillRect(vp.safeRight, vp.safeTop, width - vp.safeRight, vp.safeBottom - vp.safeTop);

    ctx.strokeStyle = 'rgba(248, 113, 113, 0.65)';
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 2;
    ctx.strokeRect(
      vp.safeLeft,
      vp.safeTop,
      vp.safeRight - vp.safeLeft,
      vp.safeBottom - vp.safeTop
    );
    ctx.restore();
  }

  private fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      const candidate = `${text.slice(0, mid)}…`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return lo <= 0 ? '…' : `${text.slice(0, lo)}…`;
  }

  dispose(): void {
    this.bgCache = null;
    this.defaultCrests = { blue: null, red: null };
    this.customAvatars = { blue: null, red: null };
  }
}
