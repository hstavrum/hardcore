import { describe, expect, it, vi } from 'vitest';
import { BreakoutEngine, FIXED_DT, PLAYFIELD_WIDTH } from '../src/engine';
import { GameConfig, computeScoreMultiplier } from '../src/types';

/** Only the surprise hazard is enabled so every run stays deterministic. */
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
  engine.ball.x = 450;
  engine.ball.y = 300;
  engine.ball.vx = 0;
  engine.ball.vy = -0.5;
  engine.pointerX = null;
  return engine;
}

function placePaddle(engine: BreakoutEngine, x: number): void {
  engine.pointerX = x;
  engine.step(FIXED_DT);
  engine.pointerX = null;
}

function dropBall(engine: BreakoutEngine, x: number, y: number): void {
  engine.ball.x = x;
  engine.ball.y = y;
  engine.ball.vx = 0;
  engine.ball.vy = 300;
}

function texts(engine: BreakoutEngine): string[] {
  return engine.floatingTexts.map((t) => t.text);
}

describe('surprise slot', () => {
  it('fills the slot with a shark or a UFO at random', () => {
    const sharkRun = playingRun();
    placePaddle(sharkRun, 450);
    sharkRun.surpriseCooldown = 0;
    const sharkCoin = vi.spyOn(Math, 'random').mockReturnValue(0.2);
    sharkRun.step(FIXED_DT);
    sharkCoin.mockRestore();

    expect(sharkRun.shark).not.toBeNull();
    expect(sharkRun.ufo).toBeNull();

    const ufoRun = playingRun();
    placePaddle(ufoRun, 450);
    ufoRun.surpriseCooldown = 0;
    const ufoCoin = vi.spyOn(Math, 'random').mockReturnValue(0.8);
    ufoRun.step(FIXED_DT);
    ufoCoin.mockRestore();

    expect(ufoRun.ufo).not.toBeNull();
    expect(ufoRun.shark).toBeNull();
  });

  it('splits the slot evenly: just under 0.5 is a shark, just over is a UFO', () => {
    const under = playingRun();
    placePaddle(under, 450);
    under.surpriseCooldown = 0;
    const low = vi.spyOn(Math, 'random').mockReturnValue(0.49);
    under.step(FIXED_DT);
    low.mockRestore();

    const over = playingRun();
    placePaddle(over, 450);
    over.surpriseCooldown = 0;
    const high = vi.spyOn(Math, 'random').mockReturnValue(0.51);
    over.step(FIXED_DT);
    high.mockRestore();

    expect(under.shark).not.toBeNull();
    expect(under.ufo).toBeNull();
    expect(over.ufo).not.toBeNull();
    expect(over.shark).toBeNull();
  });

  it('waits about 46s between surprises at R1 and 20s at R5', () => {
    function nextInterval(resistance: number): number {
      const engine = playingRun({ resistance });
      placePaddle(engine, 450);
      engine.surpriseCooldown = 0;
      const coin = vi.spyOn(Math, 'random').mockReturnValue(0.2);
      engine.step(FIXED_DT);
      coin.mockRestore();
      return engine.surpriseCooldown;
    }

    const r1 = nextInterval(1);
    const r3 = nextInterval(3);
    const r5 = nextInterval(5);

    for (const [value, base] of [[r1, 45.5], [r3, 32.5], [r5, 19.5]] as const) {
      expect(value).toBeGreaterThanOrEqual(base * 0.9);
      expect(value).toBeLessThanOrEqual(base * 1.1);
    }
    expect(r5).toBeLessThan(r3);
    expect(r3).toBeLessThan(r1);
  });

  it('never runs two surprises at once', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    engine.surpriseCooldown = 0;

    advance(engine, 0.5);

    expect(engine.ufo).toBe(ufo);
    expect(engine.shark).toBeNull();
  });

  it('waits for an open shark hole before the next surprise', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    const shark = engine.spawnShark(450);
    advance(engine, shark.telegraphDuration + shark.breachDuration + shark.retreatDuration + 0.05);
    expect(engine.paddle.gap).not.toBeNull();
    engine.surpriseCooldown = 0;

    advance(engine, 1);

    expect(engine.ufo).toBeNull();
    expect(engine.shark).toBeNull();
  });

  it('does not send a UFO while the ball waits to be served', () => {
    const cfg = baseConfig();
    const engine = new BreakoutEngine(cfg);
    engine.startNewRun(cfg);
    engine.surpriseCooldown = 0;

    advance(engine, 2);

    expect(engine.phase).toBe('ready');
    expect(engine.ufo).toBeNull();
  });
});

