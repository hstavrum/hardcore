export type SpeedTier = 0 | 1 | 2 | 3;

export type PresetKey = 'standard' | 'volatile' | 'nightmare';

export interface GameConfig {
  speedTier: SpeedTier;
  resistance: number; // 0..5
  lives: number; // 1..5
  enableRegen: boolean;
  enableDebris: boolean;
  enableArmorShift: boolean;
  enableSurprise: boolean;
}

export const SPEED_TIERS: Record<
  SpeedTier,
  { label: string; startSpeed: number; maxSpeed: number; speedGain: number }
> = {
  0: { label: 'Cruise', startSpeed: 360, maxSpeed: 640, speedGain: 4.5 },
  1: { label: 'Fast', startSpeed: 450, maxSpeed: 740, speedGain: 5.5 },
  2: { label: 'Overdrive', startSpeed: 545, maxSpeed: 840, speedGain: 6.5 },
  3: { label: 'Hyper', startSpeed: 640, maxSpeed: 940, speedGain: 7.5 },
};

export const PRESETS: Record<PresetKey, GameConfig> = {
  standard: {
    speedTier: 0,
    resistance: 1,
    lives: 3,
    enableRegen: true,
    enableDebris: true,
    enableArmorShift: true,
    enableSurprise: true,
  },
  volatile: {
    speedTier: 1,
    resistance: 3,
    lives: 3,
    enableRegen: true,
    enableDebris: true,
    enableArmorShift: true,
    enableSurprise: true,
  },
  nightmare: {
    speedTier: 3,
    resistance: 5,
    lives: 2,
    enableRegen: true,
    enableDebris: true,
    enableArmorShift: true,
    enableSurprise: true,
  },
};

export function computeScoreMultiplier(cfg: GameConfig): number {
  const speedBonus = [0, 0.25, 0.55, 0.9][cfg.speedTier];
  const activeHazards =
    (cfg.enableRegen ? 1 : 0) +
    (cfg.enableDebris ? 1 : 0) +
    (cfg.enableArmorShift ? 1 : 0);

  // Resistance scales multiplier proportionally to how many hazards are enabled
  const resistanceBonus = cfg.resistance * (0.08 + activeHazards * 0.06);
  const livesBonus = (3 - cfg.lives) * 0.15; // Fewer lives = higher mult, more lives = lower
  // Shark surprises: worth more the more often they strike (R1 +0.17 .. R5 +0.37)
  const surpriseBonus =
    cfg.enableSurprise && cfg.resistance > 0 ? 0.12 + cfg.resistance * 0.05 : 0;

  const raw = 1 + speedBonus + resistanceBonus + livesBonus + surpriseBonus;
  return Math.max(0.5, Math.round(raw * 100) / 100);
}

export type GamePhase = 'setup' | 'ready' | 'playing' | 'paused' | 'won' | 'lost';

export interface Brick {
  id: number;
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
  colorIndex: number;
  alive: boolean;
  // Regeneration state
  regenerating: boolean;
  regenTimer: number;
  regenDuration: number;
  // Shifting state
  shiftDelay: number; // telegraph timer before sliding
  shiftTargetCol: number | null;
  shiftFromX: number;
  shiftToX: number;
  shiftProgress: number; // 0..1 when actively sliding
  // Visual hit flash
  hitFlash: number;
}

export interface Paddle {
  x: number; // center X
  y: number;
  width: number;
  baseWidth: number;
  minWidth: number;
  height: number;
  damageFlash: number;
  repairFlash: number;
  // Shark bite: a hole in the middle of the plank that re-knits after a while
  gap: PaddleGap | null;
  // UFO tractor beam: how far the plank is currently held above its resting row
  lift: number;
}

export interface PaddleGap {
  offset: number; // gap center relative to paddle center (px)
  width: number;
  timer: number; // seconds until the plank re-knits
  duration: number;
}

export type SharkPhase = 'telegraph' | 'breach' | 'retreat';

export interface Shark {
  id: number;
  x: number; // breach column center
  fromX: number; // where the fin enters the waterline
  width: number; // bite width in px
  phase: SharkPhase;
  timer: number; // seconds spent in the current phase
  telegraphDuration: number;
  breachDuration: number;
  retreatDuration: number;
  biteApplied: boolean;
}

export type UfoPhase = 'enter' | 'charge' | 'lift' | 'retreat' | 'stunned';

export interface Ufo {
  id: number;
  x: number; // hull center X
  y: number; // hull center Y
  fromX: number; // off-screen entry point
  toX: number; // hover column
  halfWidth: number;
  halfHeight: number;
  beamHalfWidth: number; // plank is caught when its center is inside this column
  phase: UfoPhase;
  timer: number; // seconds spent in the current phase
  enterDuration: number;
  chargeDuration: number;
  holdDuration: number;
  retreatDuration: number;
  stunnedDuration: number;
  locked: boolean; // beam caught the plank
  cloaked: boolean; // ball passes through the hull and cannot hurt it
  hits: number; // ball hits taken since the beam locked
}

export interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  speed: number;
  trail: Array<{ x: number; y: number }>;
}

export interface Debris {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  spin: number;
  color: string;
}

export interface RepairCapsule {
  id: number;
  x: number;
  y: number;
  vy: number;
  width: number;
  height: number;
  pulse: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export type SoundEvent =
  | { type: 'paddle' }
  | { type: 'wall' }
  | { type: 'brick'; combo: number }
  | { type: 'armor' }
  | { type: 'debrisHit' }
  | { type: 'repair' }
  | { type: 'regen' }
  | { type: 'shift' }
  | { type: 'lifeLost' }
  | { type: 'victory' }
  | { type: 'gameOver' }
  | { type: 'sharkWarn' }
  | { type: 'sharkBite' }
  | { type: 'sharkMiss' }
  | { type: 'gapHeal' }
  | { type: 'ufoWarn' }
  | { type: 'ufoBeam' }
  | { type: 'ufoCrack' }
  | { type: 'ufoHit' };

export interface HighScoreEntry {
  score: number;
  multiplier: number;
  timeSeconds: number;
  won: boolean;
  summary: string;
  date: string;
}
