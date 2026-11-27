import type { FighterId } from '../types/contracts.ts';

export function renderDefaultCrestToCanvas(
  id: FighterId,
  color: string,
  size = 256
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.46;

  // Deep radial core
  const grad = ctx.createRadialGradient(cx, cy - r * 0.25, r * 0.1, cx, cy, r);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.28, color);
  grad.addColorStop(1, '#090d16');

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Original geometric emblem (shield for Blue, twin-wing chevron for Red)
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.7)';
  ctx.lineWidth = size * 0.02;

  if (id === 'blue') {
    // Shield emblem
    const w = r * 0.48;
    const h = r * 0.56;
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.78);
    ctx.lineTo(w, -h * 0.44);
    ctx.lineTo(w * 0.82, h * 0.28);
    ctx.lineTo(0, h * 0.88);
    ctx.lineTo(-w * 0.82, h * 0.28);
    ctx.lineTo(-w, -h * 0.44);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner star diamond
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.35);
    ctx.lineTo(w * 0.35, 0);
    ctx.lineTo(0, h * 0.42);
    ctx.lineTo(-w * 0.35, 0);
    ctx.closePath();
    ctx.fill();
  } else {
    // Twin-wing crown / chevron emblem
    const s = r * 0.55;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.85);
    ctx.lineTo(s * 0.88, s * 0.35);
    ctx.lineTo(s * 0.32, s * 0.12);
    ctx.lineTo(0, s * 0.75);
    ctx.lineTo(-s * 0.32, s * 0.12);
    ctx.lineTo(-s * 0.88, s * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, -s * 0.12, s * 0.18, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  return canvas;
}