describe('ufo approach', () => {
  it('slides in from the nearer edge to hover above the plank', () => {
    const engine = playingRun();
    const restY = engine.paddle.y;
    const ufo = engine.spawnUfo(400);

    expect(ufo.phase).toBe('enter');
    expect(ufo.x).toBeLessThan(0); // left half of the field: starts off-screen on the left

    advance(engine, ufo.enterDuration + 0.02);

    expect(engine.ufo!.phase).toBe('charge');
    expect(engine.ufo!.x).toBeCloseTo(400, 3);
    expect(engine.ufo!.y).toBe(restY - 116); // 70px lift + 46px clearance
  });

  it('enters from the right when the plank is on the right half', () => {
    const engine = playingRun();
    const ufo = engine.spawnUfo(700);

    expect(ufo.x).toBeGreaterThan(PLAYFIELD_WIDTH);
  });

  it('leaves the plank alone while entering and charging', () => {
    const engine = playingRun();
    const restY = engine.paddle.y;
    const ufo = engine.spawnUfo(450);

    advance(engine, ufo.enterDuration + ufo.chargeDuration - 0.05);

    expect(engine.ufo!.phase).toBe('charge');
    expect(engine.paddle.lift).toBe(0);
    expect(engine.paddle.y).toBe(restY);
    expect(engine.soundQueue.some((e) => e.type === 'ufoWarn')).toBe(true);
  });

  it('charges faster at high resistance', () => {
    const mild = playingRun({ resistance: 1 }).spawnUfo(450);
    const brutal = playingRun({ resistance: 5 }).spawnUfo(450);

    expect(mild.chargeDuration).toBeCloseTo(0.88, 5);
    expect(brutal.chargeDuration).toBeCloseTo(0.6, 5);
  });
});

describe('tractor beam', () => {
  function chargedEngine(): BreakoutEngine {
    const engine = playingRun();
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    advance(engine, ufo.enterDuration + ufo.chargeDuration + 0.02);
    return engine;
  }

  it('lifts a plank whose center is under the beam', () => {
    const engine = playingRun();
    const restY = engine.paddle.y;
    const ufo = engine.spawnUfo(450);

    advance(engine, ufo.enterDuration + ufo.chargeDuration + 0.4);

    expect(engine.ufo!.phase).toBe('lift');
    expect(engine.ufo!.locked).toBe(true);
    expect(engine.paddle.lift).toBe(70);
    expect(engine.paddle.y).toBe(restY - 70);
    expect(engine.soundQueue.some((e) => e.type === 'ufoBeam')).toBe(true);
  });

  it('holds the plank for three seconds, then lowers it', () => {
    const engine = chargedEngine();
    const restY = engine.paddle.y + engine.paddle.lift; // resting row before the lift
    advance(engine, 0.4);
    const holdLeft = engine.ufo!.holdDuration - engine.ufo!.timer;

    advance(engine, holdLeft - 0.1);
    expect(engine.ufo!.phase).toBe('lift');
    expect(engine.paddle.lift).toBe(70);

    advance(engine, 0.2);
    expect(engine.ufo!.phase).toBe('retreat');

    advance(engine, engine.ufo!.retreatDuration + 0.4);
    expect(engine.ufo).toBeNull();
    expect(engine.paddle.lift).toBe(0);
    expect(engine.paddle.y).toBe(restY);
  });

  it('still lets the player steer while the plank is lifted', () => {
    const engine = chargedEngine();
    advance(engine, 0.4);

    placePaddle(engine, 300);

    expect(engine.paddle.lift).toBe(70);
    expect(engine.paddle.x).toBeCloseTo(300, 3);
  });

  it('misses a plank whose center left the column', () => {
    const engine = playingRun();
    const restY = engine.paddle.y;
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    advance(engine, ufo.enterDuration + ufo.chargeDuration * 0.5);
    placePaddle(engine, 300); // 150px away, far outside the 48px column

    advance(engine, ufo.chargeDuration * 0.5 + 0.05);

    expect(engine.ufo!.locked).toBe(false);
    expect(engine.ufo!.phase).toBe('retreat');
    expect(engine.paddle.lift).toBe(0);
    expect(engine.paddle.y).toBe(restY);
    expect(texts(engine)).toContain('BEAM MISSED');
  });

  it('catches a plank whose center is still on the column edge', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    advance(engine, ufo.enterDuration + ufo.chargeDuration * 0.5);
    placePaddle(engine, 490); // 40px away, inside the 48px column

    advance(engine, ufo.chargeDuration * 0.5 + 0.05);

    expect(engine.ufo!.locked).toBe(true);
    expect(engine.ufo!.phase).toBe('lift');
  });
});

