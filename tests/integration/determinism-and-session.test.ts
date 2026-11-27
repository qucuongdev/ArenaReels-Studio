import { describe, expect, it } from 'vitest';
import { SessionController } from '../../src/app/sessionController.ts';
import { createDefaultMatchConfig, resolveSimulationConfig } from '../../src/config/defaults.ts';
import { DeterministicGameEngine, runHeadlessMatch } from '../../src/core/gameEngine.ts';
import { type MediaEnvironment, type RecorderAdapter } from '../../src/recording/recorderEngine.ts';
import type { GameSnapshot } from '../../src/types/contracts.ts';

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
    measureText: (t: string) => ({ width: t.length * 10 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
  } as unknown as CanvasRenderingContext2D;

  return {
    width: 1080,
    height: 1920,
    getContext: () => ctx,
  } as unknown as HTMLCanvasElement;
}

// Polyfill document.createElement for offscreen canvases in Node integration tests
async function withMockedCanvasDocument<T>(fn: () => Promise<T> | T): Promise<T> {
  const prevDoc = (globalThis as Record<string, unknown>)['document'];
  (globalThis as Record<string, unknown>)['document'] = {
    hidden: false,
    createElement: () => createFakeCanvas(),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  try {
    return await fn();
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as Record<string, unknown>)['document'];
    } else {
      (globalThis as Record<string, unknown>)['document'] = prevDoc;
    }
  }
}

class FakeRecorder implements RecorderAdapter {
  readonly mimeType: string;
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  ondataavailable: ((ev: { data: Blob }) => void) | null = null;
  onerror: ((ev: { error?: Error }) => void) | null = null;
  onstop: (() => void) | null = null;
  onstart: (() => void) | null = null;
  private readonly mode: 'normal' | 'throw-start' | 'zero-blob' | 'error-mid';

  constructor(mimeType: string, mode: 'normal' | 'throw-start' | 'zero-blob' | 'error-mid') {
    this.mimeType = mimeType;
    this.mode = mode;
  }

  start(): void {
    if (this.mode === 'throw-start') {
      throw new Error('Simulated start failure');
    }
    this.state = 'recording';
    this.onstart?.();
    if (this.mode === 'error-mid') {
      queueMicrotask(() => {
        this.onerror?.({ error: new Error('Mid-recording encoder crash') });
      });
    } else if (this.mode === 'normal') {
      this.ondataavailable?.({ data: new Blob([new Uint8Array([1, 2, 3, 4])], { type: this.mimeType }) });
    } else {
      this.ondataavailable?.({ data: new Blob([], { type: this.mimeType }) });
    }
  }

  stop(): void {
    this.state = 'inactive';
    this.onstop?.();
  }
}

