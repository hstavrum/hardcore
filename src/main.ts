import { SoundEngine } from './audio';
import { BreakoutEngine, FIXED_DT, PLAYFIELD_WIDTH } from './engine';
import { GameRenderer } from './renderer';
import { loadHighScores, loadSavedConfig, saveConfig, saveHighScore } from './storage';
import {
  GameConfig,
  GamePhase,
  PRESETS,
  PresetKey,
  SPEED_TIERS,
  SpeedTier,
  computeScoreMultiplier,
} from './types';

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

const canvas = getEl<HTMLCanvasElement>('game-canvas');
const hudScore = getEl<HTMLElement>('hud-score');
const hudMult = getEl<HTMLElement>('hud-mult');
const hudBricks = getEl<HTMLElement>('hud-bricks');
const hudLives = getEl<HTMLElement>('hud-lives');
const hudTime = getEl<HTMLElement>('hud-time');

const btnMute = getEl<HTMLButtonElement>('btn-mute');
const btnPause = getEl<HTMLButtonElement>('btn-pause');
const btnMenu = getEl<HTMLButtonElement>('btn-menu');

const overlaySetup = getEl<HTMLElement>('overlay-setup');
const overlayPause = getEl<HTMLElement>('overlay-pause');
const overlayEnd = getEl<HTMLElement>('overlay-end');

const setupMult = getEl<HTMLElement>('setup-mult');
const presetRow = getEl<HTMLElement>('preset-row');
const optSpeed = getEl<HTMLInputElement>('opt-speed');
const optResistance = getEl<HTMLInputElement>('opt-resistance');
const optLives = getEl<HTMLInputElement>('opt-lives');
const optRegen = getEl<HTMLInputElement>('opt-regen');
const optDebris = getEl<HTMLInputElement>('opt-debris');
const optArmor = getEl<HTMLInputElement>('opt-armor');
const optSurprise = getEl<HTMLInputElement>('opt-surprise');

const readoutSpeed = getEl<HTMLElement>('readout-speed');
const readoutResistance = getEl<HTMLElement>('readout-resistance');
const readoutLives = getEl<HTMLElement>('readout-lives');
const highscoresList = getEl<HTMLElement>('highscores-list');

const btnLaunch = getEl<HTMLButtonElement>('btn-launch');
const btnResume = getEl<HTMLButtonElement>('btn-resume');
const btnRestartPause = getEl<HTMLButtonElement>('btn-restart-pause');
const btnSetupPause = getEl<HTMLButtonElement>('btn-setup-pause');
const btnPlayAgain = getEl<HTMLButtonElement>('btn-play-again');
const btnSetupEnd = getEl<HTMLButtonElement>('btn-setup-end');

const endBadge = getEl<HTMLElement>('end-badge');
const endTitle = getEl<HTMLElement>('end-title');
const endSubtitle = getEl<HTMLElement>('end-subtitle');
const endScore = getEl<HTMLElement>('end-score');
const endMult = getEl<HTMLElement>('end-mult');
const endTime = getEl<HTMLElement>('end-time');
const endCombo = getEl<HTMLElement>('end-combo');

const sound = new SoundEngine();
let currentConfig: GameConfig = loadSavedConfig();
const engine = new BreakoutEngine(currentConfig);
const renderer = new GameRenderer(canvas);
let recordedEndForRun = false;

function renderHighScores(): void {
  const scores = loadHighScores();
  if (scores.length === 0) {
    highscoresList.innerHTML = '<div class="hs-row"><span>No runs recorded yet.</span></div>';
    return;
  }
  highscoresList.innerHTML = scores
    .slice(0, 3)
    .map(
      (s, idx) => `
      <div class="hs-row">
        <span>#${idx + 1} <strong class="hs-score">${s.score.toLocaleString()}</strong> (${s.multiplier.toFixed(2)}x)</span>
        <span class="${s.won ? 'hs-won' : 'hs-lost'}">${s.won ? 'CLEAR' : 'FAIL'} ${formatTime(s.timeSeconds)}</span>
      </div>
    `
    )
    .join('');
}

