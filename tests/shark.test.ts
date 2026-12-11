import { describe, expect, it, vi } from 'vitest';
import { BreakoutEngine, FIXED_DT, PLAYFIELD_HEIGHT } from '../src/engine';
import { GameConfig, PRESETS, computeScoreMultiplier } from '../src/types';

/**
 * Only the shark hazard is enabled so the board stays deterministic; the
 * random start values are pinned where a test depends on them.
 */
function baseConfig(overrides: Partial<GameConfig> = {}): GameConfig {
  return {
    speedTier: 0,
    resistance: 3,
    lives: 3,
    enableRegen: false,
    enableDebris: false,
    enableArmorShift: false,
    enableSurprise: true,
    ...overrides,
  };
}

function advance(engine: BreakoutEngine, seconds: number): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) engine.step(FIXED_DT);
}

/** A run in progress with the ball parked mid-field, away from the plank. */
function playingRun(overrides: Partial<GameConfig> = {}): BreakoutEngine {
  const cfg = baseConfig(overrides);
  const engine = new BreakoutEngine(cfg);
  engine.startNewRun(cfg);
  engine.serve();
  parkBall(engine);
  engine.pointerX = null; // keep the plank where a test puts it
  return engine;
}

function parkBall(engine: BreakoutEngine): void {
  engine.ball.x = 450;
  engine.ball.y = 300;
  engine.ball.vx = 0;
  engine.ball.vy = -0.5;
}

function placePaddle(engine: BreakoutEngine, x: number): void {
  engine.pointerX = x;
  engine.step(FIXED_DT);
  engine.pointerX = null;
}

/** Runs a full attack (telegraph -> breach -> retreat) to completion. */
function resolveShark(engine: BreakoutEngine): void {
  const s = engine.shark;
  if (!s) throw new Error('no shark to resolve');
  advance(engine, s.telegraphDuration + s.breachDuration + s.retreatDuration + 0.05);
}

function dropBall(engine: BreakoutEngine, x: number): void {
  engine.ball.x = x;
  engine.ball.y = engine.paddle.y - 60;
  engine.ball.vx = 0;
  engine.ball.vy = 300;
}

describe('score multiplier', () => {
  it('pays extra for the shark hazard, scaled by resistance', () => {
    const off = computeScoreMultiplier(baseConfig({ enableSurprise: false }));
    const r1 = computeScoreMultiplier(baseConfig({ resistance: 1 }));
    const r5 = computeScoreMultiplier(baseConfig({ resistance: 5 }));

    expect(r1).toBeGreaterThan(off);
    expect(r5).toBeGreaterThan(r1);
  });

  it('pays nothing for the toggle at resistance 0, where no shark can spawn', () => {
    expect(computeScoreMultiplier(baseConfig({ resistance: 0 }))).toBe(
      computeScoreMultiplier(baseConfig({ resistance: 0, enableSurprise: false }))
    );
  });

  it('keeps every preset playable with the new toggle', () => {
    for (const preset of Object.values(PRESETS)) {
      expect(preset.enableSurprise).toBe(true);
      expect(computeScoreMultiplier(preset)).toBeGreaterThan(1);
    }
  });
});

describe('shark spawning', () => {
  it('does not attack while the ball is still waiting to be served', () => {
    const cfg = baseConfig();
    const engine = new BreakoutEngine(cfg);
    engine.startNewRun(cfg);
    engine.surpriseCooldown = 0;

    advance(engine, 2);

    expect(engine.phase).toBe('ready');
    expect(engine.shark).toBeNull();
  });

  it('does not attack when the surprise toggle is off', () => {
    const engine = playingRun({ enableSurprise: false });
    engine.surpriseCooldown = 0;

    advance(engine, 2);

    expect(engine.shark).toBeNull();
  });

  it('does not attack at resistance 0', () => {
    const engine = playingRun({ resistance: 0 });
    engine.surpriseCooldown = 0;

    advance(engine, 2);

    expect(engine.shark).toBeNull();
  });

  it('opens a run with a grace period before the first surprise', () => {
    const cfg = baseConfig();
    const engine = new BreakoutEngine(cfg);
    engine.startNewRun(cfg);

    expect(engine.surpriseCooldown).toBeGreaterThanOrEqual(25);
  });

  it('spawns once the cooldown runs out, aimed near the plank', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    engine.surpriseCooldown = 0;
    const coin = vi.spyOn(Math, 'random').mockReturnValue(0.2); // lands on the shark

    engine.step(FIXED_DT);
    coin.mockRestore();

    expect(engine.shark).not.toBeNull();
    expect(engine.ufo).toBeNull();
    expect(engine.shark!.phase).toBe('telegraph');
    expect(Math.abs(engine.shark!.x - 450)).toBeLessThan(60);
  });

  it('holds off when the ball is about to arrive at the plank', () => {
    const engine = playingRun();
    engine.surpriseCooldown = 0;
    engine.ball.y = PLAYFIELD_HEIGHT - 100;
    engine.ball.vy = 200;

    engine.step(FIXED_DT);

    expect(engine.shark).toBeNull();
    expect(engine.surpriseCooldown).toBeGreaterThan(0);
  });
});

