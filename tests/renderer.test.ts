import { describe, expect, it } from 'vitest';
import { BreakoutEngine, FIXED_DT } from '../src/engine';
import { GameRenderer } from '../src/renderer';
import { GameConfig } from '../src/types';

type Call = { method: string; args: unknown[] };

/**
 * Recording stand-in for CanvasRenderingContext2D: every call is logged and
 * every numeric argument must be finite, so a broken shark path or a NaN
 * coordinate fails the test instead of the browser.
 */
function makeStubContext(calls: Call[]): CanvasRenderingContext2D {
  const gradient = {
    addColorStop: (...args: unknown[]) => {
      calls.push({ method: 'addColorStop', args });
    },
  };
  const ctx = new Proxy(
    {},
    {
      get(_target, prop: string) {
        if (prop === 'createLinearGradient') {
          return (...args: unknown[]) => {
            calls.push({ method: 'createLinearGradient', args });
            return gradient;
          };
        }
        return (...args: unknown[]) => {
          for (const arg of args) {
            if (typeof arg === 'number' && !Number.isFinite(arg)) {
              throw new Error(`ctx.${prop} received a non-finite value: ${String(arg)}`);
            }
          }
          calls.push({ method: prop, args });
        };
      },
      set(_target, prop: string, value: unknown) {
        calls.push({ method: `set:${prop}`, args: [value] });
        return true;
      },
    }
  );
  return ctx as unknown as CanvasRenderingContext2D;
}

function makeRenderer(calls: Call[]): GameRenderer {
  (globalThis as unknown as { window: { devicePixelRatio: number } }).window = {
    devicePixelRatio: 1,
  };
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => makeStubContext(calls),
  };
  return new GameRenderer(canvas as unknown as HTMLCanvasElement);
}

const cfg: GameConfig = {
  speedTier: 0,
  resistance: 3,
  lives: 3,
  enableRegen: false,
  enableDebris: false,
  enableArmorShift: false,
  enableSurprise: true,
};

function playingEngine(): BreakoutEngine {
  const engine = new BreakoutEngine(cfg);
  engine.startNewRun(cfg);
  engine.serve();
  engine.ball.x = 450;
  engine.ball.y = 300;
  engine.ball.vx = 0;
  engine.ball.vy = -0.5;
  engine.pointerX = 450;
  engine.step(FIXED_DT);
  engine.pointerX = null;
  return engine;
}

function advance(engine: BreakoutEngine, seconds: number): void {
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) engine.step(FIXED_DT);
}

function texts(calls: Call[]): string[] {
  return calls.filter((c) => c.method === 'fillText').map((c) => String(c.args[0]));
}

