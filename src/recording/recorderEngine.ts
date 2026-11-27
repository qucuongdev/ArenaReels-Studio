import type { AspectRatio, ModeId, QualityPreset, ThemeId } from '../types/contracts.ts';
import { slugifyFilenamePart } from '../utils/text.ts';
import { ensureFiniteWebmDuration } from './webmDuration.ts';

export interface QualityPresetSpec {
  readonly id: QualityPreset;
  readonly label: string;
  readonly targetFps: number;
  readonly videoBitsPerSecond: number;
  readonly audioBitsPerSecond: number;
}

export const QUALITY_PRESETS: Readonly<Record<QualityPreset, QualityPresetSpec>> = {
  high: {
    id: 'high',
    label: 'High (60 FPS · 16 Mbps)',
    targetFps: 60,
    videoBitsPerSecond: 16_000_000,
    audioBitsPerSecond: 192_000,
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced (60 FPS · 11 Mbps)',
    targetFps: 60,
    videoBitsPerSecond: 11_000_000,
    audioBitsPerSecond: 160_000,
  },
  compatibility: {
    id: 'compatibility',
    label: 'Compatibility (30 FPS · 8 Mbps)',
    targetFps: 30,
    videoBitsPerSecond: 8_000_000,
    audioBitsPerSecond: 128_000,
  },
};

// Prefer WebM VP9/Opus & VP8/Opus on Chromium/Firefox for reliable dual-track A/V sync
// and full frame retention; MP4 H.264/AAC remains in probe chain for MP4-native environments (e.g. Safari).
export const CODEC_CANDIDATES: readonly string[] = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=h264,aac',
  'video/mp4',
];

export interface RecordedArtifact {
  readonly blob: Blob;
  readonly mimeType: string;
  readonly extension: 'mp4' | 'webm';
  readonly fileName: string;
  readonly byteLength: number;
}

export interface RecorderAdapter {
  readonly mimeType: string;
  readonly state: 'inactive' | 'recording' | 'paused';
  ondataavailable: ((ev: { data: Blob }) => void) | null;
  onerror: ((ev: { error?: Error }) => void) | null;
  onstop: (() => void) | null;
  onstart: (() => void) | null;
  start(timeslice?: number): void;
  stop(): void;
}

export interface MediaEnvironment {
  isTypeSupported(mimeType: string): boolean;
  createRecorder(stream: MediaStream, options: MediaRecorderOptions): RecorderAdapter;
  captureCanvasStream(canvas: HTMLCanvasElement, fps: number): MediaStream;
}

export const browserMediaEnvironment: MediaEnvironment = {
  isTypeSupported(mimeType: string): boolean {
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
      return false;
    }
    return MediaRecorder.isTypeSupported(mimeType);
  },
  createRecorder(stream: MediaStream, options: MediaRecorderOptions): RecorderAdapter {
    const native = new MediaRecorder(stream, options);
    const adapter: RecorderAdapter = {
      get mimeType() {
        return native.mimeType;
      },
      get state() {
        return native.state;
      },
      ondataavailable: null,
      onerror: null,
      onstop: null,
      onstart: null,
      start(timeslice?: number) {
        native.ondataavailable = (ev: BlobEvent) => adapter.ondataavailable?.({ data: ev.data });
        native.onerror = (ev: Event) => {
          const maybeErr = (ev as unknown as { error?: Error }).error;
          adapter.onerror?.({ error: maybeErr });
        };
        native.onstop = () => adapter.onstop?.();
        native.onstart = () => adapter.onstart?.();
        native.start(timeslice);
      },
      stop() {
        native.stop();
      },
    };
    return adapter;
  },
  captureCanvasStream(canvas: HTMLCanvasElement, fps: number): MediaStream {
    if (typeof canvas.captureStream !== 'function') {
      throw new Error('HTMLCanvasElement.captureStream is not supported in this browser.');
    }
    return canvas.captureStream(fps);
  },
};

export function probeSupportedCodecs(env: MediaEnvironment = browserMediaEnvironment): string[] {
  return CODEC_CANDIDATES.filter((mime) => {
    try {
      return env.isTypeSupported(mime);
    } catch {
      return false;
    }
  });
}

export function extensionForMimeType(mimeType: string): 'mp4' | 'webm' {
  return mimeType.toLowerCase().includes('mp4') ? 'mp4' : 'webm';
}

export function buildSafeExportFilename(params: {
  theme: ThemeId;
  mode: ModeId;
  blueName: string;
  redName: string;
  ratio: AspectRatio;
  seed: string;
  extension: 'mp4' | 'webm';
  now?: Date;
}): string {
  const dt = params.now ?? new Date();
  const stamp = [
    dt.getFullYear(),
    String(dt.getMonth() + 1).padStart(2, '0'),
    String(dt.getDate()).padStart(2, '0'),
    '-',
    String(dt.getHours()).padStart(2, '0'),
    String(dt.getMinutes()).padStart(2, '0'),
    String(dt.getSeconds()).padStart(2, '0'),
  ].join('');
  const ratioSlug = params.ratio.replace(':', 'x');
  const blueSlug = slugifyFilenamePart(params.blueName, 16);
  const redSlug = slugifyFilenamePart(params.redName, 16);
  const seedSlug = slugifyFilenamePart(params.seed, 20);
  return `arenareels_${params.theme}_${params.mode}_${blueSlug}-vs-${redSlug}_${ratioSlug}_${seedSlug}_${stamp}.${params.extension}`;
}

