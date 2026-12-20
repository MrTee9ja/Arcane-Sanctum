import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ENEMY_SPAWN_POINTS,
  PLAYER_SPAWN,
  WALL_THICKNESS,
  createArenaBraziers,
  createArenaObstacles,
} from './arena';
import { SoundEffects } from './audio';
import { ParticlePool } from './particles';
import {
  circleIntersectsCircle,
  clamp,
  clampDeltaTime,
  computeEnemySteering,
  distance,
  normalizeVec,
  pickSafeSpawnPoint,
  resolveCircleObstacles,
  segmentIntersectsAABB,
} from './physics';
import {
  ENEMY_STATS,
  MAX_WAVES,
  PLAYER_CONFIG,
  SPELL_CONFIG,
  applyDamageToPlayer,
  buildWaveQueue,
  calculateKillScore,
  getWaveConfig,
  loadBestScore,
  saveBestScore,
} from './rules';
import type {
  Brazier,
  DashGhost,
  Enemy,
  EnemyKind,
  FloatingText,
  GamePhase,
  HudSnapshot,
  Obstacle,
  Player,
  Projectile,
  SpawnTelegraph,
} from './types';

const INK_COLOR = '#11121a';

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  color: string;
}

export class ArcaneGameEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly floorCanvas: HTMLCanvasElement;
  private readonly warmGlowCanvas: HTMLCanvasElement;
  private readonly arcaneGlowCanvas: HTMLCanvasElement;
  private readonly onHudChange: (snapshot: HudSnapshot) => void;

  private readonly particles = new ParticlePool(360);
  private readonly sfx = new SoundEffects();

  private phase: GamePhase = 'title';
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private worldTime = 0;
  private elapsedSeconds = 0;
  private hudEmitTimer = 0;
  private lastEmittedPhase: GamePhase | null = null;
  private needsStaticRedraw = true;

  // Juice timers (run in real dt even during hitstop)
  private hitstopTimer = 0;
  private cameraTrauma = 0;
  private camOffsetX = 0;
  private camOffsetY = 0;
  private screenFlashAlpha = 0;

  // Viewport transform (world -> canvas CSS pixels)
  private viewWidth = 1280;
  private viewHeight = 800;
  private viewScale = 1;
  private viewOriginX = 0;
  private viewOriginY = 0;
  private dpr = 1;
  private resizeObserver: ResizeObserver | null = null;

  // World entities
  private obstacles: Obstacle[] = [];
  private braziers: Brazier[] = [];
  private player!: Player;
  private enemies: Enemy[] = [];
  private telegraphs: SpawnTelegraph[] = [];
  private projectiles: Projectile[] = [];
  private floatingTexts: FloatingText[] = [];
  private dashGhosts: DashGhost[] = [];
  private ambientMotes: AmbientMote[] = [];

  // Progression
  private nextId = 1;
  private score = 0;
  private bestScore = 0;
  private kills = 0;
  private damageTaken = 0;
  private wave = 1;
  private waveQueue: EnemyKind[] = [];
  private spawnTimer = 0;
  private spawnCursor = 0;
  private waveBanner: string | null = null;
  private waveBannerTimer = 0;
  private waveTransitionTimer = 0;
  private defeatDelayTimer = 0;

  // Unified input state
  private readonly keysHeld = new Set<string>();
  private mouseDown = false;
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private mouseWorldX = PLAYER_SPAWN.x + 120;
  private mouseWorldY = PLAYER_SPAWN.y;
  private pointerActive = false;

  constructor(canvas: HTMLCanvasElement, onHudChange: (snapshot: HudSnapshot) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = context;
    this.onHudChange = onHudChange;
    this.floorCanvas = document.createElement('canvas');
    this.floorCanvas.width = ARENA_WIDTH;
    this.floorCanvas.height = ARENA_HEIGHT;

    this.warmGlowCanvas = this.createGlowSprite(128, '251, 146, 60', '245, 158, 11');
    this.arcaneGlowCanvas = this.createGlowSprite(64, '72, 229, 255', '139, 92, 246');

    this.bestScore = loadBestScore();
    this.bakeFloorTexture();
    this.initAmbientMotes();
    this.resetWorld();
    this.attachListeners();
    this.updateViewportSize();
    this.syncBodyState();
    this.emitHud(true);
  }

  startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const dt = clampDeltaTime(rawDt);

      this.update(dt);
      this.render();

      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  destroy(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.detachListeners();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  startNewGame(silentBoot = false): void {
    if (!silentBoot) {
      this.sfx.unlock();
    }
    this.clearHeldInputs();
    this.resetWorld();
    this.phase = 'playing';
    this.needsStaticRedraw = true;
    this.syncBodyState();
    this.triggerWaveBanner(`Wave 1 · Begin`);
    this.emitHud(true);
  }

  resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.clearHeldInputs();
    this.phase = 'playing';
    this.needsStaticRedraw = true;
    this.syncBodyState();
    this.emitHud(true);
  }

  pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.clearHeldInputs();
    this.phase = 'paused';
    this.needsStaticRedraw = true;
    this.syncBodyState();
    this.emitHud(true);
  }

  returnToTitle(): void {
    this.clearHeldInputs();
    this.resetWorld();
    this.phase = 'title';
    this.needsStaticRedraw = true;
    this.syncBodyState();
    this.emitHud(true);
  }

  toggleMute(): void {
    this.sfx.toggleMute();
    if (!this.sfx.isMuted()) {
      this.sfx.unlock();
    }
    this.emitHud(true);
  }

  getPhase(): GamePhase {
    return this.phase;
  }

  private syncBodyState(): void {
    const bodyState =
      this.phase === 'victory' ? 'gameover' : this.phase;
    document.body.dataset.state = bodyState;
  }

  private resetWorld(): void {
    this.obstacles = createArenaObstacles();
    this.braziers = createArenaBraziers();
    this.enemies = [];
    this.telegraphs = [];
    this.projectiles = [];
    this.floatingTexts = [];
    this.dashGhosts = [];
    this.particles.clear();

    this.player = {
      x: PLAYER_SPAWN.x,
      y: PLAYER_SPAWN.y,
      vx: 0,
      vy: 0,
      radius: PLAYER_CONFIG.radius,
      aimAngle: 0,
      hp: PLAYER_CONFIG.maxHp,
      maxHp: PLAYER_CONFIG.maxHp,
      invulnTimer: 0,
      hitFlash: 0,
      castCooldown: 0,
      castMaxCooldown: SPELL_CONFIG.cooldown,
      castBufferTimer: 0,
      castRecoil: 0,
      dashCooldown: 0,
      dashMaxCooldown: PLAYER_CONFIG.dashCooldown,
      dashTimer: 0,
      dashDirX: 1,
      dashDirY: 0,
      dashBufferTimer: 0,
      walkDistance: 0,
      squashX: 1,
      squashY: 1,
      hatLagX: 0,
      hatLagY: 0,
      ghostHp: PLAYER_CONFIG.maxHp,
      wandGlow: 0,
    };

    this.nextId = 1;
    this.score = 0;
    this.kills = 0;
    this.damageTaken = 0;
    this.elapsedSeconds = 0;
    this.hitstopTimer = 0;
    this.cameraTrauma = 0;
    this.camOffsetX = 0;
    this.camOffsetY = 0;
    this.screenFlashAlpha = 0;
    this.defeatDelayTimer = 0;
    this.waveBanner = null;
    this.waveBannerTimer = 0;
    this.waveTransitionTimer = 0;
    this.spawnCursor = 0;

    this.beginWave(1);
  }

  private beginWave(waveNum: number): void {
    this.wave = waveNum;
    const cfg = getWaveConfig(waveNum);
    this.waveQueue = buildWaveQueue(cfg);
    this.spawnTimer = 0.45;
  }

  private triggerWaveBanner(text: string): void {
    this.waveBanner = text;
    this.waveBannerTimer = 1.9;
    this.emitHud(true);
  }

  private initAmbientMotes(): void {
    this.ambientMotes = [];
    for (let i = 0; i < 28; i++) {
      const warm = i % 3 === 0;
      this.ambientMotes.push({
        x: WALL_THICKNESS + Math.random() * (ARENA_WIDTH - WALL_THICKNESS * 2),
        y: WALL_THICKNESS + Math.random() * (ARENA_HEIGHT - WALL_THICKNESS * 2),
        vx: (Math.random() - 0.5) * 14,
        vy: -8 - Math.random() * 14,
        size: 1.4 + Math.random() * 2.1,
        alpha: 0.25 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
        color: warm ? '#fbbf24' : '#7dd3fc',
      });
    }
  }

  private clearHeldInputs(): void {
    this.keysHeld.clear();
    this.mouseDown = false;
  }

  private screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    return {
      x: (localX - this.viewOriginX) / this.viewScale - this.camOffsetX,
      y: (localY - this.viewOriginY) / this.viewScale - this.camOffsetY,
    };
  }

  private updateViewportSize = (): void => {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.viewWidth = Math.max(320, rect.width);
    this.viewHeight = Math.max(240, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(this.viewWidth * this.dpr);
    this.canvas.height = Math.round(this.viewHeight * this.dpr);

    const scaleX = this.viewWidth / ARENA_WIDTH;
    const scaleY = this.viewHeight / ARENA_HEIGHT;
    this.viewScale = Math.min(scaleX, scaleY);

    // On narrow portrait screens, zoom slightly closer to the wizard so gameplay stays crisp.
    if (this.viewWidth < 600) {
      this.viewScale = Math.max(this.viewScale, Math.min(scaleX * 1.45, 0.85));
    }

    this.recomputeCameraOrigin();
    this.needsStaticRedraw = true;
  };

  private recomputeCameraOrigin(): void {
    const scaledW = ARENA_WIDTH * this.viewScale;
    const scaledH = ARENA_HEIGHT * this.viewScale;

    if (scaledW >= this.viewWidth - 2 && this.viewWidth < 600 && this.player) {
      const targetX = this.viewWidth / 2 - this.player.x * this.viewScale;
      const minOriginX = this.viewWidth - scaledW;
      this.viewOriginX = clamp(targetX, minOriginX, 0);
    } else {
      this.viewOriginX = (this.viewWidth - scaledW) / 2;
    }

    if (scaledH >= this.viewHeight - 2 && this.viewWidth < 600 && this.player) {
      const targetY = this.viewHeight / 2 - this.player.y * this.viewScale;
      const minOriginY = this.viewHeight - scaledH;
      this.viewOriginY = clamp(targetY, minOriginY, 0);
    } else {
      this.viewOriginY = (this.viewHeight - scaledH) / 2;
    }
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const code = e.code;
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code) &&
      (this.phase === 'playing' || this.phase === 'title')
    ) {
      e.preventDefault();
    }

    if (this.phase === 'title') {
      if ((code === 'Enter' || code === 'Space') && !e.repeat) {
        this.startNewGame();
      }
      return;
    }

    if (code === 'KeyM' && !e.repeat) {
      this.toggleMute();
      return;
    }

    if ((code === 'Escape' || code === 'KeyP') && !e.repeat) {
      if (this.phase === 'playing') {
        this.pauseGame();
      } else if (this.phase === 'paused') {
        this.resumeGame();
      }
      return;
    }

    if (code === 'KeyR' && !e.repeat) {
      if (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'gameover' || this.phase === 'victory') {
        this.startNewGame();
      }
      return;
    }

    if (this.phase !== 'playing') return;

    this.sfx.unlock();

    if (code === 'Space' && !e.repeat) {
      this.player.castBufferTimer = SPELL_CONFIG.bufferWindow;
    }

    if ((code === 'ShiftLeft' || code === 'ShiftRight') && !e.repeat) {
      this.player.dashBufferTimer = PLAYER_CONFIG.dashBufferWindow;
    }

    this.keysHeld.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysHeld.delete(e.code);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    this.mouseScreenX = e.clientX;
    this.mouseScreenY = e.clientY;
    this.pointerActive = true;
    const world = this.screenToWorld(e.clientX, e.clientY);
    this.mouseWorldX = world.x;
    this.mouseWorldY = world.y;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    this.sfx.unlock();
    this.handlePointerMove(e);

    if (e.button === 2) {
      this.player.dashBufferTimer = PLAYER_CONFIG.dashBufferWindow;
      return;
    }
    if (e.button === 0) {
      this.mouseDown = true;
      this.player.castBufferTimer = SPELL_CONFIG.bufferWindow;
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 0) {
      this.mouseDown = false;
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.phase === 'playing') {
      e.preventDefault();
    }
  };

  private handleBlur = (): void => {
    this.clearHeldInputs();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearHeldInputs();
    }
  };

  private attachListeners(): void {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);

    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(this.updateViewportSize);
      this.resizeObserver.observe(this.canvas.parentElement);
    } else {
      window.addEventListener('resize', this.updateViewportSize);
    }
  }

  private detachListeners(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('resize', this.updateViewportSize);
  }

  private update(dt: number): void {
    this.worldTime += dt;

    // Gentle ambient sparks & dust motes on all non-paused frames
    if (this.phase !== 'paused') {
      this.updateAmbientMotes(dt);
      this.updateBrazierSparks(dt);
    }

    // Real-dt visual feedback (hitstop decay, camera shake, flashes)
    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.4);
    const shakeMag = this.cameraTrauma * this.cameraTrauma * 11;
    this.camOffsetX = shakeMag > 0.1 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    this.camOffsetY = shakeMag > 0.1 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - dt * 3.8);

    if (this.phase !== 'playing') {
      if (this.phase === 'title' || this.phase === 'victory') {
        this.particles.update(dt * 0.65);
      }
      return;
    }

    if (this.defeatDelayTimer > 0) {
      this.defeatDelayTimer -= dt;
      this.particles.update(dt);
      this.updateFloatingTexts(dt);
      if (this.defeatDelayTimer <= 0) {
        this.bestScore = saveBestScore(this.score);
        this.phase = 'gameover';
        this.needsStaticRedraw = true;
        this.syncBodyState();
        this.emitHud(true);
      }
      return;
    }

    // Hitstop freezes sim physics while particles/shake stay crisp
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      return;
    }

    this.elapsedSeconds += dt;

    if (this.waveBannerTimer > 0) {
      this.waveBannerTimer -= dt;
      if (this.waveBannerTimer <= 0) {
        this.waveBanner = null;
        this.emitHud(true);
      }
    }

    // Keep pointer world coordinates fresh during camera shake/mobile pan
    if (this.pointerActive) {
      const world = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
      this.mouseWorldX = world.x;
      this.mouseWorldY = world.y;
    }

    this.updatePlayer(dt);
    this.updateWaveSpawner(dt);
    this.updateTelegraphs(dt);
    this.updateProjectiles(dt);
    this.updateEnemies(dt);
    this.updateObstacles(dt);
    this.updateDashGhosts(dt);
    this.particles.update(dt);
    this.updateFloatingTexts(dt);
    this.recomputeCameraOrigin();

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.08) {
      this.hudEmitTimer = 0;
      this.emitHud(false);
    }
  }

  private updateAmbientMotes(dt: number): void {
    for (let i = 0; i < this.ambientMotes.length; i++) {
      const m = this.ambientMotes[i];
      m.x += (m.vx + Math.sin(this.worldTime * 0.9 + m.phase) * 8) * dt;
      m.y += m.vy * dt;
      if (m.y < WALL_THICKNESS) {
        m.y = ARENA_HEIGHT - WALL_THICKNESS;
        m.x = WALL_THICKNESS + Math.random() * (ARENA_WIDTH - WALL_THICKNESS * 2);
      }
      if (m.x < WALL_THICKNESS) m.x = ARENA_WIDTH - WALL_THICKNESS;
      if (m.x > ARENA_WIDTH - WALL_THICKNESS) m.x = WALL_THICKNESS;
    }
  }

  private updateBrazierSparks(dt: number): void {
    if (Math.random() > dt * 14) return;
    const b = this.braziers[Math.floor(Math.random() * this.braziers.length)];
    if (!b) return;
    this.particles.spawn({
      x: b.x + (Math.random() - 0.5) * 14,
      y: b.y - 12 + (Math.random() - 0.5) * 8,
      vx: (Math.random() - 0.5) * 26,
      vy: -32 - Math.random() * 44,
      size: 2.2 + Math.random() * 1.8,
      endSize: 0,
      maxLife: 0.45 + Math.random() * 0.35,
      color: Math.random() < 0.5 ? '#fbbf24' : '#fb923c',
      drag: 1.5,
      additive: true,
      shape: 'circle',
    });
  }

  private updatePlayer(dt: number): void {
    const p = this.player;

    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.castCooldown = Math.max(0, p.castCooldown - dt);
    p.castBufferTimer = Math.max(0, p.castBufferTimer - dt);
    p.castRecoil = Math.max(0, p.castRecoil - dt * 8);
    p.dashCooldown = Math.max(0, p.dashCooldown - dt);
    p.dashBufferTimer = Math.max(0, p.dashBufferTimer - dt);
    p.wandGlow = Math.max(0, p.wandGlow - dt * 3.5);

    // Trailing ghost health bar settles smoothly behind actual HP
    if (p.ghostHp > p.hp) {
      p.ghostHp = Math.max(p.hp, p.ghostHp - dt * 1.4);
    } else {
      p.ghostHp = p.hp;
    }

    // Gather directional input
    let ix = 0;
    let iy = 0;
    if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) iy -= 1;
    if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) iy += 1;
    if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) ix -= 1;
    if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) ix += 1;

    const inputDir = normalizeVec(ix, iy);

    // Aim toward mouse cursor (or movement direction if pointer has never moved)
    if (this.pointerActive) {
      p.aimAngle = Math.atan2(this.mouseWorldY - p.y, this.mouseWorldX - p.x);
    } else if (inputDir.x !== 0 || inputDir.y !== 0) {
      p.aimAngle = Math.atan2(inputDir.y, inputDir.x);
    }

    // Buffered Dash trigger
    if (p.dashBufferTimer > 0 && p.dashCooldown <= 0 && p.dashTimer <= 0) {
      p.dashBufferTimer = 0;
      p.dashTimer = PLAYER_CONFIG.dashDuration;
      p.dashCooldown = PLAYER_CONFIG.dashCooldown;
      p.invulnTimer = Math.max(p.invulnTimer, PLAYER_CONFIG.dashDuration + 0.06);

      if (inputDir.x !== 0 || inputDir.y !== 0) {
        p.dashDirX = inputDir.x;
        p.dashDirY = inputDir.y;
      } else {
        p.dashDirX = Math.cos(p.aimAngle);
        p.dashDirY = Math.sin(p.aimAngle);
      }

      p.squashX = 1.24;
      p.squashY = 0.78;
      this.sfx.playDash();
      this.particles.burst(p.x, p.y, 10, {
        colors: ['#48e5ff', '#a78bfa', '#e0f2fe'],
        speedMin: 60,
        speedMax: 165,
        sizeMin: 2.5,
        sizeMax: 5.5,
        lifeMin: 0.22,
        lifeMax: 0.4,
        additive: true,
        shape: 'spark',
        baseAngle: Math.atan2(-p.dashDirY, -p.dashDirX),
        spread: Math.PI * 0.9,
      });
    }

    if (p.dashTimer > 0) {
      p.dashTimer -= dt;
      p.vx = p.dashDirX * PLAYER_CONFIG.dashSpeed;
      p.vy = p.dashDirY * PLAYER_CONFIG.dashSpeed;

      this.dashGhosts.push({
        x: p.x,
        y: p.y,
        life: 0.22,
        maxLife: 0.22,
        aimAngle: p.aimAngle,
      });
    } else {
      const targetVx = inputDir.x * PLAYER_CONFIG.moveSpeed;
      const targetVy = inputDir.y * PLAYER_CONFIG.moveSpeed;
      const blend = 1 - Math.exp(-(inputDir.x !== 0 || inputDir.y !== 0 ? PLAYER_CONFIG.accel : PLAYER_CONFIG.drag) * dt);
      p.vx += (targetVx - p.vx) * blend;
      p.vy += (targetVy - p.vy) * blend;
    }

    const prevX = p.x;
    const prevY = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Resolve sliding collisions against walls, pillars, barricades, and crates
    const resolved = resolveCircleObstacles(p.x, p.y, p.radius, this.obstacles);
    p.x = resolved.x;
    p.y = resolved.y;

    // Keep player inside outer playable rectangle defensively
    p.x = clamp(p.x, WALL_THICKNESS + p.radius, ARENA_WIDTH - WALL_THICKNESS - p.radius);
    p.y = clamp(p.y, WALL_THICKNESS + p.radius, ARENA_HEIGHT - WALL_THICKNESS - p.radius);

    const moved = Math.hypot(p.x - prevX, p.y - prevY);
    p.walkDistance += moved;

    // Secondary motion: floppy hat tip lags gently behind player velocity
    const targetLagX = clamp(-p.vx * 0.032, -9, 9);
    const targetLagY = clamp(-p.vy * 0.032, -9, 9);
    p.hatLagX += (targetLagX - p.hatLagX) * (1 - Math.exp(-12 * dt));
    p.hatLagY += (targetLagY - p.hatLagY) * (1 - Math.exp(-12 * dt));

    // Recover squash/stretch exponentially
    const squashRecover = 1 - Math.exp(-14 * dt);
    p.squashX += (1 - p.squashX) * squashRecover;
    p.squashY += (1 - p.squashY) * squashRecover;

    // Held or buffered Arcane Bolt cast
    const wantsCast = this.mouseDown || this.keysHeld.has('Space') || p.castBufferTimer > 0;
    if (wantsCast && p.castCooldown <= 0 && p.dashTimer <= 0) {
      this.castArcaneBolt();
    }
  }

  private castArcaneBolt(): void {
    const p = this.player;
    p.castCooldown = p.castMaxCooldown;
    p.castBufferTimer = 0;
    p.castRecoil = 1;
    p.wandGlow = 1;
    p.squashX = 1.09;
    p.squashY = 0.92;

    const dirX = Math.cos(p.aimAngle);
    const dirY = Math.sin(p.aimAngle);
    const muzzleDist = 32;
    const mx = p.x + dirX * muzzleDist;
    const my = p.y - 6 + dirY * muzzleDist;

    this.projectiles.push({
      id: this.nextId++,
      x: mx,
      y: my,
      prevX: p.x + dirX * 14,
      prevY: p.y - 6 + dirY * 14,
      vx: dirX * SPELL_CONFIG.speed,
      vy: dirY * SPELL_CONFIG.speed,
      radius: SPELL_CONFIG.radius,
      damage: SPELL_CONFIG.damage,
      knockback: SPELL_CONFIG.knockback,
      life: SPELL_CONFIG.maxLife,
      maxLife: SPELL_CONFIG.maxLife,
      trail: [{ x: mx, y: my }],
    });

    // Subtle wand muzzle ring + directional arcane sparks
    this.particles.spawn({
      x: mx,
      y: my,
      vx: dirX * 18,
      vy: dirY * 18,
      size: 5,
      endSize: 18,
      maxLife: 0.16,
      color: '#67e8f9',
      drag: 6,
      additive: true,
      shape: 'ring',
    });

    this.particles.burst(mx, my, 6, {
      colors: ['#ffffff', '#48e5ff', '#a78bfa'],
      speedMin: 60,
      speedMax: 185,
      sizeMin: 2.2,
      sizeMax: 4.5,
      lifeMin: 0.14,
      lifeMax: 0.28,
      additive: true,
      shape: 'spark',
      baseAngle: p.aimAngle,
      spread: 0.85,
    });

    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.08);
    this.sfx.playCast();
  }

  private updateWaveSpawner(dt: number): void {
    const cfg = getWaveConfig(this.wave);
    const livingCount = this.enemies.filter((e) => e.koTimer <= 0).length + this.telegraphs.length;

    if (this.waveQueue.length > 0 && livingCount < cfg.maxConcurrent) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        const nextKind = this.waveQueue.shift()!;
        this.queueEnemySpawn(nextKind);
        this.spawnTimer = cfg.spawnInterval;
      }
      return;
    }

    if (this.waveQueue.length === 0 && livingCount === 0 && this.enemies.length === 0) {
      if (this.wave >= MAX_WAVES) {
        this.bestScore = saveBestScore(this.score);
        this.sfx.playWaveClear();
        this.phase = 'victory';
        this.needsStaticRedraw = true;
        this.syncBodyState();
        this.emitHud(true);
        return;
      }

      if (this.waveTransitionTimer <= 0) {
        this.waveTransitionTimer = 1.45;
        this.sfx.playWaveClear();
        this.triggerWaveBanner(`Wave ${this.wave} Cleared`);
      } else {
        this.waveTransitionTimer -= dt;
        if (this.waveTransitionTimer <= 0) {
          this.beginWave(this.wave + 1);
          this.triggerWaveBanner(`Wave ${this.wave}`);
        }
      }
    }
  }

  private queueEnemySpawn(kind: EnemyKind): void {
    const stats = ENEMY_STATS[kind];
    const pt = pickSafeSpawnPoint(
      ENEMY_SPAWN_POINTS,
      this.player.x,
      this.player.y,
      250,
      stats.radius + 10,
      this.obstacles,
      this.spawnCursor++,
    );

    this.telegraphs.push({
      id: this.nextId++,
      kind,
      x: pt.x,
      y: pt.y,
      timer: 0.85,
      duration: 0.85,
      radius: stats.radius,
    });
  }

  private updateTelegraphs(dt: number): void {
    for (let i = this.telegraphs.length - 1; i >= 0; i--) {
      const t = this.telegraphs[i];
      t.timer -= dt;
      if (t.timer <= 0) {
        this.spawnEnemy(t.kind, t.x, t.y);
        this.telegraphs.splice(i, 1);
      }
    }
  }

  private spawnEnemy(kind: EnemyKind, x: number, y: number): void {
    const stats = ENEMY_STATS[kind];
    const cfg = getWaveConfig(this.wave);

    this.enemies.push({
      id: this.nextId++,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      radius: stats.radius,
      hp: stats.hp,
      maxHp: stats.hp,
      speed: stats.speed * cfg.speedMult,
      damage: stats.damage,
      scoreValue: stats.scoreValue,
      hitFlash: 0,
      hopPhase: Math.random() * Math.PI * 2,
      facingX: 1,
      facingY: 0,
      avoidBias: this.nextId % 2 === 0 ? 1 : -1,
      windupTimer: 0,
      windupDuration: stats.windupDuration,
      attackCooldown: 0.35 + Math.random() * 0.4,
      lungeTimer: 0,
      lungeDirX: 0,
      lungeDirY: 0,
      koTimer: 0,
      koDuration: 0.3,
      squashX: 1.25,
      squashY: 0.72,
      orbitPhase: Math.random() * Math.PI * 2,
    });

    const colors =
      kind === 'slime'
        ? ['#34d399', '#10b981', '#a7f3d0']
        : kind === 'wisp'
          ? ['#fb7185', '#fb923c', '#fde68a']
          : ['#a78bfa', '#7c3aed', '#ddd6fe'];

    this.particles.burst(x, y, 12, {
      colors,
      speedMin: 40,
      speedMax: 130,
      sizeMin: 2.5,
      sizeMax: 5.5,
      lifeMin: 0.25,
      lifeMax: 0.45,
      additive: true,
    });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const b = this.projectiles[i];
      b.prevX = b.x;
      b.prevY = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 9) b.trail.shift();

      // Trailing stardust spark
      if (Math.random() < 0.72) {
        this.particles.spawn({
          x: b.x + (Math.random() - 0.5) * 6,
          y: b.y + (Math.random() - 0.5) * 6,
          vx: -b.vx * 0.08 + (Math.random() - 0.5) * 35,
          vy: -b.vy * 0.08 + (Math.random() - 0.5) * 35,
          size: 2.4 + Math.random() * 2,
          endSize: 0,
          maxLife: 0.16 + Math.random() * 0.12,
          color: Math.random() < 0.55 ? '#48e5ff' : '#a78bfa',
          drag: 5,
          additive: true,
          shape: 'circle',
        });
      }

      if (b.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Check obstacle collisions (exact swept segment prevents tunneling)
      let hitWall = false;
      for (let j = this.obstacles.length - 1; j >= 0; j--) {
        const obs = this.obstacles[j];
        const expanded = {
          x: obs.x - b.radius * 0.5,
          y: obs.y - b.radius * 0.5,
          w: obs.w + b.radius,
          h: obs.h + b.radius,
        };
        if (segmentIntersectsAABB(b.prevX, b.prevY, b.x, b.y, expanded)) {
          this.handleProjectileObstacleHit(b, obs, j);
          hitWall = true;
          break;
        }
      }
      if (hitWall) {
        this.projectiles.splice(i, 1);
        continue;
      }

      // Check enemy collisions
      let hitEnemy = false;
      for (let j = 0; j < this.enemies.length; j++) {
        const e = this.enemies[j];
        if (e.koTimer > 0) continue;
        if (circleIntersectsCircle(b.x, b.y, b.radius + 3, e.x, e.y, e.radius)) {
          this.handleProjectileEnemyHit(b, e);
          hitEnemy = true;
          break;
        }
      }
      if (hitEnemy) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private handleProjectileObstacleHit(b: Projectile, obs: Obstacle, obsIndex: number): void {
    const impactAngle = Math.atan2(-b.vy, -b.vx);

    this.particles.spawn({
      x: b.x,
      y: b.y,
      vx: 0,
      vy: 0,
      size: 6,
      endSize: 22,
      maxLife: 0.18,
      color: '#67e8f9',
      drag: 8,
      additive: true,
      shape: 'ring',
    });

    this.particles.burst(b.x, b.y, 10, {
      colors: ['#e0f2fe', '#48e5ff', '#94a3b8'],
      speedMin: 60,
      speedMax: 210,
      sizeMin: 2.2,
      sizeMax: 4.6,
      lifeMin: 0.16,
      lifeMax: 0.34,
      additive: true,
      shape: 'spark',
      baseAngle: impactAngle,
      spread: Math.PI * 0.9,
    });

    if (obs.destructible) {
      obs.hp -= b.damage;
      obs.hitFlash = 0.08;
      if (obs.hp <= 0) {
        const cx = obs.x + obs.w / 2;
        const cy = obs.y + obs.h / 2;
        this.obstacles.splice(obsIndex, 1);
        this.particles.burst(cx, cy, 16, {
          colors: ['#b45309', '#92400e', '#d97706', '#78350f'],
          speedMin: 70,
          speedMax: 220,
          sizeMin: 4,
          sizeMax: 8,
          lifeMin: 0.25,
          lifeMax: 0.55,
          shape: 'shard',
          drag: 5,
        });
        this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.16);
        this.sfx.playCrateBreak();
        return;
      }
    }

    this.sfx.playWallHit();
  }

  private handleProjectileEnemyHit(b: Projectile, e: Enemy): void {
    const dir = normalizeVec(b.vx, b.vy);
    e.hp -= b.damage;
    e.hitFlash = 0.065;
    e.vx += dir.x * (b.knockback / (e.kind === 'brute' ? 2.1 : 1));
    e.vy += dir.y * (b.knockback / (e.kind === 'brute' ? 2.1 : 1));
    e.squashX = 1.24;
    e.squashY = 0.78;

    this.floatingTexts.push({
      x: e.x + (Math.random() - 0.5) * 14,
      y: e.y - e.radius - 10,
      vy: -68,
      text: String(b.damage),
      color: '#e0f2fe',
      life: 0.52,
      maxLife: 0.52,
      scale: 1,
    });

    if (e.hp <= 0) {
      e.koTimer = e.koDuration;
      e.windupTimer = 0;
      e.lungeTimer = 0;
      this.kills += 1;
      const gained = calculateKillScore(e.scoreValue, this.wave);
      this.score += gained;
      if (this.score > this.bestScore) {
        this.bestScore = saveBestScore(this.score);
      }

      this.hitstopTimer = e.kind === 'brute' ? 0.065 : 0.036;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + (e.kind === 'brute' ? 0.48 : 0.28));

      const burstColors =
        e.kind === 'slime'
          ? ['#34d399', '#6ee7b7', '#059669', '#ecfdf5']
          : e.kind === 'wisp'
            ? ['#fb7185', '#fb923c', '#fde68a', '#fff7ed']
            : ['#a78bfa', '#c4b5fd', '#7c3aed', '#f5f3ff'];

      this.particles.spawn({
        x: e.x,
        y: e.y,
        vx: 0,
        vy: 0,
        size: e.radius * 0.5,
        endSize: e.radius * 2.2,
        maxLife: 0.28,
        color: burstColors[0],
        drag: 4,
        additive: true,
        shape: 'ring',
      });

      this.particles.burst(e.x, e.y, e.kind === 'brute' ? 28 : 18, {
        colors: burstColors,
        speedMin: 75,
        speedMax: 270,
        sizeMin: 3,
        sizeMax: e.kind === 'brute' ? 8 : 6,
        lifeMin: 0.22,
        lifeMax: 0.55,
        additive: true,
        shape: 'circle',
      });

      this.floatingTexts.push({
        x: e.x,
        y: e.y - e.radius - 28,
        vy: -52,
        text: `+${gained}`,
        color: '#fbbf24',
        life: 0.72,
        maxLife: 0.72,
        scale: 1.08,
      });

      this.sfx.playEnemyKill();
      this.emitHud(true);
    } else {
      this.particles.burst(b.x, b.y, 8, {
        colors: ['#48e5ff', '#a78bfa', '#ffffff'],
        speedMin: 60,
        speedMax: 180,
        sizeMin: 2.2,
        sizeMax: 4.5,
        lifeMin: 0.14,
        lifeMax: 0.3,
        additive: true,
        shape: 'spark',
      });
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.11);
      this.sfx.playEnemyHit();
    }
  }

  private updateEnemies(dt: number): void {
    const p = this.player;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      if (e.koTimer > 0) {
        e.koTimer -= dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vx *= Math.exp(-8 * dt);
        e.vy *= Math.exp(-8 * dt);
        if (e.koTimer <= 0) {
          this.enemies.splice(i, 1);
        }
        continue;
      }

      const stats = ENEMY_STATS[e.kind];
      const distToPlayer = distance(e.x, e.y, p.x, p.y);
      const toPlayer = normalizeVec(p.x - e.x, p.y - e.y);
      e.facingX = toPlayer.x;
      e.facingY = toPlayer.y;

      // Squash/stretch settle
      const sr = 1 - Math.exp(-11 * dt);
      e.squashX += (1 - e.squashX) * sr;
      e.squashY += (1 - e.squashY) * sr;

      if (e.windupTimer > 0) {
        // Clear visible telegraph squat before lunging toward the player
        e.windupTimer -= dt;
        e.vx *= Math.exp(-10 * dt);
        e.vy *= Math.exp(-10 * dt);
        e.squashX = 1.2;
        e.squashY = 0.8;
        if (e.windupTimer <= 0) {
          e.lungeTimer = e.kind === 'brute' ? 0.28 : 0.2;
          e.lungeDirX = toPlayer.x;
          e.lungeDirY = toPlayer.y;
          e.squashX = 0.84;
          e.squashY = 1.22;
        }
      } else if (e.lungeTimer > 0) {
        e.lungeTimer -= dt;
        e.vx = e.lungeDirX * stats.lungeSpeed;
        e.vy = e.lungeDirY * stats.lungeSpeed;
        if (e.lungeTimer <= 0) {
          e.attackCooldown = e.kind === 'brute' ? 1.2 : 0.85;
        }
      } else {
        // Steering chase around obstacles
        const steer = computeEnemySteering(
          e.x,
          e.y,
          e.radius,
          p.x,
          p.y,
          e.avoidBias,
          this.obstacles,
        );

        let desiredX = steer.x;
        let desiredY = steer.y;

        // Cinder Wisp curves slightly as it approaches for visual variety
        if (e.kind === 'wisp' && distToPlayer > 70) {
          e.orbitPhase += dt * 3.4;
          const curve = Math.sin(e.orbitPhase) * 0.42;
          const px = -steer.y;
          const py = steer.x;
          const blended = normalizeVec(steer.x + px * curve, steer.y + py * curve);
          desiredX = blended.x;
          desiredY = blended.y;
        }

        const chaseBlend = 1 - Math.exp(-6.5 * dt);
        e.vx += (desiredX * e.speed - e.vx) * chaseBlend;
        e.vy += (desiredY * e.speed - e.vy) * chaseBlend;

        // Initiate visible lunge windup when close enough
        if (distToPlayer < stats.attackRange && e.attackCooldown <= 0 && p.dashTimer <= 0) {
          e.windupTimer = e.windupDuration;
          this.sfx.playTelegraph();
        }
      }

      // Soft separation between enemies so they don't collapse into a single blob
      for (let j = i - 1; j >= 0; j--) {
        const other = this.enemies[j];
        if (other.koTimer > 0) continue;
        const dx = e.x - other.x;
        const dy = e.y - other.y;
        const d = Math.hypot(dx, dy);
        const minSep = e.radius + other.radius + 4;
        if (d > 0.001 && d < minSep) {
          const push = ((minSep - d) / minSep) * 140 * dt;
          const nx = dx / d;
          const ny = dy / d;
          e.x += nx * push;
          e.y += ny * push;
          other.x -= nx * push;
          other.y -= ny * push;
        }
      }

      e.x += e.vx * dt;
      e.y += e.vy * dt;

      const resolved = resolveCircleObstacles(e.x, e.y, e.radius, this.obstacles);
      e.x = clamp(resolved.x, WALL_THICKNESS + e.radius, ARENA_WIDTH - WALL_THICKNESS - e.radius);
      e.y = clamp(resolved.y, WALL_THICKNESS + e.radius, ARENA_HEIGHT - WALL_THICKNESS - e.radius);

      const spd = Math.hypot(e.vx, e.vy);
      e.hopPhase += (spd * 0.065 + 1.8) * dt;

      // Player contact damage
      if (
        p.dashTimer <= 0 &&
        circleIntersectsCircle(e.x, e.y, e.radius * 0.88, p.x, p.y, p.radius * 0.9)
      ) {
        const dmgResult = applyDamageToPlayer(p.hp, e.damage, p.invulnTimer);
        if (dmgResult.damaged) {
          p.hp = dmgResult.hp;
          p.invulnTimer = PLAYER_CONFIG.invulnOnHit;
          p.hitFlash = 0.16;
          this.damageTaken += e.damage;
          this.screenFlashAlpha = 0.42;
          this.hitstopTimer = 0.06;
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.6);

          const knock = normalizeVec(p.x - e.x, p.y - e.y);
          p.vx += knock.x * 340;
          p.vy += knock.y * 340;
          e.vx -= knock.x * 160;
          e.vy -= knock.y * 160;

          this.particles.burst(p.x, p.y, 16, {
            colors: ['#ef4444', '#fca5a5', '#fee2e2'],
            speedMin: 70,
            speedMax: 240,
            sizeMin: 2.8,
            sizeMax: 6,
            lifeMin: 0.2,
            lifeMax: 0.45,
            additive: true,
          });

          this.sfx.playPlayerHit();
          this.emitHud(true);

          if (dmgResult.isDead) {
            this.sfx.playDefeat();
            this.defeatDelayTimer = 0.55;
            this.clearHeldInputs();
          }
        }
      }
    }
  }

  private updateObstacles(dt: number): void {
    for (let i = 0; i < this.obstacles.length; i++) {
      this.obstacles[i].hitFlash = Math.max(0, this.obstacles[i].hitFlash - dt);
    }
  }

  private updateDashGhosts(dt: number): void {
    for (let i = this.dashGhosts.length - 1; i >= 0; i--) {
      this.dashGhosts[i].life -= dt;
      if (this.dashGhosts[i].life <= 0) {
        this.dashGhosts.splice(i, 1);
      }
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= Math.exp(-3.5 * dt);
      if (f.life <= 0) {
        this.floatingTexts.splice(i, 1);
      }
    }
  }

  private emitHud(force: boolean): void {
    if (!force && this.lastEmittedPhase === this.phase && this.phase === 'title') return;
    this.lastEmittedPhase = this.phase;

    const livingEnemies = this.enemies.filter((e) => e.koTimer <= 0).length;
    const enemiesRemaining = livingEnemies + this.telegraphs.length + this.waveQueue.length;

    this.onHudChange({
      phase: this.phase,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      ghostHp: this.player.ghostHp,
      score: this.score,
      bestScore: this.bestScore,
      wave: this.wave,
      maxWaves: MAX_WAVES,
      kills: this.kills,
      enemiesRemaining,
      castReadyRatio: clamp(1 - this.player.castCooldown / this.player.castMaxCooldown, 0, 1),
      dashReadyRatio: clamp(1 - this.player.dashCooldown / this.player.dashMaxCooldown, 0, 1),
      muted: this.sfx.isMuted(),
      elapsedSeconds: this.elapsedSeconds,
      damageTaken: this.damageTaken,
      waveBanner: this.waveBanner,
      spellName: SPELL_CONFIG.name,
    });
  }

  // ---------------------------------------------------------------------------
  // Offscreen Baked Dungeon Courtyard Stone Floor
  // ---------------------------------------------------------------------------

  private bakeFloorTexture(): void {
    const fctx = this.floorCanvas.getContext('2d');
    if (!fctx) return;

    fctx.fillStyle = '#1b1e29';
    fctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    const tile = 64;
    const palette = ['#252938', '#222634', '#282d3e', '#202431', '#2a2f40'];

    // Deterministic pseudo-random helper so courtyard looks hand-crafted every boot
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let y = WALL_THICKNESS - 8; y < ARENA_HEIGHT - WALL_THICKNESS + 8; y += tile) {
      for (let x = WALL_THICKNESS - 8; x < ARENA_WIDTH - WALL_THICKNESS + 8; x += tile) {
        const col = palette[Math.floor(rand() * palette.length)];
        fctx.fillStyle = col;
        fctx.fillRect(x + 2, y + 2, tile - 4, tile - 4);

        // Top-left stone bevel highlight
        fctx.fillStyle = 'rgba(255,255,255,0.035)';
        fctx.fillRect(x + 2, y + 2, tile - 4, 3);
        fctx.fillRect(x + 2, y + 2, 3, tile - 4);

        // Bottom-right recess
        fctx.fillStyle = 'rgba(10,12,20,0.28)';
        fctx.fillRect(x + 2, y + tile - 5, tile - 4, 3);

        // Occasional hairline stone crack
        if (rand() < 0.28) {
          fctx.strokeStyle = 'rgba(14,16,24,0.55)';
          fctx.lineWidth = 1.4;
          fctx.beginPath();
          const sx = x + 12 + rand() * 34;
          const sy = y + 12 + rand() * 24;
          fctx.moveTo(sx, sy);
          fctx.lineTo(sx + (rand() - 0.5) * 20, sy + 8 + rand() * 14);
          fctx.lineTo(sx + (rand() - 0.5) * 24, sy + 18 + rand() * 16);
          fctx.stroke();
        }

        // Subtle moss tuft near outer edges
        const nearEdge =
          x < 220 || x > ARENA_WIDTH - 280 || y < 200 || y > ARENA_HEIGHT - 240;
        if (nearEdge && rand() < 0.18) {
          fctx.fillStyle = 'rgba(63, 112, 82, 0.34)';
          fctx.beginPath();
          fctx.arc(x + 12 + rand() * 36, y + 12 + rand() * 36, 4 + rand() * 6, 0, Math.PI * 2);
          fctx.fill();
        }
      }
    }

    // Central carved Arcane Sanctum ritual circle
    const cx = ARENA_WIDTH / 2;
    const cy = ARENA_HEIGHT / 2;
    fctx.save();
    fctx.translate(cx, cy);

    fctx.fillStyle = 'rgba(20, 23, 35, 0.48)';
    fctx.beginPath();
    fctx.arc(0, 0, 148, 0, Math.PI * 2);
    fctx.fill();

    // Outer brass/gold engraved rings
    fctx.strokeStyle = 'rgba(217, 179, 98, 0.38)';
    fctx.lineWidth = 3;
    fctx.beginPath();
    fctx.arc(0, 0, 142, 0, Math.PI * 2);
    fctx.stroke();

    fctx.strokeStyle = 'rgba(72, 229, 255, 0.22)';
    fctx.lineWidth = 2;
    fctx.beginPath();
    fctx.arc(0, 0, 118, 0, Math.PI * 2);
    fctx.stroke();

    // Subtle 8-point arcane compass star
    fctx.strokeStyle = 'rgba(217, 179, 98, 0.22)';
    fctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      fctx.beginPath();
      fctx.moveTo(Math.cos(a) * 44, Math.sin(a) * 44);
      fctx.lineTo(Math.cos(a) * 140, Math.sin(a) * 140);
      fctx.stroke();

      // Tiny carved rune tick marks between rings
      const ra = a + Math.PI / 8;
      fctx.beginPath();
      fctx.arc(Math.cos(ra) * 130, Math.sin(ra) * 130, 5, 0, Math.PI * 2);
      fctx.stroke();
    }

    // Inner sanctum diamond
    fctx.beginPath();
    fctx.arc(0, 0, 44, 0, Math.PI * 2);
    fctx.stroke();

    fctx.restore();

    // Subtle perimeter shadow darkening beneath courtyard walls
    const edgeGradTop = fctx.createLinearGradient(0, WALL_THICKNESS, 0, WALL_THICKNESS + 52);
    edgeGradTop.addColorStop(0, 'rgba(9,10,16,0.58)');
    edgeGradTop.addColorStop(1, 'rgba(9,10,16,0)');
    fctx.fillStyle = edgeGradTop;
    fctx.fillRect(WALL_THICKNESS, WALL_THICKNESS, ARENA_WIDTH - WALL_THICKNESS * 2, 52);

    const edgeGradLeft = fctx.createLinearGradient(WALL_THICKNESS, 0, WALL_THICKNESS + 44, 0);
    edgeGradLeft.addColorStop(0, 'rgba(9,10,16,0.46)');
    edgeGradLeft.addColorStop(1, 'rgba(9,10,16,0)');
    fctx.fillStyle = edgeGradLeft;
    fctx.fillRect(WALL_THICKNESS, WALL_THICKNESS, 44, ARENA_HEIGHT - WALL_THICKNESS * 2);

    const edgeGradRight = fctx.createLinearGradient(ARENA_WIDTH - WALL_THICKNESS, 0, ARENA_WIDTH - WALL_THICKNESS - 44, 0);
    edgeGradRight.addColorStop(0, 'rgba(9,10,16,0.46)');
    edgeGradRight.addColorStop(1, 'rgba(9,10,16,0)');
    fctx.fillStyle = edgeGradRight;
    fctx.fillRect(ARENA_WIDTH - WALL_THICKNESS - 44, WALL_THICKNESS, 44, ARENA_HEIGHT - WALL_THICKNESS * 2);

    // Pre-baked subtle arena vignette so per-frame render avoids large radial gradient fills
    const vig = fctx.createRadialGradient(
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      ARENA_WIDTH * 0.34,
      ARENA_WIDTH / 2,
      ARENA_HEIGHT / 2,
      ARENA_WIDTH * 0.64,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(10, 12, 20, 0.36)');
    fctx.fillStyle = vig;
    fctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
  }

  private createGlowSprite(size: number, innerRgb: string, outerRgb: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const gctx = c.getContext('2d');
    if (gctx) {
      const half = size / 2;
      const grad = gctx.createRadialGradient(half, half, 2, half, half, half);
      grad.addColorStop(0, `rgba(${innerRgb}, 0.85)`);
      grad.addColorStop(0.45, `rgba(${outerRgb}, 0.32)`);
      grad.addColorStop(1, `rgba(${outerRgb}, 0)`);
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, size, size);
    }
    return c;
  }

  // ---------------------------------------------------------------------------
  // Frame Render
  // ---------------------------------------------------------------------------

  private render(): void {
    // Skip redundant canvas draws while the opaque Title Screen backdrop covers the viewport
    if (this.phase === 'title') {
      return;
    }

    // Freeze redraws on static overlay states once rendered so paused/modal frames cost 0% CPU
    if (this.phase !== 'playing') {
      if (!this.needsStaticRedraw) {
        return;
      }
      this.needsStaticRedraw = false;
    }

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Outer dark sanctum void
    ctx.fillStyle = '#12141d';
    ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);

    ctx.save();
    ctx.translate(
      this.viewOriginX + this.camOffsetX * this.viewScale,
      this.viewOriginY + this.camOffsetY * this.viewScale,
    );
    ctx.scale(this.viewScale, this.viewScale);

    // 1. Baked courtyard stone floor + vignette
    ctx.drawImage(this.floorCanvas, 0, 0);

    // 2. Subtle pulsing central ritual rune glow (fast alpha blit)
    const runePulse = 0.16 + Math.sin(this.worldTime * 2.1) * 0.05;
    ctx.save();
    ctx.globalAlpha = runePulse;
    ctx.drawImage(this.arcaneGlowCanvas, ARENA_WIDTH / 2 - 150, ARENA_HEIGHT / 2 - 150, 300, 300);
    ctx.restore();

    // 3. Warm torchlight floor pools around braziers
    this.drawBrazierLightPools(ctx);

    // 4. Spawn telegraph runes on the floor
    this.drawSpawnTelegraphs(ctx);

    // 5. Dash afterimages
    this.drawDashGhosts(ctx);

    // 6. Enemy attack ground telegraph rings
    this.drawEnemyTelegraphRings(ctx);

    // 7. Y-sorted 2.5D drawables: obstacles, braziers, player, enemies
    const drawList: Array<{ sortY: number; draw: () => void }> = [];

    for (let i = 0; i < this.obstacles.length; i++) {
      const obs = this.obstacles[i];
      drawList.push({
        sortY: obs.y + obs.h,
        draw: () => this.drawObstacle(ctx, obs),
      });
    }

    for (let i = 0; i < this.braziers.length; i++) {
      const b = this.braziers[i];
      drawList.push({
        sortY: b.y + 10,
        draw: () => this.drawBrazier(ctx, b),
      });
    }

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      drawList.push({
        sortY: e.y + e.radius * 0.6,
        draw: () => this.drawEnemy(ctx, e),
      });
    }

    drawList.push({
      sortY: this.player.y + this.player.radius * 0.6,
      draw: () => this.drawPlayer(ctx, this.player),
    });

    drawList.sort((a, b) => a.sortY - b.sortY);
    for (let i = 0; i < drawList.length; i++) {
      drawList[i].draw();
    }

    // 8. Luminous Arcane Bolt projectiles
    this.drawProjectiles(ctx);

    // 9. Pooled particles (standard + additive)
    this.particles.render(ctx);

    // 10. Ambient dust motes
    this.drawAmbientMotes(ctx);

    // 11. Floating damage & score numbers
    this.drawFloatingTexts(ctx);

    // 12. Custom Arcane Reticle inside world space during play
    if (this.phase === 'playing' && this.pointerActive) {
      this.drawReticle(ctx, this.mouseWorldX, this.mouseWorldY);
    }

    ctx.restore();

    // Critical damage peripheral flash
    if (this.screenFlashAlpha > 0.01) {
      ctx.fillStyle = `rgba(239, 68, 68, ${this.screenFlashAlpha * 0.45})`;
      ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);
    }
  }

  private drawBrazierLightPools(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (let i = 0; i < this.braziers.length; i++) {
      const b = this.braziers[i];
      const flicker = 1 + Math.sin(this.worldTime * 8.5 + b.phase) * 0.05 + Math.sin(this.worldTime * 15 + b.phase * 2) * 0.025;
      const r = b.radius * flicker;
      ctx.globalAlpha = 0.34 + Math.sin(this.worldTime * 9 + b.phase) * 0.06;
      ctx.drawImage(this.warmGlowCanvas, b.x - r, b.y - r, r * 2, r * 2);
    }
    ctx.restore();
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, obs: Obstacle): void {
    const h = obs.height;
    const x = obs.x;
    const y = obs.y;
    const w = obs.w;
    const d = obs.h;

    // Ground contact shadow
    ctx.fillStyle = 'rgba(8, 9, 16, 0.46)';
    ctx.fillRect(x + 4, y + 6, w + 2, d + 4);

    if (obs.kind === 'crate') {
      const flash = obs.hitFlash > 0;
      // Front oak face
      ctx.fillStyle = flash ? '#fef3c7' : '#6b4226';
      ctx.fillRect(x, y + d - h, w, h);

      // Top oak lid
      ctx.fillStyle = flash ? '#fffbeb' : '#966136';
      ctx.fillRect(x, y - h, w, d);

      // Plank slats & cross brace
      if (!flash) {
        ctx.strokeStyle = '#53321c';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 6, y - h + 6);
        ctx.lineTo(x + w - 6, y - h + d - 6);
        ctx.moveTo(x + w - 6, y - h + 6);
        ctx.lineTo(x + 6, y - h + d - 6);
        ctx.stroke();

        // Highlight bevel
        ctx.fillStyle = 'rgba(255, 224, 178, 0.22)';
        ctx.fillRect(x + 2, y - h + 2, w - 4, 4);
      }

      // Iron corner rivets
      ctx.fillStyle = '#475569';
      ctx.fillRect(x + 3, y - h + 3, 5, 5);
      ctx.fillRect(x + w - 8, y - h + 3, 5, 5);
      ctx.fillRect(x + 3, y - h + d - 8, 5, 5);
      ctx.fillRect(x + w - 8, y - h + d - 8, 5, 5);

      // Ink outlines
      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(x, y - h, w, d);
      ctx.strokeRect(x, y + d - h, w, h);
      return;
    }

    if (obs.kind === 'pillar') {
      // Base pedestal
      ctx.fillStyle = '#2d3245';
      ctx.fillRect(x - 3, y + d - 12, w + 6, 15);
      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(x - 3, y + d - 12, w + 6, 15);

      // Front carved column shaft
      ctx.fillStyle = '#2f3447';
      ctx.fillRect(x, y + d - h, w, h);

      // Subtle vertical stone shading
      ctx.fillStyle = 'rgba(10,12,20,0.28)';
      ctx.fillRect(x + w * 0.62, y + d - h, w * 0.38, h);

      // Glowing carved rune glyph on south pillar face
      const runeColor = obs.runeColor ?? '#48e5ff';
      const glowPulse = 0.65 + Math.sin(this.worldTime * 3 + x * 0.02) * 0.25;
      ctx.save();
      ctx.strokeStyle = runeColor;
      ctx.globalAlpha = glowPulse;
      ctx.lineWidth = 2.6;
      const rx = x + w / 2;
      const ry = y + d - h / 2 + 2;
      ctx.beginPath();
      ctx.moveTo(rx, ry - 12);
      ctx.lineTo(rx - 8, ry);
      ctx.lineTo(rx, ry + 12);
      ctx.lineTo(rx + 8, ry);
      ctx.closePath();
      ctx.moveTo(rx, ry - 6);
      ctx.lineTo(rx, ry + 6);
      ctx.stroke();
      ctx.restore();

      // Pillar top cap
      ctx.fillStyle = '#474e69';
      ctx.fillRect(x - 2, y - h - 2, w + 4, d + 4);
      ctx.fillStyle = '#5a6382';
      ctx.fillRect(x + 5, y - h + 5, w - 10, d - 10);

      // Moss patch on cap corner
      ctx.fillStyle = 'rgba(72, 133, 94, 0.55)';
      ctx.beginPath();
      ctx.arc(x + 12, y - h + 12, 8, 0, Math.PI * 2);
      ctx.arc(x + 20, y - h + 9, 5, 0, Math.PI * 2);
      ctx.fill();

      // Crisp bevel highlight
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, y - h, w, 4);

      // Heavy hand-inked outlines
      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 2.8;
      ctx.strokeRect(x, y + d - h, w, h);
      ctx.strokeRect(x - 2, y - h - 2, w + 4, d + 4);
      return;
    }

    // Standard perimeter wall & flank stone barricades
    const topColor = obs.kind === 'barricade' ? '#4a5270' : '#3e455e';
    const faceColor = obs.kind === 'barricade' ? '#2c3246' : '#262b3d';
    const capY = obs.kind === 'wall' && y === 0 ? 0 : y - h;
    const capH = obs.kind === 'wall' && y === 0 ? d - h : d;
    const faceY = capY + capH;

    // South drop face
    ctx.fillStyle = faceColor;
    ctx.fillRect(x, faceY, w, h);

    // Running-bond brick joints along south face for rich dungeon texture
    ctx.strokeStyle = 'rgba(15, 16, 24, 0.45)';
    ctx.lineWidth = 1.4;
    if (h >= 18) {
      const midY = faceY + h * 0.52;
      ctx.beginPath();
      ctx.moveTo(x, midY);
      ctx.lineTo(x + w, midY);
      ctx.stroke();

      for (let bx = x + 36; bx < x + w; bx += 48) {
        ctx.beginPath();
        ctx.moveTo(bx, faceY);
        ctx.lineTo(bx, midY);
        ctx.stroke();
      }
      for (let bx = x + 16; bx < x + w; bx += 48) {
        ctx.beginPath();
        ctx.moveTo(bx, midY);
        ctx.lineTo(bx, faceY + h);
        ctx.stroke();
      }
    }

    // Top masonry cap
    ctx.fillStyle = topColor;
    ctx.fillRect(x, capY, w, capH);

    // Masonry stone block seams on top face
    ctx.strokeStyle = 'rgba(17, 18, 26, 0.45)';
    ctx.lineWidth = 1.6;
    const step = 64;
    if (w >= capH * 1.2) {
      for (let bx = x + step; bx < x + w; bx += step) {
        ctx.beginPath();
        ctx.moveTo(bx, capY);
        ctx.lineTo(bx, capY + capH);
        ctx.stroke();
      }
    } else {
      for (let by = capY + step; by < capY + capH; by += step) {
        ctx.beginPath();
        ctx.moveTo(x, by);
        ctx.lineTo(x + w, by);
        ctx.stroke();
      }
    }

    // Crisp rim bevel highlighting wall edges
    ctx.fillStyle = 'rgba(226, 232, 255, 0.14)';
    ctx.fillRect(x + 1, capY + capH - 4, w - 2, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(x + 1, capY + 1, w - 2, 3);

    // Hand-inked outlines
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 2.8;
    ctx.strokeRect(x, capY, w, capH);
    ctx.strokeRect(x, faceY, w, h);
  }

  private drawBrazier(ctx: CanvasRenderingContext2D, b: Brazier): void {
    const x = b.x;
    const y = b.y;
    const flicker = Math.sin(this.worldTime * 11 + b.phase);
    const sway = Math.cos(this.worldTime * 7.5 + b.phase) * 2.5;

    // Ground shadow
    ctx.fillStyle = 'rgba(8, 9, 16, 0.5)';
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 18, 10, 0, 0, Math.PI * 2);
    ctx.fill();

    // Iron tripod base
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(x - 11, y + 6);
    ctx.lineTo(x - 6, y - 8);
    ctx.moveTo(x + 11, y + 6);
    ctx.lineTo(x + 6, y - 8);
    ctx.stroke();

    // Iron bowl
    ctx.fillStyle = '#333849';
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(x, y - 10, 17, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing embers inside bowl
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.ellipse(x, y - 11, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer flame tongue
    const fh = 24 + flicker * 4;
    ctx.fillStyle = '#f97316';
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 11, y - 10);
    ctx.quadraticCurveTo(x - 12, y - 24, x + sway, y - 10 - fh);
    ctx.quadraticCurveTo(x + 12, y - 24, x + 11, y - 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bright gold flame core
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 11);
    ctx.quadraticCurveTo(x - 5, y - 20, x + sway * 0.5, y - 11 - fh * 0.62);
    ctx.quadraticCurveTo(x + 5, y - 20, x + 6, y - 11);
    ctx.closePath();
    ctx.fill();
  }

  private drawSpawnTelegraphs(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.telegraphs.length; i++) {
      const t = this.telegraphs[i];
      const p = 1 - t.timer / t.duration;
      const color =
        t.kind === 'slime' ? '#34d399' : t.kind === 'wisp' ? '#fb7185' : '#a78bfa';

      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(this.worldTime * 3.2);
      ctx.globalAlpha = 0.25 + p * 0.7;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.6;

      const r = t.radius * (1.7 - p * 0.55);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
      ctx.stroke();

      // Inner pulsing summon diamond
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.25 + p * 0.55;
      const ds = 6 + p * 7;
      ctx.beginPath();
      ctx.moveTo(0, -ds);
      ctx.lineTo(ds * 0.72, 0);
      ctx.lineTo(0, ds);
      ctx.lineTo(-ds * 0.72, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawDashGhosts(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.dashGhosts.length; i++) {
      const g = this.dashGhosts[i];
      const a = (g.life / g.maxLife) * 0.35;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#48e5ff';
      ctx.beginPath();
      ctx.ellipse(0, -10, 14, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawEnemyTelegraphRings(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.koTimer > 0 || e.windupTimer <= 0) continue;
      const p = 1 - e.windupTimer / e.windupDuration;

      ctx.save();
      ctx.translate(e.x, e.y + 4);
      ctx.strokeStyle = '#ef4444';
      ctx.globalAlpha = 0.45 + p * 0.5;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, e.radius * (1.5 - p * 0.35), e.radius * 0.9 * (1.5 - p * 0.35), 0, 0, Math.PI * 2);
      ctx.stroke();

      // Short aim lunge indicator line
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(e.facingX * (e.radius + 26 * p), e.facingY * (e.radius + 26 * p));
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, p: Player): void {
    const bob = Math.abs(Math.sin(p.walkDistance * 0.09)) * 4;
    const facingRight = Math.cos(p.aimAngle) >= 0 ? 1 : -1;
    const blinkHide = p.invulnTimer > 0 && p.dashTimer <= 0 && Math.floor(p.invulnTimer * 18) % 2 === 0;

    ctx.save();
    ctx.translate(p.x, p.y);

    // Contact shadow
    ctx.fillStyle = 'rgba(8, 9, 16, 0.5)';
    ctx.beginPath();
    ctx.ellipse(0, 10, 18, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (blinkHide) {
      ctx.globalAlpha = 0.55;
    }

    // Wand drawn behind character when aiming upward
    if (Math.sin(p.aimAngle) < -0.15) {
      this.drawWand(ctx, p);
    }

    ctx.save();
    ctx.scale(p.squashX, p.squashY);
    ctx.translate(0, -bob);

    const flash = p.hitFlash > 0;

    // Cloak body (vibrant royal indigo with crisp gold hem for strong hero separation)
    ctx.fillStyle = flash ? '#ffffff' : '#3d51a6';
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-15, 10);
    ctx.quadraticCurveTo(-14, -9, 0, -15);
    ctx.quadraticCurveTo(14, -9, 15, 10);
    ctx.quadraticCurveTo(0, 14, -15, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Gold robe trim & scarf collar
    if (!flash) {
      ctx.strokeStyle = '#f0c665';
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-12.5, 8);
      ctx.quadraticCurveTo(0, 12.5, 12.5, 8);
      ctx.stroke();

      ctx.fillStyle = '#4e63c2';
      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, -11, 13.5, 6.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Shadowed wizard face under hat brim
    ctx.fillStyle = flash ? '#ffffff' : '#13131f';
    ctx.beginPath();
    ctx.arc(0, -18, 10.5, 0, Math.PI * 2);
    ctx.fill();

    // Glowing amber eyes tracking aim direction
    if (!flash) {
      const lookX = Math.cos(p.aimAngle) * 3.5;
      const lookY = Math.sin(p.aimAngle) * 1.8;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.ellipse(lookX - 3.6, -18 + lookY, 2.2, 2.8, 0, 0, Math.PI * 2);
      ctx.ellipse(lookX + 3.6, -18 + lookY, 2.2, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Wide pointed wizard hat brim with soft top-lit edge
    ctx.fillStyle = flash ? '#ffffff' : '#4052a6';
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -24, 23, 9.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      ctx.strokeStyle = 'rgba(240, 198, 101, 0.5)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.ellipse(0, -24, 19.5, 7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Gold hat band
    if (!flash) {
      ctx.fillStyle = '#f0c665';
      ctx.beginPath();
      ctx.ellipse(0, -25, 12.2, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pointed wizard hat cone with secondary velocity lag
    const tipX = p.hatLagX - facingRight * 5;
    const tipY = -52 + p.hatLagY * 0.5;
    ctx.fillStyle = flash ? '#ffffff' : '#394b9c';
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-13, -25);
    ctx.quadraticCurveTo(-5, -43, tipX, tipY);
    ctx.quadraticCurveTo(10, -39, 13, -25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle specular seam highlight on hat
    if (!flash) {
      ctx.strokeStyle = 'rgba(186, 206, 255, 0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-5, -28);
      ctx.quadraticCurveTo(-3, -40, tipX * 0.75, -46);
      ctx.stroke();
    }

    ctx.restore();

    // Wand drawn in front when aiming sideways/downward
    if (Math.sin(p.aimAngle) >= -0.15) {
      this.drawWand(ctx, p);
    }

    ctx.restore();
  }

  private drawWand(ctx: CanvasRenderingContext2D, p: Player): void {
    ctx.save();
    ctx.translate(0, -8);
    ctx.rotate(p.aimAngle);
    const recoil = p.castRecoil * 6;

    // Carved oak wand shaft
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(10 - recoil, 0);
    ctx.lineTo(29 - recoil, 0);
    ctx.stroke();

    ctx.strokeStyle = '#9a6337';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(10 - recoil, 0);
    ctx.lineTo(29 - recoil, 0);
    ctx.stroke();

    // Floating arcane crystal tip
    const cx = 33 - recoil;
    const cy = Math.sin(this.worldTime * 5.2) * 1.4;
    const glowR = 9 + p.wandGlow * 10;

    ctx.save();
    ctx.globalAlpha = 0.72 + p.wandGlow * 0.25;
    ctx.drawImage(this.arcaneGlowCanvas, cx - glowR, cy - glowR, glowR * 2, glowR * 2);
    ctx.restore();

    ctx.fillStyle = p.wandGlow > 0.2 ? '#e0f2fe' : '#48e5ff';
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + 6, cy);
    ctx.lineTo(cx, cy - 5);
    ctx.lineTo(cx - 5, cy);
    ctx.lineTo(cx, cy + 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  private drawEnemy(ctx: CanvasRenderingContext2D, e: Enemy): void {
    const isKo = e.koTimer > 0;
    const koRatio = isKo ? clamp(e.koTimer / e.koDuration, 0, 1) : 1;
    const flash = e.hitFlash > 0;
    const hop = isKo ? 0 : Math.abs(Math.sin(e.hopPhase)) * (e.kind === 'wisp' ? 6 : 5);

    ctx.save();
    ctx.translate(e.x, e.y);

    // Shadow
    ctx.fillStyle = `rgba(8, 9, 16, ${0.42 * koRatio})`;
    ctx.beginPath();
    ctx.ellipse(0, e.radius * 0.55, e.radius * 0.92, e.radius * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = koRatio;
    const sx = e.squashX * (isKo ? 1 + (1 - koRatio) * 0.35 : 1);
    const sy = e.squashY * (isKo ? Math.max(0.25, koRatio) : 1);
    ctx.scale(sx, sy);
    ctx.translate(0, -hop);

    if (e.kind === 'slime') {
      ctx.fillStyle = flash ? '#ffffff' : e.windupTimer > 0 ? '#10b981' : '#34d399';
      ctx.strokeStyle = e.windupTimer > 0 ? '#ef4444' : INK_COLOR;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(-e.radius, 6);
      ctx.bezierCurveTo(-e.radius, -e.radius * 1.15, e.radius, -e.radius * 1.15, e.radius, 6);
      ctx.quadraticCurveTo(0, e.radius * 0.65, -e.radius, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (!flash) {
        // Darker emerald bottom belly shading for jelly volume
        ctx.fillStyle = 'rgba(6, 78, 59, 0.34)';
        ctx.beginPath();
        ctx.ellipse(0, 5, e.radius * 0.78, 5, 0, 0, Math.PI * 2);
        ctx.fill();

        // Glossy specular jelly sheen
        ctx.fillStyle = 'rgba(236, 253, 245, 0.65)';
        ctx.beginPath();
        ctx.ellipse(-6.5, -8.5, 5.5, 3.2, -0.42, 0, Math.PI * 2);
        ctx.fill();

        // Angry expressive eyes + subtle slanted brows
        const lx = e.facingX * 3.5;
        const ly = e.facingY * 1.8;
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(-6 + lx, -0.5 + ly, 3.2, 0, Math.PI * 2);
        ctx.arc(6 + lx, -0.5 + ly, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(-5.5 + lx, -1.2 + ly, 1.3, 0, Math.PI * 2);
        ctx.arc(6.5 + lx, -1.2 + ly, 1.3, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#064e3b';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-9.5 + lx, -6 + ly);
        ctx.lineTo(-3 + lx, -3.5 + ly);
        ctx.moveTo(9.5 + lx, -6 + ly);
        ctx.lineTo(3 + lx, -3.5 + ly);
        ctx.stroke();
      }
    } else if (e.kind === 'wisp') {
      // Drifting coral flame imp
      ctx.fillStyle = flash ? '#ffffff' : '#fb7185';
      ctx.strokeStyle = e.windupTimer > 0 ? '#fef08a' : INK_COLOR;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-e.radius, 2);
      ctx.quadraticCurveTo(-e.radius * 0.9, -e.radius * 1.45, 0, -e.radius * 1.55);
      ctx.quadraticCurveTo(e.radius * 0.9, -e.radius * 1.45, e.radius, 2);
      ctx.quadraticCurveTo(5, 11, 0, 5);
      ctx.quadraticCurveTo(-5, 11, -e.radius, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (!flash) {
        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(-4 + e.facingX * 2.5, -5, 2.5, 0, Math.PI * 2);
        ctx.arc(4 + e.facingX * 2.5, -5, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Stone Brute golem
      ctx.fillStyle = flash ? '#ffffff' : '#5b4b7a';
      ctx.strokeStyle = e.windupTimer > 0 ? '#ef4444' : INK_COLOR;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.roundRect(-e.radius * 0.95, -e.radius * 1.05, e.radius * 1.9, e.radius * 1.65, 9);
      ctx.fill();
      ctx.stroke();

      if (!flash) {
        // Shoulder slabs
        ctx.fillStyle = '#473c63';
        ctx.beginPath();
        ctx.roundRect(-e.radius * 1.15, -e.radius * 0.72, 12, 18, 4);
        ctx.roundRect(e.radius * 1.15 - 12, -e.radius * 0.72, 12, 18, 4);
        ctx.fill();
        ctx.stroke();

        // Glowing chest rune crack
        ctx.strokeStyle = e.windupTimer > 0 ? '#f87171' : '#c4b5fd';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(0, -10);
        ctx.lineTo(-6, -1);
        ctx.lineTo(6, 5);
        ctx.stroke();

        // Fierce visor eyes
        ctx.fillStyle = '#fb7185';
        ctx.fillRect(-9 + e.facingX * 2.5, -18, 6, 4);
        ctx.fillRect(3 + e.facingX * 2.5, -18, 6, 4);
      }
    }

    ctx.restore();

    // Crisp compact HP bar above damaged non-KO enemies
    if (!isKo && e.hp < e.maxHp) {
      const bw = e.radius * 1.8;
      const bh = 5;
      const bx = e.x - bw / 2;
      const by = e.y - e.radius * 1.5 - 10;
      ctx.fillStyle = '#13151e';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(bx, by, bw * clamp(e.hp / e.maxHp, 0, 1), bh);
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      const b = this.projectiles[i];

      // Luminous ribbon trail (fast alpha compositing)
      if (b.trail.length > 1) {
        ctx.save();
        ctx.lineCap = 'round';
        for (let t = 1; t < b.trail.length; t++) {
          const ratio = t / b.trail.length;
          ctx.strokeStyle = ratio > 0.55 ? `rgba(72, 229, 255, ${ratio * 0.72})` : `rgba(139, 92, 246, ${ratio * 0.58})`;
          ctx.lineWidth = b.radius * 1.9 * ratio;
          ctx.beginPath();
          ctx.moveTo(b.trail[t - 1].x, b.trail[t - 1].y);
          ctx.lineTo(b.trail[t].x, b.trail[t].y);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Outer arcane halo (blitted from cached sprite)
      const haloR = b.radius * 3.1;
      ctx.save();
      ctx.globalAlpha = 0.78;
      ctx.drawImage(this.arcaneGlowCanvas, b.x - haloR, b.y - haloR, haloR * 2, haloR * 2);
      ctx.restore();

      // Solid bolt core with dark ink rim
      ctx.fillStyle = '#e0f2fe';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  private drawAmbientMotes(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (let i = 0; i < this.ambientMotes.length; i++) {
      const m = this.ambientMotes[i];
      ctx.globalAlpha = m.alpha * (0.65 + Math.sin(this.worldTime * 2.5 + m.phase) * 0.35);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < this.floatingTexts.length; i++) {
      const f = this.floatingTexts[i];
      const alpha = clamp(f.life / (f.maxLife * 0.6), 0, 1);
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${Math.round(16 * f.scale)}px "JetBrains Mono", monospace`;
      ctx.strokeStyle = '#11121a';
      ctx.lineWidth = 4;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  private drawReticle(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.9)';
    ctx.lineWidth = 2;

    const r = 10 + this.player.castRecoil * 5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#48e5ff';
    ctx.beginPath();
    ctx.arc(0, 0, 2.6, 0, Math.PI * 2);
    ctx.fill();

    // Four fine diamond crosshair ticks
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r + 2), Math.sin(a) * (r + 2));
      ctx.lineTo(Math.cos(a) * (r + 7), Math.sin(a) * (r + 7));
      ctx.stroke();
    }
    ctx.restore();
  }
}
