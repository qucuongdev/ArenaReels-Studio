import { SessionController, type SessionStatusView } from '../app/sessionController.ts';
import { ASPECT_RATIOS } from '../config/aspectRatios.ts';
import { resolvePresentationConfig, resolveSimulationConfig, validateHexColor } from '../config/defaults.ts';
import { GAME_MODES, getGameModeProfile } from '../config/gameModes.ts';
import { getThemeDefinition, THEMES } from '../config/themes.ts';
import { QUALITY_PRESETS } from '../recording/recorderEngine.ts';
import { renderDefaultCrestToCanvas } from '../rendering/defaultAvatars.ts';
import type {
  AspectRatio,
  FighterId,
  MatchConfig,
  ModeId,
  QualityPreset,
  StartingPoints,
  ThemeId,
  WeaponVisualStyle,
} from '../types/contracts.ts';
import { decodeAndCropAvatarFile, type LoadedAvatarTexture } from './avatarLoader.ts';
import {
  areFighterColorsSimilar,
  clearPersistedStudioState,
  createDefaultStudioState,
  loadPersistedStudioState,
  type PersistedStudioState,
  savePersistedStudioState,
} from './configStorage.ts';

function generateSeed(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const num = (buf[0] ?? 123456) % 1_000_000;
    return `arena-${String(num).padStart(6, '0')}`;
  }
  return `arena-${String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0')}`;
}

function toMatchConfig(
  state: PersistedStudioState,
  avatars: Record<FighterId, LoadedAvatarTexture | null>
): MatchConfig {
  const draft = state.themeDrafts[state.theme];
  const points: StartingPoints = state.theme === 'custom' ? draft.startingPoints : 20;

  return {
    simulation: resolveSimulationConfig({
      seed: state.seed,
      mode: state.mode,
      startingPoints: points,
      physicsOverrides: {
        speedMultiplier: state.speedMultiplier,
      },
      rulesOverrides: {
        enableOrbs: state.enableOrbs,
        enableArenaShrink: state.enableArenaShrink,
        enableSpeedBoost: state.enableSpeedBoost,
      },
    }),
    presentation: resolvePresentationConfig({
      theme: state.theme,
      ratio: state.ratio,
      title: draft.title,
      hook: draft.hook,
      scoreSymbol: draft.scoreSymbol,
      arenaColor: draft.arenaColor,
      weaponStyle: draft.weaponStyle,
      quality: state.quality,
      reducedEffects: state.reducedEffects,
      showSafeZones: state.showSafeZones,
      soundMonitorMuted: state.soundMonitorMuted,
      monitorVolume: state.monitorVolume,
      captureAudio: true,
      autoDownload: state.autoDownload,
      strictDurationRange: state.strictDurationRange,
      fighters: [
        {
          id: 'blue',
          name: state.blueName,
          color: state.blueColor,
          avatarId: avatars.blue ? avatars.blue.id : null,
        },
        {
          id: 'red',
          name: state.redName,
          color: state.redColor,
          avatarId: avatars.red ? avatars.red.id : null,
        },
      ],
    }),
  };
}

