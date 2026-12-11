import { GameConfig, HighScoreEntry, PRESETS } from './types';

const HIGHSCORES_KEY = 'breakout_hardcore_highscores_v1';
const CONFIG_KEY = 'breakout_hardcore_config_v1';

export function loadHighScores(): HighScoreEntry[] {
  try {
    const raw = localStorage.getItem(HIGHSCORES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 6);
  } catch {
    return [];
  }
}

export function saveHighScore(entry: HighScoreEntry): HighScoreEntry[] {
  const existing = loadHighScores();
  existing.push(entry);
  existing.sort((a, b) => {
    // Victories rank above losses, then by score descending
    if (a.won !== b.won) return a.won ? -1 : 1;
    return b.score - a.score;
  });
  const top = existing.slice(0, 5);
  try {
    localStorage.setItem(HIGHSCORES_KEY, JSON.stringify(top));
  } catch {
    // Ignore storage quota errors
  }
  return top;
}

export function loadSavedConfig(): GameConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...PRESETS.volatile };
    const parsed = JSON.parse(raw) as Partial<GameConfig>;
    return {
      speedTier:
        parsed.speedTier === 0 ||
        parsed.speedTier === 1 ||
        parsed.speedTier === 2 ||
        parsed.speedTier === 3
          ? parsed.speedTier
          : PRESETS.volatile.speedTier,
      resistance:
        typeof parsed.resistance === 'number'
          ? Math.max(0, Math.min(5, Math.round(parsed.resistance)))
          : PRESETS.volatile.resistance,
      lives:
        typeof parsed.lives === 'number'
          ? Math.max(1, Math.min(5, Math.round(parsed.lives)))
          : PRESETS.volatile.lives,
      enableRegen: typeof parsed.enableRegen === 'boolean' ? parsed.enableRegen : true,
      enableDebris: typeof parsed.enableDebris === 'boolean' ? parsed.enableDebris : true,
      enableArmorShift:
        typeof parsed.enableArmorShift === 'boolean' ? parsed.enableArmorShift : true,
      enableSurprise:
        typeof parsed.enableSurprise === 'boolean' ? parsed.enableSurprise : true,
    };
  } catch {
    return { ...PRESETS.volatile };
  }
}

export function saveConfig(cfg: GameConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage errors
  }
}