function syncSetupUI(): void {
  optSpeed.value = String(currentConfig.speedTier);
  optResistance.value = String(currentConfig.resistance);
  optLives.value = String(currentConfig.lives);
  optRegen.checked = currentConfig.enableRegen;
  optDebris.checked = currentConfig.enableDebris;
  optArmor.checked = currentConfig.enableArmorShift;
  optSurprise.checked = currentConfig.enableSurprise;

  readoutSpeed.textContent = SPEED_TIERS[currentConfig.speedTier].label;
  readoutResistance.textContent = `${currentConfig.resistance} / 5`;
  readoutLives.textContent = String(currentConfig.lives);

  const mult = computeScoreMultiplier(currentConfig);
  setupMult.textContent = `${mult.toFixed(2)}x`;
  hudMult.textContent = `${mult.toFixed(2)}x`;

  // Highlight matching preset if any
  const buttons = presetRow.querySelectorAll<HTMLButtonElement>('.preset-btn');
  buttons.forEach((btn) => {
    const key = btn.dataset.preset as PresetKey;
    const p = PRESETS[key];
    const matches =
      p.speedTier === currentConfig.speedTier &&
      p.resistance === currentConfig.resistance &&
      p.lives === currentConfig.lives &&
      p.enableRegen === currentConfig.enableRegen &&
      p.enableDebris === currentConfig.enableDebris &&
      p.enableArmorShift === currentConfig.enableArmorShift &&
      p.enableSurprise === currentConfig.enableSurprise;
    btn.classList.toggle('active', matches);
  });

  saveConfig(currentConfig);
}

function readConfigFromUI(): void {
  currentConfig = {
    speedTier: Number(optSpeed.value) as SpeedTier,
    resistance: Number(optResistance.value),
    lives: Number(optLives.value),
    enableRegen: optRegen.checked,
    enableDebris: optDebris.checked,
    enableArmorShift: optArmor.checked,
    enableSurprise: optSurprise.checked,
  };
  syncSetupUI();
}

function syncOverlays(phase: GamePhase): void {
  overlaySetup.classList.toggle('hidden', phase !== 'setup');
  overlayPause.classList.toggle('hidden', phase !== 'paused');
  overlayEnd.classList.toggle('hidden', phase !== 'won' && phase !== 'lost');
  btnPause.disabled = phase !== 'playing' && phase !== 'paused';
  btnPause.textContent = phase === 'paused' ? 'RESUME' : 'PAUSE';
}

function showSetup(): void {
  engine.phase = 'setup';
  renderHighScores();
  syncSetupUI();
  syncOverlays('setup');
}

function launchRun(): void {
  sound.unlock();
  recordedEndForRun = false;
  engine.startNewRun(currentConfig);
  syncOverlays(engine.phase);
}

function showEndScreen(won: boolean): void {
  if (!recordedEndForRun) {
    recordedEndForRun = true;
    const summary = `${SPEED_TIERS[currentConfig.speedTier].label} / R${currentConfig.resistance}`;
    saveHighScore({
      score: engine.score,
      multiplier: engine.multiplier,
      timeSeconds: engine.elapsedTime,
      won,
      summary,
      date: new Date().toISOString(),
    });
    renderHighScores();
  }

  endBadge.textContent = won ? 'BOARD CLEARED' : 'SIGNAL LOST';
  endBadge.classList.toggle('lost', !won);
  endTitle.textContent = won ? 'VICTORY' : 'GAME OVER';
  endSubtitle.textContent = won
    ? `All bricks neutralized (+${Math.round(engine.lives * 500 * engine.multiplier)} life bonus included).`
    : `${engine.getAliveBrickCount()} bricks remained on the board.`;

  endScore.textContent = engine.score.toLocaleString();
  endMult.textContent = `${engine.multiplier.toFixed(2)}x`;
  endTime.textContent = formatTime(engine.elapsedTime);
  endCombo.textContent = `${engine.maxCombo}x`;
  syncOverlays(engine.phase);
}

