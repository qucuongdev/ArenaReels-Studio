import type { AspectRatio } from '../types/contracts.ts';

export interface SafeZoneInsets {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface AspectRatioSpec {
  readonly id: AspectRatio;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly safeZoneRatios: SafeZoneInsets;
  /** Normalized arena center & max radius fraction within safe area */
  readonly arenaCenterXRatio: number;
  readonly arenaCenterYRatio: number;
  readonly arenaMaxWidthRatio: number;
  readonly arenaMaxHeightRatio: number;
}

export const ASPECT_RATIOS: Readonly<Record<AspectRatio, AspectRatioSpec>> = {
  '9:16': {
    id: '9:16',
    label: 'Vertical (9:16)',
    width: 1080,
    height: 1920,
    safeZoneRatios: { left: 0.07, right: 0.16, top: 0.10, bottom: 0.20 },
    arenaCenterXRatio: 0.50,
    arenaCenterYRatio: 0.52,
    arenaMaxWidthRatio: 0.78,
    arenaMaxHeightRatio: 0.44,
  },
  '16:9': {
    id: '16:9',
    label: 'Widescreen (16:9)',
    width: 1920,
    height: 1080,
    safeZoneRatios: { left: 0.06, right: 0.06, top: 0.06, bottom: 0.06 },
    arenaCenterXRatio: 0.50,
    arenaCenterYRatio: 0.56,
    arenaMaxWidthRatio: 0.44,
    arenaMaxHeightRatio: 0.72,
  },
  '1:1': {
    id: '1:1',
    label: 'Square (1:1)',
    width: 1080,
    height: 1080,
    safeZoneRatios: { left: 0.06, right: 0.06, top: 0.06, bottom: 0.06 },
    arenaCenterXRatio: 0.50,
    arenaCenterYRatio: 0.56,
    arenaMaxWidthRatio: 0.76,
    arenaMaxHeightRatio: 0.68,
  },
};

export interface WorldViewportTransform {
  readonly centerX: number;
  readonly centerY: number;
  readonly scale: number;
  readonly safeLeft: number;
  readonly safeRight: number;
  readonly safeTop: number;
  readonly safeBottom: number;
}

export function computeViewportTransform(
  ratio: AspectRatio,
  initialArenaRadius: number
): WorldViewportTransform {
  const spec = ASPECT_RATIOS[ratio];
  const maxW = spec.width * spec.arenaMaxWidthRatio;
  const maxH = spec.height * spec.arenaMaxHeightRatio;
  const diameter = initialArenaRadius * 2;
  const scale = Math.min(maxW / diameter, maxH / diameter);

  return {
    centerX: spec.width * spec.arenaCenterXRatio,
    centerY: spec.height * spec.arenaCenterYRatio,
    scale,
    safeLeft: spec.width * spec.safeZoneRatios.left,
    safeRight: spec.width * (1 - spec.safeZoneRatios.right),
    safeTop: spec.height * spec.safeZoneRatios.top,
    safeBottom: spec.height * (1 - spec.safeZoneRatios.bottom),
  };
}