describe('shark telegraph', () => {
  it('warns longer at low resistance than at high resistance', () => {
    const mild = playingRun({ resistance: 1 }).spawnShark(450);
    const brutal = playingRun({ resistance: 5 }).spawnShark(450);

    expect(mild.telegraphDuration).toBeCloseTo(1.4, 5);
    expect(brutal.telegraphDuration).toBeCloseTo(0.8, 5);
    expect(mild.telegraphDuration).toBeGreaterThan(brutal.telegraphDuration);
  });

  it('leaves the plank untouched for the whole warning', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    const shark = engine.spawnShark(450);

    advance(engine, shark.telegraphDuration - 0.05);

    expect(engine.shark!.phase).toBe('telegraph');
    expect(engine.paddle.width).toBe(engine.paddle.baseWidth);
    expect(engine.paddle.gap).toBeNull();
    expect(engine.soundQueue.some((e) => e.type === 'sharkWarn')).toBe(true);
  });

  it('gives enough warning to move the plank clear with the keyboard', () => {
    const engine = playingRun({ resistance: 5 });
    placePaddle(engine, 450);
    const shark = engine.spawnShark(450);
    const halfPlank = engine.paddle.width / 2;

    // Move at keyboard speed until the plank's edge just clears the bite
    engine.keyRight = true;
    let moved = 0;
    while (moved < halfPlank + shark.width / 2) {
      engine.step(FIXED_DT);
      moved += 680 * FIXED_DT;
    }
    engine.keyRight = false;

    expect(shark.timer).toBeLessThan(shark.telegraphDuration);
    resolveShark(engine);
    expect(engine.paddle.gap).toBeNull();
    expect(engine.paddle.width).toBe(engine.paddle.baseWidth);
  });
});

describe('shark bite', () => {
  it('splits the plank around a hole on a full bite', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    engine.spawnShark(450);

    resolveShark(engine);

    expect(engine.shark).toBeNull();
    expect(engine.paddle.width).toBe(engine.paddle.baseWidth);
    expect(engine.paddle.gap).not.toBeNull();
    expect(engine.paddle.gap!.width).toBe(70);
    expect(engine.paddle.gap!.offset).toBeCloseTo(0, 5);
    expect(engine.getPlankSegments()).toEqual([
      { left: 386, right: 415 },
      { left: 485, right: 514 },
    ]);
    expect(engine.soundQueue.some((e) => e.type === 'sharkBite')).toBe(true);
  });

  it('places the hole where the shark breached', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    engine.spawnShark(470);

    resolveShark(engine);

    expect(engine.paddle.gap!.offset).toBeCloseTo(20, 5);
    expect(engine.paddle.gap!.width).toBe(70);
  });

  it('only trims the plank when the bite clips an edge', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    engine.spawnShark(500); // bite spans 465..535, plank spans 386..514

    resolveShark(engine);

    expect(engine.paddle.gap).toBeNull();
    expect(engine.paddle.width).toBe(79); // 128 - 49px of overlap
    expect(engine.paddle.x - engine.paddle.width / 2).toBeCloseTo(386, 5); // left end anchored
  });

  it('never trims the plank below its minimum width', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    engine.paddle.width = engine.paddle.minWidth; // 48px
    engine.spawnShark(450); // bite is wider than the whole plank

    resolveShark(engine);

    expect(engine.paddle.width).toBe(engine.paddle.minWidth);
    expect(engine.paddle.gap).toBeNull();
  });

  it('misses a plank that dodged out of the column', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    engine.spawnShark(450);
    placePaddle(engine, 200);

    resolveShark(engine);

    expect(engine.paddle.gap).toBeNull();
    expect(engine.paddle.width).toBe(engine.paddle.baseWidth);
    expect(engine.soundQueue.some((e) => e.type === 'sharkMiss')).toBe(true);
    expect(engine.soundQueue.some((e) => e.type === 'sharkBite')).toBe(false);
  });

  it('swallows debris and capsules in its column on the way up', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    const shark = engine.spawnShark(300);
    advance(engine, shark.telegraphDuration - 0.02); // drops appear just before the breach

    engine.debris.push(
      { id: 9001, x: 300, y: 600, vx: 0, vy: 0, size: 9, angle: 0, spin: 0, color: '#ef4444' },
      { id: 9002, x: 700, y: 600, vx: 0, vy: 0, size: 9, angle: 0, spin: 0, color: '#ef4444' }
    );
    engine.capsules.push(
      { id: 9003, x: 310, y: 610, vy: 0, width: 34, height: 16, pulse: 0 },
      { id: 9004, x: 720, y: 610, vy: 0, width: 34, height: 16, pulse: 0 }
    );

    advance(engine, 0.3); // through the breach and into the retreat

    expect(engine.debris.map((d) => d.id)).toEqual([9002]);
    expect(engine.capsules.map((c) => c.id)).toEqual([9004]);
  });
});

