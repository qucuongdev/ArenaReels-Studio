import { SessionController, type SessionStatusView } from '../app/sessionController.ts';
import { ASPECT_RATIOS } from '../config/aspectRatios.ts';
import { createDefaultMatchConfig, resolvePresentationConfig, resolveSimulationConfig } from '../config/defaults.ts';
import { QUALITY_PRESETS } from '../recording/recorderEngine.ts';
import type { MatchConfig, QualityPreset } from '../types/contracts.ts';

function generateSeed(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const num = (buf[0] ?? 123456) % 1_000_000;
    return `arena-${String(num).padStart(6, '0')}`;
  }
  return `arena-${String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0')}`;
}

export function mountM1Studio(root: HTMLElement): () => void {
  let config: MatchConfig = createDefaultMatchConfig('arena-001');

  const shell = document.createElement('div');
  shell.className = 'studio-shell';

  // Header
  const header = document.createElement('header');
  header.className = 'studio-header';

  const brand = document.createElement('div');
  brand.className = 'brand-group';
  const mark = document.createElement('div');
  mark.className = 'brand-mark';
  mark.textContent = 'AR';
  const titleWrap = document.createElement('div');
  const titleEl = document.createElement('div');
  titleEl.className = 'brand-title';
  titleEl.textContent = 'ArenaReels Studio';
  const subEl = document.createElement('div');
  subEl.className = 'brand-subtitle';
  subEl.textContent = 'M1 Core Engine · Standard 20 · Football 9:16';
  titleWrap.append(titleEl, subEl);
  brand.append(mark, titleWrap);

  const headerRight = document.createElement('div');
  headerRight.className = 'header-status-group';
  const statusPill = document.createElement('div');
  statusPill.className = 'status-pill';
  statusPill.setAttribute('role', 'status');
  statusPill.setAttribute('aria-live', 'polite');
  statusPill.dataset['state'] = 'IDLE';
  const statusDot = document.createElement('span');
  statusDot.className = 'status-dot';
  const statusText = document.createElement('span');
  statusText.textContent = 'Ready';
  statusPill.append(statusDot, statusText);
  headerRight.append(statusPill);
  header.append(brand, headerRight);

  // Main layout
  const main = document.createElement('main');
  main.className = 'studio-main';

  // Left Control Panel
  const panel = document.createElement('aside');
  panel.className = 'control-panel';
  const scroll = document.createElement('div');
  scroll.className = 'panel-scroll';

  // Seed & Match section
  const seedSec = document.createElement('section');
  seedSec.className = 'panel-section';
  const seedTitle = document.createElement('h2');
  seedTitle.className = 'section-title';
  seedTitle.textContent = 'Match & Seed';

  const seedGroup = document.createElement('div');
  seedGroup.className = 'field-group';
  const seedLabel = document.createElement('label');
  seedLabel.className = 'field-label';
  seedLabel.htmlFor = 'seed-input';
  seedLabel.textContent = 'Simulation Seed';
  const seedRow = document.createElement('div');
  seedRow.className = 'row-inline';
  const seedInput = document.createElement('input');
  seedInput.id = 'seed-input';
  seedInput.className = 'text-input mono-badge';
  seedInput.type = 'text';
  seedInput.value = config.simulation.seed;
  const copySeedBtn = document.createElement('button');
  copySeedBtn.type = 'button';
  copySeedBtn.className = 'btn btn-sm';
  copySeedBtn.textContent = 'Copy';
  seedRow.append(seedInput, copySeedBtn);
  seedGroup.append(seedLabel, seedRow);

  const hookGroup = document.createElement('div');
  hookGroup.className = 'field-group';
  const hookLabel = document.createElement('label');
  hookLabel.className = 'field-label';
  hookLabel.htmlFor = 'hook-input';
  hookLabel.textContent = 'Opening Hook';
  const hookInput = document.createElement('input');
  hookInput.id = 'hook-input';
  hookInput.className = 'text-input';
  hookInput.type = 'text';
  hookInput.value = config.presentation.hook;
  hookGroup.append(hookLabel, hookInput);

  seedSec.append(seedTitle, seedGroup, hookGroup);

  // Recording & Audio section
  const recSec = document.createElement('section');
  recSec.className = 'panel-section';
  const recTitle = document.createElement('h2');
  recTitle.className = 'section-title';
  recTitle.textContent = 'Capture & Audio';

  const qualGroup = document.createElement('div');
  qualGroup.className = 'field-group';
  const qualLabel = document.createElement('label');
  qualLabel.className = 'field-label';
  qualLabel.htmlFor = 'quality-select';
  qualLabel.textContent = 'Quality Profile';
  const qualSelect = document.createElement('select');
  qualSelect.id = 'quality-select';
  qualSelect.className = 'select-input';
  for (const key of ['high', 'balanced', 'compatibility'] as const) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = QUALITY_PRESETS[key].label;
    qualSelect.append(opt);
  }
  qualSelect.value = config.presentation.quality;
  qualGroup.append(qualLabel, qualSelect);

  const audioRow = document.createElement('div');
  audioRow.className = 'row-inline';
  const muteLabel = document.createElement('label');
  muteLabel.className = 'row-inline';
  const muteCheckbox = document.createElement('input');
  muteCheckbox.type = 'checkbox';
  muteCheckbox.checked = config.presentation.soundMonitorMuted;
  const muteSpan = document.createElement('span');
  muteSpan.textContent = 'Mute Speaker Monitor (capture stays ON)';
  muteLabel.append(muteCheckbox, muteSpan);
  audioRow.append(muteLabel);

  const volGroup = document.createElement('div');
  volGroup.className = 'field-group';
  const volLabel = document.createElement('label');
  volLabel.className = 'field-label';
  volLabel.htmlFor = 'volume-range';
  volLabel.textContent = 'Monitor Volume';
  const volRange = document.createElement('input');
  volRange.id = 'volume-range';
  volRange.type = 'range';
  volRange.min = '0';
  volRange.max = '1';
  volRange.step = '0.05';
  volRange.value = String(config.presentation.monitorVolume);
  volGroup.append(volLabel, volRange);

  recSec.append(recTitle, qualGroup, audioRow, volGroup);

  const lockBanner = document.createElement('div');
  lockBanner.className = 'lock-banner';
  lockBanner.hidden = true;
  lockBanner.textContent = 'Settings are locked while a match or export is running.';

  const alertBox = document.createElement('div');
  alertBox.className = 'alert-box alert-error';
  alertBox.hidden = true;

  scroll.append(seedSec, recSec, lockBanner, alertBox);

  // Sticky Footer Actions
  const footer = document.createElement('div');
  footer.className = 'action-footer';

  const startRecordBtn = document.createElement('button');
  startRecordBtn.type = 'button';
  startRecordBtn.id = 'btn-start-record';
  startRecordBtn.className = 'btn btn-primary';
  startRecordBtn.textContent = 'Start & Record';

  const secondaryRow = document.createElement('div');
  secondaryRow.className = 'action-grid-2';
  const previewOnlyBtn = document.createElement('button');
  previewOnlyBtn.type = 'button';
  previewOnlyBtn.id = 'btn-preview-only';
  previewOnlyBtn.className = 'btn';
  previewOnlyBtn.textContent = 'Preview Only';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.id = 'btn-cancel';
  cancelBtn.className = 'btn btn-danger';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.disabled = true;
  secondaryRow.append(previewOnlyBtn, cancelBtn);

  const replayRow = document.createElement('div');
  replayRow.className = 'action-grid-2';
  const replayBtn = document.createElement('button');
  replayBtn.type = 'button';
  replayBtn.id = 'btn-replay';
  replayBtn.className = 'btn';
  replayBtn.textContent = 'Replay Same Seed';

  const newSeedBtn = document.createElement('button');
  newSeedBtn.type = 'button';
  newSeedBtn.id = 'btn-new-seed';
  newSeedBtn.className = 'btn';
  newSeedBtn.textContent = 'New Seed';
  replayRow.append(replayBtn, newSeedBtn);

  footer.append(startRecordBtn, secondaryRow, replayRow);
  panel.append(scroll, footer);

  // Right Workspace Preview
  const workspace = document.createElement('section');
  workspace.className = 'workspace-area';

  const topbar = document.createElement('div');
  topbar.className = 'workspace-topbar';
  const dimsLabel = document.createElement('span');
  dimsLabel.className = 'mono-badge';
  dimsLabel.textContent = 'Canvas: 1080×1920 (9:16) · 60 FPS target';
  const activeSeedLabel = document.createElement('span');
  activeSeedLabel.className = 'mono-badge';
  activeSeedLabel.textContent = `Seed: ${config.simulation.seed}`;
  topbar.append(dimsLabel, activeSeedLabel);

  const stage = document.createElement('div');
  stage.className = 'preview-stage';
  const canvasFrame = document.createElement('div');
  canvasFrame.className = 'canvas-frame';
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1920;
  canvasFrame.append(canvas);
  stage.append(canvasFrame);

  // Export bar outside canvas
  const exportBar = document.createElement('div');
  exportBar.className = 'export-bar';
  const exportMeta = document.createElement('div');
  exportMeta.className = 'export-meta';
  exportMeta.textContent = 'No export yet. Click Start & Record to produce a clip.';
  const exportActions = document.createElement('div');
  exportActions.className = 'row-inline';

  const watchClipBtn = document.createElement('button');
  watchClipBtn.type = 'button';
  watchClipBtn.id = 'btn-watch-clip';
  watchClipBtn.className = 'btn btn-sm';
  watchClipBtn.textContent = 'Watch Export';
  watchClipBtn.disabled = true;

  const downloadAgainBtn = document.createElement('button');
  downloadAgainBtn.type = 'button';
  downloadAgainBtn.id = 'btn-download-again';
  downloadAgainBtn.className = 'btn btn-sm';
  downloadAgainBtn.textContent = 'Download Video';
  downloadAgainBtn.disabled = true;

  const copyManifestBtn = document.createElement('button');
  copyManifestBtn.type = 'button';
  copyManifestBtn.id = 'btn-copy-manifest';
  copyManifestBtn.className = 'btn btn-sm';
  copyManifestBtn.textContent = 'Copy Manifest';
  copyManifestBtn.disabled = true;

  exportActions.append(watchClipBtn, downloadAgainBtn, copyManifestBtn);
  exportBar.append(exportMeta, exportActions);

  workspace.append(topbar, stage, exportBar);
  main.append(panel, workspace);
  shell.append(header, main);
  root.append(shell);

  // Video Preview Modal (outside canvas)
  const modal = document.createElement('div');
  modal.className = 'modal-backdrop';
  modal.hidden = true;
  const modalCard = document.createElement('div');
  modalCard.className = 'modal-card';
  const modalHeader = document.createElement('div');
  modalHeader.className = 'row-inline';
  modalHeader.style.justifyContent = 'space-between';
  const modalTitle = document.createElement('strong');
  modalTitle.textContent = 'Exported Clip Preview';
  const closeModalBtn = document.createElement('button');
  closeModalBtn.type = 'button';
  closeModalBtn.className = 'btn btn-sm';
  closeModalBtn.textContent = 'Close';
  modalHeader.append(modalTitle, closeModalBtn);

  const previewVideo = document.createElement('video');
  previewVideo.className = 'modal-video';
  previewVideo.controls = true;
  previewVideo.playsInline = true;

  const modalInfo = document.createElement('div');
  modalInfo.className = 'export-meta';
  modalCard.append(modalHeader, previewVideo, modalInfo);
  modal.append(modalCard);
  root.append(modal);

  // Fit-scale ResizeObserver without changing canvas bitmap resolution
  const updateCanvasScale = () => {
    const spec = ASPECT_RATIOS[config.presentation.ratio];
    const rect = stage.getBoundingClientRect();
    const availW = Math.max(160, rect.width - 32);
    const availH = Math.max(160, rect.height - 32);
    const scale = Math.min(availW / spec.width, availH / spec.height);
    canvasFrame.style.width = `${Math.floor(spec.width * scale)}px`;
    canvasFrame.style.height = `${Math.floor(spec.height * scale)}px`;
  };
  const ro = new ResizeObserver(updateCanvasScale);
  ro.observe(stage);
  updateCanvasScale();

  // Controller setup
  const controller = new SessionController({
    canvas,
    initialConfig: config,
  });

  const applyDraftConfig = () => {
    config = {
      simulation: resolveSimulationConfig({
        seed: seedInput.value,
        mode: 'standard',
        startingPoints: 20,
      }),
      presentation: resolvePresentationConfig({
        theme: 'football',
        ratio: '9:16',
        hook: hookInput.value,
        quality: qualSelect.value as QualityPreset,
        soundMonitorMuted: muteCheckbox.checked,
        monitorVolume: Number(volRange.value),
      }),
    };
    controller.updateConfig(config);
    updateCanvasScale();
  };

  seedInput.addEventListener('change', applyDraftConfig);
  hookInput.addEventListener('input', applyDraftConfig);
  qualSelect.addEventListener('change', applyDraftConfig);
  muteCheckbox.addEventListener('change', () => {
    controller.updateAudioControlsOnly(muteCheckbox.checked, Number(volRange.value));
  });
  volRange.addEventListener('input', () => {
    controller.updateAudioControlsOnly(muteCheckbox.checked, Number(volRange.value));
  });

  copySeedBtn.addEventListener('click', () => {
    void navigator.clipboard.writeText(config.simulation.seed);
    copySeedBtn.textContent = 'Copied';
    setTimeout(() => {
      copySeedBtn.textContent = 'Copy';
    }, 1200);
  });

  startRecordBtn.addEventListener('click', () => {
    applyDraftConfig();
    void controller.startSession({ record: true });
  });

  previewOnlyBtn.addEventListener('click', () => {
    applyDraftConfig();
    void controller.startSession({ record: false });
  });

  cancelBtn.addEventListener('click', () => {
    controller.cancel();
  });

  replayBtn.addEventListener('click', () => {
    void controller.replaySameSeed();
  });

  newSeedBtn.addEventListener('click', () => {
    const nextSeed = generateSeed();
    seedInput.value = nextSeed;
    config = {
      ...config,
      simulation: resolveSimulationConfig({
        seed: nextSeed,
        mode: 'standard',
        startingPoints: 20,
      }),
    };
    controller.prepareNewMatch(nextSeed);
  });

  downloadAgainBtn.addEventListener('click', () => {
    controller.downloadCurrentArtifact();
  });

  watchClipBtn.addEventListener('click', () => {
    const st = controller.getStatus();
    if (!st.previewUrl) return;
    previewVideo.src = st.previewUrl;
    modal.hidden = false;
  });

  closeModalBtn.addEventListener('click', () => {
    previewVideo.pause();
    modal.hidden = true;
  });

  copyManifestBtn.addEventListener('click', () => {
    const st = controller.getStatus();
    if (!st.manifest) return;
    void navigator.clipboard.writeText(JSON.stringify(st.manifest, null, 2));
    copyManifestBtn.textContent = 'Copied JSON';
    setTimeout(() => {
      copyManifestBtn.textContent = 'Copy Manifest';
    }, 1200);
  });

  const renderStatus = (view: SessionStatusView) => {
    const locked = view.settingsLocked;
    seedInput.disabled = locked;
    hookInput.disabled = locked;
    qualSelect.disabled = locked;
    startRecordBtn.disabled = locked;
    previewOnlyBtn.disabled = locked;
    replayBtn.disabled = locked;
    newSeedBtn.disabled = locked;
    cancelBtn.disabled = !locked;
    lockBanner.hidden = !locked;

    activeSeedLabel.textContent = `Seed: ${view.snapshot.seed}`;
    const presetSpec = QUALITY_PRESETS[config.presentation.quality];
    dimsLabel.textContent = `Canvas: 1080×1920 (9:16) · ${presetSpec.targetFps} FPS target`;

    statusPill.dataset['state'] = view.state;
    const secStr = String(Math.floor(view.elapsedSec)).padStart(2, '0');
    switch (view.state) {
      case 'IDLE':
        statusText.textContent = 'Ready';
        break;
      case 'PREPARING':
        statusText.textContent = 'Preparing…';
        break;
      case 'RUNNING':
        statusText.textContent = view.isRecording ? `Recording 00:${secStr}` : `Preview 00:${secStr}`;
        break;
      case 'FINISHING':
        statusText.textContent = 'Finishing…';
        break;
      case 'RESULT':
        statusText.textContent = 'Result Hold…';
        break;
      case 'EXPORTING':
        statusText.textContent = 'Exporting…';
        break;
      case 'COMPLETED':
        statusText.textContent = view.artifact ? 'Completed (Export Ready)' : 'Preview Completed';
        break;
      case 'CANCELLED':
        statusText.textContent = 'Cancelled';
        break;
      case 'ERROR':
        statusText.textContent = 'Error';
        break;
    }

    if (view.errorMessage) {
      alertBox.className = 'alert-box alert-error';
      alertBox.textContent = view.errorMessage;
      alertBox.hidden = false;
    } else if (view.warningMessage) {
      alertBox.className = 'alert-box alert-warning';
      alertBox.textContent = view.warningMessage;
      alertBox.hidden = false;
    } else {
      alertBox.hidden = true;
    }

    if (view.artifact && view.manifest) {
      watchClipBtn.disabled = false;
      downloadAgainBtn.disabled = false;
      copyManifestBtn.disabled = false;
      const kb = (view.artifact.byteLength / 1024).toFixed(1);
      const fpsStr =
        view.manifest.media.renderAvgFps !== null
          ? `${view.manifest.media.renderAvgFps} render FPS`
          : 'n/a';
      exportMeta.textContent = `${view.artifact.fileName} · ${kb} KB · ${view.artifact.mimeType} · ${fpsStr}`;
      modalInfo.textContent = `${view.artifact.fileName} (${kb} KB, ${view.artifact.mimeType})`;
    } else if (view.manifest) {
      copyManifestBtn.disabled = false;
      exportMeta.textContent = `Preview finished: ${view.manifest.outcome.reason.toUpperCase()} (${view.manifest.metrics.durationSec.toFixed(1)}s)`;
    }

    // Expose read-only diagnostics on window for Playwright E2E inspection without touching core
    (window as unknown as Record<string, unknown>)['__ARENAREELS_STATUS__'] = {
      state: view.state,
      isRecording: view.isRecording,
      seed: view.snapshot.seed,
      elapsedSec: view.elapsedSec,
      outcome: view.snapshot.outcome,
      artifact: view.artifact
        ? {
            fileName: view.artifact.fileName,
            mimeType: view.artifact.mimeType,
            byteLength: view.artifact.byteLength,
          }
        : null,
      manifest: view.manifest,
      errorMessage: view.errorMessage,
    };
  };

  const unsubscribe = controller.subscribe(renderStatus);

  // Warn user if MediaRecorder is unavailable
  if (typeof MediaRecorder === 'undefined') {
    alertBox.className = 'alert-box alert-warning';
    alertBox.textContent =
      'MediaRecorder is not supported in this browser. Preview Only mode remains available.';
    alertBox.hidden = false;
    startRecordBtn.disabled = true;
  }

  return () => {
    unsubscribe();
    ro.disconnect();
    void controller.dispose();
  };
}
