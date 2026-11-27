import { evaluateContentScore } from '../analytics/contentScoring.ts';
import { WebAudioEngine } from '../audio/audioEngine.ts';
import { DeterministicGameEngine } from '../core/gameEngine.ts';
import {
  QUALITY_PRESETS,
  type MediaEnvironment,
  type RecordedArtifact,
  RecorderSession,
} from '../recording/recorderEngine.ts';
import { CanvasRenderer, type RenderAvatarMap } from '../rendering/canvasRenderer.ts';
import type {
  GameSnapshot,
  MatchConfig,
  MatchMetrics,
} from '../types/contracts.ts';

export type SessionState =
  | 'IDLE'
  | 'PREPARING'
  | 'RUNNING'
  | 'FINISHING'
  | 'RESULT'
  | 'EXPORTING'
  | 'COMPLETED'
  | 'ERROR'
  | 'CANCELLED';

export interface ExportManifest {
  readonly schemaVersion: number;
  readonly engineVersion: string;
  readonly seed: string;
  readonly mode: string;
  readonly theme: string;
  readonly ratio: string;
  readonly outcome: MatchMetrics['outcome'];
  readonly metrics: MatchMetrics;
  readonly contentScoreVersion: string;
  readonly contentScore: number;
  readonly media: {
    readonly targetFps: number;
    readonly renderAvgFps: number | null;
    readonly renderP50Ms: number | null;
    readonly renderP95Ms: number | null;
    readonly droppedFrames: number;
    readonly mimeType: string | null;
    readonly fileName: string | null;
    readonly byteLength: number | null;
    readonly recordedDurationWallSec: number | null;
  };
}

export interface SessionStatusView {
  readonly state: SessionState;
  readonly isRecording: boolean;
  readonly settingsLocked: boolean;
  readonly elapsedSec: number;
  readonly snapshot: Readonly<GameSnapshot>;
  readonly errorMessage: string | null;
  readonly warningMessage: string | null;
  readonly artifact: RecordedArtifact | null;
  readonly previewUrl: string | null;
  readonly manifest: ExportManifest | null;
  readonly lastRunSeed: string;
}

export interface SessionHostAdapters {
  mediaEnv?: MediaEnvironment;
  nowMs?: () => number;
  scheduleRaf?: (cb: (t: number) => void) => number;
  cancelRaf?: (id: number) => void;
  setTimer?: (cb: () => void, ms: number) => number;
  clearTimer?: (id: number) => void;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
  triggerDownload?: (url: string, fileName: string) => boolean;
}

export class SessionController {
  private readonly renderer: CanvasRenderer;
  private readonly audio: WebAudioEngine;
  private readonly canvas: HTMLCanvasElement;
  private readonly adapters: Required<Omit<SessionHostAdapters, 'mediaEnv'>> & {
    mediaEnv?: MediaEnvironment;
  };

  private engine: DeterministicGameEngine;
  private recorder: RecorderSession | null = null;

  private config: MatchConfig;
  private frozenRunConfig: MatchConfig;
  private state: SessionState = 'IDLE';
  private isRecording = false;
  private sessionId = 0;

  private rafId: number | null = null;
  private resultTimerId: number | null = null;
  private visibilityListener: (() => void) | null = null;

  private accumulatorSec = 0;
  private lastFrameMs = 0;
  private recordingStartWallMs = 0;
  private frameIntervalsMs: number[] = [];
  private droppedFrames = 0;
  private targetFps = 60;
  private activeMimeType: string | null = null;

  private errorMessage: string | null = null;
  private warningMessage: string | null = null;
  private artifact: RecordedArtifact | null = null;
  private previewUrl: string | null = null;
  private manifest: ExportManifest | null = null;
  private lastRunWasRecording = true;

  private listeners = new Set<(view: SessionStatusView) => void>();

