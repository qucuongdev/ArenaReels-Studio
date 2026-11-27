import { describe, expect, it } from 'vitest';
import { SessionController } from '../../src/app/sessionController.ts';
import { createDefaultMatchConfig, resolveSimulationConfig } from '../../src/config/defaults.ts';

function createFakeCanvas(): HTMLCanvasElement {
  const noop = () => undefined;
  const ctx = {
    save: noop,
    restore: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    bezierCurveTo: noop,
    rect: noop,
    roundRect: noop,
    fillRect: noop,
    strokeRect: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    drawImage: noop,
    fillText: noop,
    strokeText: noop,
    setLineDash: noop,
    measureText: () => ({ width: 20 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
  } as unknown as CanvasRenderingContext2D;

  return {
    width: 1080,
    height: 1920,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
}

describe('SessionController 50-Cycle Soak Test (AC-15)', () => {
  it('completes 50 preview/cancel/replay cycles with zero leaked timers or RAFs', async () => {
    const prevDoc = (globalThis as Record<string, unknown>)['document'];
    (globalThis as Record<string, unknown>)['document'] = {
      hidden: false,
      createElement: () => createFakeCanvas(),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };

    const activeRafs = new Set<number>();
    const activeTimers = new Set<number>();
    let nextId = 1;
    const rafQueue = new Map<number, (t: number) => void>();

    const canvas = createFakeCanvas();
    const cfg = {
      ...createDefaultMatchConfig('soak-1'),
      simulation: resolveSimulationConfig({
        seed: 'soak-1',
        pacingOverrides: { hardDeadlineTicks: 6, timeoutTransitionTicks: 1, resultHoldTicks: 1 },
      }),
    };

    const controller = new SessionController({
      canvas,
      initialConfig: cfg,
      adapters: {
        nowMs: () => 1000,
        scheduleRaf: (cb) => {
          const id = nextId++;
          activeRafs.add(id);
          rafQueue.set(id, cb);
          return id;
        },
        cancelRaf: (id) => {
          activeRafs.delete(id);
          rafQueue.delete(id);
        },
        setTimer: (cb) => {
          const id = nextId++;
          activeTimers.add(id);
          queueMicrotask(() => {
            if (activeTimers.has(id)) {
              activeTimers.delete(id);
              cb();
            }
          });
          return id;
        },
        clearTimer: (id) => {
          activeTimers.delete(id);
        },
        createObjectUrl: () => 'blob:soak',
        revokeObjectUrl: () => undefined,
        triggerDownload: () => true,
      },
    });

    const firePendingRaf = (t: number) => {
      const entries = [...rafQueue.entries()];
      for (const [id, cb] of entries) {
        rafQueue.delete(id);
        activeRafs.delete(id);
        cb(t);
      }
    };

    try {
      for (let cycle = 0; cycle < 50; cycle++) {
        await controller.startSession({ record: false });
        if (cycle % 5 === 0) {
          controller.cancel();
          expect(activeRafs.size).toBe(0);
          expect(activeTimers.size).toBe(0);
        } else {
          for (let f = 0; f < 10 && controller.getStatus().state !== 'RESULT'; f++) {
            firePendingRaf(1000 + (f + 1) * 16.6);
          }
          await new Promise((r) => setTimeout(r, 5));
          expect(['COMPLETED', 'RESULT']).toContain(controller.getStatus().state);
          if (controller.getStatus().state !== 'COMPLETED') {
            controller.cancel();
          }
        }
        controller.resetToIdle();
      }

      await controller.dispose();
      expect(activeRafs.size).toBe(0);
      expect(activeTimers.size).toBe(0);
    } finally {
      if (prevDoc === undefined) {
        delete (globalThis as Record<string, unknown>)['document'];
      } else {
        (globalThis as Record<string, unknown>)['document'] = prevDoc;
      }
    }
  });
});
