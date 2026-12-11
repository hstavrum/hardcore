import {
  Ball,
  Brick,
  Debris,
  FloatingText,
  GameConfig,
  GamePhase,
  Paddle,
  Particle,
  RepairCapsule,
  Shark,
  Ufo,
  SPEED_TIERS,
  SoundEvent,
  computeScoreMultiplier,
} from './types';

export const PLAYFIELD_WIDTH = 900;
export const PLAYFIELD_HEIGHT = 640;

const COLS = 12;
const ROWS = 7;
const BRICK_GAP = 6;
const BOARD_MARGIN_X = 36;
const BOARD_TOP = 64;
const BRICK_HEIGHT = 26;
const BRICK_WIDTH =
  (PLAYFIELD_WIDTH - BOARD_MARGIN_X * 2 - BRICK_GAP * (COLS - 1)) / COLS;

const PADDLE_BASE_WIDTH = 128;
const PADDLE_MIN_WIDTH = 48;
const PADDLE_HEIGHT = 15;
const PADDLE_Y = PLAYFIELD_HEIGHT - 44;
const PADDLE_KEY_SPEED = 680;
const BALL_RADIUS = 7.5;

const DEBRIS_SHRINK_PX = 16;
const REPAIR_RESTORE_PX = 26;

const SHARK_BITE_WIDTH = 70;
const SHARK_BREACH_TIME = 0.24;
const SHARK_RETREAT_TIME = 0.5;
const SURPRISE_FIRST_DELAY = 25; // No surprises in the opening seconds of a run
const PLANK_GAP_DURATION = 8; // Seconds until a bitten plank re-knits itself

const UFO_HALF_WIDTH = 46;
const UFO_HALF_HEIGHT = 15;
const UFO_LIFT_HEIGHT = 70; // How far the tractor beam holds the plank up
const UFO_HOVER_CLEARANCE = 46; // Hull center above the fully lifted plank
const UFO_ENTER_TIME = 0.6;
const UFO_HOLD_TIME = 3.0;
const UFO_RETREAT_TIME = 0.6;
const UFO_STUN_TIME = 0.8;
const UFO_LIFT_SPEED = 260;
const UFO_LOWER_SPEED = 220;
const UFO_BEAM_HALF_WIDTH = 48;
const UFO_STUN_BONUS = 250;
const UFO_HULL_HP = 2; // Ball hits on the solid hull needed to stun the craft
const UFO_HOVER_Y = PADDLE_Y - UFO_LIFT_HEIGHT - UFO_HOVER_CLEARANCE;

export const FIXED_DT = 1 / 240;

export class BreakoutEngine {
  public config: GameConfig;
  public phase: GamePhase = 'setup';
  public multiplier = 1;

  public paddle: Paddle;
  public ball: Ball;
  public bricks: Brick[] = [];
  public debris: Debris[] = [];
  public capsules: RepairCapsule[] = [];
  public particles: Particle[] = [];
  public floatingTexts: FloatingText[] = [];
  public shark: Shark | null = null;
  public ufo: Ufo | null = null;

  public score = 0;
  public lives = 3;
  public combo = 0;
  public maxCombo = 0;
  public elapsedTime = 0;
  public shakeTime = 0;
  public shakeMagnitude = 0;

  public serveAngleOffset = 0; // subtle aim sway or paddle-velocity bias
  public soundQueue: SoundEvent[] = [];

  private nextEntityId = 1;
  private regenCooldown = 4.0;
  private shiftCooldown = 5.0;
  // Shared by both surprises: one slot, filled by either a shark or a UFO
  public surpriseCooldown = SURPRISE_FIRST_DELAY;
  private trailTimer = 0;

  // Input state
  public keyLeft = false;
  public keyRight = false;
  public pointerX: number | null = null;
  private paddleVelocityX = 0;

  constructor(initialConfig: GameConfig) {
    this.config = { ...initialConfig };
    this.multiplier = computeScoreMultiplier(this.config);
    this.paddle = this.createPaddle();
    this.ball = this.createBall();
    this.buildBoard();
  }

  private createPaddle(): Paddle {
    return {
      x: PLAYFIELD_WIDTH / 2,
      y: PADDLE_Y,
      width: PADDLE_BASE_WIDTH,
      baseWidth: PADDLE_BASE_WIDTH,
      minWidth: PADDLE_MIN_WIDTH,
      height: PADDLE_HEIGHT,
      damageFlash: 0,
      repairFlash: 0,
      gap: null,
      lift: 0,
    };
  }

  private createBall(): Ball {
    const tier = SPEED_TIERS[this.config.speedTier];
    return {
      x: PLAYFIELD_WIDTH / 2,
      y: PADDLE_Y - PADDLE_HEIGHT / 2 - BALL_RADIUS - 2,
      vx: 0,
      vy: 0,
      radius: BALL_RADIUS,
      speed: tier.startSpeed,
      trail: [],
    };
  }

  private cellX(col: number): number {
    return BOARD_MARGIN_X + col * (BRICK_WIDTH + BRICK_GAP);
  }

  private cellY(row: number): number {
    return BOARD_TOP + row * (BRICK_HEIGHT + BRICK_GAP);
  }

  public startNewRun(cfg: GameConfig): void {
    this.config = { ...cfg };
    this.multiplier = computeScoreMultiplier(this.config);
    this.score = 0;
    this.lives = cfg.lives;
    this.combo = 0;
    this.maxCombo = 0;
    this.elapsedTime = 0;
    this.shakeTime = 0;
    this.shakeMagnitude = 0;
    this.debris = [];
    this.capsules = [];
    this.particles = [];
    this.floatingTexts = [];
    this.soundQueue = [];
    this.shark = null;
    this.ufo = null;
    this.surpriseCooldown = SURPRISE_FIRST_DELAY + Math.random() * 5;

    this.paddle = this.createPaddle();
    this.ball = this.createBall();
    this.buildBoard();

    // Initialize hazard timers based on resistance
    this.regenCooldown = this.nextRegenInterval();
    this.shiftCooldown = this.nextShiftInterval();
    this.phase = 'ready';
  }