  constructor(params: {
    canvas: HTMLCanvasElement;
    initialConfig: MatchConfig;
    audio?: WebAudioEngine;
    adapters?: SessionHostAdapters;
  }) {
    this.canvas = params.canvas;
    this.config = params.initialConfig;
    this.frozenRunConfig = params.initialConfig;
    this.renderer = new CanvasRenderer(params.canvas, params.initialConfig.presentation);
    this.audio = params.audio ?? new WebAudioEngine();
    this.engine = new DeterministicGameEngine(params.initialConfig.simulation, 'idle-preview');

    this.adapters = {
      mediaEnv: params.adapters?.mediaEnv,
      nowMs: params.adapters?.nowMs ?? (() => performance.now()),
      scheduleRaf:
        params.adapters?.scheduleRaf ?? ((cb) => requestAnimationFrame(cb)),
      cancelRaf:
        params.adapters?.cancelRaf ??
        ((id) => {
          cancelAnimationFrame(id);
        }),
      setTimer: params.adapters?.setTimer ?? ((cb, ms) => window.setTimeout(cb, ms)),
      clearTimer:
        params.adapters?.clearTimer ??
        ((id) => {
          window.clearTimeout(id);
        }),
      createObjectUrl:
        params.adapters?.createObjectUrl ?? ((blob) => URL.createObjectURL(blob)),
      revokeObjectUrl:
        params.adapters?.revokeObjectUrl ??
        ((url) => {
          URL.revokeObjectURL(url);
        }),
      triggerDownload:
        params.adapters?.triggerDownload ??
        ((url, fileName) => {
          try {
            const a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            a.rel = 'noopener';
            document.body.appendChild(a);
            a.click();
            a.remove();
            return true;
          } catch {
            return false;
          }
        }),
    };

    this.renderStaticPreviewFrame();
  }