export class RecorderSession {
  private recorder: RecorderAdapter | null = null;
  private ownedStream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private totalBytes = 0;
  private readonly maxMemoryBytes = 256 * 1024 * 1024;
  private stopped = false;
  private activeMimeType = 'video/webm';
  private onUnexpectedError: ((err: Error) => void) | null = null;

  async start(params: {
    canvas: HTMLCanvasElement;
    audioStream: MediaStream | null;
    quality: QualityPreset;
    env?: MediaEnvironment;
    onUnexpectedError: (err: Error) => void;
  }): Promise<{ mimeType: string; targetFps: number }> {
    const env = params.env ?? browserMediaEnvironment;
    const preset = QUALITY_PRESETS[params.quality];
    this.onUnexpectedError = params.onUnexpectedError;
    this.chunks = [];
    this.totalBytes = 0;
    this.stopped = false;

    const candidates = probeSupportedCodecs(env);
    if (candidates.length === 0) {
      throw new Error('MediaRecorder is unavailable or no supported video codec was found.');
    }

    const canvasStream = env.captureCanvasStream(params.canvas, preset.targetFps);
    const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
    if (params.audioStream) {
      // Clone audio tracks so stopping/aborting a recording never ends WebAudioEngine's shared destination track
      for (const aTrack of params.audioStream.getAudioTracks()) {
        tracks.push(typeof aTrack.clone === 'function' ? aTrack.clone() : aTrack);
      }
    }
    if (tracks.length === 0) {
      throw new Error('Failed to obtain canvas video track for recording.');
    }

    const combined = new MediaStream(tracks);
    this.ownedStream = combined;

    let lastError: unknown = null;
    for (const candidate of candidates) {
      try {
        const rec = env.createRecorder(combined, {
          mimeType: candidate,
          videoBitsPerSecond: preset.videoBitsPerSecond,
          audioBitsPerSecond: preset.audioBitsPerSecond,
        });

        await this.startAdapter(rec);
        this.recorder = rec;
        this.activeMimeType = rec.mimeType || candidate;
        return { mimeType: this.activeMimeType, targetFps: preset.targetFps };
      } catch (err) {
        lastError = err;
      }
    }

    this.cleanupStream();
    throw new Error(
      `All MediaRecorder candidates failed to start: ${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`
    );
  }

  private startAdapter(rec: RecorderAdapter): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        finishReject(new Error('MediaRecorder start timeout'));
      }, 3000);

      const finishResolve = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      };

      const finishReject = (err: Error) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      };

      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          this.totalBytes += ev.data.size;
          if (this.totalBytes > this.maxMemoryBytes) {
            this.onUnexpectedError?.(new Error('Recording memory budget exceeded (256 MB)'));
            return;
          }
          this.chunks.push(ev.data);
        }
      };

      rec.onerror = (ev) => {
        const err = ev.error ?? new Error('MediaRecorder runtime error');
        if (!settled) {
          finishReject(err);
        } else {
          this.onUnexpectedError?.(err);
        }
      };

      rec.onstart = () => {
        finishResolve();
      };

      try {
        rec.start(500);
        // Some implementations transition to 'recording' synchronously without firing onstart first
        if (rec.state === 'recording') {
          finishResolve();
        }
      } catch (err) {
        finishReject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  async stopAndFinalize(meta: {
    theme: ThemeId;
    mode: ModeId;
    blueName: string;
    redName: string;
    ratio: AspectRatio;
    seed: string;
  }): Promise<RecordedArtifact> {
    if (!this.recorder) {
      throw new Error('No active recorder to finalize.');
    }
    const rec = this.recorder;

    if (!this.stopped && rec.state !== 'inactive') {
      this.stopped = true;
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('Timed out waiting for MediaRecorder stop event.'));
        }, 5000);

        rec.onstop = () => {
          clearTimeout(timeout);
          resolve();
        };

        try {
          rec.stop();
        } catch (err) {
          clearTimeout(timeout);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    }

    const actualMime = rec.mimeType || this.activeMimeType;
    const rawBlob = new Blob(this.chunks, { type: actualMime });
    const blob = await ensureFiniteWebmDuration(rawBlob);
    this.cleanupRecorderOnly();
    this.cleanupStream();

    if (blob.size === 0) {
      throw new Error('Recorded video Blob is empty (0 bytes).');
    }

    const extension = extensionForMimeType(actualMime);
    const fileName = buildSafeExportFilename({
      ...meta,
      extension,
    });

    return {
      blob,
      mimeType: actualMime,
      extension,
      fileName,
      byteLength: blob.size,
    };
  }

  abort(): void {
    this.onUnexpectedError = null;
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore abort stop errors
      }
    }
    this.cleanupRecorderOnly();
    this.cleanupStream();
    this.chunks = [];
    this.totalBytes = 0;
  }

  private cleanupRecorderOnly(): void {
    if (this.recorder) {
      this.recorder.ondataavailable = null;
      this.recorder.onerror = null;
      this.recorder.onstop = null;
      this.recorder.onstart = null;
      this.recorder = null;
    }
  }

  private cleanupStream(): void {
    if (this.ownedStream) {
      for (const track of this.ownedStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.ownedStream = null;
    }
  }
}