export function mountStudioApp(root: HTMLElement): () => void {
  let state: PersistedStudioState = loadPersistedStudioState();
  const avatars: Record<FighterId, LoadedAvatarTexture | null> = { blue: null, red: null };
  let avatarError: string | null = null;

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
  subEl.textContent = 'Deterministic 2D Battle Simulation & Video Studio';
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

  const panel = document.createElement('aside');
  panel.className = 'control-panel';
  const scroll = document.createElement('div');
  scroll.className = 'panel-scroll';

  // 1. Themes Tabs Section
  const themeSec = document.createElement('section');
  themeSec.className = 'panel-section';
  const themeTitle = document.createElement('h2');
  themeTitle.className = 'section-title';
  themeTitle.textContent = 'Theme & Branding';

  const tabList = document.createElement('div');
  tabList.className = 'theme-tabs';
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Arena Themes');

  const themeOrder: readonly ThemeId[] = ['football', 'multiverse', 'tech', 'custom'];
  const tabButtons = new Map<ThemeId, HTMLButtonElement>();

  for (const tid of themeOrder) {
    const def = getThemeDefinition(tid);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-tab';
    btn.setAttribute('role', 'tab');
    btn.dataset['theme'] = tid;
    btn.setAttribute('aria-selected', String(state.theme === tid));
    const iconSpan = document.createElement('span');
    iconSpan.textContent = def.badgeIcon;
    const lblSpan = document.createElement('span');
    lblSpan.textContent = def.shortLabel;
    btn.append(iconSpan, lblSpan);
    tabButtons.set(tid, btn);
    tabList.append(btn);
  }

  const titleGroup = document.createElement('div');
  titleGroup.className = 'field-group';
  const titleInputLabel = document.createElement('label');
  titleInputLabel.className = 'field-label';
  titleInputLabel.htmlFor = 'title-input';
  titleInputLabel.textContent = 'Broadcast Title';
  const titleInput = document.createElement('input');
  titleInput.id = 'title-input';
  titleInput.className = 'text-input';
  titleInput.maxLength = 60;
  titleGroup.append(titleInputLabel, titleInput);

  const hookGroup = document.createElement('div');
  hookGroup.className = 'field-group';
  const hookLabel = document.createElement('label');
  hookLabel.className = 'field-label';
  hookLabel.htmlFor = 'hook-input';
  hookLabel.textContent = 'Opening Hook';
  const hookInput = document.createElement('input');
  hookInput.id = 'hook-input';
  hookInput.className = 'text-input';
  hookInput.maxLength = 64;
  hookGroup.append(hookLabel, hookInput);

  // Custom-only options block
  const customBox = document.createElement('div');
  customBox.className = 'field-group';
  const customRow1 = document.createElement('div');
  customRow1.className = 'grid-2';

  const arenaColorGroup = document.createElement('div');
  arenaColorGroup.className = 'field-group';
  const arenaColorLbl = document.createElement('label');
  arenaColorLbl.className = 'field-label';
  arenaColorLbl.htmlFor = 'arena-color-input';
  arenaColorLbl.textContent = 'Ring Color';
  const arenaColorInput = document.createElement('input');
  arenaColorInput.id = 'arena-color-input';
  arenaColorInput.type = 'color';
  arenaColorInput.className = 'color-swatch';
  arenaColorInput.style.width = '100%';
  arenaColorGroup.append(arenaColorLbl, arenaColorInput);

  const symbolGroup = document.createElement('div');
  symbolGroup.className = 'field-group';
  const symbolLbl = document.createElement('label');
  symbolLbl.className = 'field-label';
  symbolLbl.htmlFor = 'symbol-input';
  symbolLbl.textContent = 'Score Emoji';
  const symbolInput = document.createElement('input');
  symbolInput.id = 'symbol-input';
  symbolInput.className = 'text-input';
  symbolInput.maxLength = 8;
  symbolGroup.append(symbolLbl, symbolInput);
  customRow1.append(arenaColorGroup, symbolGroup);

  const customRow2 = document.createElement('div');
  customRow2.className = 'grid-2';

  const weaponGroup = document.createElement('div');
  weaponGroup.className = 'field-group';
  const weaponLbl = document.createElement('label');
  weaponLbl.className = 'field-label';
  weaponLbl.htmlFor = 'weapon-select';
  weaponLbl.textContent = 'Blade Style';
  const weaponSelect = document.createElement('select');
  weaponSelect.id = 'weapon-select';
  weaponSelect.className = 'select-input';
  for (const [val, text] of [
    ['studio-blade', 'Studio Blade'],
    ['energy-sword', 'Energy Sword'],
    ['lightsaber', 'Lightsaber'],
    ['laser-blade', 'Laser Blade'],
  ] as const) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = text;
    weaponSelect.append(o);
  }
  weaponGroup.append(weaponLbl, weaponSelect);

  const countGroup = document.createElement('div');
  countGroup.className = 'field-group';
  const countLbl = document.createElement('label');
  countLbl.className = 'field-label';
  countLbl.htmlFor = 'points-select';
  countLbl.textContent = 'Points';
  const pointsSelect = document.createElement('select');
  pointsSelect.id = 'points-select';
  pointsSelect.className = 'select-input';
  for (const pts of [10, 20, 50] as const) {
    const o = document.createElement('option');
    o.value = String(pts);
    o.textContent = `${pts} Points`;
    pointsSelect.append(o);
  }
  countGroup.append(countLbl, pointsSelect);
  customRow2.append(weaponGroup, countGroup);

  customBox.append(customRow1, customRow2);
  themeSec.append(themeTitle, tabList, titleGroup, hookGroup, customBox);

  // 2. Fighters Section
  const fightersSec = document.createElement('section');
  fightersSec.className = 'panel-section';
  const fightersTitle = document.createElement('h2');
  fightersTitle.className = 'section-title';
  fightersTitle.textContent = 'Fighters & Local Avatars';

  const colorWarning = document.createElement('div');
  colorWarning.className = 'alert-box alert-warning';
  colorWarning.hidden = true;
  colorWarning.textContent = 'Blue and Red colors are very similar. Team borders/names still distinguish them.';

  const avatarAlert = document.createElement('div');
  avatarAlert.className = 'alert-box alert-error';
  avatarAlert.hidden = true;

  interface FighterCardControls {
    card: HTMLElement;
    nameInput: HTMLInputElement;
    colorPicker: HTMLInputElement;
    hexInput: HTMLInputElement;
    fileInput: HTMLInputElement;
    uploadBtn: HTMLButtonElement;
    resetBtn: HTMLButtonElement;
    dropzone: HTMLElement;
    previewCanvas: HTMLCanvasElement;
  }

  const createFighterCard = (side: FighterId, labelText: string): FighterCardControls => {
    const card = document.createElement('div');
    card.className = 'fighter-card';
    card.dataset['side'] = side;

    const topRow = document.createElement('div');
    topRow.className = 'fighter-top-row';

    const dropzone = document.createElement('div');
    dropzone.className = 'avatar-dropzone';
    dropzone.title = `Drop PNG/JPEG/WebP avatar for ${labelText}`;
    dropzone.tabIndex = 0;
    dropzone.setAttribute('role', 'button');
    dropzone.setAttribute('aria-label', `Upload ${labelText} avatar`);
    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 96;
    previewCanvas.height = 96;
    dropzone.append(previewCanvas);

    const fields = document.createElement('div');
    fields.className = 'fighter-fields';

    const nameInput = document.createElement('input');
    nameInput.id = `fighter-${side}-name`;
    nameInput.className = 'text-input';
    nameInput.placeholder = `${labelText} Name`;
    nameInput.setAttribute('aria-label', `${labelText} Name`);

    const colorRow = document.createElement('div');
    colorRow.className = 'color-row';
    const colorPicker = document.createElement('input');
    colorPicker.type = 'color';
    colorPicker.className = 'color-swatch';
    colorPicker.setAttribute('aria-label', `${labelText} Color Picker`);
    const hexInput = document.createElement('input');
    hexInput.className = 'text-input mono-badge';
    hexInput.maxLength = 7;
    hexInput.setAttribute('aria-label', `${labelText} Hex Color`);
    colorRow.append(colorPicker, hexInput);

    fields.append(nameInput, colorRow);
    topRow.append(dropzone, fields);

    const btnRow = document.createElement('div');
    btnRow.className = 'row-inline';
    const fileInput = document.createElement('input');
    fileInput.id = `fighter-${side}-file`;
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp';
    fileInput.hidden = true;

    const uploadBtn = document.createElement('button');
    uploadBtn.type = 'button';
    uploadBtn.className = 'btn btn-sm';
    uploadBtn.textContent = 'Upload Image';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-sm';
    resetBtn.textContent = 'Reset Crest';

    btnRow.append(fileInput, uploadBtn, resetBtn);
    card.append(topRow, btnRow);

    return {
      card,
      nameInput,
      colorPicker,
      hexInput,
      fileInput,
      uploadBtn,
      resetBtn,
      dropzone,
      previewCanvas,
    };
  };

  const blueCard = createFighterCard('blue', 'Blue Fighter');
  const redCard = createFighterCard('red', 'Red Fighter');

  const avatarNote = document.createElement('div');
  avatarNote.className = 'helper-text';
  avatarNote.textContent = 'Local PNG/JPEG/WebP only (<=10 MB). Avatars stay in browser memory for this session.';

  fightersSec.append(fightersTitle, blueCard.card, redCard.card, colorWarning, avatarAlert, avatarNote);

  // Shared checkbox helper for panel toggles
  const makeCheck = (id: string, text: string): { wrap: HTMLLabelElement; input: HTMLInputElement } => {
    const wrap = document.createElement('label');
    wrap.className = 'row-inline';
    const input = document.createElement('input');
    input.id = id;
    input.type = 'checkbox';
    const span = document.createElement('span');
    span.textContent = text;
    wrap.append(input, span);
    return { wrap, input };
  };

  // 3. Mode, Ratio & Quality Section
  const formatSec = document.createElement('section');
  formatSec.className = 'panel-section';
  const formatTitle = document.createElement('h2');
  formatTitle.className = 'section-title';
  formatTitle.textContent = 'Mode, Rules & Video Format';

  const modeGroup = document.createElement('div');
  modeGroup.className = 'field-group';
  const modeLbl = document.createElement('label');
  modeLbl.className = 'field-label';
  modeLbl.htmlFor = 'mode-select';
  modeLbl.textContent = 'Game Mode';
  const modeSelect = document.createElement('select');
  modeSelect.id = 'mode-select';
  modeSelect.className = 'select-input';
  for (const mId of ['standard', 'battle-royale', 'snowball'] as const) {
    const o = document.createElement('option');
    o.value = mId;
    o.textContent = GAME_MODES[mId].label;
    modeSelect.append(o);
  }
  const modeDesc = document.createElement('div');
  modeDesc.className = 'helper-text';
  modeGroup.append(modeLbl, modeSelect, modeDesc);

  const ratioGroup = document.createElement('div');
  ratioGroup.className = 'field-group';
  const ratioLbl = document.createElement('span');
  ratioLbl.className = 'field-label';
  ratioLbl.textContent = 'Aspect Ratio';
  const ratioRow = document.createElement('div');
  ratioRow.className = 'segmented-row';
  const ratioButtons = new Map<AspectRatio, HTMLButtonElement>();
  for (const r of ['9:16', '16:9', '1:1'] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.dataset['ratio'] = r;
    const spec = ASPECT_RATIOS[r];
    b.textContent = `${r} (${spec.width}×${spec.height})`;
    b.setAttribute('aria-pressed', String(state.ratio === r));
    ratioButtons.set(r, b);
    ratioRow.append(b);
  }
  ratioGroup.append(ratioLbl, ratioRow);

  const qualGroup = document.createElement('div');
  qualGroup.className = 'field-group';
  const qualLbl = document.createElement('label');
  qualLbl.className = 'field-label';
  qualLbl.htmlFor = 'quality-select';
  qualLbl.textContent = 'Quality Profile';
  const qualSelect = document.createElement('select');
  qualSelect.id = 'quality-select';
  qualSelect.className = 'select-input';
  for (const q of ['high', 'balanced', 'compatibility'] as const) {
    const o = document.createElement('option');
    o.value = q;
    o.textContent = QUALITY_PRESETS[q].label;
    qualSelect.append(o);
  }
  qualGroup.append(qualLbl, qualSelect);

  const rulesGroup = document.createElement('div');
  rulesGroup.className = 'field-group';
  const rulesLbl = document.createElement('span');
  rulesLbl.className = 'field-label';
  rulesLbl.textContent = 'Match Mechanics (Toggle ON / OFF)';
  const orbsCheck = makeCheck('chk-orbs', 'Chaos Orbs (Twin Blade / Overdrive / Heal)');
  const shrinkCheck = makeCheck('chk-shrink', 'Arena Shrink (Shrink circle over time)');
  const speedBoostCheck = makeCheck('chk-speed-boost', 'Mid-Game Speed-Up (Overdrive / Sudden Death)');
  rulesGroup.append(rulesLbl, orbsCheck.wrap, shrinkCheck.wrap, speedBoostCheck.wrap);

  const speedGroup = document.createElement('div');
  speedGroup.className = 'field-group';
  const speedLbl = document.createElement('label');
  speedLbl.className = 'field-label';
  speedLbl.htmlFor = 'speed-input';
  speedLbl.textContent = 'Speed (Normal 1.0× · Range 0.5× – 2.0×)';
  const speedPresetRow = document.createElement('div');
  speedPresetRow.className = 'segmented-row';
  const speedPresetButtons = new Map<number, HTMLButtonElement>();
  for (const [presetVal, presetLabel] of [
    [0.7, 'Slow (0.7×)'],
    [1.0, 'Normal (1.0×)'],
    [1.5, 'Fast (1.5×)'],
  ] as const) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn';
    b.dataset['speedPreset'] = presetVal.toFixed(1);
    b.textContent = presetLabel;
    b.setAttribute('aria-pressed', String(Math.abs(state.speedMultiplier - presetVal) < 0.05));
    speedPresetButtons.set(presetVal, b);
    speedPresetRow.append(b);
  }
  const speedRow = document.createElement('div');
  speedRow.className = 'row-inline';
  const speedRange = document.createElement('input');
  speedRange.id = 'speed-range';
  speedRange.type = 'range';
  speedRange.min = '0.5';
  speedRange.max = '2.0';
  speedRange.step = '0.1';
  speedRange.style.flex = '1';
  const speedInput = document.createElement('input');
  speedInput.id = 'speed-input';
  speedInput.type = 'number';
  speedInput.min = '0.5';
  speedInput.max = '2.0';
  speedInput.step = '0.1';
  speedInput.className = 'text-input mono-badge';
  speedInput.style.width = '76px';
  speedInput.setAttribute('aria-label', 'Simulation Speed Multiplier');
  speedRow.append(speedRange, speedInput);
  speedGroup.append(speedLbl, speedPresetRow, speedRow);

  formatSec.append(formatTitle, modeGroup, rulesGroup, speedGroup, ratioGroup, qualGroup);

  // 4. Advanced Collapsible Section
  const advSec = document.createElement('section');
  advSec.className = 'panel-section';
  const advDetails = document.createElement('details');
  advDetails.className = 'advanced-details';
  const advSummary = document.createElement('summary');
  advSummary.textContent = 'Seed, Audio & Safe Guides';
  const advBody = document.createElement('div');
  advBody.className = 'advanced-body';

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
  const copySeedBtn = document.createElement('button');
  copySeedBtn.type = 'button';
  copySeedBtn.className = 'btn btn-sm';
  copySeedBtn.textContent = 'Copy';
  seedRow.append(seedInput, copySeedBtn);
  seedGroup.append(seedLabel, seedRow);

  const muteCheck = makeCheck('chk-mute', 'Mute Speaker Monitor (capture stays ON)');
  const reducedCheck = makeCheck('chk-reduced', 'Reduced Effects (less shake/particles)');
  const safeZoneCheck = makeCheck('chk-safezone', 'Show Safe-Zone Guide (Preview Only)');
  const autoDownloadCheck = makeCheck('chk-autodl', 'Auto-Download Exported Clip');
  const strictRangeCheck = makeCheck('chk-strict', 'Tag/Filter 15–22s Duration Range');

  const volGroup = document.createElement('div');
  volGroup.className = 'field-group';
  const volLbl = document.createElement('label');
  volLbl.className = 'field-label';
  volLbl.htmlFor = 'volume-range';
  volLbl.textContent = 'Monitor Volume';
  const volRange = document.createElement('input');
  volRange.id = 'volume-range';
  volRange.type = 'range';
  volRange.min = '0';
  volRange.max = '1';
  volRange.step = '0.05';
  volGroup.append(volLbl, volRange);

  const resetDefaultsBtn = document.createElement('button');
  resetDefaultsBtn.type = 'button';
  resetDefaultsBtn.id = 'btn-reset-defaults';
  resetDefaultsBtn.className = 'btn btn-sm';
  resetDefaultsBtn.textContent = 'Reset All Settings to Defaults';

  advBody.append(
    seedGroup,
    muteCheck.wrap,
    volGroup,
    reducedCheck.wrap,
    safeZoneCheck.wrap,
    autoDownloadCheck.wrap,
    strictRangeCheck.wrap,
    resetDefaultsBtn
  );
  advDetails.append(advSummary, advBody);
  advSec.append(advDetails);

  const lockBanner = document.createElement('div');
  lockBanner.className = 'lock-banner';
  lockBanner.hidden = true;
  lockBanner.textContent = 'Settings are locked while a match or export is running.';

  const alertBox = document.createElement('div');
  alertBox.className = 'alert-box alert-error';
  alertBox.hidden = true;

  scroll.append(themeSec, fightersSec, formatSec, advSec, lockBanner, alertBox);

  // Sticky Footer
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
  newSeedBtn.textContent = 'New Match';
  replayRow.append(replayBtn, newSeedBtn);

  footer.append(startRecordBtn, secondaryRow, replayRow);
  panel.append(scroll, footer);

  // Right Workspace
  const workspace = document.createElement('section');
  workspace.className = 'workspace-area';
  const topbar = document.createElement('div');
  topbar.className = 'workspace-topbar';
  const dimsLabel = document.createElement('span');
  dimsLabel.className = 'mono-badge';
  const activeMetaLabel = document.createElement('span');
  activeMetaLabel.className = 'mono-badge';
  topbar.append(dimsLabel, activeMetaLabel);

  const stage = document.createElement('div');
  stage.className = 'preview-stage';
  const canvasFrame = document.createElement('div');
  canvasFrame.className = 'canvas-frame';
  const canvas = document.createElement('canvas');
  canvasFrame.append(canvas);
  stage.append(canvasFrame);

  const exportBar = document.createElement('div');
  exportBar.className = 'export-bar';
  const exportMeta = document.createElement('div');
  exportMeta.className = 'export-meta';
  exportMeta.textContent = 'Ready to preview or record.';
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

  // Video Modal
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

  // ResizeObserver scaling without mutating canvas bitmap
  const updateCanvasScale = () => {
    const spec = ASPECT_RATIOS[state.ratio];
    const rect = stage.getBoundingClientRect();
    const availW = Math.max(160, rect.width - 32);
    const availH = Math.max(160, rect.height - 32);
    const scale = Math.min(availW / spec.width, availH / spec.height);
    canvasFrame.style.width = `${Math.floor(spec.width * scale)}px`;
    canvasFrame.style.height = `${Math.floor(spec.height * scale)}px`;
  };
  const ro = new ResizeObserver(updateCanvasScale);
  ro.observe(stage);

  const controller = new SessionController({
    canvas,
    initialConfig: toMatchConfig(state, avatars),
  });

  const drawAvatarThumb = (side: FighterId, card: FighterCardControls, color: string) => {
    const ctx = card.previewCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 96, 96);
    const loaded = avatars[side];
    const src = loaded ? loaded.canvas : renderDefaultCrestToCanvas(side, color, 96);
    ctx.save();
    ctx.beginPath();
    ctx.arc(48, 48, 46, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(src, 0, 0, 96, 96);
    ctx.restore();
  };

  const syncInputsFromState = () => {
    const draft = state.themeDrafts[state.theme];
    for (const [tid, btn] of tabButtons) {
      btn.setAttribute('aria-selected', String(state.theme === tid));
    }
    titleInput.value = draft.title;
    hookInput.value = draft.hook;
    customBox.hidden = state.theme !== 'custom';
    arenaColorInput.value = draft.arenaColor;
    symbolInput.value = draft.scoreSymbol;
    weaponSelect.value = draft.weaponStyle;
    pointsSelect.value = String(draft.startingPoints);

    blueCard.nameInput.value = state.blueName;
    blueCard.colorPicker.value = state.blueColor;
    blueCard.hexInput.value = state.blueColor;
    redCard.nameInput.value = state.redName;
    redCard.colorPicker.value = state.redColor;
    redCard.hexInput.value = state.redColor;

    drawAvatarThumb('blue', blueCard, state.blueColor);
    drawAvatarThumb('red', redCard, state.redColor);
    colorWarning.hidden = !areFighterColorsSimilar(state.blueColor, state.redColor);

    modeSelect.value = state.mode;
    modeDesc.textContent = getGameModeProfile(state.mode).description;
    for (const [r, btn] of ratioButtons) {
      btn.setAttribute('aria-pressed', String(state.ratio === r));
    }
    qualSelect.value = state.quality;
    orbsCheck.input.checked = state.enableOrbs;
    shrinkCheck.input.checked = state.enableArenaShrink;
    speedBoostCheck.input.checked = state.enableSpeedBoost;
    for (const [presetVal, btn] of speedPresetButtons) {
      btn.setAttribute('aria-pressed', String(Math.abs(state.speedMultiplier - presetVal) < 0.05));
    }
    speedRange.value = String(state.speedMultiplier);
    speedInput.value = state.speedMultiplier.toFixed(1);
    seedInput.value = state.seed;
    muteCheck.input.checked = state.soundMonitorMuted;
    volRange.value = String(state.monitorVolume);
    reducedCheck.input.checked = state.reducedEffects;
    safeZoneCheck.input.checked = state.showSafeZones;
    autoDownloadCheck.input.checked = state.autoDownload;
    strictRangeCheck.input.checked = state.strictDurationRange;

    const spec = ASPECT_RATIOS[state.ratio];
    const qSpec = QUALITY_PRESETS[state.quality];
    dimsLabel.textContent = `Canvas: ${spec.width}×${spec.height} (${state.ratio}) · ${qSpec.targetFps} FPS target`;
    activeMetaLabel.textContent = `${THEMES[state.theme].shortLabel} · ${GAME_MODES[state.mode].label} · ${state.speedMultiplier.toFixed(1)}× · Seed: ${state.seed}`;
  };

  const commitConfig = () => {
    savePersistedStudioState(state);
    syncInputsFromState();
    controller.updateConfig(toMatchConfig(state, avatars));
    updateCanvasScale();
  };

  // Theme tabs + keyboard arrow support
  for (const [tid, btn] of tabButtons) {
    btn.addEventListener('click', () => {
      if (controller.isSettingsLocked()) return;
      state.theme = tid;
      commitConfig();
    });
    btn.addEventListener('keydown', (ev) => {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
      ev.preventDefault();
      const idx = themeOrder.indexOf(tid);
      const nextIdx =
        ev.key === 'ArrowRight'
          ? (idx + 1) % themeOrder.length
          : (idx - 1 + themeOrder.length) % themeOrder.length;
      const nextTid = themeOrder[nextIdx];
      if (!nextTid || controller.isSettingsLocked()) return;
      state.theme = nextTid;
      commitConfig();
      tabButtons.get(nextTid)?.focus();
    });
  }

  titleInput.addEventListener('input', () => {
    state.themeDrafts[state.theme].title = titleInput.value;
    commitConfig();
  });
  hookInput.addEventListener('input', () => {
    state.themeDrafts[state.theme].hook = hookInput.value;
    commitConfig();
  });
  arenaColorInput.addEventListener('input', () => {
    state.themeDrafts[state.theme].arenaColor = arenaColorInput.value;
    commitConfig();
  });
  symbolInput.addEventListener('input', () => {
    state.themeDrafts[state.theme].scoreSymbol = symbolInput.value;
    commitConfig();
  });
  weaponSelect.addEventListener('change', () => {
    state.themeDrafts[state.theme].weaponStyle = weaponSelect.value as WeaponVisualStyle;
    commitConfig();
  });
  pointsSelect.addEventListener('change', () => {
    const n = Number(pointsSelect.value);
    state.themeDrafts[state.theme].startingPoints = n === 10 || n === 50 ? n : 20;
    commitConfig();
  });

  // Fighter card wiring
  const wireFighterCard = (side: FighterId, card: FighterCardControls) => {
    const handleFile = async (file: File) => {
      if (controller.isSettingsLocked()) return;
      avatarError = null;
      avatarAlert.hidden = true;
      try {
        const loaded = await decodeAndCropAvatarFile(file, side);
        avatars[side] = loaded;
        controller.setAvatars({
          blue: avatars.blue ? avatars.blue.canvas : null,
          red: avatars.red ? avatars.red.canvas : null,
        });
        commitConfig();
      } catch (err) {
        avatarError = err instanceof Error ? err.message : String(err);
        avatarAlert.textContent = avatarError;
        avatarAlert.hidden = false;
      }
    };

    card.nameInput.addEventListener('input', () => {
      if (side === 'blue') state.blueName = card.nameInput.value;
      else state.redName = card.nameInput.value;
      commitConfig();
    });

    card.colorPicker.addEventListener('input', () => {
      if (side === 'blue') state.blueColor = card.colorPicker.value;
      else state.redColor = card.colorPicker.value;
      commitConfig();
    });

    card.hexInput.addEventListener('change', () => {
      const valid = validateHexColor(
        card.hexInput.value,
        side === 'blue' ? state.blueColor : state.redColor
      );
      if (side === 'blue') state.blueColor = valid;
      else state.redColor = valid;
      commitConfig();
    });

    card.uploadBtn.addEventListener('click', () => {
      card.fileInput.click();
    });
    card.dropzone.addEventListener('click', () => {
      card.fileInput.click();
    });
    card.dropzone.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        card.fileInput.click();
      }
    });
    card.fileInput.addEventListener('change', () => {
      const f = card.fileInput.files?.[0];
      card.fileInput.value = '';
      if (f) void handleFile(f);
    });
    card.dropzone.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      card.dropzone.classList.add('drag-over');
    });
    card.dropzone.addEventListener('dragleave', () => {
      card.dropzone.classList.remove('drag-over');
    });
    card.dropzone.addEventListener('drop', (ev) => {
      ev.preventDefault();
      card.dropzone.classList.remove('drag-over');
      const f = ev.dataTransfer?.files[0];
      if (f) void handleFile(f);
    });

    card.resetBtn.addEventListener('click', () => {
      if (controller.isSettingsLocked()) return;
      avatars[side] = null;
      avatarError = null;
      avatarAlert.hidden = true;
      controller.setAvatars({
        blue: avatars.blue ? avatars.blue.canvas : null,
        red: avatars.red ? avatars.red.canvas : null,
      });
      commitConfig();
    });
  };

  wireFighterCard('blue', blueCard);
  wireFighterCard('red', redCard);

  // Mode, Ratio, Quality & Advanced controls
  modeSelect.addEventListener('change', () => {
    state.mode = modeSelect.value as ModeId;
    commitConfig();
  });

  for (const [r, btn] of ratioButtons) {
    btn.addEventListener('click', () => {
      if (controller.isSettingsLocked()) return;
      state.ratio = r;
      commitConfig();
    });
  }

  qualSelect.addEventListener('change', () => {
    state.quality = qualSelect.value as QualityPreset;
    commitConfig();
  });

  const applySpeedValue = (rawVal: number) => {
    if (!Number.isFinite(rawVal)) return;
    const clamped = Math.round(Math.min(2.0, Math.max(0.5, rawVal)) * 10) / 10;
    state.speedMultiplier = clamped;
    commitConfig();
  };

  orbsCheck.input.addEventListener('change', () => {
    state.enableOrbs = orbsCheck.input.checked;
    commitConfig();
  });
  shrinkCheck.input.addEventListener('change', () => {
    state.enableArenaShrink = shrinkCheck.input.checked;
    commitConfig();
  });
  speedBoostCheck.input.addEventListener('change', () => {
    state.enableSpeedBoost = speedBoostCheck.input.checked;
    commitConfig();
  });

  for (const [presetVal, btn] of speedPresetButtons) {
    btn.addEventListener('click', () => {
      if (controller.isSettingsLocked()) return;
      applySpeedValue(presetVal);
    });
  }

  speedRange.addEventListener('input', () => {
    applySpeedValue(Number(speedRange.value));
  });
  speedInput.addEventListener('change', () => {
    applySpeedValue(Number(speedInput.value));
  });

  seedInput.addEventListener('change', () => {
    state.seed = seedInput.value.trim() || 'arena-004';
    commitConfig();
  });
  copySeedBtn.addEventListener('click', () => {
    void navigator.clipboard.writeText(state.seed);
    copySeedBtn.textContent = 'Copied';
    setTimeout(() => {
      copySeedBtn.textContent = 'Copy';
    }, 1200);
  });

  muteCheck.input.addEventListener('change', () => {
    state.soundMonitorMuted = muteCheck.input.checked;
    savePersistedStudioState(state);
    controller.updateAudioControlsOnly(state.soundMonitorMuted, state.monitorVolume);
  });
  volRange.addEventListener('input', () => {
    state.monitorVolume = Number(volRange.value);
    savePersistedStudioState(state);
    controller.updateAudioControlsOnly(state.soundMonitorMuted, state.monitorVolume);
  });
  reducedCheck.input.addEventListener('change', () => {
    state.reducedEffects = reducedCheck.input.checked;
    commitConfig();
  });
  safeZoneCheck.input.addEventListener('change', () => {
    state.showSafeZones = safeZoneCheck.input.checked;
    commitConfig();
  });
  autoDownloadCheck.input.addEventListener('change', () => {
    state.autoDownload = autoDownloadCheck.input.checked;
    commitConfig();
  });
  strictRangeCheck.input.addEventListener('change', () => {
    state.strictDurationRange = strictRangeCheck.input.checked;
    commitConfig();
  });

  resetDefaultsBtn.addEventListener('click', () => {
    if (controller.isSettingsLocked()) return;
    clearPersistedStudioState();
    state = createDefaultStudioState();
    avatars.blue = null;
    avatars.red = null;
    avatarAlert.hidden = true;
    controller.setAvatars({ blue: null, red: null });
    commitConfig();
  });

  // Footer Actions
  startRecordBtn.addEventListener('click', () => {
    commitConfig();
    void controller.startSession({ record: true });
  });
  previewOnlyBtn.addEventListener('click', () => {
    commitConfig();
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
    state.seed = nextSeed;
    savePersistedStudioState(state);
    syncInputsFromState();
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
    for (const btn of tabButtons.values()) btn.disabled = locked;
    for (const btn of ratioButtons.values()) btn.disabled = locked;
    titleInput.disabled = locked;
    hookInput.disabled = locked;
    arenaColorInput.disabled = locked;
    symbolInput.disabled = locked;
    weaponSelect.disabled = locked;
    pointsSelect.disabled = locked;
    modeSelect.disabled = locked;
    qualSelect.disabled = locked;
    orbsCheck.input.disabled = locked;
    shrinkCheck.input.disabled = locked;
    speedBoostCheck.input.disabled = locked;
    for (const btn of speedPresetButtons.values()) btn.disabled = locked;
    speedRange.disabled = locked;
    speedInput.disabled = locked;
    seedInput.disabled = locked;
    reducedCheck.input.disabled = locked;
    safeZoneCheck.input.disabled = locked;
    autoDownloadCheck.input.disabled = locked;
    strictRangeCheck.input.disabled = locked;
    resetDefaultsBtn.disabled = locked;

    for (const c of [blueCard, redCard]) {
      c.nameInput.disabled = locked;
      c.colorPicker.disabled = locked;
      c.hexInput.disabled = locked;
      c.uploadBtn.disabled = locked;
      c.resetBtn.disabled = locked;
    }

    startRecordBtn.disabled = locked;
    previewOnlyBtn.disabled = locked;
    replayBtn.disabled = locked;
    newSeedBtn.disabled = locked;
    cancelBtn.disabled = !locked;
    lockBanner.hidden = !locked;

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
      exportMeta.textContent = `${view.artifact.fileName} · ${kb} KB · ${fpsStr} · Score ${view.manifest.contentScore}/100`;
      modalInfo.textContent = `${view.artifact.fileName} (${kb} KB, ${view.artifact.mimeType})`;
    } else if (view.manifest) {
      copyManifestBtn.disabled = false;
      exportMeta.textContent = `Preview finished: ${view.manifest.outcome.reason.toUpperCase()} (${view.manifest.metrics.durationSec.toFixed(1)}s) · Score ${view.manifest.contentScore}/100`;
    }

    (window as unknown as Record<string, unknown>)['__ARENAREELS_STATUS__'] = {
      state: view.state,
      isRecording: view.isRecording,
      seed: view.snapshot.seed,
      mode: view.snapshot.mode,
      theme: state.theme,
      ratio: state.ratio,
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

  syncInputsFromState();
  updateCanvasScale();
  const unsubscribe = controller.subscribe(renderStatus);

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