  subscribe(listener: (view: SessionStatusView) => void): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const view = this.getStatus();
    for (const listener of this.listeners) {
      listener(view);
    }
  }

  getStatus(): SessionStatusView {
    const locked =
      this.state === 'PREPARING' ||
      this.state === 'RUNNING' ||
      this.state === 'FINISHING' ||
      this.state === 'RESULT' ||
      this.state === 'EXPORTING';

    return {
      state: this.state,
      isRecording: this.isRecording,
      settingsLocked: locked,
      elapsedSec: this.engine.snapshot().elapsedSec,
      snapshot: this.engine.snapshot(),
      errorMessage: this.errorMessage,
      warningMessage: this.warningMessage,
      artifact: this.artifact,
      previewUrl: this.previewUrl,
      manifest: this.manifest,
      lastRunSeed: this.frozenRunConfig.simulation.seed,
    };
  }

  isSettingsLocked(): boolean {
    return this.getStatus().settingsLocked;
  }

  setAvatars(avatars: RenderAvatarMap): void {
    this.renderer.setCustomAvatars(avatars);
    if (!this.isSettingsLocked()) {
      this.renderStaticPreviewFrame();
    }
  }

  updateConfig(nextConfig: MatchConfig): void {
    if (this.isSettingsLocked()) {
      return;
    }
    const simChanged =
      nextConfig.simulation.seed !== this.config.simulation.seed ||
      nextConfig.simulation.mode !== this.config.simulation.mode ||
      nextConfig.simulation.startingPoints !== this.config.simulation.startingPoints;

    this.config = nextConfig;
    this.audio.setMonitorSettings(
      nextConfig.presentation.soundMonitorMuted,
      nextConfig.presentation.monitorVolume
    );
    this.audio.setCaptureAudio(nextConfig.presentation.captureAudio);

    if (simChanged || this.state === 'IDLE') {
      this.engine.dispose();
      this.engine = new DeterministicGameEngine(nextConfig.simulation, `preview-${this.sessionId}`);
      this.renderer.resetMatchEffects(nextConfig.presentation, nextConfig.simulation.seed);
    }

    this.renderStaticPreviewFrame();
    this.emit();
  }

  updateAudioControlsOnly(muted: boolean, volume: number): void {
    this.audio.setMonitorSettings(muted, volume);
    this.config = {
      ...this.config,
      presentation: {
        ...this.config.presentation,
        soundMonitorMuted: muted,
        monitorVolume: volume,
      },
    };
  }

  private renderStaticPreviewFrame(): void {
    this.renderer.render({
      snapshot: this.engine.snapshot(),
      presentation: this.config.presentation,
      alpha: 1,
      nowSec: 0,
      showResultCard: false,
      isRecording: false,
    });
  }

  async startSession(options: { record: boolean; configOverride?: MatchConfig }): Promise<void> {
    if (this.isSettingsLocked()) {
      return;
    }

    const token = ++this.sessionId;
    this.stopLoopsAndTimers();
    this.errorMessage = null;
    this.warningMessage = null;
    this.isRecording = options.record;
    this.lastRunWasRecording = options.record;

    const activeConfig = options.configOverride ?? this.config;
    this.config = activeConfig;
    this.frozenRunConfig = activeConfig;
    this.state = 'PREPARING';
    this.emit();

    try {
      // Unlock audio from user click gesture
      await this.audio.unlockFromUserGesture();
      if (token !== this.sessionId) return;

      this.audio.setMonitorSettings(
        activeConfig.presentation.soundMonitorMuted,
        activeConfig.presentation.monitorVolume
      );
      this.audio.setCaptureAudio(activeConfig.presentation.captureAudio);
      this.audio.resetMatchSequence();

      if (typeof document !== 'undefined' && 'fonts' in document) {
        await Promise.race([
          document.fonts.ready,
          new Promise<void>((r) => setTimeout(r, 400)),
        ]);
      }
      if (token !== this.sessionId) return;

      this.engine.dispose();
      this.engine = new DeterministicGameEngine(
        activeConfig.simulation,
        `session-${token}`
      );
      this.renderer.resetMatchEffects(
        activeConfig.presentation,
        activeConfig.simulation.seed
      );

      // Draw frame 0 (hook + initial positions) BEFORE starting recorder
      this.renderer.render({
        snapshot: this.engine.snapshot(),
        presentation: activeConfig.presentation,
        alpha: 1,
        nowSec: 0,
        showResultCard: false,
        isRecording: options.record,
      });

      this.targetFps = QUALITY_PRESETS[activeConfig.presentation.quality].targetFps;
      this.frameIntervalsMs = [];
      this.droppedFrames = 0;
      this.activeMimeType = null;

      if (options.record) {
        const rec = new RecorderSession();
        this.recorder = rec;
        const started = await rec.start({
          canvas: this.canvas,
          audioStream: activeConfig.presentation.captureAudio
            ? this.audio.getCaptureAudioStream()
            : null,
          quality: activeConfig.presentation.quality,
          env: this.adapters.mediaEnv,
          onUnexpectedError: (err) => {
            if (token === this.sessionId) {
              this.failSession(err.message);
            }
          },
        });
        if (token !== this.sessionId) {
          rec.abort();
          return;
        }
        this.activeMimeType = started.mimeType;
        this.targetFps = started.targetFps;
      }

      if (typeof document !== 'undefined') {
        if (document.hidden && options.record) {
          throw new Error('Cannot record while browser tab is hidden.');
        }
        this.visibilityListener = () => {
          if (document.hidden && this.isRecording && token === this.sessionId) {
            this.failSession(
              'Recording aborted because the browser tab went hidden. Keep the tab active and retry.'
            );
          }
        };
        document.addEventListener('visibilitychange', this.visibilityListener);
      }

      this.state = 'RUNNING';
      this.accumulatorSec = 0;
      this.lastFrameMs = this.adapters.nowMs();
      this.recordingStartWallMs = this.lastFrameMs;
      this.emit();

      this.scheduleNextFrame(token);
    } catch (err) {
      if (token !== this.sessionId) return;
      this.failSession(err instanceof Error ? err.message : String(err));
    }
  }

  async replaySameSeed(): Promise<void> {
    await this.startSession({
      record: this.lastRunWasRecording,
      configOverride: this.frozenRunConfig,
    });
  }

  prepareNewMatch(newSeed: string): void {
    if (this.isSettingsLocked()) return;
    const nextConfig: MatchConfig = {
      ...this.config,
      simulation: {
        ...this.config.simulation,
        seed: newSeed,
      },
    };
    this.state = 'IDLE';
    this.errorMessage = null;
    this.warningMessage = null;
    this.updateConfig(nextConfig);
  }

  private scheduleNextFrame(token: number): void {
    this.rafId = this.adapters.scheduleRaf((nowMs) => {
      if (token !== this.sessionId) return;
      this.onAnimationFrame(nowMs, token);
    });
  }

  private onAnimationFrame(nowMs: number, token: number): void {
    if (token !== this.sessionId) return;
    if (this.state !== 'RUNNING' && this.state !== 'FINISHING' && this.state !== 'RESULT') {
      return;
    }

    const deltaMs = Math.max(0, nowMs - this.lastFrameMs);
    this.lastFrameMs = nowMs;
    if (deltaMs > 0) {
      this.frameIntervalsMs.push(deltaMs);
      const expectedMs = 1000 / this.targetFps;
      if (deltaMs > expectedMs * 1.85) {
        this.droppedFrames += Math.max(1, Math.floor(deltaMs / expectedMs) - 1);
      }
      if (deltaMs > 1200 && this.isRecording) {
        this.failSession('Recording aborted due to a severe browser stall (>1.2s frame gap).');
        return;
      }
    }

    if (this.state === 'RUNNING' || this.state === 'FINISHING') {
      const clampedDeltaSec = Math.min(deltaMs / 1000, 8 / this.frozenRunConfig.simulation.pacing.fixedHz);
      this.accumulatorSec += clampedDeltaSec;

      const fixedDt = 1 / this.frozenRunConfig.simulation.pacing.fixedHz;
      let ticksRun = 0;
      const maxCatchUp = 8;

      while (this.accumulatorSec >= fixedDt && ticksRun < maxCatchUp) {
        const events = this.engine.tick();
        const snap = this.engine.snapshot();
        this.renderer.ingestEvents(events, snap, this.frozenRunConfig.presentation);
        this.audio.processEvents(events);
        this.accumulatorSec -= fixedDt;
        ticksRun += 1;

        if (snap.phase === 'FINISHING' && this.state === 'RUNNING') {
          this.state = 'FINISHING';
          this.emit();
        } else if (snap.phase === 'FINISHED') {
          this.enterResultPhase(token);
          break;
        }
      }

      const snap = this.engine.snapshot();
      const alpha = snap.phase === 'FINISHED' ? 1 : this.accumulatorSec / fixedDt;
      this.renderer.render({
        snapshot: snap,
        presentation: this.frozenRunConfig.presentation,
        alpha,
        nowSec: nowMs / 1000,
        showResultCard: false,
        isRecording: this.isRecording,
      });
    } else {
      // Continue drawing result frame during 1.5s hold so MediaRecorder captures crisp end frames
      this.renderer.render({
        snapshot: this.engine.snapshot(),
        presentation: this.frozenRunConfig.presentation,
        alpha: 1,
        nowSec: nowMs / 1000,
        showResultCard: true,
        isRecording: this.isRecording,
      });
    }

    const activeState = this.state as SessionState;
    if (
      token === this.sessionId &&
      (activeState === 'RUNNING' || activeState === 'FINISHING' || activeState === 'RESULT')
    ) {
      this.scheduleNextFrame(token);
    }
  }

  private enterResultPhase(token: number): void {
    this.state = 'RESULT';
    this.emit();

    const holdMs = Math.round(
      (this.frozenRunConfig.simulation.pacing.resultHoldTicks /
        this.frozenRunConfig.simulation.pacing.fixedHz) *
        1000
    );

    this.resultTimerId = this.adapters.setTimer(() => {
      if (token !== this.sessionId) return;
      void this.finalizeSession(token);
    }, holdMs);
  }

  private async finalizeSession(token: number): Promise<void> {
    if (token !== this.sessionId) return;
    this.stopLoopsAndTimers();

    const metrics = this.engine.metrics();
    const contentScore = evaluateContentScore(metrics, {
      strictDurationRange: this.frozenRunConfig.presentation.strictDurationRange,
    });
    const wallDurationSec = (this.adapters.nowMs() - this.recordingStartWallMs) / 1000;

    if (!this.isRecording) {
      this.manifest = this.buildManifest(metrics, contentScore.total, contentScore.version, null, wallDurationSec);
      this.state = 'COMPLETED';
      this.emit();
      return;
    }

    this.state = 'EXPORTING';
    this.emit();

    try {
      const rec = this.recorder;
      if (!rec) {
        throw new Error('Recorder missing during export.');
      }
      const artifact = await rec.stopAndFinalize({
        theme: this.frozenRunConfig.presentation.theme,
        mode: this.frozenRunConfig.simulation.mode,
        blueName: this.frozenRunConfig.presentation.fighters[0].name,
        redName: this.frozenRunConfig.presentation.fighters[1].name,
        ratio: this.frozenRunConfig.presentation.ratio,
        seed: this.frozenRunConfig.simulation.seed,
      });

      if (token !== this.sessionId) return;

      this.revokeCurrentPreviewUrl();
      this.artifact = artifact;
      this.previewUrl = this.adapters.createObjectUrl(artifact.blob);
      this.manifest = this.buildManifest(
        metrics,
        contentScore.total,
        contentScore.version,
        artifact,
        wallDurationSec
      );

      if (this.frozenRunConfig.presentation.autoDownload && this.previewUrl) {
        const downloaded = this.adapters.triggerDownload(this.previewUrl, artifact.fileName);
        if (!downloaded) {
          this.warningMessage =
            'Auto-download was blocked by browser. Use Download Video button below.';
        }
      }

      this.recorder = null;
      this.state = 'COMPLETED';
      this.emit();
    } catch (err) {
      if (token !== this.sessionId) return;
      this.failSession(err instanceof Error ? err.message : String(err));
    }
  }

  private buildManifest(
    metrics: MatchMetrics,
    contentScore: number,
    contentScoreVersion: string,
    artifact: RecordedArtifact | null,
    wallDurationSec: number
  ): ExportManifest {
    const sorted = [...this.frameIntervalsMs].sort((a, b) => a - b);
    const p50 = sorted.length > 0 ? (sorted[Math.floor(sorted.length * 0.5)] ?? null) : null;
    const p95 = sorted.length > 0 ? (sorted[Math.floor(sorted.length * 0.95)] ?? null) : null;
    const avgMs =
      sorted.length > 0 ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null;
    const avgFps = avgMs && avgMs > 0 ? Math.round((1000 / avgMs) * 10) / 10 : null;

    return {
      schemaVersion: this.frozenRunConfig.simulation.schemaVersion,
      engineVersion: this.frozenRunConfig.simulation.engineVersion,
      seed: this.frozenRunConfig.simulation.seed,
      mode: this.frozenRunConfig.simulation.mode,
      theme: this.frozenRunConfig.presentation.theme,
      ratio: this.frozenRunConfig.presentation.ratio,
      outcome: metrics.outcome,
      metrics,
      contentScoreVersion,
      contentScore,
      media: {
        targetFps: this.targetFps,
        renderAvgFps: avgFps,
        renderP50Ms: p50 !== null ? Math.round(p50 * 10) / 10 : null,
        renderP95Ms: p95 !== null ? Math.round(p95 * 10) / 10 : null,
        droppedFrames: this.droppedFrames,
        mimeType: artifact ? artifact.mimeType : this.activeMimeType,
        fileName: artifact ? artifact.fileName : null,
        byteLength: artifact ? artifact.byteLength : null,
        recordedDurationWallSec: artifact ? Math.round(wallDurationSec * 100) / 100 : null,
      },
    };
  }

  downloadCurrentArtifact(): boolean {
    if (!this.previewUrl || !this.artifact) return false;
    return this.adapters.triggerDownload(this.previewUrl, this.artifact.fileName);
  }

  cancel(): void {
    this.sessionId += 1;
    this.stopLoopsAndTimers();
    if (this.recorder) {
      this.recorder.abort();
      this.recorder = null;
    }
    this.isRecording = false;
    this.state = 'CANCELLED';
    this.emit();
  }

  resetToIdle(): void {
    if (this.isSettingsLocked()) return;
    this.errorMessage = null;
    this.warningMessage = null;
    this.state = 'IDLE';
    this.engine.dispose();
    this.engine = new DeterministicGameEngine(this.config.simulation, `idle-${this.sessionId}`);
    this.renderer.resetMatchEffects(this.config.presentation, this.config.simulation.seed);
    this.renderStaticPreviewFrame();
    this.emit();
  }

  private failSession(message: string): void {
    this.stopLoopsAndTimers();
    if (this.recorder) {
      this.recorder.abort();
      this.recorder = null;
    }
    this.isRecording = false;
    this.errorMessage = message;
    this.state = 'ERROR';
    this.emit();
  }

  private stopLoopsAndTimers(): void {
    if (this.rafId !== null) {
      this.adapters.cancelRaf(this.rafId);
      this.rafId = null;
    }
    if (this.resultTimerId !== null) {
      this.adapters.clearTimer(this.resultTimerId);
      this.resultTimerId = null;
    }
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
  }

  private revokeCurrentPreviewUrl(): void {
    if (this.previewUrl) {
      this.adapters.revokeObjectUrl(this.previewUrl);
      this.previewUrl = null;
    }
  }

  async dispose(): Promise<void> {
    this.sessionId += 1;
    this.stopLoopsAndTimers();
    if (this.recorder) {
      this.recorder.abort();
      this.recorder = null;
    }
    this.revokeCurrentPreviewUrl();
    this.engine.dispose();
    this.renderer.dispose();
    await this.audio.dispose();
    this.listeners.clear();
  }
}