// Event listeners for Setup UI
presetRow.addEventListener('click', (e) => {
  const target = (e.target as HTMLElement).closest<HTMLButtonElement>('.preset-btn');
  if (!target) return;
  const key = target.dataset.preset as PresetKey;
  if (PRESETS[key]) {
    currentConfig = { ...PRESETS[key] };
    syncSetupUI();
  }
});

[optSpeed, optResistance, optLives, optRegen, optDebris, optArmor, optSurprise].forEach((input) => {
  input.addEventListener('input', readConfigFromUI);
  input.addEventListener('change', readConfigFromUI);
});

btnLaunch.addEventListener('click', launchRun);
btnPlayAgain.addEventListener('click', launchRun);
btnRestartPause.addEventListener('click', launchRun);
btnResume.addEventListener('click', () => {
  engine.togglePause();
  syncOverlays(engine.phase);
});
btnSetupPause.addEventListener('click', showSetup);
btnSetupEnd.addEventListener('click', showSetup);
btnMenu.addEventListener('click', showSetup);

btnPause.addEventListener('click', () => {
  engine.togglePause();
  syncOverlays(engine.phase);
});

btnMute.addEventListener('click', () => {
  sound.muted = !sound.muted;
  btnMute.textContent = sound.muted ? 'SFX OFF' : 'SFX ON';
});

// Mouse / Pointer control on canvas
function updatePointerFromEvent(clientX: number): void {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0) return;
  const norm = (clientX - rect.left) / rect.width;
  engine.pointerX = norm * PLAYFIELD_WIDTH;
}

canvas.addEventListener('pointermove', (e) => {
  if (engine.phase === 'playing' || engine.phase === 'ready') {
    updatePointerFromEvent(e.clientX);
  }
});

canvas.addEventListener('pointerdown', (e) => {
  sound.unlock();
  if (engine.phase === 'ready') {
    updatePointerFromEvent(e.clientX);
    engine.serve();
    syncOverlays(engine.phase);
  }
});

// Keyboard controls
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
    engine.keyLeft = true;
  } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
    engine.keyRight = true;
  } else if (e.key === ' ' || e.key === 'Enter') {
    if (engine.phase === 'ready') {
      e.preventDefault();
      sound.unlock();
      engine.serve();
      syncOverlays(engine.phase);
    }
  } else if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
    if (engine.phase === 'playing' || engine.phase === 'paused') {
      e.preventDefault();
      engine.togglePause();
      syncOverlays(engine.phase);
    }
  } else if (e.key === 'm' || e.key === 'M') {
    sound.muted = !sound.muted;
    btnMute.textContent = sound.muted ? 'SFX OFF' : 'SFX ON';
  }
});

window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
    engine.keyLeft = false;
  } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
    engine.keyRight = false;
  }
});

window.addEventListener('resize', () => {
  renderer.configureHiDPI();
});

// Initialize UI
showSetup();

// Main Fixed-Timestep Loop (1/240s substeps)
let lastFrameMs = performance.now();
let accumulator = 0;
let lastPhase: GamePhase = engine.phase;

function tick(nowMs: number): void {
  const frameDt = Math.min(0.05, (nowMs - lastFrameMs) / 1000);
  lastFrameMs = nowMs;

  accumulator += frameDt;
  while (accumulator >= FIXED_DT) {
    engine.step(FIXED_DT);
    accumulator -= FIXED_DT;
  }

  // Drain sound queue
  if (engine.soundQueue.length > 0) {
    for (const ev of engine.soundQueue) {
      sound.play(ev);
    }
    engine.soundQueue.length = 0;
  }

  // Detect phase transitions (won/lost)
  if (engine.phase !== lastPhase) {
    lastPhase = engine.phase;
    if (engine.phase === 'won') {
      showEndScreen(true);
    } else if (engine.phase === 'lost') {
      showEndScreen(false);
    } else {
      syncOverlays(engine.phase);
    }
  }

  // Update HUD
  hudScore.textContent = engine.score.toLocaleString();
  hudBricks.textContent = String(engine.getAliveBrickCount());
  hudLives.textContent = String(engine.lives);
  hudTime.textContent = formatTime(engine.elapsedTime);

  renderer.render(engine, nowMs);
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
