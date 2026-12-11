import { BreakoutEngine, PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from './engine';
import { Brick, Ufo } from './types';

export class GameRenderer {
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context');
    }
    this.ctx = context;
    this.configureHiDPI();
  }

  public configureHiDPI(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = PLAYFIELD_WIDTH * dpr;
    this.canvas.height = PLAYFIELD_HEIGHT * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  public render(engine: BreakoutEngine, nowMs: number): void {
    const ctx = this.ctx;
    ctx.save();

    // Micro screen-shake on impacts
    if (engine.shakeTime > 0) {
      const mag = engine.shakeMagnitude * Math.min(1, engine.shakeTime * 8);
      const sx = (Math.random() - 0.5) * mag * 2;
      const sy = (Math.random() - 0.5) * mag * 2;
      ctx.translate(sx, sy);
    }

    this.drawBackground(ctx, engine);
    this.drawBricks(ctx, engine, nowMs);
    this.drawDebris(ctx, engine);
    this.drawCapsules(ctx, engine);
    this.drawPaddle(ctx, engine, nowMs);
    this.drawShark(ctx, engine, nowMs);
    this.drawUfo(ctx, engine, nowMs);
    this.drawBall(ctx, engine);
    this.drawParticles(ctx, engine);
    this.drawFloatingTexts(ctx, engine);

    if (engine.phase === 'ready') {
      this.drawServePrompt(ctx, engine, nowMs);
    }

    ctx.restore();
  }

  private drawBackground(ctx: CanvasRenderingContext2D, engine: BreakoutEngine): void {
    // Deep obsidian gradient
    const bg = ctx.createLinearGradient(0, 0, 0, PLAYFIELD_HEIGHT);
    bg.addColorStop(0, '#070b14');
    bg.addColorStop(1, '#0c1322');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, PLAYFIELD_WIDTH, PLAYFIELD_HEIGHT);

    // Subtle tactical grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.045)';
    ctx.lineWidth = 1;
    const step = 36;
    ctx.beginPath();
    for (let x = step; x < PLAYFIELD_WIDTH; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, PLAYFIELD_HEIGHT);
    }
    for (let y = step; y < PLAYFIELD_HEIGHT; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(PLAYFIELD_WIDTH, y);
    }
    ctx.stroke();

    // Danger baseline below paddle
    const dangerY = PLAYFIELD_HEIGHT - 12;
    ctx.strokeStyle = 'rgba(244, 63, 94, 0.22)';
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(16, dangerY);
    ctx.lineTo(PLAYFIELD_WIDTH - 16, dangerY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Top subtle telemetry bar inside canvas (paddle integrity & regen count)
    const gapWidth = engine.paddle.gap ? engine.paddle.gap.width : 0;
    const pct = Math.max(
      0,
      Math.round(((engine.paddle.width - gapWidth) / engine.paddle.baseWidth) * 100)
    );
    ctx.font = '600 11px "JetBrains Mono", "Consolas", monospace';
    ctx.fillStyle = pct < 65 ? '#f87171' : 'rgba(148, 163, 184, 0.7)';
    ctx.textAlign = 'left';
    ctx.fillText(`PLANK INTEGRITY ${pct}%`, 18, 24);

    // Speed readout
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
    ctx.fillText(`BALL ${Math.round(engine.ball.speed)} PX/S`, PLAYFIELD_WIDTH - 18, 24);

    // Active regenerating warning count
    const regenCount = engine.getRegeneratingCount();
    if (regenCount > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#c084fc';
      ctx.fillText(`REGENERATING: ${regenCount}`, PLAYFIELD_WIDTH / 2, 24);
    }
  }

  private drawBricks(ctx: CanvasRenderingContext2D, engine: BreakoutEngine, nowMs: number): void {
    for (const b of engine.bricks) {
      if (!b.alive) {
        if (b.regenerating) {
          this.drawRegeneratingBrick(ctx, b, nowMs);
        }
        continue;
      }

      const color = engine.getRowColor(b.colorIndex);
      const isShiftingTelegraph = b.shiftTargetCol !== null && b.shiftDelay > 0;

      ctx.save();

      // Subtle glow
      ctx.shadowColor = color;
      ctx.shadowBlur = b.hitFlash > 0 ? 18 : 8;

      // Brick fill
      ctx.fillStyle = b.hitFlash > 0 ? '#ffffff' : color;
      this.roundRect(ctx, b.x, b.y, b.width, b.height, 4);
      ctx.fill();

      ctx.shadowBlur = 0;

      // Top glossy highlight bevel
      ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.fillRect(b.x + 3, b.y + 2, b.width - 6, 4);

      // Armored plating overlay
      if (b.maxHp > 1) {
        ctx.strokeStyle = b.hp === 3 ? '#f8fafc' : '#cbd5e1';
        ctx.lineWidth = b.hp >= 2 ? 2.5 : 1.5;
        this.roundRect(ctx, b.x + 1.5, b.y + 1.5, b.width - 3, b.height - 3, 3);
        ctx.stroke();

        // Corner rivets
        ctx.fillStyle = '#f8fafc';
        const r = 2;
        ctx.fillRect(b.x + 4, b.y + 4, r, r);
        ctx.fillRect(b.x + b.width - 6, b.y + 4, r, r);
        ctx.fillRect(b.x + 4, b.y + b.height - 6, r, r);
        ctx.fillRect(b.x + b.width - 6, b.y + b.height - 6, r, r);

        // HP pip indicator
        ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
        ctx.fillRect(b.x + b.width / 2 - 12, b.y + b.height / 2 - 4, 24, 8);
        for (let i = 0; i < b.maxHp; i++) {
          ctx.fillStyle = i < b.hp ? '#f8fafc' : 'rgba(248, 250, 252, 0.2)';
          ctx.fillRect(b.x + b.width / 2 - 9 + i * 7, b.y + b.height / 2 - 2, 5, 4);
        }

        // Progressive crack lines when damaged
        if (b.hp < b.maxHp) {
          this.drawCracks(ctx, b, b.maxHp - b.hp);
        }
      }

      // Shift telegraph arrows
      if (isShiftingTelegraph && b.shiftTargetCol !== null) {
        const dir = b.shiftTargetCol > b.col ? 1 : -1;
        const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.025);
        ctx.strokeStyle = `rgba(250, 204, 21, ${pulse})`;
        ctx.lineWidth = 2;
        this.roundRect(ctx, b.x - 1, b.y - 1, b.width + 2, b.height + 2, 5);
        ctx.stroke();

        // Direction chevron
        const arrowX = dir > 0 ? b.x + b.width - 8 : b.x + 8;
        const arrowY = b.y + b.height / 2;
        ctx.beginPath();
        ctx.moveTo(arrowX - dir * 4, arrowY - 5);
        ctx.lineTo(arrowX + dir * 2, arrowY);
        ctx.lineTo(arrowX - dir * 4, arrowY + 5);
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  private drawCracks(ctx: CanvasRenderingContext2D, b: Brick, severity: number): void {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(b.x + b.width * 0.25, b.y + 2);
    ctx.lineTo(b.x + b.width * 0.34, b.y + b.height * 0.5);
    ctx.lineTo(b.x + b.width * 0.28, b.y + b.height - 2);
    if (severity >= 2) {
      ctx.moveTo(b.x + b.width * 0.72, b.y + 2);
      ctx.lineTo(b.x + b.width * 0.64, b.y + b.height * 0.45);
      ctx.lineTo(b.x + b.width * 0.76, b.y + b.height - 2);
    }
    ctx.stroke();
  }

  private drawRegeneratingBrick(ctx: CanvasRenderingContext2D, b: Brick, nowMs: number): void {
    const progress = Math.min(1, b.regenTimer / b.regenDuration);
    const pulse = 0.4 + 0.6 * Math.abs(Math.sin(nowMs * 0.012));

    ctx.save();
    ctx.strokeStyle = `rgba(192, 132, 252, ${0.35 + pulse * 0.65})`;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 4]);
    this.roundRect(ctx, b.x + 1, b.y + 1, b.width - 2, b.height - 2, 4);
    ctx.stroke();
    ctx.setLineDash([]);

    // Charge-up fill bar from center outward
    const fillW = (b.width - 6) * progress;
    ctx.fillStyle = `rgba(168, 85, 247, ${0.18 + progress * 0.35})`;
    ctx.fillRect(b.x + (b.width - fillW) / 2, b.y + 3, fillW, b.height - 6);
    ctx.restore();
  }

  private drawDebris(ctx: CanvasRenderingContext2D, engine: BreakoutEngine): void {
    for (const d of engine.debris) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.angle);
      ctx.shadowColor = d.color;
      ctx.shadowBlur = 10;
      ctx.fillStyle = d.color;

      // Jagged triangular/diamond shard
      const s = d.size;
      ctx.beginPath();
      ctx.moveTo(0, -s);
      ctx.lineTo(s * 0.75, -s * 0.15);
      ctx.lineTo(s * 0.35, s * 0.9);
      ctx.lineTo(-s * 0.65, s * 0.35);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCapsules(ctx: CanvasRenderingContext2D, engine: BreakoutEngine): void {
    for (const c of engine.capsules) {
      ctx.save();
      const glow = 10 + Math.sin(c.pulse) * 4;
      ctx.shadowColor = '#2dd4bf';
      ctx.shadowBlur = glow;
      ctx.fillStyle = '#0f766e';
      ctx.strokeStyle = '#5eead4';
      ctx.lineWidth = 2;

      this.roundRect(ctx, c.x - c.width / 2, c.y - c.height / 2, c.width, c.height, 8);
      ctx.fill();
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#f0fdfa';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+W', c.x, c.y + 0.5);
      ctx.restore();
    }
  }

  private drawPaddle(
    ctx: CanvasRenderingContext2D,
    engine: BreakoutEngine,
    nowMs: number
  ): void {
    const p = engine.paddle;
    const left = p.x - p.width / 2;
    const right = p.x + p.width / 2;
    const top = p.y - p.height / 2;
    const segments = engine.getPlankSegments();

    ctx.save();
    let glowColor = '#38bdf8';
    let bodyColor = '#0ea5e9';
    if (p.damageFlash > 0) {
      glowColor = '#ef4444';
      bodyColor = '#f87171';
    } else if (p.repairFlash > 0) {
      glowColor = '#2dd4bf';
      bodyColor = '#5eead4';
    }

    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 14;
    ctx.fillStyle = bodyColor;
    for (const seg of segments) {
      this.roundRect(ctx, seg.left, top, seg.right - seg.left, p.height, 7);
      ctx.fill();
    }

    // Bright tactical core highlight
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    for (const seg of segments) {
      const segWidth = seg.right - seg.left;
      if (segWidth < 22) continue;
      this.roundRect(ctx, seg.left + 8, top + 3, segWidth - 16, 4, 2);
      ctx.fill();
    }

    // End caps (outer ends only; the inner ends are bite marks)
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(left + 3, top + 4, 3, p.height - 8);
    ctx.fillRect(right - 6, top + 4, 3, p.height - 8);

    if (p.gap) {
      this.drawPlankGap(ctx, engine, nowMs, bodyColor);
    }
    ctx.restore();
  }

  private drawPlankGap(
    ctx: CanvasRenderingContext2D,
    engine: BreakoutEngine,
    nowMs: number,
    bodyColor: string
  ): void {
    const p = engine.paddle;
    const gap = p.gap;
    if (!gap) return;

    const top = p.y - p.height / 2;
    const left = p.x + gap.offset - gap.width / 2;
    const right = left + gap.width;
    const heal = 1 - Math.max(0, gap.timer) / gap.duration;
    const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.012);

    // Torn edges where the shark bit through
    ctx.fillStyle = bodyColor;
    this.drawJaggedEdge(ctx, left, top, p.height, 1);
    this.drawJaggedEdge(ctx, right, top, p.height, -1);

    // Ghost of the missing section, filling back in as the plank re-knits
    ctx.strokeStyle = `rgba(45, 212, 191, ${0.3 + heal * 0.5})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    this.roundRect(ctx, left + 1, top + 1, gap.width - 2, p.height - 2, 4);
    ctx.stroke();
    ctx.setLineDash([]);

    const fillW = (gap.width - 6) * heal;
    ctx.fillStyle = `rgba(45, 212, 191, ${0.1 + heal * 0.24})`;
    ctx.fillRect(left + (gap.width - fillW) / 2, top + 3, fillW, p.height - 6);

    ctx.font = '700 10px "JetBrains Mono", "Consolas", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(94, 234, 212, ${0.5 + pulse * 0.5})`;
    ctx.fillText(`RE-KNIT ${Math.max(0, gap.timer).toFixed(1)}s`, left + gap.width / 2, top - 6);
  }

  private drawJaggedEdge(
    ctx: CanvasRenderingContext2D,
    x: number,
    top: number,
    height: number,
    dir: number
  ): void {
    const teeth = 3;
    const step = height / teeth;
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const y0 = top + i * step;
      ctx.moveTo(x, y0);
      ctx.lineTo(x + dir * (i % 2 === 0 ? 6 : 4), y0 + step / 2);
      ctx.lineTo(x, y0 + step);
    }
    ctx.closePath();
    ctx.fill();
  }

  private drawShark(ctx: CanvasRenderingContext2D, engine: BreakoutEngine, nowMs: number): void {
    const s = engine.shark;
    if (!s) return;

    const waterY = PLAYFIELD_HEIGHT - 12;
    const half = s.width / 2;

    ctx.save();

    if (s.phase === 'telegraph') {
      const t = Math.min(1, s.timer / s.telegraphDuration);
      const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.02);

      // Breach zone on the waterline
      ctx.fillStyle = `rgba(244, 63, 94, ${0.08 + 0.2 * t})`;
      ctx.fillRect(s.x - half, waterY - 4, s.width, PLAYFIELD_HEIGHT - waterY + 4);

      // Brackets closing in on the breach point as it approaches
      const inset = half * (1 - t) * 0.55;
      ctx.strokeStyle = `rgba(251, 113, 133, ${0.45 + pulse * 0.55})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(s.x - half + inset, waterY - 9);
      ctx.lineTo(s.x - half + inset, waterY + 6);
      ctx.moveTo(s.x + half - inset, waterY - 9);
      ctx.lineTo(s.x + half - inset, waterY + 6);
      ctx.stroke();

      ctx.font = '700 11px "JetBrains Mono", "Consolas", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = `rgba(253, 164, 175, ${0.65 + pulse * 0.35})`;
      ctx.fillText('SHARK', s.x, waterY - 15);

      // Dorsal fin racing along the waterline toward the breach point
      const eased = 1 - Math.pow(1 - t, 2);
      const finX = s.fromX + (s.x - s.fromX) * eased;
      const dir = s.x >= s.fromX ? 1 : -1;

      ctx.shadowColor = '#fb7185';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.moveTo(finX - dir * 16, waterY + 5);
      ctx.quadraticCurveTo(finX - dir * 4, waterY - 6, finX + dir * 10, waterY - 22);
      ctx.quadraticCurveTo(finX + dir * 6, waterY - 6, finX + dir * 12, waterY + 5);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Wake behind the fin
      ctx.shadowBlur = 0;
      ctx.strokeStyle = `rgba(186, 230, 253, ${0.55 - t * 0.25})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 1; i <= 3; i++) {
        const wx = finX - dir * (20 + i * 12);
        ctx.moveTo(wx, waterY + 7);
        ctx.lineTo(wx - dir * 6, waterY + 7 - i * 2);
      }
      ctx.stroke();
    } else {
      const raw =
        s.phase === 'breach'
          ? Math.min(1, s.timer / s.breachDuration)
          : 1 - Math.min(1, s.timer / s.retreatDuration);
      const rise = 1 - Math.pow(1 - Math.max(0, raw), 3);
      // Mouth sits on the plank line at the top of the breach
      const tipY = PLAYFIELD_HEIGHT + 34 - rise * 108;
      this.drawSharkBody(ctx, s.x, tipY);

      // Splash rings around the breach
      ctx.strokeStyle = `rgba(186, 230, 253, ${0.35 + rise * 0.4})`;
      ctx.lineWidth = 2;
      for (let i = -2; i <= 2; i++) {
        if (i === 0) continue;
        ctx.beginPath();
        ctx.arc(s.x + i * 20, waterY + 8, 9 + Math.abs(i) * 4, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawUfo(ctx: CanvasRenderingContext2D, engine: BreakoutEngine, nowMs: number): void {
    const u = engine.ufo;
    if (!u) return;

    const p = engine.paddle;
    const hh = u.halfHeight;
    const restY = PLAYFIELD_HEIGHT - 34; // just under the resting plank
    const pulse = 0.55 + 0.45 * Math.sin(nowMs * 0.02);

    ctx.save();

    if (u.phase === 'charge') {
      // The beam column widens as the charge builds; brackets mark the catch zone
      const t = Math.min(1, u.timer / u.chargeDuration);
      const half = u.beamHalfWidth * (0.3 + 0.7 * t);

      ctx.fillStyle = `rgba(52, 211, 153, ${0.05 + 0.1 * t})`;
      ctx.beginPath();
      ctx.moveTo(u.x - 12, u.y + hh);
      ctx.lineTo(u.x + 12, u.y + hh);
      ctx.lineTo(u.x + half, restY);
      ctx.lineTo(u.x - half, restY);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = `rgba(110, 231, 183, ${0.45 + pulse * 0.55})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(u.x - half, restY - 30);
      ctx.lineTo(u.x - half, restY + 4);
      ctx.moveTo(u.x + half, restY - 30);
      ctx.lineTo(u.x + half, restY + 4);
      ctx.stroke();
    } else if (u.phase === 'lift' && u.locked) {
      // Active tractor beam: hull down to wherever the plank has been steered
      const top = p.y - p.height / 2;
      const hullBottom = u.y + hh;
      const beam = ctx.createLinearGradient(0, hullBottom, 0, top);
      beam.addColorStop(0, 'rgba(52, 211, 153, 0.45)');
      beam.addColorStop(1, 'rgba(52, 211, 153, 0.14)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(u.x - 12, hullBottom);
      ctx.lineTo(u.x + 12, hullBottom);
      ctx.lineTo(p.x + p.width / 2 + 6, top);
      ctx.lineTo(p.x - p.width / 2 - 6, top);
      ctx.closePath();
      ctx.fill();

      // Rings travelling up the beam
      ctx.strokeStyle = 'rgba(167, 243, 208, 0.6)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const k = (nowMs * 0.0012 + i / 3) % 1; // 0 at the plank, 1 at the hull
        const y = top + (hullBottom - top) * k;
        const cx = p.x + (u.x - p.x) * k;
        const w = (p.width / 2 + 6) + (12 - (p.width / 2 + 6)) * k;
        ctx.beginPath();
        ctx.moveTo(cx - w, y);
        ctx.lineTo(cx + w, y);
        ctx.stroke();
      }
    }

    this.drawUfoHull(ctx, u, nowMs);

    if (u.phase === 'enter' || u.phase === 'charge') {
      ctx.font = '700 11px "JetBrains Mono", "Consolas", monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = `rgba(167, 243, 208, ${0.65 + pulse * 0.35})`;
      ctx.fillText('UFO', u.x, u.y - hh - 12);
    }

    ctx.restore();
  }

  private drawUfoHull(ctx: CanvasRenderingContext2D, u: Ufo, nowMs: number): void {
    const hw = u.halfWidth;
    const hh = u.halfHeight;
    const stunned = u.phase === 'stunned';
    // Cloaked while approaching and charging: drawn as a faint dashed ghost
    const cloaked = u.phase === 'enter' || u.phase === 'charge' || u.cloaked;
    const cracked = u.hits > 0 && !stunned;

    ctx.save();
    ctx.translate(u.x, u.y);
    if (stunned) {
      ctx.rotate(Math.sin(nowMs * 0.05) * 0.28);
    }
    if (cloaked) {
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([5, 4]);
    }

    const edge = stunned || cracked ? '#fde047' : '#34d399';
    ctx.shadowColor = edge;
    ctx.shadowBlur = cloaked ? 6 : 16;

    // Saucer body
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, hw, hh * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glass dome
    ctx.shadowBlur = 0;
    ctx.fillStyle = stunned ? 'rgba(253, 224, 71, 0.35)' : 'rgba(52, 211, 153, 0.35)';
    ctx.beginPath();
    ctx.ellipse(0, -hh * 0.2, hw * 0.5, hh * 0.8, 0, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Running lights
    for (let i = -2; i <= 2; i++) {
      const lit = Math.floor(nowMs / 140 + i + 4) % 2 === 0;
      ctx.fillStyle = lit ? '#fde047' : 'rgba(253, 224, 71, 0.25)';
      ctx.beginPath();
      ctx.arc(i * hw * 0.34, hh * 0.18, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Beam emitter
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-12, hh * 0.7, 24, 4);

    // Crack from the first hit
    if (cracked) {
      ctx.setLineDash([]);
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.42, -hh * 0.3);
      ctx.lineTo(-hw * 0.14, hh * 0.15);
      ctx.lineTo(hw * 0.1, -hh * 0.2);
      ctx.lineTo(hw * 0.42, hh * 0.3);
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawSharkBody(ctx: CanvasRenderingContext2D, x: number, tipY: number): void {
    ctx.save();
    ctx.translate(x, tipY);

    ctx.shadowColor = '#fb7185';
    ctx.shadowBlur = 16;

    const body = ctx.createLinearGradient(0, 0, 0, 200);
    body.addColorStop(0, '#64748b');
    body.addColorStop(1, '#1e293b');
    ctx.fillStyle = body;
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(24, 6, 38, 28, 38, 60);
    ctx.lineTo(80, 88); // right pectoral fin
    ctx.lineTo(34, 98);
    ctx.lineTo(24, 200);
    ctx.lineTo(-24, 200);
    ctx.lineTo(-34, 98);
    ctx.lineTo(-80, 88); // left pectoral fin
    ctx.lineTo(-38, 60);
    ctx.bezierCurveTo(-38, 28, -24, 6, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Open mouth
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(0, 8);
    ctx.lineTo(24, 52);
    ctx.lineTo(-24, 52);
    ctx.closePath();
    ctx.fill();

    // Teeth along both jaws
    ctx.fillStyle = '#f8fafc';
    for (let i = 0; i < 4; i++) {
      const y = 14 + i * 9;
      const hw = (24 * (y - 8)) / 44;
      ctx.beginPath();
      ctx.moveTo(-hw, y);
      ctx.lineTo(-hw + 7, y + 3.5);
      ctx.lineTo(-hw + 1.5, y + 7);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(hw, y);
      ctx.lineTo(hw - 7, y + 3.5);
      ctx.lineTo(hw - 1.5, y + 7);
      ctx.closePath();
      ctx.fill();
    }

    // Eyes
    ctx.fillStyle = '#fb7185';
    ctx.beginPath();
    ctx.arc(-21, 30, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(21, 30, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawBall(ctx: CanvasRenderingContext2D, engine: BreakoutEngine): void {
    const b = engine.ball;

    // Velocity trail
    for (let i = 0; i < b.trail.length; i++) {
      const t = (i + 1) / (b.trail.length + 1);
      const pt = b.trail[i];
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, b.radius * (0.35 + t * 0.55), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(56, 189, 248, ${t * 0.28})`;
      ctx.fill();
    }

    // Core ball
    ctx.save();
    ctx.shadowColor = '#38bdf8';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: BreakoutEngine): void {
    for (const p of engine.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, engine: BreakoutEngine): void {
    ctx.save();
    ctx.font = '700 13px "JetBrains Mono", "Consolas", monospace';
    ctx.textAlign = 'center';
    for (const ft of engine.floatingTexts) {
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  private drawServePrompt(ctx: CanvasRenderingContext2D, engine: BreakoutEngine, nowMs: number): void {
    const pulse = 0.65 + 0.35 * Math.sin(nowMs * 0.006);
    ctx.save();
    // Subtle launch vector indicator above ball
    ctx.strokeStyle = `rgba(56, 189, 248, ${pulse * 0.6})`;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(engine.ball.x, engine.ball.y - engine.ball.radius - 4);
    ctx.lineTo(engine.ball.x, engine.ball.y - 54);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = `rgba(226, 232, 240, ${pulse})`;
    ctx.font = '700 14px "JetBrains Mono", "Consolas", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CLICK OR PRESS SPACE / ENTER TO SERVE', PLAYFIELD_WIDTH / 2, PLAYFIELD_HEIGHT * 0.66);
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }
}