describe('bitten plank', () => {
  function bittenEngine(): BreakoutEngine {
    const engine = playingRun();
    placePaddle(engine, 450);
    engine.spawnShark(450);
    resolveShark(engine);
    parkBall(engine);
    return engine;
  }

  it('lets the ball fall straight through the hole', () => {
    const engine = bittenEngine();
    const plankBottom = engine.paddle.y + engine.paddle.height / 2;
    dropBall(engine, 450);

    advance(engine, 0.3);

    expect(engine.ball.y).toBeGreaterThan(plankBottom);
    expect(engine.ball.vy).toBeGreaterThan(0); // never bounced
    expect(engine.lives).toBe(3);
  });

  it('still bounces the ball off the surviving pieces', () => {
    const engine = bittenEngine();
    dropBall(engine, 400); // left piece spans 386..415

    advance(engine, 0.2);

    expect(engine.ball.vy).toBeLessThan(0);
    expect(engine.ball.y).toBeLessThan(engine.paddle.y);
  });

  it('bounces the ball off a whole plank (no bite, control)', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    dropBall(engine, 450);

    advance(engine, 0.2);

    expect(engine.ball.vy).toBeLessThan(0);
  });

  it('re-knits by itself after the gap timer runs out', () => {
    const engine = bittenEngine();
    const remaining = engine.paddle.gap!.timer;

    advance(engine, remaining - 0.1);
    expect(engine.paddle.gap).not.toBeNull();

    advance(engine, 0.2);
    expect(engine.paddle.gap).toBeNull();
    expect(engine.getPlankSegments()).toHaveLength(1);
    expect(engine.soundQueue.some((e) => e.type === 'gapHeal')).toBe(true);
  });

  it('re-knits immediately when a repair capsule is caught', () => {
    const engine = bittenEngine();
    engine.capsules.push({ id: 9100, x: 400, y: 575, vy: 120, width: 34, height: 16, pulse: 0 });

    advance(engine, 0.3);

    expect(engine.paddle.gap).toBeNull();
  });

  it('lets debris fall through the hole instead of shrinking the plank', () => {
    const engine = bittenEngine();
    engine.debris.push({
      id: 9200, x: 450, y: 570, vx: 0, vy: 120, size: 9, angle: 0, spin: 0, color: '#ef4444',
    });

    advance(engine, 0.6);

    expect(engine.paddle.width).toBe(engine.paddle.baseWidth);
    expect(engine.debris.some((d) => d.id === 9200)).toBe(false); // fell off the bottom
  });

  it('does not stack a second shark while the hole is open', () => {
    const engine = bittenEngine();
    engine.surpriseCooldown = 0;

    advance(engine, 2);

    expect(engine.shark).toBeNull();
    expect(engine.paddle.gap).not.toBeNull();
  });

  it('starts the next serve with a whole plank after a life is lost', () => {
    const engine = bittenEngine();
    dropBall(engine, 450);

    advance(engine, 1.0);

    expect(engine.lives).toBe(2);
    expect(engine.phase).toBe('ready');
    expect(engine.paddle.gap).toBeNull();
    expect(engine.shark).toBeNull();
  });
});