describe('shark rendering', () => {
  it('draws the warning with a breach label and a moving fin', () => {
    const calls: Call[] = [];
    const renderer = makeRenderer(calls);
    const engine = playingEngine();
    engine.spawnShark(450);

    renderer.render(engine, 1000);
    const firstFinX = calls.filter((c) => c.method === 'moveTo').length;
    expect(texts(calls)).toContain('SHARK');
    expect(firstFinX).toBeGreaterThan(0);

    calls.length = 0;
    advance(engine, engine.shark!.telegraphDuration * 0.8);
    renderer.render(engine, 2000);
    expect(engine.shark!.phase).toBe('telegraph');
    expect(texts(calls)).toContain('SHARK');
  });

  it('draws the breach and the retreat with finite coordinates', () => {
    const calls: Call[] = [];
    const renderer = makeRenderer(calls);
    const engine = playingEngine();
    const shark = engine.spawnShark(450);

    advance(engine, shark.telegraphDuration + 0.05);
    expect(engine.shark!.phase).toBe('breach');
    expect(() => renderer.render(engine, 3000)).not.toThrow();

    calls.length = 0;
    advance(engine, shark.breachDuration + 0.1);
    expect(engine.shark!.phase).toBe('retreat');
    expect(() => renderer.render(engine, 4000)).not.toThrow();

    // Teeth and eyes are arcs/fills, the body is a filled path
    expect(calls.some((c) => c.method === 'arc')).toBe(true);
    expect(calls.some((c) => c.method === 'fill')).toBe(true);
  });

  it('draws a split plank with torn edges and a re-knit countdown', () => {
    const calls: Call[] = [];
    const renderer = makeRenderer(calls);
    const engine = playingEngine();
    const shark = engine.spawnShark(450);
    advance(engine, shark.telegraphDuration + shark.breachDuration + shark.retreatDuration + 0.05);
    expect(engine.paddle.gap).not.toBeNull();

    expect(() => renderer.render(engine, 5000)).not.toThrow();

    const labels = texts(calls);
    expect(labels.some((t) => t.startsWith('RE-KNIT'))).toBe(true);
    expect(labels).toContain('PLANK INTEGRITY 45%'); // (128 - 70) / 128
    expect(calls.some((c) => c.method === 'setLineDash')).toBe(true);
  });

describe('ufo rendering', () => {
  function ufoEngine(): BreakoutEngine {
    const engine = playingEngine();
    engine.spawnUfo(450);
    return engine;
  }

  it('draws the approach and the charging beam with a label', () => {
    const calls: Call[] = [];
    const renderer = makeRenderer(calls);
    const engine = ufoEngine();

    renderer.render(engine, 1000);
    expect(texts(calls)).toContain('UFO');

    calls.length = 0;
    const ufo = engine.ufo!;
    advance(engine, ufo.enterDuration + ufo.chargeDuration * 0.6);
    expect(() => renderer.render(engine, 2000)).not.toThrow();
    expect(engine.ufo!.phase).toBe('charge');
    expect(texts(calls)).toContain('UFO');
    expect(calls.some((c) => c.method === 'fill')).toBe(true); // beam column is filling in
    expect(calls.some((c) => c.method === 'set:globalAlpha' && c.args[0] === 0.45)).toBe(true); // cloaked
  });

  it('draws the active beam onto the lifted plank', () => {
    const calls: Call[] = [];
    const renderer = makeRenderer(calls);
    const engine = ufoEngine();
    const ufo = engine.ufo!;
    advance(engine, ufo.enterDuration + ufo.chargeDuration + 0.4);
    expect(engine.paddle.lift).toBe(70);

    expect(() => renderer.render(engine, 3000)).not.toThrow();
    // The beam gradient runs from the hull's underside down to the plank's top
    const hullBottom = engine.ufo!.y + engine.ufo!.halfHeight;
    const plankTop = engine.paddle.y - engine.paddle.height / 2;
    expect(
      calls.some(
        (c) =>
          c.method === 'createLinearGradient' && c.args[1] === hullBottom && c.args[3] === plankTop
      )
    ).toBe(true);
    expect(calls.some((c) => c.method === 'ellipse')).toBe(true);
  });

  it('draws a solid, then cracked hull, then a stunned craft', () => {
    const calls: Call[] = [];
    const renderer = makeRenderer(calls);
    const engine = ufoEngine();
    const ufo = engine.ufo!;
    advance(engine, ufo.enterDuration + ufo.chargeDuration + 0.4);
    calls.length = 0;
    renderer.render(engine, 3500);
    expect(calls.some((c) => c.method === 'set:globalAlpha' && c.args[0] === 0.45)).toBe(false);

    // First hit: the hull cracks but the beam holds
    engine.ball.x = 450;
    engine.ball.y = ufo.y - 60;
    engine.ball.vx = 0;
    engine.ball.vy = 300;
    advance(engine, 0.2);
    expect(engine.ufo!.phase).toBe('lift');
    expect(engine.ufo!.hits).toBe(1);
    calls.length = 0;
    expect(() => renderer.render(engine, 4000)).not.toThrow();

    // Second hit: stunned, drifting away
    engine.ball.x = 450;
    engine.ball.y = engine.ufo!.y - 60;
    engine.ball.vx = 0;
    engine.ball.vy = 300;
    advance(engine, 0.2);
    expect(engine.ufo!.phase).toBe('stunned');
    calls.length = 0;
    expect(() => renderer.render(engine, 4500)).not.toThrow();
    expect(calls.some((c) => c.method === 'rotate')).toBe(true);
  });
});

  it('draws a whole plank at full integrity before any bite', () => {
    const calls: Call[] = [];
    const renderer = makeRenderer(calls);
    const engine = playingEngine();

    expect(() => renderer.render(engine, 6000)).not.toThrow();
    expect(texts(calls)).toContain('PLANK INTEGRITY 100%');
  });
});