describe('ufo hull', () => {
  /** Beam locked, plank lifted, ball parked far away. */
  function lockedEngine(): BreakoutEngine {
    const engine = playingRun();
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    advance(engine, ufo.enterDuration + ufo.chargeDuration + 0.4);
    return engine;
  }

  it('lets the ball pass straight through while the craft is cloaked', () => {
    const engine = playingRun({ resistance: 1 }); // long charge
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    advance(engine, ufo.enterDuration + 0.1); // hovering and charging
    const scoreBefore = engine.score;
    dropBall(engine, 450, ufo.y - 60);

    advance(engine, 0.6);

    expect(engine.ufo!.phase).toBe('charge');
    expect(engine.ufo!.hits).toBe(0);
    expect(engine.score).toBe(scoreBefore);
    expect(engine.ball.vy).toBeLessThan(0); // through the hull, bounced off the plank
    expect(engine.paddle.lift).toBe(0);
  });

  it('keeps the beam after the first hit and stuns on the second', () => {
    const engine = lockedEngine();
    const scoreBefore = engine.score;
    const expectedBonus = Math.round(250 * computeScoreMultiplier(engine.config));

    dropBall(engine, 450, engine.ufo!.y - 60);
    advance(engine, 0.2);

    expect(engine.ball.vy).toBeLessThan(0); // bounced off the hull
    expect(engine.ufo!.hits).toBe(1);
    expect(engine.ufo!.phase).toBe('lift');
    expect(engine.paddle.lift).toBe(70);
    expect(engine.capsules).toHaveLength(0);
    expect(engine.score).toBe(scoreBefore);
    expect(texts(engine)).toContain('HULL CRACKED');
    expect(engine.soundQueue.some((e) => e.type === 'ufoCrack')).toBe(true);

    dropBall(engine, 450, engine.ufo!.y - 60);
    advance(engine, 0.2);

    expect(engine.ufo!.phase).toBe('stunned');
    expect(engine.score).toBe(scoreBefore + expectedBonus);
    expect(engine.capsules).toHaveLength(1);
    expect(engine.soundQueue.some((e) => e.type === 'ufoHit')).toBe(true);
    expect(texts(engine).some((t) => t.startsWith('UFO STUNNED'))).toBe(true);
  });

  it('drops the plank once the second hit stuns the craft', () => {
    const engine = lockedEngine();
    const restY = engine.paddle.y + engine.paddle.lift;

    for (let i = 0; i < 2; i++) {
      dropBall(engine, 450, engine.ufo!.y - 60);
      advance(engine, 0.2);
    }
    expect(engine.ufo!.phase).toBe('stunned');

    advance(engine, 0.5);
    expect(engine.paddle.lift).toBe(0);
    expect(engine.paddle.y).toBe(restY);
  });

  it('stays cloaked until the ball has left the hull when the beam locks', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    advance(engine, ufo.enterDuration + ufo.chargeDuration - 0.05);
    // Park the ball inside the hull just before the lock
    engine.ball.x = 450;
    engine.ball.y = ufo.y;
    engine.ball.vx = 0;
    engine.ball.vy = 0.2;
    advance(engine, 0.1);

    expect(engine.ufo!.phase).toBe('lift');
    expect(engine.ufo!.cloaked).toBe(true);
    expect(engine.ufo!.hits).toBe(0); // no stun just because the ball was inside

    // The ball drifts clear; the hull turns solid without a hit
    engine.ball.x = 150;
    engine.ball.y = 200;
    engine.ball.vy = -0.5;
    advance(engine, 0.05);

    expect(engine.ufo!.cloaked).toBe(false);
    expect(engine.ufo!.hits).toBe(0);
    expect(engine.ufo!.phase).toBe('lift');
  });

  it('is not solid once stunned, and flies off', () => {
    const engine = lockedEngine();
    for (let i = 0; i < 2; i++) {
      dropBall(engine, 450, engine.ufo!.y - 60);
      advance(engine, 0.2);
    }
    const scoreAfterStun = engine.score;

    // Park the ball inside the hull: nothing happens a second time
    engine.ball.x = engine.ufo!.x;
    engine.ball.y = engine.ufo!.y;
    engine.ball.vx = 0;
    engine.ball.vy = -0.5;
    advance(engine, 0.3);

    expect(engine.score).toBe(scoreAfterStun);

    advance(engine, 1.0);
    expect(engine.ufo).toBeNull();
  });
});

describe('ufo fairness', () => {
  it('puts the plank back on the waterline when a life is lost mid-lift', () => {
    const engine = playingRun();
    const restY = engine.paddle.y;
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    advance(engine, ufo.enterDuration + ufo.chargeDuration + 0.4);
    expect(engine.paddle.lift).toBe(70);

    dropBall(engine, 120, 560); // far from the lifted plank: it falls out
    advance(engine, 0.6);

    expect(engine.lives).toBe(2);
    expect(engine.phase).toBe('ready');
    expect(engine.ufo).toBeNull();
    expect(engine.paddle.lift).toBe(0);
    expect(engine.paddle.y).toBe(restY);
  });

  it('holds the next surprise until the craft has left', () => {
    const engine = playingRun();
    placePaddle(engine, 450);
    const ufo = engine.spawnUfo(450);
    advance(engine, ufo.enterDuration + ufo.chargeDuration + 0.4);
    engine.surpriseCooldown = 0;

    advance(engine, ufo.holdDuration);

    expect(engine.ufo).not.toBeNull();
    expect(engine.shark).toBeNull();
  });
});