  private buildBoard(): void {
    this.bricks = [];
    const r = this.config.resistance;
    const armorEnabled = this.config.enableArmorShift && r > 0;

    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        let maxHp = 1;
        if (armorEnabled) {
          // Higher rows & higher resistance yield more armored bricks
          const heavyChance =
            row === 0
              ? 0.25 + r * 0.12
              : row === 1
                ? 0.1 + r * 0.1
                : row === 2
                  ? r * 0.06
                  : 0;
          const roll = Math.random();
          if (roll < heavyChance * 0.35 && r >= 3) {
            maxHp = 3;
          } else if (roll < heavyChance) {
            maxHp = 2;
          }
        }

        this.bricks.push({
          id: this.nextEntityId++,
          row,
          col,
          x: this.cellX(col),
          y: this.cellY(row),
          width: BRICK_WIDTH,
          height: BRICK_HEIGHT,
          hp: maxHp,
          maxHp,
          colorIndex: row,
          alive: true,
          regenerating: false,
          regenTimer: 0,
          regenDuration: 2.2,
          shiftDelay: 0,
          shiftTargetCol: null,
          shiftFromX: this.cellX(col),
          shiftToX: this.cellX(col),
          shiftProgress: 0,
          hitFlash: 0,
        });
      }
    }
  }

  public serve(): void {
    if (this.phase !== 'ready') return;
    const tier = SPEED_TIERS[this.config.speedTier];
    // Launch upward with slight angle influenced by paddle movement or small random offset
    const bias = Math.max(-0.45, Math.min(0.45, this.paddleVelocityX / 1100));
    const angle = -Math.PI / 2 + (Math.abs(bias) > 0.05 ? bias : (Math.random() - 0.5) * 0.45);
    this.ball.speed = Math.max(this.ball.speed, tier.startSpeed);
    this.ball.vx = Math.cos(angle) * this.ball.speed;
    this.ball.vy = Math.sin(angle) * this.ball.speed;
    this.phase = 'playing';
    this.soundQueue.push({ type: 'paddle' });
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
    }
  }

  public getAliveBrickCount(): number {
    let count = 0;
    for (const b of this.bricks) {
      if (b.alive) count++;
    }
    return count;
  }

  public getRegeneratingCount(): number {
    let count = 0;
    for (const b of this.bricks) {
      if (!b.alive && b.regenerating) count++;
    }
    return count;
  }

  public step(dt: number): void {
    if (this.phase !== 'playing' && this.phase !== 'ready') {
      this.updateVisualTimers(dt);
      return;
    }

    this.updatePaddle(dt);
    this.updateVisualTimers(dt);

    if (this.phase === 'ready') {
      // Ball rides on paddle before serve
      this.ball.x = this.paddle.x;
      this.ball.y = this.paddle.y - this.paddle.height / 2 - this.ball.radius - 2;
      this.ball.trail = [];
      return;
    }

    this.elapsedTime += dt;
    this.updateBall(dt);
    this.updateDebris(dt);
    this.updateCapsules(dt);
    this.updateShark(dt);
    this.updateUfo(dt);
    this.updateSurpriseSpawns(dt);
    this.updateRegeneration(dt);
    this.updateShifting(dt);
    this.checkWinCondition();
  }

  private updatePaddle(dt: number): void {
    const prevX = this.paddle.x;

    // Keyboard overrides pointer when actively pressed
    let moveDir = 0;
    if (this.keyLeft) moveDir -= 1;
    if (this.keyRight) moveDir += 1;

    if (moveDir !== 0) {
      this.pointerX = null;
      this.paddle.x += moveDir * PADDLE_KEY_SPEED * dt;
    } else if (this.pointerX !== null) {
      this.paddle.x = this.pointerX;
    }

    const halfW = this.paddle.width / 2;
    this.paddle.x = Math.max(halfW + 6, Math.min(PLAYFIELD_WIDTH - halfW - 6, this.paddle.x));
    this.paddleVelocityX = (this.paddle.x - prevX) / dt;
  }

  private updateVisualTimers(dt: number): void {
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
    }
    if (this.paddle.damageFlash > 0) {
      this.paddle.damageFlash = Math.max(0, this.paddle.damageFlash - dt * 3);
    }
    if (this.paddle.repairFlash > 0) {
      this.paddle.repairFlash = Math.max(0, this.paddle.repairFlash - dt * 2.5);
    }
    for (const b of this.bricks) {
      if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - dt * 5);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 320 * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y += ft.vy * dt;
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  private updateBall(dt: number): void {
    this.ball.x += this.ball.vx * dt;
    this.ball.y += this.ball.vy * dt;

    // Sample trail at ~60Hz
    this.trailTimer += dt;
    if (this.trailTimer >= 1 / 60) {
      this.trailTimer = 0;
      this.ball.trail.push({ x: this.ball.x, y: this.ball.y });
      if (this.ball.trail.length > 14) {
        this.ball.trail.shift();
      }
    }

    // Wall collisions
    if (this.ball.x - this.ball.radius <= 0) {
      this.ball.x = this.ball.radius;
      this.ball.vx = Math.abs(this.ball.vx);
      this.soundQueue.push({ type: 'wall' });
    } else if (this.ball.x + this.ball.radius >= PLAYFIELD_WIDTH) {
      this.ball.x = PLAYFIELD_WIDTH - this.ball.radius;
      this.ball.vx = -Math.abs(this.ball.vx);
      this.soundQueue.push({ type: 'wall' });
    }

    if (this.ball.y - this.ball.radius <= 0) {
      this.ball.y = this.ball.radius;
      this.ball.vy = Math.abs(this.ball.vy);
      this.soundQueue.push({ type: 'wall' });
    }

    // Bottom out (life lost)
    if (this.ball.y - this.ball.radius > PLAYFIELD_HEIGHT + 8) {
      this.handleLifeLost();
      return;
    }

    // Plank collision (only when moving downward). A shark bite splits the
    // plank into segments, so the ball is tested against each of them.
    if (this.ball.vy > 0) {
      const p = this.paddle;
      const pTop = p.y - p.height / 2;
      const pBottom = p.y + p.height / 2;
      const closestY = Math.max(pTop, Math.min(this.ball.y, pBottom));

      for (const seg of this.getPlankSegments()) {
        const closestX = Math.max(seg.left, Math.min(this.ball.x, seg.right));
        const dx = this.ball.x - closestX;
        const dy = this.ball.y - closestY;

        if (dx * dx + dy * dy <= this.ball.radius * this.ball.radius) {
          const hitOffset = (this.ball.x - p.x) / (p.width / 2);
          const clamped = Math.max(-1, Math.min(1, hitOffset));
          // Bounce angle between -150 deg and -30 deg
          const maxBounceAngle = (62 * Math.PI) / 180;
          const bounceAngle = clamped * maxBounceAngle;

          this.ball.vx = Math.sin(bounceAngle) * this.ball.speed;
          this.ball.vy = -Math.cos(bounceAngle) * this.ball.speed;
          this.ball.y = pTop - this.ball.radius - 0.5;
          this.combo = 0; // Reset combo on paddle touch
          this.soundQueue.push({ type: 'paddle' });
          this.spawnParticles(this.ball.x, pTop, '#38bdf8', 6, 130);
          break;
        }
      }
    }

    // Brick collisions (resolve at most one brick per substep to avoid double-flipping)
    for (const brick of this.bricks) {
      if (!brick.alive) continue;

      const closestX = Math.max(brick.x, Math.min(this.ball.x, brick.x + brick.width));
      const closestY = Math.max(brick.y, Math.min(this.ball.y, brick.y + brick.height));
      const dx = this.ball.x - closestX;
      const dy = this.ball.y - closestY;

      if (dx * dx + dy * dy <= this.ball.radius * this.ball.radius) {
        // Determine axis of reflection by overlap penetration
        const overlapLeft = this.ball.x + this.ball.radius - brick.x;
        const overlapRight = brick.x + brick.width - (this.ball.x - this.ball.radius);
        const overlapTop = this.ball.y + this.ball.radius - brick.y;
        const overlapBottom = brick.y + brick.height - (this.ball.y - this.ball.radius);

        const minOverlapX = Math.min(overlapLeft, overlapRight);
        const minOverlapY = Math.min(overlapTop, overlapBottom);

        if (minOverlapX < minOverlapY) {
          this.ball.vx = overlapLeft < overlapRight ? -Math.abs(this.ball.vx) : Math.abs(this.ball.vx);
        } else {
          this.ball.vy = overlapTop < overlapBottom ? -Math.abs(this.ball.vy) : Math.abs(this.ball.vy);
        }

        // Prevent overly flat trajectories
        this.enforceMinVerticalVelocity();
        this.handleBrickHit(brick);
        break;
      }
    }

    // UFO hull: solid once the beam has locked, and the way to break it
    const u = this.ufo;
    if (u && this.ufoIsSolid(u)) {
      const closestX = Math.max(u.x - u.halfWidth, Math.min(this.ball.x, u.x + u.halfWidth));
      const closestY = Math.max(u.y - u.halfHeight, Math.min(this.ball.y, u.y + u.halfHeight));
      const dx = this.ball.x - closestX;
      const dy = this.ball.y - closestY;

      if (dx * dx + dy * dy <= this.ball.radius * this.ball.radius) {
        const overlapLeft = this.ball.x + this.ball.radius - (u.x - u.halfWidth);
        const overlapRight = u.x + u.halfWidth - (this.ball.x - this.ball.radius);
        const overlapTop = this.ball.y + this.ball.radius - (u.y - u.halfHeight);
        const overlapBottom = u.y + u.halfHeight - (this.ball.y - this.ball.radius);

        if (Math.min(overlapLeft, overlapRight) < Math.min(overlapTop, overlapBottom)) {
          this.ball.vx = overlapLeft < overlapRight ? -Math.abs(this.ball.vx) : Math.abs(this.ball.vx);
        } else {
          this.ball.vy = overlapTop < overlapBottom ? -Math.abs(this.ball.vy) : Math.abs(this.ball.vy);
        }
        this.enforceMinVerticalVelocity();
        this.hitUfo(u);
      }
    }
  }

  private enforceMinVerticalVelocity(): void {
    const minVy = this.ball.speed * 0.22;
    if (Math.abs(this.ball.vy) < minVy) {
      const signY = this.ball.vy >= 0 ? 1 : -1;
      const signX = this.ball.vx >= 0 ? 1 : -1;
      this.ball.vy = signY * minVy;
      this.ball.vx = signX * Math.sqrt(Math.max(1, this.ball.speed * this.ball.speed - minVy * minVy));
    }
  }

  private handleBrickHit(brick: Brick): void {
    const tier = SPEED_TIERS[this.config.speedTier];
    brick.hp -= 1;
    brick.hitFlash = 1;

    // Slight speed ramp per hit
    this.ball.speed = Math.min(tier.maxSpeed, this.ball.speed + tier.speedGain);
    const mag = Math.hypot(this.ball.vx, this.ball.vy) || 1;
    this.ball.vx = (this.ball.vx / mag) * this.ball.speed;
    this.ball.vy = (this.ball.vy / mag) * this.ball.speed;

    const cx = brick.x + brick.width / 2;
    const cy = brick.y + brick.height / 2;

    if (brick.hp > 0) {
      // Armored brick cracked
      this.soundQueue.push({ type: 'armor' });
      this.triggerShake(0.08, 3);
      this.spawnParticles(cx, cy, '#e2e8f0', 8, 170);
      return;
    }

    // Brick destroyed
    brick.alive = false;
    brick.shiftDelay = 0;
    brick.shiftTargetCol = null;
    brick.shiftProgress = 0;

    this.combo += 1;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;

    const basePts = brick.maxHp > 1 ? 150 * brick.maxHp : 100;
    const comboBonus = Math.min(this.combo - 1, 10) * 15;
    const awarded = Math.round((basePts + comboBonus) * this.multiplier);
    this.score += awarded;

    this.soundQueue.push({ type: 'brick', combo: this.combo });
    this.triggerShake(0.06, 2.2);
    this.spawnParticles(cx, cy, this.getRowColor(brick.colorIndex), 14, 220);

    if (this.combo >= 3) {
      this.floatingTexts.push({
        x: cx,
        y: cy,
        vy: -42,
        text: `+${awarded} (${this.combo}x)`,
        color: '#38bdf8',
        life: 0.85,
        maxLife: 0.85,
      });
    }

    // Spawn falling debris or repair capsule
    this.maybeSpawnDrops(brick, cx, cy);
  }

  private maybeSpawnDrops(brick: Brick, cx: number, cy: number): void {
    const r = this.config.resistance;
    if (r <= 0) return;

    // Repair capsule chance: higher if paddle is currently damaged, especially from armored bricks
    const isDamaged =
      this.paddle.width < this.paddle.baseWidth - 4 || this.paddle.gap !== null;
    if (this.config.enableDebris && isDamaged) {
      const repairChance = brick.maxHp > 1 ? 0.38 : 0.09;
      if (Math.random() < repairChance) {
        this.capsules.push({
          id: this.nextEntityId++,
          x: cx,
          y: cy,
          vy: 145 + r * 12,
          width: 34,
          height: 16,
          pulse: 0,
        });
        return; // Don't overlap a debris shard on the same brick
      }
    }

    // Falling debris chance scales with resistance
    if (this.config.enableDebris) {
      const debrisChance = 0.08 + r * 0.065; // 14.5% at R1 up to 40.5% at R5
      if (Math.random() < debrisChance) {
        const shardCount = r >= 4 && Math.random() < 0.3 ? 2 : 1;
        for (let i = 0; i < shardCount; i++) {
          this.debris.push({
            id: this.nextEntityId++,
            x: cx + (Math.random() - 0.5) * 20,
            y: cy,
            vx: (Math.random() - 0.5) * 65,
            vy: 120 + Math.random() * 60 + r * 20,
            size: 8 + Math.random() * 4,
            angle: Math.random() * Math.PI * 2,
            spin: (Math.random() - 0.5) * 9,
            color: Math.random() < 0.5 ? '#f97316' : '#ef4444',
          });
        }
      }
    }
  }

  private updateDebris(dt: number): void {
    const pTop = this.paddle.y - this.paddle.height / 2;

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy += 170 * dt; // Gravity
      d.angle += d.spin * dt;

      if (d.y - d.size > PLAYFIELD_HEIGHT) {
        this.debris.splice(i, 1);
        continue;
      }

      // Check collision with the plank (shards fall straight through a shark bite)
      if (this.rectHitsPlank(d.x, d.y, d.size * 0.7, d.size * 0.7)) {
        this.debris.splice(i, 1);
        const oldWidth = this.paddle.width;
        this.paddle.width = Math.max(this.paddle.minWidth, this.paddle.width - DEBRIS_SHRINK_PX);
        this.paddle.damageFlash = 1;
        this.triggerShake(0.18, 6);
        this.soundQueue.push({ type: 'debrisHit' });
        this.spawnParticles(d.x, pTop, '#ef4444', 16, 240);

        const label =
          this.paddle.width < oldWidth ? `PADDLE -${oldWidth - this.paddle.width}px` : 'MIN WIDTH!';
        this.floatingTexts.push({
          x: this.paddle.x,
          y: pTop - 12,
          vy: -48,
          text: label,
          color: '#f87171',
          life: 1.0,
          maxLife: 1.0,
        });
      }
    }
  }

  private updateCapsules(dt: number): void {
    const pTop = this.paddle.y - this.paddle.height / 2;

    for (let i = this.capsules.length - 1; i >= 0; i--) {
      const c = this.capsules[i];
      c.y += c.vy * dt;
      c.pulse += dt * 6;

      if (c.y - c.height > PLAYFIELD_HEIGHT) {
        this.capsules.splice(i, 1);
        continue;
      }

      if (this.rectHitsPlank(c.x, c.y, c.width / 2, c.height / 2)) {
        this.capsules.splice(i, 1);
        const oldWidth = this.paddle.width;
        this.paddle.width = Math.min(this.paddle.baseWidth, this.paddle.width + REPAIR_RESTORE_PX);
        // A repair capsule also re-knits a shark bite immediately
        const healed = this.paddle.gap !== null;
        if (healed) this.healGap(false);
        this.paddle.repairFlash = 1;
        const bonus = Math.round(120 * this.multiplier);
        this.score += bonus;
        this.soundQueue.push({ type: 'repair' });
        this.spawnParticles(c.x, pTop, '#2dd4bf', 14, 190);
        this.floatingTexts.push({
          x: this.paddle.x,
          y: pTop - 12,
          vy: -45,
          text:
            this.paddle.width > oldWidth
              ? `REPAIR +${this.paddle.width - oldWidth}px`
              : healed
                ? 'PLANK RE-KNIT'
                : `REPAIR +${bonus}`,
          color: '#2dd4bf',
          life: 1.0,
          maxLife: 1.0,
        });
      }
    }
  }

  /**
   * Solid spans of the plank. With a shark bite active the plank is two
   * segments around the hole; the ball and drops fall straight through it.
   */
  public getPlankSegments(): Array<{ left: number; right: number }> {
    const p = this.paddle;
    const pLeft = p.x - p.width / 2;
    const pRight = p.x + p.width / 2;
    if (!p.gap) return [{ left: pLeft, right: pRight }];

    const gapLeft = p.x + p.gap.offset - p.gap.width / 2;
    const gapRight = p.x + p.gap.offset + p.gap.width / 2;
    const segments: Array<{ left: number; right: number }> = [];
    if (gapLeft - pLeft > 2) segments.push({ left: pLeft, right: gapLeft });
    if (pRight - gapRight > 2) segments.push({ left: gapRight, right: pRight });
    return segments;
  }

  private rectHitsPlank(cx: number, cy: number, halfW: number, halfH: number): boolean {
    const p = this.paddle;
    const pTop = p.y - p.height / 2;
    const pBottom = p.y + p.height / 2;
    if (cy + halfH < pTop || cy - halfH > pBottom) return false;
    for (const seg of this.getPlankSegments()) {
      if (cx + halfW >= seg.left && cx - halfW <= seg.right) return true;
    }
    return false;
  }

  private nextSurpriseInterval(): number {
    const r = Math.max(1, this.config.resistance);
    const base = Math.max(18, 52 - r * 6.5); // R1 ~46s, R3 ~33s, R5 ~20s
    return base * (0.9 + Math.random() * 0.2);
  }

  private ufoChargeDuration(): number {
    const r = Math.max(1, this.config.resistance);
    return Math.max(0.6, 0.95 - r * 0.07); // R1 0.88s, R3 0.74s, R5 0.60s
  }

  /**
   * The craft is cloaked while it approaches and charges: the ball passes
   * straight through and cannot hurt it, so the beam is decided by the dodge
   * alone. The hull only turns solid once the beam has locked.
   */
  private ufoIsSolid(u: Ufo): boolean {
    return u.phase === 'lift' && !u.cloaked;
  }

  private ballOverlapsUfo(u: Ufo): boolean {
    const closestX = Math.max(u.x - u.halfWidth, Math.min(this.ball.x, u.x + u.halfWidth));
    const closestY = Math.max(u.y - u.halfHeight, Math.min(this.ball.y, u.y + u.halfHeight));
    const dx = this.ball.x - closestX;
    const dy = this.ball.y - closestY;
    return dx * dx + dy * dy <= this.ball.radius * this.ball.radius;
  }

  private sharkTelegraphDuration(): number {
    const r = Math.max(1, this.config.resistance);
    return Math.max(0.8, 1.55 - r * 0.15); // R1 1.40s, R3 1.10s, R5 0.80s
  }

  /**
   * Starts a shark attack. The breach column is fixed at spawn time (aimed at
   * the plank with a little lead), which is what makes the bite dodgeable
   * during the telegraph.
   */
  public spawnShark(targetX?: number): Shark {
    const lead =
      Math.max(-1, Math.min(1, this.paddleVelocityX / PADDLE_KEY_SPEED)) * 28;
    const jitter = (Math.random() - 0.5) * 24;
    const raw = targetX ?? this.paddle.x + lead + jitter;
    const half = SHARK_BITE_WIDTH / 2;
    const x = Math.max(half + 8, Math.min(PLAYFIELD_WIDTH - half - 8, raw));
    // The fin enters from the nearer side so it stays readable
    const fromX = x < PLAYFIELD_WIDTH / 2 ? 10 : PLAYFIELD_WIDTH - 10;

    const shark: Shark = {
      id: this.nextEntityId++,
      x,
      fromX,
      width: SHARK_BITE_WIDTH,
      phase: 'telegraph',
      timer: 0,
      telegraphDuration: this.sharkTelegraphDuration(),
      breachDuration: SHARK_BREACH_TIME,
      retreatDuration: SHARK_RETREAT_TIME,
      biteApplied: false,
    };

    this.shark = shark;
    this.soundQueue.push({ type: 'sharkWarn' });
    return shark;
  }

  private updateShark(dt: number): void {
    const s = this.shark;
    if (s) {
      s.timer += dt;
      if (s.phase === 'telegraph') {
        if (s.timer >= s.telegraphDuration) {
          s.phase = 'breach';
          s.timer = 0;
          this.spawnParticles(s.x, PLAYFIELD_HEIGHT - 6, '#bae6fd', 16, 260);
        }
      } else if (s.phase === 'breach') {
        this.swallowDropsInColumn(s);
        if (!s.biteApplied && s.timer >= s.breachDuration * 0.5) {
          s.biteApplied = true;
          this.applySharkBite(s);
        }
        if (s.timer >= s.breachDuration) {
          s.phase = 'retreat';
          s.timer = 0;
        }
      } else if (s.timer >= s.retreatDuration) {
        this.shark = null;
      }
    }

    this.updateGap(dt);
  }

  /**
   * Fills the single surprise slot on its cooldown. Each surprise is a coin
   * flip between a shark and a UFO; attacks never stack and never open while
   * the ball is on its way down to the plank.
   */
  private updateSurpriseSpawns(dt: number): void {
    if (!this.config.enableSurprise || this.config.resistance <= 0) return;
    if (this.shark || this.ufo || this.paddle.gap) return;

    this.surpriseCooldown -= dt;
    if (this.surpriseCooldown > 0) return;

    // Fairness: don't open a warning right as the ball arrives at the plank
    if (this.ball.vy > 0 && this.ball.y > PLAYFIELD_HEIGHT * 0.5) {
      this.surpriseCooldown = 0.4;
      return;
    }

    this.surpriseCooldown = this.nextSurpriseInterval();
    // Even odds: one coin flip decides between a shark and a UFO
    if (Math.random() < 0.5) {
      this.spawnShark();
    } else {
      this.spawnUfo();
    }
  }

  /**
   * Starts a UFO attack. The craft slides in from the nearer side and hovers
   * over the plank's column; the column is fixed on spawn, so the plank can be
   * steered out from under the beam while it charges.
   */
  public spawnUfo(targetX?: number): Ufo {
    const lead =
      Math.max(-1, Math.min(1, this.paddleVelocityX / PADDLE_KEY_SPEED)) * 28;
    const jitter = (Math.random() - 0.5) * 24;
    const raw = targetX ?? this.paddle.x + lead + jitter;
    const x = Math.max(
      UFO_HALF_WIDTH + 8,
      Math.min(PLAYFIELD_WIDTH - UFO_HALF_WIDTH - 8, raw)
    );
    const fromX =
      x < PLAYFIELD_WIDTH / 2 ? -UFO_HALF_WIDTH - 12 : PLAYFIELD_WIDTH + UFO_HALF_WIDTH + 12;

    const ufo: Ufo = {
      id: this.nextEntityId++,
      x: fromX,
      y: UFO_HOVER_Y,
      fromX,
      toX: x,
      halfWidth: UFO_HALF_WIDTH,
      halfHeight: UFO_HALF_HEIGHT,
      beamHalfWidth: UFO_BEAM_HALF_WIDTH,
      phase: 'enter',
      timer: 0,
      enterDuration: UFO_ENTER_TIME,
      chargeDuration: this.ufoChargeDuration(),
      holdDuration: UFO_HOLD_TIME,
      retreatDuration: UFO_RETREAT_TIME,
      stunnedDuration: UFO_STUN_TIME,
      locked: false,
      cloaked: true,
      hits: 0,
    };

    this.ufo = ufo;
    return ufo;
  }

  private updateUfo(dt: number): void {
    const p = this.paddle;
    const u = this.ufo;

    if (u) {
      u.timer += dt;
      if (u.phase === 'enter') {
        const t = Math.min(1, u.timer / u.enterDuration);
        const eased = 1 - Math.pow(1 - t, 3);
        u.x = u.fromX + (u.toX - u.fromX) * eased;
        if (t >= 1) {
          u.phase = 'charge';
          u.timer = 0;
          this.soundQueue.push({ type: 'ufoWarn' });
        }
      } else if (u.phase === 'charge') {
        if (u.timer >= u.chargeDuration) {
          u.timer = 0;
          // The beam only catches a plank whose center is still in the column
          u.locked = Math.abs(p.x - u.x) <= u.beamHalfWidth;
          if (u.locked) {
            u.phase = 'lift';
            // The cloak only drops once the ball is clear of the hull
            u.cloaked = this.ballOverlapsUfo(u);
            this.soundQueue.push({ type: 'ufoBeam' });
            this.floatingTexts.push({
              x: p.x,
              y: p.y - p.height / 2 - 14,
              vy: -44,
              text: 'BEAMED!',
              color: '#6ee7b7',
              life: 1.0,
              maxLife: 1.0,
            });
          } else {
            u.phase = 'retreat';
            this.floatingTexts.push({
              x: u.x,
              y: u.y + u.halfHeight + 22,
              vy: -30,
              text: 'BEAM MISSED',
              color: '#94a3b8',
              life: 0.9,
              maxLife: 0.9,
            });
          }
        }
      } else if (u.phase === 'lift') {
        if (u.cloaked && !this.ballOverlapsUfo(u)) u.cloaked = false;
        if (u.timer >= u.holdDuration) {
          u.phase = 'retreat';
          u.timer = 0;
        }
      } else if (u.phase === 'retreat') {
        const t = Math.min(1, u.timer / u.retreatDuration);
        u.x = u.toX + (u.fromX - u.toX) * (t * t);
        if (t >= 1) this.ufo = null;
      } else {
        // Stunned: the craft drifts upward and away
        u.y -= 90 * dt;
        if (u.timer >= u.stunnedDuration) this.ufo = null;
      }
    }

    // The plank rides the beam up, and sinks back once it lets go
    const beaming = u !== null && u.phase === 'lift' && u.locked;
    const target = beaming ? UFO_LIFT_HEIGHT : 0;
    if (p.lift < target) {
      p.lift = Math.min(target, p.lift + UFO_LIFT_SPEED * dt);
    } else if (p.lift > target) {
      p.lift = Math.max(target, p.lift - UFO_LOWER_SPEED * dt);
    }
    p.y = PADDLE_Y - p.lift;
  }

  /**
   * A ball hit on the solid hull. The first hit only cracks it, so the beam
   * holds; a second hit stuns the craft, which breaks the beam and knocks out
   * a repair capsule.
   */
  private hitUfo(u: Ufo): void {
    u.hits += 1;
    this.spawnParticles(u.x, u.y, '#fde047', 12, 220);

    if (u.hits < UFO_HULL_HP) {
      this.soundQueue.push({ type: 'ufoCrack' });
      this.floatingTexts.push({
        x: u.x,
        y: u.y - u.halfHeight - 12,
        vy: -40,
        text: 'HULL CRACKED',
        color: '#fde047',
        life: 0.9,
        maxLife: 0.9,
      });
      return;
    }

    u.phase = 'stunned';
    u.timer = 0;

    const bonus = Math.round(UFO_STUN_BONUS * this.multiplier);
    this.score += bonus;
    this.soundQueue.push({ type: 'ufoHit' });
    this.triggerShake(0.2, 6);
    this.spawnParticles(u.x, u.y, '#a7f3d0', 22, 260);
    this.floatingTexts.push({
      x: u.x,
      y: u.y - u.halfHeight - 12,
      vy: -44,
      text: `UFO STUNNED +${bonus}`,
      color: '#6ee7b7',
      life: 1.1,
      maxLife: 1.1,
    });

    this.capsules.push({
      id: this.nextEntityId++,
      x: u.x,
      y: u.y + u.halfHeight + 6,
      vy: 130 + this.config.resistance * 10,
      width: 34,
      height: 16,
      pulse: 0,
    });
  }

  private applySharkBite(s: Shark): void {
    const p = this.paddle;
    const pLeft = p.x - p.width / 2;
    const pRight = p.x + p.width / 2;
    const pTop = p.y - p.height / 2;
    const overlapLeft = Math.max(pLeft, s.x - s.width / 2);
    const overlapRight = Math.min(pRight, s.x + s.width / 2);
    const overlap = overlapRight - overlapLeft;

    if (overlap <= 0) {
      // Clean dodge: the shark breaks the surface and misses
      this.soundQueue.push({ type: 'sharkMiss' });
      this.spawnParticles(s.x, PLAYFIELD_HEIGHT - 8, '#bae6fd', 14, 220);
      return;
    }

    const clipsLeft = overlapLeft <= pLeft + 0.5;
    const clipsRight = overlapRight >= pRight - 0.5;

    this.soundQueue.push({ type: 'sharkBite' });
    this.triggerShake(0.22, 7);
    p.damageFlash = 1;
    this.spawnParticles((overlapLeft + overlapRight) / 2, pTop, '#fb7185', 18, 260);

    if (!clipsLeft && !clipsRight) {
      // Full bite: the plank survives as two pieces around a hole
      p.gap = {
        offset: (overlapLeft + overlapRight) / 2 - p.x,
        width: overlap,
        timer: PLANK_GAP_DURATION,
        duration: PLANK_GAP_DURATION,
      };
      this.floatingTexts.push({
        x: (overlapLeft + overlapRight) / 2,
        y: pTop - 34, // above the re-knit countdown drawn just over the hole
        vy: -46,
        text: 'PLANK SPLIT!',
        color: '#fb7185',
        life: 1.1,
        maxLife: 1.1,
      });
      return;
    }

    // Edge clip: the plank is only trimmed, never below the safe minimum
    const oldWidth = p.width;
    const newWidth = Math.max(p.minWidth, oldWidth - overlap);
    if (clipsLeft && !clipsRight) {
      p.x = pRight - newWidth / 2; // keep the surviving right end in place
    } else if (clipsRight && !clipsLeft) {
      p.x = pLeft + newWidth / 2; // keep the surviving left end in place
    }
    p.width = newWidth;

    this.floatingTexts.push({
      x: p.x,
      y: pTop - 12,
      vy: -46,
      text: newWidth < oldWidth ? `PADDLE -${oldWidth - newWidth}px` : 'MIN WIDTH!',
      color: '#fb7185',
      life: 1.1,
      maxLife: 1.1,
    });
  }

  /** A breaching shark swallows debris and capsules in its column. */
  private swallowDropsInColumn(s: Shark): void {
    const half = s.width / 2 + 4;
    const minY = PLAYFIELD_HEIGHT - 110;

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      if (d.y >= minY && Math.abs(d.x - s.x) <= half) {
        this.debris.splice(i, 1);
        this.spawnParticles(d.x, d.y, '#bae6fd', 6, 120);
      }
    }
    for (let i = this.capsules.length - 1; i >= 0; i--) {
      const c = this.capsules[i];
      if (c.y >= minY && Math.abs(c.x - s.x) <= half) {
        this.capsules.splice(i, 1);
        this.spawnParticles(c.x, c.y, '#bae6fd', 6, 120);
      }
    }
  }

  private updateGap(dt: number): void {
    const gap = this.paddle.gap;
    if (!gap) return;
    gap.timer -= dt;
    if (gap.timer <= 0) this.healGap(true);
  }

  private healGap(announce: boolean): void {
    if (!this.paddle.gap) return;
    this.paddle.gap = null;
    this.paddle.repairFlash = 1;
    this.soundQueue.push({ type: 'gapHeal' });
    if (!announce) return;

    this.floatingTexts.push({
      x: this.paddle.x,
      y: this.paddle.y - this.paddle.height / 2 - 12,
      vy: -45,
      text: 'PLANK RE-KNIT',
      color: '#2dd4bf',
      life: 1.0,
      maxLife: 1.0,
    });
  }

  private nextRegenInterval(): number {
    const r = Math.max(1, this.config.resistance);
    // R1: ~9.5s, R3: ~5.5s, R5: ~2.8s
    const base = Math.max(2.4, 11.2 - r * 1.7);
    return base * (0.85 + Math.random() * 0.3);
  }

  private updateRegeneration(dt: number): void {
    if (!this.config.enableRegen || this.config.resistance <= 0) return;

    // Advance active telegraphing bricks
    for (const b of this.bricks) {
      if (!b.alive && b.regenerating) {
        b.regenTimer += dt;
        if (b.regenTimer >= b.regenDuration) {
          // Fairness safeguard: do not materialize directly on top of the ball
          if (!this.ballOverlapsBrick(b, 8)) {
            b.alive = true;
            b.regenerating = false;
            b.regenTimer = 0;
            b.hp = 1;
            b.maxHp = 1;
            b.hitFlash = 0.8;
            this.soundQueue.push({ type: 'regen' });
            this.spawnParticles(b.x + b.width / 2, b.y + b.height / 2, '#a855f7', 10, 140);
          }
        }
      }
    }

    // Trigger a new dead cell to start regenerating
    this.regenCooldown -= dt;
    if (this.regenCooldown <= 0) {
      this.regenCooldown = this.nextRegenInterval();

      // Only regenerate if there are dead cells AND at least 1 alive brick (so winning stays clean)
      const aliveCount = this.getAliveBrickCount();
      if (aliveCount <= 0) return;

      const deadCandidates = this.bricks.filter(
        (b) => !b.alive && !b.regenerating && !this.isCellOccupiedByAliveOrShifting(b.row, b.col)
      );

      if (deadCandidates.length > 0) {
        const pick = deadCandidates[Math.floor(Math.random() * deadCandidates.length)];
        pick.x = this.cellX(pick.col);
        pick.y = this.cellY(pick.row);
        pick.regenerating = true;
        pick.regenTimer = 0;
        pick.regenDuration = Math.max(1.5, 2.5 - this.config.resistance * 0.16);
      }
    }
  }

  private nextShiftInterval(): number {
    const r = Math.max(1, this.config.resistance);
    const base = Math.max(2.2, 8.8 - r * 1.3);
    return base * (0.85 + Math.random() * 0.3);
  }

  private updateShifting(dt: number): void {
    if (!this.config.enableArmorShift || this.config.resistance <= 0) return;

    // Advance active shifts
    for (const b of this.bricks) {
      if (!b.alive || b.shiftTargetCol === null) continue;

      if (b.shiftDelay > 0) {
        b.shiftDelay -= dt;
        if (b.shiftDelay <= 0) {
          this.soundQueue.push({ type: 'shift' });
        }
      } else {
        b.shiftProgress += dt * 3.8; // ~0.26s crisp slide
        const t = Math.min(1, b.shiftProgress);
        const eased = 1 - Math.pow(1 - t, 3);
        b.x = b.shiftFromX + (b.shiftToX - b.shiftFromX) * eased;

        if (t >= 1) {
          // Swap logical cell coordinates with the dead brick that owned targetCol
          const oldCol = b.col;
          const newCol = b.shiftTargetCol;
          const displaced = this.bricks.find(
            (other) => other !== b && other.row === b.row && other.col === newCol
          );
          b.col = newCol;
          b.x = this.cellX(newCol);
          b.shiftTargetCol = null;
          b.shiftProgress = 0;

          if (displaced && !displaced.alive) {
            displaced.col = oldCol;
            displaced.x = this.cellX(oldCol);
          }
        }
      }
    }

    // Schedule a new shift
    this.shiftCooldown -= dt;
    if (this.shiftCooldown <= 0) {
      this.shiftCooldown = this.nextShiftInterval();

      const shiftable: Array<{ brick: Brick; targetCol: number }> = [];
      for (const b of this.bricks) {
        if (!b.alive || b.shiftTargetCol !== null) continue;
        const leftCol = b.col - 1;
        const rightCol = b.col + 1;

        if (leftCol >= 0 && this.isCellEmptyForShift(b.row, leftCol)) {
          shiftable.push({ brick: b, targetCol: leftCol });
        }
        if (rightCol < COLS && this.isCellEmptyForShift(b.row, rightCol)) {
          shiftable.push({ brick: b, targetCol: rightCol });
        }
      }

      if (shiftable.length > 0) {
        const chosen = shiftable[Math.floor(Math.random() * shiftable.length)];
        chosen.brick.shiftTargetCol = chosen.targetCol;
        chosen.brick.shiftFromX = chosen.brick.x;
        chosen.brick.shiftToX = this.cellX(chosen.targetCol);
        chosen.brick.shiftDelay = 0.65; // telegraph warning before sliding
        chosen.brick.shiftProgress = 0;
      }
    }
  }

  private isCellEmptyForShift(row: number, col: number): boolean {
    for (const b of this.bricks) {
      if (b.row !== row) continue;
      if (b.alive && (b.col === col || b.shiftTargetCol === col)) return false;
      if (!b.alive && b.regenerating && b.col === col) return false;
    }
    return true;
  }

  private isCellOccupiedByAliveOrShifting(row: number, col: number): boolean {
    for (const b of this.bricks) {
      if (b.row !== row) continue;
      if (b.alive && (b.col === col || b.shiftTargetCol === col)) return true;
    }
    return false;
  }

  private ballOverlapsBrick(brick: Brick, pad: number): boolean {
    return (
      this.ball.x + this.ball.radius + pad >= brick.x &&
      this.ball.x - this.ball.radius - pad <= brick.x + brick.width &&
      this.ball.y + this.ball.radius + pad >= brick.y &&
      this.ball.y - this.ball.radius - pad <= brick.y + brick.height
    );
  }

  private handleLifeLost(): void {
    this.lives -= 1;
    this.combo = 0;
    this.debris = [];
    this.capsules = [];
    // A fresh serve starts with a whole plank, resting on the waterline
    this.paddle.gap = null;
    this.paddle.lift = 0;
    this.paddle.y = PADDLE_Y;
    this.shark = null;
    this.ufo = null;
    this.triggerShake(0.28, 8);

    if (this.lives <= 0) {
      this.phase = 'lost';
      this.soundQueue.push({ type: 'gameOver' });
      return;
    }

    this.soundQueue.push({ type: 'lifeLost' });
    // Keep remaining bricks, score, and current ball speed; reset ball to paddle
    this.ball.vx = 0;
    this.ball.vy = 0;
    this.ball.trail = [];
    this.ball.x = this.paddle.x;
    this.ball.y = this.paddle.y - this.paddle.height / 2 - this.ball.radius - 2;
    this.phase = 'ready';
  }

  private checkWinCondition(): void {
    if (this.phase !== 'playing') return;
    if (this.getAliveBrickCount() === 0) {
      // Cancel any mid-telegraph regens once the board is cleared!
      for (const b of this.bricks) {
        b.regenerating = false;
      }
      this.phase = 'won';
      // Victory time + remaining lives bonus
      const lifeBonus = Math.round(this.lives * 500 * this.multiplier);
      this.score += lifeBonus;
      this.soundQueue.push({ type: 'victory' });
      this.spawnParticles(PLAYFIELD_WIDTH / 2, PLAYFIELD_HEIGHT / 3, '#38bdf8', 36, 320);
      this.spawnParticles(PLAYFIELD_WIDTH / 2, PLAYFIELD_HEIGHT / 3, '#2dd4bf', 28, 280);
    }
  }

  private triggerShake(duration: number, magnitude: number): void {
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeMagnitude = Math.max(this.shakeMagnitude, magnitude);
  }

  private spawnParticles(x: number, y: number, color: string, count: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.75);
      const life = 0.25 + Math.random() * 0.35;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 30,
        size: 2 + Math.random() * 3,
        color,
        life,
        maxLife: life,
      });
    }
  }

  public getRowColor(row: number): string {
    const palette = [
      '#f43f5e', // Rose
      '#fb923c', // Orange
      '#facc15', // Amber/Yellow
      '#4ade80', // Emerald
      '#2dd4bf', // Teal
      '#38bdf8', // Sky
      '#a855f7', // Violet
    ];
    return palette[row % palette.length];
  }
}