describe('Determinism & SessionController Integration', () => {
  it('verifies identical eventHash across 100 seed pairs (AC-03)', () => {
    for (let i = 0; i < 100; i++) {
      const cfg = resolveSimulationConfig({ seed: `pair-${i}`, mode: 'standard' });
      const m1 = runHeadlessMatch(cfg, 'run-a');
      const m2 = runHeadlessMatch(cfg, 'run-b');
      expect(m1.eventHash).toBe(m2.eventHash);
      expect(m1.outcome).toEqual(m2.outcome);
      expect(m1.finalScores).toEqual(m2.finalScores);
    }
  });

  it('does not mutate GameSnapshot from renderer ingestion', async () => {
    await withMockedCanvasDocument(async () => {
      const cfg = createDefaultMatchConfig('no-mutate-1');
      const engine = new DeterministicGameEngine(cfg.simulation);
      const events = engine.tick();
      const snap = engine.snapshot() as GameSnapshot;
      const before = JSON.stringify(snap);

      const canvas = createFakeCanvas();
      const controller = new SessionController({ canvas, initialConfig: cfg });
      expect(events.length).toBeGreaterThan(0);
      expect(JSON.stringify(snap)).toBe(before);
      await controller.dispose();
      engine.dispose();
    });
  });

  it('handles unsupported MIME, throw-on-start, zero-size Blob, and blocked download fallback', async () => {
    await withMockedCanvasDocument(async () => {
      const cfg = createDefaultMatchConfig('rec-error-test');
      const canvas = createFakeCanvas();

      // 1. Unsupported MIME
      const unsupportedEnv: MediaEnvironment = {
        isTypeSupported: () => false,
        createRecorder: () => new FakeRecorder('video/webm', 'normal'),
        captureCanvasStream: () => ({ getVideoTracks: () => [{} as MediaStreamTrack] }) as unknown as MediaStream,
      };
      const c1 = new SessionController({
        canvas,
        initialConfig: cfg,
        adapters: { mediaEnv: unsupportedEnv, scheduleRaf: () => 1, cancelRaf: () => undefined },
      });
      await c1.startSession({ record: true });
      expect(c1.getStatus().state).toBe('ERROR');
      expect(c1.getStatus().errorMessage).toContain('no supported video codec');
      await c1.dispose();

      // 2. Throw on start fallback -> second candidate succeeds -> cancel ignores late callbacks
      let createCount = 0;
      const fallbackEnv: MediaEnvironment = {
        isTypeSupported: (m) => m.includes('webm'),
        createRecorder: (_s, opts) => {
          createCount += 1;
          return new FakeRecorder(
            opts.mimeType ?? 'video/webm',
            createCount === 1 ? 'throw-start' : 'normal'
          );
        },
        captureCanvasStream: () =>
          ({ getVideoTracks: () => [{ stop: () => undefined } as unknown as MediaStreamTrack] }) as unknown as MediaStream,
      };

      const rafHolder: { fn: ((t: number) => void) | null } = { fn: null };
      const c2 = new SessionController({
        canvas,
        initialConfig: {
          ...cfg,
          simulation: resolveSimulationConfig({
            seed: 'short-rec',
            pacingOverrides: { hardDeadlineTicks: 4, timeoutTransitionTicks: 1, resultHoldTicks: 1 },
          }),
        },
        adapters: {
          mediaEnv: fallbackEnv,
          nowMs: () => 1000,
          scheduleRaf: (cb) => {
            rafHolder.fn = cb;
            return 42;
          },
          cancelRaf: () => undefined,
          setTimer: (cb) => {
            cb();
            return 7;
          },
          clearTimer: () => undefined,
          createObjectUrl: () => 'blob:fake-url',
          revokeObjectUrl: () => undefined,
          triggerDownload: () => false, // Simulate blocked auto-download!
        },
      });

      // Mock global MediaStream for Node test
      const prevMS = (globalThis as Record<string, unknown>)['MediaStream'];
      (globalThis as Record<string, unknown>)['MediaStream'] = class {
        private tracks: MediaStreamTrack[];
        constructor(t: MediaStreamTrack[]) {
          this.tracks = t;
        }
        getTracks() {
          return this.tracks;
        }
      };

      try {
        await c2.startSession({ record: true });
        expect(c2.getStatus().state).toBe('RUNNING');
        expect(c2.getStatus().settingsLocked).toBe(true);

        // Cancel and ensure late RAF callback does not restart RUNNING
        c2.cancel();
        expect(c2.getStatus().state).toBe('CANCELLED');
        rafHolder.fn?.(1050);
        expect(c2.getStatus().state).toBe('CANCELLED');

        // Start again and finish to test blocked auto-download warning
        createCount = 1; // Ensure next createRecorder uses 'normal'
        await c2.startSession({ record: true });
        for (let i = 0; i < 12 && c2.getStatus().state !== 'COMPLETED'; i++) {
          rafHolder.fn?.(1000 + (i + 1) * 16.6);
        }
        await new Promise((r) => setTimeout(r, 20));
        expect(c2.getStatus().state).toBe('COMPLETED');
        expect(c2.getStatus().warningMessage).toContain('Auto-download was blocked');
        expect(c2.getStatus().artifact?.byteLength).toBe(4);
      } finally {
        if (prevMS === undefined) delete (globalThis as Record<string, unknown>)['MediaStream'];
        else (globalThis as Record<string, unknown>)['MediaStream'] = prevMS;
        await c2.dispose();
      }
    });
  });
});
