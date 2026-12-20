import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ENEMY_SPAWN_POINTS,
  FIELD_ORIGIN_X,
  FIELD_ORIGIN_Y,
  GRID_COLS,
  GRID_ROWS,
  PLAYER_SPAWN,
  TILE_H,
  TILE_SIZE,
  WALL_THICKNESS,
  createArenaObstacles,
  createFieldGrid,
  createInitialPickups,
  tileCenter,
  worldToTileCoords,
} from './arena';
import { SoundEffects } from './audio';
import {
  applyElementToTile,
  resolveEnemyElementInteraction,
} from './elements';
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
  SPELL_DEFS,
  addItemToInventory,
  applyDamageToPlayer,
  buildWaveQueue,
  calculateKillScore,
  createEmptyInventory,
  createStarterWand,
  findNextOccupiedSlot,
  getWaveConfig,
  loadBestScore,
  moveSpellBetweenContainers,
  saveBestScore,
} from './rules';
import type {
  DashGhost,
  Enemy,
  EnemyKind,
  FieldTile,
  FloatingText,
  GamePhase,
  HudSnapshot,
  Obstacle,
  Player,
  Projectile,
  SpawnTelegraph,
  SpellId,
  SpellItem,
  SpellPickup,
  SpellSlotRef,
} from './types';

const INK_COLOR = '#161311';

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
  private readonly fireGlowCanvas: HTMLCanvasElement;
  private readonly frostGlowCanvas: HTMLCanvasElement;
  private readonly waterGlowCanvas: HTMLCanvasElement;
  private readonly onHudChange: (snapshot: HudSnapshot) => void;

  private readonly particles = new ParticlePool(420);
  private readonly sfx = new SoundEffects();

  private phase: GamePhase = 'title';
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private worldTime = 0;
  private elapsedSeconds = 0;
  private hudEmitTimer = 0;
  private lastEmittedPhase: GamePhase | null = null;
  private needsStaticRedraw = true;

  // Juice timers
  private hitstopTimer = 0;
  private cameraTrauma = 0;
  private camOffsetX = 0;
  private camOffsetY = 0;
  private screenFlashAlpha = 0;

  // Viewport transform
  private viewWidth = 1280;
  private viewHeight = 800;
  private viewScale = 1;
  private viewOriginX = 0;
  private viewOriginY = 0;
  private dpr = 1;
  private resizeObserver: ResizeObserver | null = null;

  // World entities
  private grid: FieldTile[][] = [];
  private obstacles: Obstacle[] = [];
  private pickups: SpellPickup[] = [];
  private player!: Player;
  private enemies: Enemy[] = [];
  private telegraphs: SpawnTelegraph[] = [];
  private projectiles: Projectile[] = [];
  private floatingTexts: FloatingText[] = [];
  private dashGhosts: DashGhost[] = [];
  private ambientMotes: AmbientMote[] = [];

  // 1 Wand (5 programmable slots) + 10-slot live Spell Inventory
  private wandSlots: Array<SpellItem | null> = createStarterWand();
  private activeWandIndex = 0;
  private inventory: Array<SpellItem | null> = createEmptyInventory();
  private fullInvToastCooldown = 0;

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
  private pickupToast: string | null = null;
  private pickupToastTimer = 0;
  private waveTransitionTimer = 0;
  private defeatDelayTimer = 0;

  // Input state (desktop keyboard/mouse + mobile twin-stick touch controls)
  private readonly keysHeld = new Set<string>();
  private mouseDown = false;
  private mouseScreenX = 0;
  private mouseScreenY = 0;
  private mouseWorldX = PLAYER_SPAWN.x + 120;
  private mouseWorldY = PLAYER_SPAWN.y;
  private pointerActive = false;
  private moveStickX = 0;
  private moveStickY = 0;
  private aimStickX = 0;
  private aimStickY = 0;
  private aimStickActive = false;

  constructor(canvas: HTMLCanvasElement, onHudChange: (snapshot: HudSnapshot) => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = context;
    this.onHudChange = onHudChange;

    this.fireGlowCanvas = this.createGlowSprite(96, '251, 146, 60', '239, 68, 68');
    this.frostGlowCanvas = this.createGlowSprite(96, '125, 211, 252', '56, 189, 248');
    this.waterGlowCanvas = this.createGlowSprite(96, '96, 165, 250', '37, 99, 235');

    this.bestScore = loadBestScore();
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
    this.triggerWaveBanner('Wave 1 · Feral Pack');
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

  moveSpell(from: SpellSlotRef, to: SpellSlotRef): void {
    const res = moveSpellBetweenContainers(this.inventory, this.wandSlots, from, to);
    if (!res.changed) return;
    this.inventory = res.inventory;
    this.wandSlots = res.wandSlots;
    this.ensureActiveSlotValid();
    this.sfx.playPickup();
    this.emitHud(true);
  }

  setMoveStick(dx: number, dy: number): void {
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      this.moveStickX = dx / mag;
      this.moveStickY = dy / mag;
    } else {
      this.moveStickX = dx;
      this.moveStickY = dy;
    }
  }

  setAimStick(dx: number, dy: number, active: boolean): void {
    this.aimStickActive = active;
    if (active) {
      const mag = Math.hypot(dx, dy);
      if (mag > 0.001) {
        this.aimStickX = dx / mag;
        this.aimStickY = dy / mag;
        this.player.aimAngle = Math.atan2(this.aimStickY, this.aimStickX);
      }
      this.pointerActive = false;
      this.sfx.unlock();
    } else {
      this.aimStickX = 0;
      this.aimStickY = 0;
    }
  }

  triggerDash(): void {
    if (this.phase !== 'playing') return;
    this.sfx.unlock();
    this.player.dashBufferTimer = PLAYER_CONFIG.dashBufferWindow;
  }

  private ensureActiveSlotValid(): void {
    if (this.wandSlots[this.activeWandIndex] === null) {
      this.activeWandIndex = findNextOccupiedSlot(this.wandSlots, this.activeWandIndex);
    }
    const cur = this.wandSlots[this.activeWandIndex];
    if (cur && this.player) {
      this.player.wandGlowColor = SPELL_DEFS[cur.id].color;
    }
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

  private syncBodyState(): void {
    const bodyState = this.phase === 'victory' ? 'gameover' : this.phase;
    document.body.dataset.state = bodyState;
  }

  private resetWorld(): void {
    this.grid = createFieldGrid();
    this.obstacles = createArenaObstacles();
    this.pickups = createInitialPickups();
    this.enemies = [];
    this.telegraphs = [];
    this.projectiles = [];
    this.floatingTexts = [];
    this.dashGhosts = [];
    this.particles.clear();

    this.wandSlots = createStarterWand();
    this.activeWandIndex = 0;
    this.inventory = createEmptyInventory();
    this.fullInvToastCooldown = 0;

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
      burnTimer: 0,
      burnTickTimer: 0,
      wetTimer: 0,
      onIce: false,
      castCooldown: 0,
      castMaxCooldown: SPELL_DEFS.fireball.cooldown,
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
      wandGlowColor: SPELL_DEFS.fireball.color,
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
    this.pickupToast = null;
    this.pickupToastTimer = 0;
    this.waveTransitionTimer = 0;
    this.spawnCursor = 0;

    this.beginWave(1);
  }

  private beginWave(waveNum: number): void {
    this.wave = waveNum;
    const cfg = getWaveConfig(waveNum);
    this.waveQueue = buildWaveQueue(cfg);
    this.spawnTimer = 0.55;
  }

  private triggerWaveBanner(text: string): void {
    this.waveBanner = text;
    this.waveBannerTimer = 2.0;
    this.emitHud(true);
  }

  private triggerPickupToast(text: string): void {
    this.pickupToast = text;
    this.pickupToastTimer = 3.0;
    this.emitHud(true);
  }

  private initAmbientMotes(): void {
    this.ambientMotes = [];
    for (let i = 0; i < 24; i++) {
      this.ambientMotes.push({
        x: WALL_THICKNESS + Math.random() * (ARENA_WIDTH - WALL_THICKNESS * 2),
        y: WALL_THICKNESS + Math.random() * (ARENA_HEIGHT - WALL_THICKNESS * 2),
        vx: 10 + Math.random() * 14,
        vy: -4 + Math.random() * 8,
        size: 1.5 + Math.random() * 2.0,
        alpha: 0.25 + Math.random() * 0.35,
        phase: Math.random() * Math.PI * 2,
        color: i % 2 === 0 ? '#fef3c7' : '#fde68a',
      });
    }
  }

  private clearHeldInputs(): void {
    this.keysHeld.clear();
    this.mouseDown = false;
    this.moveStickX = 0;
    this.moveStickY = 0;
    this.aimStickX = 0;
    this.aimStickY = 0;
    this.aimStickActive = false;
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
      this.startNewGame();
      return;
    }

    if (this.phase !== 'playing') return;

    this.sfx.unlock();

    if (code === 'Space' && !e.repeat) {
      this.player.castBufferTimer = 0.14;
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
      this.player.castBufferTimer = 0.14;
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

    if (this.phase === 'playing') {
      this.updateAmbientMotes(dt);
    }

    this.cameraTrauma = Math.max(0, this.cameraTrauma - dt * 2.4);
    const shakeMag = this.cameraTrauma * this.cameraTrauma * 11;
    this.camOffsetX = shakeMag > 0.1 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    this.camOffsetY = shakeMag > 0.1 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
    this.screenFlashAlpha = Math.max(0, this.screenFlashAlpha - dt * 3.8);

    if (this.phase !== 'playing') {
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

    if (this.pickupToastTimer > 0) {
      this.pickupToastTimer -= dt;
      if (this.pickupToastTimer <= 0) {
        this.pickupToast = null;
        this.emitHud(true);
      }
    }

    if (this.pointerActive) {
      const world = this.screenToWorld(this.mouseScreenX, this.mouseScreenY);
      this.mouseWorldX = world.x;
      this.mouseWorldY = world.y;
    }

    this.updateFieldGrid(dt);
    this.updatePlayer(dt);
    this.updatePickups(dt);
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
      m.x += m.vx * dt;
      m.y += (m.vy + Math.sin(this.worldTime * 1.4 + m.phase) * 6) * dt;
      if (m.x > ARENA_WIDTH - WALL_THICKNESS) m.x = WALL_THICKNESS;
      if (m.y < WALL_THICKNESS) m.y = ARENA_HEIGHT - WALL_THICKNESS;
      if (m.y > ARENA_HEIGHT - WALL_THICKNESS) m.y = WALL_THICKNESS;
    }
  }

  private updateFieldGrid(dt: number): void {
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const tile = this.grid[r][c];
        if (tile.flashTimer > 0) tile.flashTimer -= dt;

        if (tile.state === 'burning') {
          tile.burnTimer -= dt;
          tile.burnSpreadTimer -= dt;

          // Rising sparks & flame embers from burning wheat
          if (Math.random() < dt * 2.8) {
            const center = tileCenter(c, r);
            this.particles.spawn({
              x: center.x + (Math.random() - 0.5) * 44,
              y: center.y + (Math.random() - 0.5) * 38,
              vx: (Math.random() - 0.5) * 20,
              vy: -28 - Math.random() * 34,
              size: 2.5 + Math.random() * 2.5,
              maxLife: 0.45 + Math.random() * 0.25,
              color: Math.random() < 0.5 ? '#fb923c' : '#fde047',
              drag: 1.5,
              additive: true,
            });
          }

          // Gently spread fire to one adjacent dry wheat tile
          if (tile.burnSpreadTimer <= 0) {
            tile.burnSpreadTimer = 3.2 + Math.random() * 1.8;
            const dirs = [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ];
            const d = dirs[Math.floor(Math.random() * dirs.length)];
            const nr = r + d[1];
            const nc = c + d[0];
            if (nr >= 0 && nr < GRID_ROWS && nc >= 0 && nc < GRID_COLS) {
              const neighbor = this.grid[nr][nc];
              if (neighbor.state === 'wheat') {
                applyElementToTile(neighbor, 'fireball');
              } else if (neighbor.state === 'water' && Math.random() < 0.22) {
                applyElementToTile(neighbor, 'fireball');
              }
            }
          }

          if (tile.burnTimer <= 0) {
            tile.state = 'charred';
            tile.flashTimer = 0.2;
          }
        }
      }
    }
  }

  private applyElementInRadius(
    wx: number,
    wy: number,
    radius: number,
    element: SpellId | 'fire_breath',
  ): void {
    let triggeredReaction = false;
    let reactedSteam = false;
    let reactedFreeze = false;
    let reactedWater = false;
    let reactedFire = false;

    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const tile = this.grid[r][c];
        const center = tileCenter(c, r);
        if (distance(wx, wy, center.x, center.y) <= radius + 24) {
          const res = applyElementToTile(tile, element);
          if (res.changed) {
            triggeredReaction = true;
            if (res.reaction === 'extinguish' || res.reaction === 'evaporate' || res.reaction === 'melt') {
              reactedSteam = true;
              this.particles.burst(center.x, center.y, 7, {
                colors: ['#f1f5f9', '#cbd5e1', '#e2e8f0'],
                speedMin: 24,
                speedMax: 85,
                sizeMin: 5,
                sizeMax: 11,
                lifeMin: 0.35,
                lifeMax: 0.65,
                drag: 2.5,
              });
            } else if (res.reaction === 'freeze') {
              reactedFreeze = true;
              this.particles.burst(center.x, center.y, 5, {
                colors: ['#bae6fd', '#38bdf8', '#ffffff'],
                speedMin: 30,
                speedMax: 100,
                sizeMin: 2.5,
                sizeMax: 5,
                lifeMin: 0.22,
                lifeMax: 0.42,
                additive: true,
              });
            } else if (res.reaction === 'refill') {
              reactedWater = true;
              this.particles.burst(center.x, center.y, 5, {
                colors: ['#60a5fa', '#bae6fd', '#3b82f6'],
                speedMin: 25,
                speedMax: 90,
                sizeMin: 3,
                sizeMax: 6,
                lifeMin: 0.25,
                lifeMax: 0.45,
              });
            } else if (res.reaction === 'ignite') {
              reactedFire = true;
            }
          }
        }
      }
    }

    // Hay bales can ignite or be extinguished!
    for (let i = 0; i < this.obstacles.length; i++) {
      const obs = this.obstacles[i];
      if (obs.kind !== 'haybale') continue;
      const ox = obs.x + obs.w / 2;
      const oy = obs.y + obs.h / 2;
      if (distance(wx, wy, ox, oy) <= radius + 24) {
        if (element === 'fireball' || element === 'fire_breath') {
          obs.burningTimer = Math.max(obs.burningTimer, 5.5);
        } else if (element === 'freeze' || element === 'waterball') {
          obs.burningTimer = 0;
        }
      }
    }

    if (triggeredReaction) {
      if (reactedSteam) this.sfx.playElementalBurst('steam');
      else if (reactedFreeze) this.sfx.playElementalBurst('ice');
      else if (reactedWater) this.sfx.playElementalBurst('water');
      else if (reactedFire) this.sfx.playElementalBurst('fire');
    }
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
    p.wetTimer = Math.max(0, p.wetTimer - dt);

    if (p.ghostHp > p.hp) {
      p.ghostHp = Math.max(p.hp, p.ghostHp - dt * 1.4);
    } else {
      p.ghostHp = p.hp;
    }

    // Tile underfoot interaction (ice glide, water soak, burning ground)
    const under = worldToTileCoords(p.x, p.y);
    const tile = under ? this.grid[under.row][under.col] : null;
    p.onIce = tile?.state === 'ice';
    if (tile?.state === 'water') {
      p.wetTimer = 2.0;
      p.burnTimer = 0;
    } else if (tile?.state === 'burning' && p.dashTimer <= 0) {
      p.burnTimer = Math.max(p.burnTimer, 1.4);
    }

    if (p.burnTimer > 0) {
      p.burnTimer -= dt;
      p.burnTickTimer -= dt;
      if (Math.random() < dt * 10) {
        this.particles.spawn({
          x: p.x + (Math.random() - 0.5) * 18,
          y: p.y - 6 + (Math.random() - 0.5) * 16,
          vx: (Math.random() - 0.5) * 20,
          vy: -36,
          size: 2.8,
          maxLife: 0.32,
          color: Math.random() < 0.5 ? '#fb923c' : '#fde047',
          additive: true,
        });
      }
      if (p.burnTickTimer <= 0) {
        p.burnTickTimer = PLAYER_CONFIG.burnTickInterval;
        this.damagePlayer(PLAYER_CONFIG.burnDamagePerTick, p.x, p.y + 12, false);
      }
    }

    // Input direction (keyboard + left virtual joystick)
    let ix = this.moveStickX;
    let iy = this.moveStickY;
    if (this.keysHeld.has('KeyW') || this.keysHeld.has('ArrowUp')) iy -= 1;
    if (this.keysHeld.has('KeyS') || this.keysHeld.has('ArrowDown')) iy += 1;
    if (this.keysHeld.has('KeyA') || this.keysHeld.has('ArrowLeft')) ix -= 1;
    if (this.keysHeld.has('KeyD') || this.keysHeld.has('ArrowRight')) ix += 1;

    const rawMag = Math.hypot(ix, iy);
    const inputDir =
      rawMag > 1
        ? { x: ix / rawMag, y: iy / rawMag }
        : rawMag > 0.08
          ? { x: ix, y: iy }
          : { x: 0, y: 0 };

    if (this.aimStickActive && (this.aimStickX !== 0 || this.aimStickY !== 0)) {
      p.aimAngle = Math.atan2(this.aimStickY, this.aimStickX);
    } else if (this.pointerActive) {
      p.aimAngle = Math.atan2(this.mouseWorldY - p.y, this.mouseWorldX - p.x);
    } else if (inputDir.x !== 0 || inputDir.y !== 0) {
      p.aimAngle = Math.atan2(inputDir.y, inputDir.x);
    }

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
      const speedMult = p.onIce ? 1.18 : tile?.state === 'water' ? 0.86 : 1.0;
      const accel = p.onIce ? 4.5 : PLAYER_CONFIG.accel;
      const drag = p.onIce ? 2.4 : PLAYER_CONFIG.drag;
      const targetVx = inputDir.x * PLAYER_CONFIG.moveSpeed * speedMult;
      const targetVy = inputDir.y * PLAYER_CONFIG.moveSpeed * speedMult;
      const blend = 1 - Math.exp(-(inputDir.x !== 0 || inputDir.y !== 0 ? accel : drag) * dt);
      p.vx += (targetVx - p.vx) * blend;
      p.vy += (targetVy - p.vy) * blend;
    }

    const prevX = p.x;
    const prevY = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;

    const resolved = resolveCircleObstacles(p.x, p.y, p.radius, this.obstacles);
    p.x = clamp(resolved.x, WALL_THICKNESS + p.radius, ARENA_WIDTH - WALL_THICKNESS - p.radius);
    p.y = clamp(resolved.y, WALL_THICKNESS + p.radius, ARENA_HEIGHT - WALL_THICKNESS - p.radius);

    p.walkDistance += Math.hypot(p.x - prevX, p.y - prevY);

    const targetLagX = clamp(-p.vx * 0.032, -9, 9);
    const targetLagY = clamp(-p.vy * 0.032, -9, 9);
    p.hatLagX += (targetLagX - p.hatLagX) * (1 - Math.exp(-12 * dt));
    p.hatLagY += (targetLagY - p.hatLagY) * (1 - Math.exp(-12 * dt));

    const squashRecover = 1 - Math.exp(-14 * dt);
    p.squashX += (1 - p.squashX) * squashRecover;
    p.squashY += (1 - p.squashY) * squashRecover;

    const wantsCast =
      this.mouseDown || this.aimStickActive || this.keysHeld.has('Space') || p.castBufferTimer > 0;
    if (wantsCast && p.castCooldown <= 0 && p.dashTimer <= 0) {
      this.castFromWand();
    }
  }

  private updatePickups(dt: number): void {
    const p = this.player;
    this.fullInvToastCooldown = Math.max(0, this.fullInvToastCooldown - dt);
    for (let i = 0; i < this.pickups.length; i++) {
      const pk = this.pickups[i];
      if (pk.collected) continue;
      pk.bobPhase += dt * 3.4;

      if (distance(p.x, p.y, pk.x, pk.y) <= p.radius + 26) {
        const added = addItemToInventory(this.inventory, { uid: pk.uid, id: pk.spellId });
        if (added.placedIndex === -1) {
          if (this.fullInvToastCooldown <= 0) {
            this.fullInvToastCooldown = 2.0;
            this.triggerPickupToast('Inventory full (10/10)');
          }
          continue;
        }
        pk.collected = true;
        this.inventory = added.inventory;
        const def = SPELL_DEFS[pk.spellId];
        this.sfx.playPickup();
        this.particles.burst(pk.x, pk.y, 16, {
          colors: [def.color, def.accentColor, '#ffffff'],
          speedMin: 40,
          speedMax: 150,
          sizeMin: 2.8,
          sizeMax: 5.5,
          lifeMin: 0.25,
          lifeMax: 0.5,
          additive: true,
        });
        this.floatingTexts.push({
          x: pk.x,
          y: pk.y - 26,
          vy: -56,
          text: `+${def.name}`,
          color: def.accentColor,
          life: 1.0,
          maxLife: 1.0,
          scale: 1.05,
        });
        this.triggerPickupToast(`+${def.name} · Drag onto wand`);
        this.emitHud(true);
      }
    }
  }

  private castFromWand(): void {
    this.ensureActiveSlotValid();
    const slotItem = this.wandSlots[this.activeWandIndex];
    if (!slotItem) return;

    const def = SPELL_DEFS[slotItem.id];
    const p = this.player;
    p.castCooldown = def.cooldown;
    p.castMaxCooldown = def.cooldown;
    p.castBufferTimer = 0;
    p.castRecoil = 1;
    p.wandGlow = 1;
    p.wandGlowColor = def.color;
    p.squashX = 1.09;
    p.squashY = 0.92;

    const dirX = Math.cos(p.aimAngle);
    const dirY = Math.sin(p.aimAngle);
    const mx = p.x + dirX * 32;
    const my = p.y - 6 + dirY * 32;

    this.projectiles.push({
      id: this.nextId++,
      spellId: slotItem.id,
      x: mx,
      y: my,
      prevX: p.x + dirX * 14,
      prevY: p.y - 6 + dirY * 14,
      vx: dirX * def.speed,
      vy: dirY * def.speed,
      radius: def.radius,
      damage: def.damage,
      knockback: def.knockback,
      aoeRadius: def.aoeRadius,
      life: def.maxLife,
      maxLife: def.maxLife,
      trail: [{ x: mx, y: my }],
    });

    this.particles.burst(mx, my, 6, {
      colors: [def.accentColor, def.color, '#ffffff'],
      speedMin: 55,
      speedMax: 165,
      sizeMin: 2.2,
      sizeMax: 4.5,
      lifeMin: 0.14,
      lifeMax: 0.28,
      additive: true,
      shape: 'spark',
      baseAngle: p.aimAngle,
      spread: 0.9,
    });

    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.08);
    this.sfx.playCast(slotItem.id);

    // Advance cyclically to the next slotted spell on the 5-slot wand!
    this.activeWandIndex = findNextOccupiedSlot(this.wandSlots, this.activeWandIndex);
    this.emitHud(true);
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
        this.waveTransitionTimer = 1.65;
        this.sfx.playWaveClear();
        this.triggerWaveBanner(`Wave ${this.wave} Cleared`);
      } else {
        this.waveTransitionTimer -= dt;
        if (this.waveTransitionTimer <= 0) {
          this.beginWave(this.wave + 1);
          this.triggerWaveBanner(
            this.wave === 3 ? 'Final Boss · Ember Bear' : `Wave ${this.wave} · Larger Pack`,
          );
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
      kind === 'bear' ? 290 : 230,
      stats.radius + 10,
      this.obstacles,
      this.spawnCursor++,
    );

    this.telegraphs.push({
      id: this.nextId++,
      kind,
      x: pt.x,
      y: pt.y,
      timer: kind === 'bear' ? 1.15 : 0.85,
      duration: kind === 'bear' ? 1.15 : 0.85,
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
      burnTimer: 0,
      burnTickTimer: 0.6,
      freezeTimer: 0,
      wetTimer: 0,
      windupTimer: 0,
      windupDuration: stats.windupDuration,
      attackCooldown: 0.4 + Math.random() * 0.4,
      lungeTimer: 0,
      lungeDirX: 0,
      lungeDirY: 0,
      breathWindupTimer: 0,
      breathActiveTimer: 0,
      breathCooldown: 2.8,
      breathAngle: 0,
      breathSweepDir: 1,
      koTimer: 0,
      koDuration: kind === 'bear' ? 0.65 : 0.34,
      squashX: 1.24,
      squashY: 0.74,
      orbitPhase: Math.random() * Math.PI * 2,
    });

    if (kind === 'bear') {
      this.sfx.playBearRoar();
      this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.55);
    }

    this.particles.burst(x, y, kind === 'bear' ? 24 : 10, {
      colors: kind === 'bear' ? ['#fb923c', '#92400e', '#fde047'] : ['#d6d3d1', '#78716c', '#fef3c7'],
      speedMin: 40,
      speedMax: 160,
      sizeMin: 3,
      sizeMax: 7,
      lifeMin: 0.25,
      lifeMax: 0.5,
    });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const b = this.projectiles[i];
      const def = SPELL_DEFS[b.spellId];
      b.prevX = b.x;
      b.prevY = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      b.trail.push({ x: b.x, y: b.y });
      if (b.trail.length > 9) b.trail.shift();

      // Continuous ground interaction along flight path for Fireball / Freeze / Water Ball
      const coord = worldToTileCoords(b.x, b.y);
      if (coord) {
        const tile = this.grid[coord.row][coord.col];
        if (b.spellId === 'fireball' && (tile.state === 'wheat' || tile.state === 'water' || tile.state === 'ice')) {
          this.applyElementInRadius(b.x, b.y, 26, 'fireball');
        } else if (b.spellId === 'freeze' && (tile.state === 'burning' || tile.state === 'water')) {
          this.applyElementInRadius(b.x, b.y, 32, 'freeze');
        } else if (b.spellId === 'waterball' && (tile.state === 'burning' || tile.state === 'dry_bed')) {
          this.applyElementInRadius(b.x, b.y, 32, 'waterball');
        }
      }

      if (Math.random() < 0.7) {
        this.particles.spawn({
          x: b.x + (Math.random() - 0.5) * 8,
          y: b.y + (Math.random() - 0.5) * 8,
          vx: -b.vx * 0.08 + (Math.random() - 0.5) * 35,
          vy: -b.vy * 0.08 + (Math.random() - 0.5) * 35,
          size: 2.6 + Math.random() * 2.4,
          maxLife: 0.18 + Math.random() * 0.14,
          color: Math.random() < 0.55 ? def.color : def.accentColor,
          additive: true,
        });
      }

      if (b.life <= 0) {
        this.triggerSpellImpact(b);
        this.projectiles.splice(i, 1);
        continue;
      }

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
          this.triggerSpellImpact(b, obs, j);
          hitWall = true;
          break;
        }
      }
      if (hitWall) {
        this.projectiles.splice(i, 1);
        continue;
      }

      let hitEnemy = false;
      for (let j = 0; j < this.enemies.length; j++) {
        const e = this.enemies[j];
        if (e.koTimer > 0) continue;
        if (circleIntersectsCircle(b.x, b.y, b.radius + 4, e.x, e.y, e.radius)) {
          this.triggerSpellImpact(b, undefined, undefined, e);
          hitEnemy = true;
          break;
        }
      }
      if (hitEnemy) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private triggerSpellImpact(
    b: Projectile,
    obs?: Obstacle,
    obsIndex?: number,
    directEnemy?: Enemy,
  ): void {
    const def = SPELL_DEFS[b.spellId];

    // Elemental terrain burst around impact point!
    this.applyElementInRadius(b.x, b.y, b.aoeRadius, b.spellId);

    this.particles.spawn({
      x: b.x,
      y: b.y,
      vx: 0,
      vy: 0,
      size: 10,
      endSize: b.aoeRadius * 0.9,
      maxLife: 0.24,
      color: def.color,
      drag: 5,
      additive: true,
      shape: 'ring',
    });

    this.particles.burst(b.x, b.y, 14, {
      colors: [def.accentColor, def.color, '#ffffff'],
      speedMin: 60,
      speedMax: 210,
      sizeMin: 2.8,
      sizeMax: 6,
      lifeMin: 0.18,
      lifeMax: 0.4,
      additive: true,
    });

    if (obs && obs.destructible && obsIndex !== undefined) {
      obs.hp -= b.damage;
      obs.hitFlash = 0.08;
      if (obs.hp <= 0) {
        const cx = obs.x + obs.w / 2;
        const cy = obs.y + obs.h / 2;
        this.obstacles.splice(obsIndex, 1);
        this.particles.burst(cx, cy, 16, {
          colors: ['#eab308', '#ca8a04', '#a16207', '#fef08a'],
          speedMin: 60,
          speedMax: 200,
          sizeMin: 4,
          sizeMax: 8,
          lifeMin: 0.28,
          lifeMax: 0.56,
          shape: 'shard',
        });
      }
    }

    // Apply damage + elemental reaction to enemies hit (direct + small splash!)
    const hitDir = normalizeVec(b.vx, b.vy);
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.koTimer > 0) continue;
      const isDirect = e === directEnemy;
      const splashDist = distance(b.x, b.y, e.x, e.y);
      if (!isDirect && splashDist > b.aoeRadius + e.radius * 0.6) continue;

      const react = resolveEnemyElementInteraction(b.spellId, {
        burnTimer: e.burnTimer,
        freezeTimer: e.freezeTimer,
        wetTimer: e.wetTimer,
      });

      e.burnTimer = react.burnTimer;
      e.freezeTimer = react.freezeTimer;
      e.wetTimer = react.wetTimer;

      // Cancel bear breath if frozen!
      if (e.freezeTimer > 0 && e.kind === 'bear') {
        e.breathWindupTimer = 0;
        e.breathActiveTimer = 0;
      }

      const baseDmg = isDirect ? b.damage : Math.round(b.damage * 0.5);
      const totalDmg = baseDmg + (isDirect ? react.damageBonus : Math.round(react.damageBonus * 0.5));
      this.damageEnemy(e, totalDmg, hitDir.x, hitDir.y, b.knockback, isDirect ? react.reactionLabel : null, def.accentColor);
    }

    if (obs && !directEnemy) {
      this.sfx.playWallHit();
    } else if (b.spellId === 'fireball') {
      this.sfx.playElementalBurst('fire');
    } else if (b.spellId === 'freeze') {
      this.sfx.playElementalBurst('ice');
    } else {
      this.sfx.playElementalBurst('water');
    }
  }

  private damageEnemy(
    e: Enemy,
    amount: number,
    dirX: number,
    dirY: number,
    knockback: number,
    label: string | null,
    labelColor: string,
  ): void {
    e.hp -= amount;
    e.hitFlash = 0.065;
    const kbScale = e.kind === 'bear' ? 0.25 : 1;
    e.vx += dirX * knockback * kbScale;
    e.vy += dirY * knockback * kbScale;
    e.squashX = 1.18;
    e.squashY = 0.82;

    this.floatingTexts.push({
      x: e.x + (Math.random() - 0.5) * 14,
      y: e.y - e.radius - 10,
      vy: -64,
      text: String(Math.round(amount)),
      color: '#f8fafc',
      life: 0.5,
      maxLife: 0.5,
      scale: 1,
    });

    if (label) {
      this.floatingTexts.push({
        x: e.x,
        y: e.y - e.radius - 28,
        vy: -48,
        text: label,
        color: labelColor,
        life: 0.68,
        maxLife: 0.68,
        scale: 0.92,
      });
    }

    if (e.hp <= 0) {
      e.koTimer = e.koDuration;
      e.windupTimer = 0;
      e.lungeTimer = 0;
      e.breathActiveTimer = 0;
      e.breathWindupTimer = 0;
      this.kills += 1;
      const gained = calculateKillScore(e.scoreValue, this.wave);
      this.score += gained;
      if (this.score > this.bestScore) {
        this.bestScore = saveBestScore(this.score);
      }

      this.hitstopTimer = e.kind === 'bear' ? 0.08 : 0.032;
      this.cameraTrauma = Math.min(1, this.cameraTrauma + (e.kind === 'bear' ? 0.72 : 0.24));

      this.particles.burst(e.x, e.y, e.kind === 'bear' ? 32 : 16, {
        colors: e.kind === 'bear' ? ['#fb923c', '#fde047', '#78350f', '#ffffff'] : ['#d6d3d1', '#78716c', '#ef4444', '#fef3c7'],
        speedMin: 75,
        speedMax: 270,
        sizeMin: 3,
        sizeMax: e.kind === 'bear' ? 9 : 6,
        lifeMin: 0.25,
        lifeMax: 0.6,
        additive: true,
      });

      this.floatingTexts.push({
        x: e.x,
        y: e.y - e.radius - 42,
        vy: -46,
        text: `+${gained}`,
        color: '#f5d07a',
        life: 0.85,
        maxLife: 0.85,
        scale: e.kind === 'bear' ? 1.3 : 1.05,
      });

      this.sfx.playEnemyKill();
      this.emitHud(true);
    } else {
      this.sfx.playEnemyHit();
    }
  }

  private damagePlayer(amount: number, srcX: number, srcY: number, knock = true): void {
    const p = this.player;
    const dmgResult = applyDamageToPlayer(p.hp, amount, p.invulnTimer);
    if (!dmgResult.damaged) return;

    p.hp = dmgResult.hp;
    p.invulnTimer = PLAYER_CONFIG.invulnOnHit;
    p.hitFlash = 0.16;
    this.damageTaken += amount;
    this.screenFlashAlpha = 0.42;
    this.hitstopTimer = 0.055;
    this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.56);

    if (knock) {
      const k = normalizeVec(p.x - srcX, p.y - srcY);
      p.vx += k.x * 320;
      p.vy += k.y * 320;
    }

    this.particles.burst(p.x, p.y, 14, {
      colors: ['#ef4444', '#fca5a5', '#fee2e2'],
      speedMin: 65,
      speedMax: 220,
      sizeMin: 2.8,
      sizeMax: 5.5,
      lifeMin: 0.2,
      lifeMax: 0.42,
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

  private updateEnemies(dt: number): void {
    const p = this.player;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      e.breathCooldown = Math.max(0, e.breathCooldown - dt);
      e.wetTimer = Math.max(0, e.wetTimer - dt);

      if (e.koTimer > 0) {
        e.koTimer -= dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.vx *= Math.exp(-7 * dt);
        e.vy *= Math.exp(-7 * dt);
        if (e.koTimer <= 0) {
          this.enemies.splice(i, 1);
        }
        continue;
      }

      // Tile interactions under enemy feet
      const under = worldToTileCoords(e.x, e.y);
      const tile = under ? this.grid[under.row][under.col] : null;
      if (tile?.state === 'burning') {
        e.burnTimer = Math.max(e.burnTimer, 2.2);
      } else if (tile?.state === 'water') {
        e.wetTimer = Math.max(e.wetTimer, 2.5);
        e.burnTimer = 0;
      }

      // Burn damage over time
      if (e.burnTimer > 0) {
        e.burnTimer -= dt;
        e.burnTickTimer -= dt;
        if (Math.random() < dt * 9) {
          this.particles.spawn({
            x: e.x + (Math.random() - 0.5) * e.radius * 1.4,
            y: e.y - 8 + (Math.random() - 0.5) * e.radius,
            vx: (Math.random() - 0.5) * 18,
            vy: -36 - Math.random() * 20,
            size: 3.2,
            maxLife: 0.34,
            color: Math.random() < 0.5 ? '#fb923c' : '#fde047',
            additive: true,
          });
        }
        if (e.burnTickTimer <= 0) {
          e.burnTickTimer = 0.72;
          this.damageEnemy(e, e.kind === 'bear' ? 8 : 7, 0, 0, 0, null, '#fb923c');
          if (e.koTimer > 0) continue;
        }
      }

      // Frozen enemies are completely immobilized!
      if (e.freezeTimer > 0) {
        e.freezeTimer -= dt;
        e.vx *= Math.exp(-10 * dt);
        e.vy *= Math.exp(-10 * dt);
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        continue;
      }

      const stats = ENEMY_STATS[e.kind];
      const distToPlayer = distance(e.x, e.y, p.x, p.y);
      const toPlayer = normalizeVec(p.x - e.x, p.y - e.y);
      e.facingX = toPlayer.x;
      e.facingY = toPlayer.y;

      const sr = 1 - Math.exp(-11 * dt);
      e.squashX += (1 - e.squashX) * sr;
      e.squashY += (1 - e.squashY) * sr;

      // Bear Fire Breath attack state machine
      if (e.kind === 'bear' && e.breathWindupTimer > 0) {
        e.breathWindupTimer -= dt;
        e.vx *= Math.exp(-9 * dt);
        e.vy *= Math.exp(-9 * dt);
        if (e.breathWindupTimer <= 0) {
          e.breathActiveTimer = 1.35;
          this.sfx.playBearRoar();
          this.cameraTrauma = Math.min(1, this.cameraTrauma + 0.32);
        }
      } else if (e.kind === 'bear' && e.breathActiveTimer > 0) {
        e.breathActiveTimer -= dt;
        e.breathAngle += e.breathSweepDir * dt * 0.65;
        e.vx *= Math.exp(-9 * dt);
        e.vy *= Math.exp(-9 * dt);
        this.emitBearFireBreath(e, dt);
        if (e.breathActiveTimer <= 0) {
          e.breathCooldown = 4.2;
        }
      } else if (e.windupTimer > 0) {
        e.windupTimer -= dt;
        e.vx *= Math.exp(-10 * dt);
        e.vy *= Math.exp(-10 * dt);
        e.squashX = 1.18;
        e.squashY = 0.8;
        if (e.windupTimer <= 0) {
          e.lungeTimer = e.kind === 'bear' ? 0.32 : 0.24;
          e.lungeDirX = toPlayer.x;
          e.lungeDirY = toPlayer.y;
        }
      } else if (e.lungeTimer > 0) {
        e.lungeTimer -= dt;
        e.vx = e.lungeDirX * stats.lungeSpeed;
        e.vy = e.lungeDirY * stats.lungeSpeed;
        if (e.lungeTimer <= 0) {
          e.attackCooldown = e.kind === 'bear' ? 1.25 : 0.88;
        }
      } else {
        const steer = computeEnemySteering(
          e.x,
          e.y,
          e.radius,
          p.x,
          p.y,
          e.avoidBias,
          this.obstacles,
        );
        const speedMod = e.wetTimer > 0 ? 0.72 : tile?.state === 'ice' ? 1.14 : 1.0;
        const blend = 1 - Math.exp(-6.5 * dt);
        e.vx += (steer.x * e.speed * speedMod - e.vx) * blend;
        e.vy += (steer.y * e.speed * speedMod - e.vy) * blend;

        // Bear starts fire breath when at mid-range
        if (
          e.kind === 'bear' &&
          distToPlayer > 110 &&
          distToPlayer < 360 &&
          e.breathCooldown <= 0
        ) {
          e.breathWindupTimer = 0.65;
          e.breathAngle = Math.atan2(p.y - e.y, p.x - e.x) - 0.32;
          e.breathSweepDir = 1;
          this.sfx.playTelegraph();
        } else if (distToPlayer < stats.attackRange && e.attackCooldown <= 0 && p.dashTimer <= 0) {
          e.windupTimer = e.windupDuration;
          this.sfx.playTelegraph();
        }
      }

      // Soft pack separation
      for (let j = i - 1; j >= 0; j--) {
        const other = this.enemies[j];
        if (other.koTimer > 0) continue;
        const dx = e.x - other.x;
        const dy = e.y - other.y;
        const d = Math.hypot(dx, dy);
        const minSep = e.radius + other.radius + 5;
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

      e.hopPhase += (Math.hypot(e.vx, e.vy) * 0.07 + 1.6) * dt;

      if (
        p.dashTimer <= 0 &&
        circleIntersectsCircle(e.x, e.y, e.radius * 0.85, p.x, p.y, p.radius * 0.9)
      ) {
        this.damagePlayer(e.damage, e.x, e.y);
      }
    }
  }

  private emitBearFireBreath(bear: Enemy, dt: number): void {
    const mx = bear.x + Math.cos(bear.breathAngle) * (bear.radius + 8);
    const my = bear.y - 6 + Math.sin(bear.breathAngle) * (bear.radius + 8);
    const coneRange = 225;
    const coneHalf = 0.28;

    // Dramatic billowing flame stream particles
    for (let k = 0; k < 3; k++) {
      const a = bear.breathAngle + (Math.random() - 0.5) * coneHalf * 1.6;
      const spd = 250 + Math.random() * 140;
      this.particles.spawn({
        x: mx,
        y: my,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 7 + Math.random() * 7,
        endSize: 18,
        maxLife: 0.42 + Math.random() * 0.2,
        color: Math.random() < 0.5 ? '#fb923c' : Math.random() < 0.65 ? '#ef4444' : '#fde047',
        drag: 1.8,
        additive: true,
      });
    }

    // Ignite wheat & evaporate ponds inside the flame cone!
    if (Math.random() < dt * 16) {
      const sampleDist = 75 + Math.random() * 145;
      const fx = bear.x + Math.cos(bear.breathAngle) * sampleDist;
      const fy = bear.y + Math.sin(bear.breathAngle) * sampleDist;
      this.applyElementInRadius(fx, fy, 42, 'fire_breath');
    }

    // Check player hit inside cone
    const p = this.player;
    const dp = distance(bear.x, bear.y, p.x, p.y);
    if (p.dashTimer <= 0 && dp <= coneRange) {
      const angToPlayer = Math.atan2(p.y - bear.y, p.x - bear.x);
      let diff = angToPlayer - bear.breathAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= coneHalf) {
        p.burnTimer = Math.max(p.burnTimer, 2.2);
        this.damagePlayer(1, bear.x, bear.y);
      }
    }
  }

  private updateObstacles(dt: number): void {
    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const obs = this.obstacles[i];
      obs.hitFlash = Math.max(0, obs.hitFlash - dt);
      if (obs.burningTimer > 0) {
        obs.burningTimer -= dt;
        if (Math.random() < dt * 8) {
          this.particles.spawn({
            x: obs.x + Math.random() * obs.w,
            y: obs.y + Math.random() * obs.h - obs.height * 0.4,
            vx: (Math.random() - 0.5) * 18,
            vy: -32,
            size: 3.4,
            maxLife: 0.35,
            color: '#fb923c',
            additive: true,
          });
        }
        if (obs.kind === 'haybale') {
          obs.hp -= dt * 7;
          if (obs.hp <= 0) {
            this.particles.burst(obs.x + obs.w / 2, obs.y + obs.h / 2, 14, {
              colors: ['#fb923c', '#ca8a04', '#3f3f46'],
              speedMin: 50,
              speedMax: 160,
              sizeMin: 4,
              sizeMax: 8,
              lifeMin: 0.3,
              lifeMax: 0.6,
              shape: 'shard',
            });
            this.obstacles.splice(i, 1);
          }
        }
      }
    }
  }

  private updateDashGhosts(dt: number): void {
    for (let i = this.dashGhosts.length - 1; i >= 0; i--) {
      this.dashGhosts[i].life -= dt;
      if (this.dashGhosts[i].life <= 0) this.dashGhosts.splice(i, 1);
    }
  }

  private updateFloatingTexts(dt: number): void {
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.life -= dt;
      f.y += f.vy * dt;
      f.vy *= Math.exp(-3.5 * dt);
      if (f.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  private emitHud(force: boolean): void {
    if (!force && this.lastEmittedPhase === this.phase && this.phase === 'title') return;
    this.lastEmittedPhase = this.phase;

    const livingEnemies = this.enemies.filter((e) => e.koTimer <= 0).length;
    const enemiesRemaining = livingEnemies + this.telegraphs.length + this.waveQueue.length;
    const boss = this.enemies.find((e) => e.kind === 'bear' && e.koTimer <= 0);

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
      pickupToast: this.pickupToast,
      wandSlots: [...this.wandSlots],
      activeWandIndex: this.activeWandIndex,
      inventory: [...this.inventory],
      playerBurning: this.player.burnTimer > 0,
      playerWet: this.player.wetTimer > 0,
      bossHp: boss ? Math.max(0, boss.hp) : 0,
      bossMaxHp: boss ? boss.maxHp : 0,
      bossName: boss ? 'Ember Bear' : null,
      bossFrozen: boss ? boss.freezeTimer > 0 : false,
      bossBurning: boss ? boss.burnTimer > 0 : false,
    });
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
      grad.addColorStop(0.45, `rgba(${outerRgb}, 0.34)`);
      grad.addColorStop(1, `rgba(${outerRgb}, 0)`);
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, size, size);
    }
    return c;
  }

  // ---------------------------------------------------------------------------
  // Render Pipeline
  // ---------------------------------------------------------------------------

  private render(): void {
    if (this.phase === 'title') {
      return;
    }

    if (this.phase !== 'playing') {
      if (!this.needsStaticRedraw) {
        return;
      }
      this.needsStaticRedraw = false;
    }

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Warm deep twilight meadow outer border
    ctx.fillStyle = '#22281c';
    ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);

    ctx.save();
    ctx.translate(
      this.viewOriginX + this.camOffsetX * this.viewScale,
      this.viewOriginY + this.camOffsetY * this.viewScale,
    );
    ctx.scale(this.viewScale, this.viewScale);

    // 1. Dynamic wheat field, lakes, ice, evaporated dry beds & burning ground
    this.drawFieldGrid(ctx);

    // 2. Bear fire breath ground telegraph cone
    this.drawBearBreathTelegraphs(ctx);

    // 3. Enemy spawn runes
    this.drawSpawnTelegraphs(ctx);

    // 4. Dash ghosts
    this.drawDashGhosts(ctx);

    // 5. Enemy bite telegraph rings
    this.drawEnemyTelegraphRings(ctx);

    // 6. Y-sorted entities: obstacles, spell pickups, wolves, bear, wizard
    const drawList: Array<{ sortY: number; draw: () => void }> = [];

    for (let i = 0; i < this.obstacles.length; i++) {
      const obs = this.obstacles[i];
      drawList.push({
        sortY: obs.y + obs.h,
        draw: () => this.drawObstacle(ctx, obs),
      });
    }

    for (let i = 0; i < this.pickups.length; i++) {
      const pk = this.pickups[i];
      if (!pk.collected) {
        drawList.push({
          sortY: pk.y + 8,
          draw: () => this.drawPickup(ctx, pk),
        });
      }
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

    // 7. Elemental spell projectiles
    this.drawProjectiles(ctx);

    // 8. Pooled particle effects
    this.particles.render(ctx);

    // 9. Warm sunlit drifting pollen motes
    this.drawAmbientMotes(ctx);

    // 10. Floating damage & reaction labels
    this.drawFloatingTexts(ctx);

    // 11. Reticle (mouse cursor OR directional stick reticle ahead of wizard)
    if (this.phase === 'playing') {
      if (this.aimStickActive) {
        const rx = this.player.x + Math.cos(this.player.aimAngle) * 110;
        const ry = this.player.y + Math.sin(this.player.aimAngle) * 110;
        this.drawReticle(ctx, rx, ry);
      } else if (this.pointerActive) {
        this.drawReticle(ctx, this.mouseWorldX, this.mouseWorldY);
      }
    }

    ctx.restore();

    if (this.screenFlashAlpha > 0.01) {
      ctx.fillStyle = `rgba(239, 68, 68, ${this.screenFlashAlpha * 0.45})`;
      ctx.fillRect(0, 0, this.viewWidth, this.viewHeight);
    }
  }

  private drawFieldGrid(ctx: CanvasRenderingContext2D): void {
    // Seamless sunlit golden meadow ground (zero harsh checkerboard grid!)
    ctx.fillStyle = '#735e30';
    ctx.fillRect(
      FIELD_ORIGIN_X,
      FIELD_ORIGIN_Y,
      ARENA_WIDTH - WALL_THICKNESS * 2,
      ARENA_HEIGHT - WALL_THICKNESS * 2,
    );

    const t = this.worldTime;
    const isPondMember = (c: number, r: number): boolean => {
      if (r < 0 || r >= GRID_ROWS || c < 0 || c >= GRID_COLS) return false;
      const st = this.grid[r][c].state;
      return st === 'water' || st === 'ice' || st === 'dry_bed';
    };
    const seededFrac = (n: number): number => {
      const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return s - Math.floor(s);
    };

    // Pass 1: Soft organic terrain bases (clearing, lakes, ice, dry basins, scorch)
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const tile = this.grid[r][c];
        const x = FIELD_ORIGIN_X + c * TILE_SIZE;
        const y = FIELD_ORIGIN_Y + r * TILE_H;
        const w = TILE_SIZE;
        const h = TILE_H;

        if (tile.state === 'wheat') {
          // Subtle sunlit patch variation so the field reads lush, not flat
          const shade = seededFrac(r * 37 + c * 17 + tile.seed);
          if (shade > 0.55) {
            ctx.fillStyle = 'rgba(202, 168, 72, 0.14)';
            ctx.beginPath();
            ctx.ellipse(x + w * 0.5, y + h * 0.5, w * 0.62, h * 0.6, 0, 0, Math.PI * 2);
            ctx.fill();
          } else if (shade < 0.28) {
            ctx.fillStyle = 'rgba(72, 58, 24, 0.12)';
            ctx.beginPath();
            ctx.ellipse(x + w * 0.5, y + h * 0.5, w * 0.58, h * 0.55, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (tile.state === 'dirt') {
          ctx.fillStyle = '#8b714e';
          ctx.beginPath();
          ctx.roundRect(x - 4, y - 4, w + 8, h + 8, 18);
          ctx.fill();
          if (tile.seed % 2 === 0) {
            ctx.fillStyle = 'rgba(222, 200, 162, 0.30)';
            ctx.beginPath();
            ctx.arc(x + seededFrac(r * 13 + c * 29) * 40 + 12, y + seededFrac(r * 23 + c * 11) * 40 + 12, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (tile.state === 'water' || tile.state === 'ice' || tile.state === 'dry_bed') {
          const nTop = isPondMember(c, r - 1);
          const nBot = isPondMember(c, r + 1);
          const nLeft = isPondMember(c - 1, r);
          const nRight = isPondMember(c + 1, r);
          const radii = [
            !nTop && !nLeft ? 20 : 0,
            !nTop && !nRight ? 20 : 0,
            !nBot && !nRight ? 20 : 0,
            !nBot && !nLeft ? 20 : 0,
          ];

          // Sandy bank lip drawn only along outer shoreline edges
          ctx.fillStyle = '#9c8256';
          ctx.beginPath();
          ctx.roundRect(x - (nLeft ? 1 : 4), y - (nTop ? 1 : 4), w + (nLeft ? 1 : 4) + (nRight ? 1 : 4), h + (nTop ? 1 : 4) + (nBot ? 1 : 4), radii);
          ctx.fill();

          if (tile.state === 'water') {
            ctx.fillStyle = '#297cb3';
            ctx.beginPath();
            ctx.roundRect(x - (nLeft ? 2 : 0), y - (nTop ? 2 : 0), w + (nLeft ? 2 : 0) + (nRight ? 2 : 0), h + (nTop ? 2 : 0) + (nBot ? 2 : 0), radii);
            ctx.fill();

            // Gentle sunlit water ripple
            const waveX = x + 10 + ((tile.seed + t * 18) % 28);
            const waveY = y + 22 + Math.sin(t * 2.2 + tile.seed) * 3;
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.58)';
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(waveX, waveY);
            ctx.lineTo(waveX + 18, waveY);
            ctx.stroke();
          } else if (tile.state === 'ice') {
            ctx.fillStyle = '#7dd3fc';
            ctx.beginPath();
            ctx.roundRect(x - (nLeft ? 2 : 0), y - (nTop ? 2 : 0), w + (nLeft ? 2 : 0) + (nRight ? 2 : 0), h + (nTop ? 2 : 0) + (nBot ? 2 : 0), radii);
            ctx.fill();

            ctx.fillStyle = 'rgba(224, 242, 254, 0.52)';
            ctx.beginPath();
            ctx.roundRect(x + 4, y + 4, w - 8, h - 8, 8);
            ctx.fill();

            // Crisp ice fracture highlights
            const jx = seededFrac(r * 19 + c * 31) * 10 - 5;
            const jy = seededFrac(r * 41 + c * 7) * 10 - 5;
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
            ctx.lineWidth = 1.9;
            ctx.beginPath();
            ctx.moveTo(x + 12 + jx, y + 14);
            ctx.lineTo(x + 32 + jx, y + 30 + jy);
            ctx.lineTo(x + 50, y + 18 + jy);
            ctx.moveTo(x + 32 + jx, y + 30 + jy);
            ctx.lineTo(x + 24, y + 52);
            ctx.stroke();
          } else {
            // Flat cracked earthen ground revealed beneath evaporated lake!
            ctx.fillStyle = '#9a805d';
            ctx.beginPath();
            ctx.roundRect(x - (nLeft ? 2 : 0), y - (nTop ? 2 : 0), w + (nLeft ? 2 : 0) + (nRight ? 2 : 0), h + (nTop ? 2 : 0) + (nBot ? 2 : 0), radii);
            ctx.fill();

            const ox = (seededFrac(r * 23 + c * 13) - 0.5) * 12;
            const oy = (seededFrac(r * 11 + c * 43) - 0.5) * 12;
            ctx.strokeStyle = 'rgba(62, 46, 29, 0.44)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(x + 14 + ox, y + 18);
            ctx.lineTo(x + 31 + ox * 0.5, y + 30 + oy * 0.5);
            ctx.lineTo(x + 48, y + 20 + oy);
            ctx.moveTo(x + 31 + ox * 0.5, y + 30 + oy * 0.5);
            ctx.lineTo(x + 37 - ox * 0.4, y + 49);
            ctx.stroke();
          }
        } else if (tile.state === 'charred' || tile.state === 'burning') {
          ctx.fillStyle = tile.state === 'burning' ? 'rgba(54, 34, 22, 0.88)' : 'rgba(46, 40, 34, 0.82)';
          ctx.beginPath();
          ctx.ellipse(x + w / 2, y + h / 2, w * 0.58, h * 0.56, 0, 0, Math.PI * 2);
          ctx.fill();

          if (tile.state === 'charred' && tile.seed % 3 === 0) {
            ctx.fillStyle = 'rgba(234, 88, 12, 0.48)';
            ctx.beginPath();
            ctx.arc(x + 26, y + 36, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    // Pass 2: Natural organic golden wheat clusters, burning flames & soft tile flashes
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const tile = this.grid[r][c];
        const x = FIELD_ORIGIN_X + c * TILE_SIZE;
        const y = FIELD_ORIGIN_Y + r * TILE_H;

        if (tile.state === 'wheat') {
          const wind = Math.sin(t * 2.0 + c * 0.5 + r * 0.35) * 4.2;
          ctx.lineCap = 'round';
          for (let s = 0; s < 6; s++) {
            const hKey = r * 197 + c * 53 + s * 17 + tile.seed * 7;
            const sx = x + 10 + seededFrac(hKey) * (TILE_SIZE - 20);
            const sy = y + 20 + seededFrac(hKey + 3) * (TILE_H - 22);
            const stalkH = 15 + seededFrac(hKey + 9) * 9;
            const tilt = (seededFrac(hKey + 13) - 0.5) * 6;
            const tipX = sx + wind + tilt;

            // Back leafy blade
            ctx.strokeStyle = '#927428';
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(sx + wind * 0.35 + (s % 2 === 0 ? 4 : -4), sy - 6, sx + wind * 0.55 + (s % 2 === 0 ? 7 : -7), sy - 10);
            ctx.stroke();

            // Main golden wheat stem
            ctx.strokeStyle = '#7c3f12';
            ctx.lineWidth = 3.4;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(sx + wind * 0.5 + tilt * 0.4, sy - stalkH * 0.55, tipX, sy - stalkH);
            ctx.stroke();

            ctx.strokeStyle = s % 2 === 0 ? '#facc15' : '#eab308';
            ctx.lineWidth = 2.1;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.quadraticCurveTo(sx + wind * 0.5 + tilt * 0.4, sy - stalkH * 0.55, tipX, sy - stalkH);
            ctx.stroke();

            // Plump golden wheat ear
            ctx.fillStyle = s % 3 === 0 ? '#fef9c3' : '#fef08a';
            ctx.beginPath();
            ctx.ellipse(tipX, sy - stalkH, 2.7, 5.1, tilt * 0.04 + 0.12, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (tile.state === 'burning') {
          const sway = Math.sin(t * 10 + tile.seed) * 4;
          const drawFlame = (fx: number, fy: number, fh: number) => {
            ctx.fillStyle = '#ea580c';
            ctx.beginPath();
            ctx.moveTo(fx - 10, fy);
            ctx.quadraticCurveTo(fx - 9, fy - fh * 0.6, fx + sway * 0.5, fy - fh);
            ctx.quadraticCurveTo(fx + 9, fy - fh * 0.6, fx + 10, fy);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.moveTo(fx - 5, fy - 1);
            ctx.quadraticCurveTo(fx - 4, fy - fh * 0.45, fx + sway * 0.3, fy - fh * 0.62);
            ctx.quadraticCurveTo(fx + 4, fy - fh * 0.45, fx + 5, fy - 1);
            ctx.closePath();
            ctx.fill();
          };
          drawFlame(x + 20, y + 30, 22 + Math.sin(t * 13 + tile.seed) * 4);
          drawFlame(x + 44, y + 48, 25 + Math.cos(t * 11 + tile.seed) * 4);
          drawFlame(x + 30, y + 58, 18 + Math.sin(t * 15 + tile.seed) * 3);
        }

        if (tile.flashTimer > 0) {
          ctx.fillStyle = `rgba(255, 255, 255, ${tile.flashTimer * 0.55})`;
          ctx.beginPath();
          ctx.roundRect(x + 2, y + 2, TILE_SIZE - 4, TILE_H - 4, 12);
          ctx.fill();
        }
      }
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, obs: Obstacle): void {
    const x = obs.x;
    const y = obs.y;
    const w = obs.w;
    const d = obs.h;
    const h = obs.height;

    ctx.fillStyle = 'rgba(22, 19, 17, 0.35)';
    ctx.fillRect(x + 4, y + 6, w + 2, d + 4);

    if (obs.kind === 'fence') {
      const capY = y === 0 ? 0 : y - h;
      const capH = y === 0 ? d - h : d;
      const faceY = capY + capH;

      // Dark soil embankment under fence
      ctx.fillStyle = '#3f3425';
      ctx.fillRect(x, faceY, w, h);

      // Timber plank body
      ctx.fillStyle = '#785032';
      ctx.fillRect(x, capY, w, capH);

      // Horizontal/vertical wooden rail slat highlight
      ctx.fillStyle = '#9a6842';
      if (w >= capH) {
        ctx.fillRect(x, capY + 8, w, 12);
        ctx.fillRect(x, capY + capH - 18, w, 10);
        // Fence posts
        for (let px = x + 16; px < x + w; px += 96) {
          ctx.fillStyle = '#5f3d23';
          ctx.fillRect(px, capY - 2, 18, capH + 10);
          ctx.strokeStyle = INK_COLOR;
          ctx.lineWidth = 2.4;
          ctx.strokeRect(px, capY - 2, 18, capH + 10);
        }
      } else {
        ctx.fillRect(x + 8, capY, 12, capH);
        ctx.fillRect(x + w - 18, capY, 10, capH);
        for (let py = capY + 24; py < capY + capH; py += 96) {
          ctx.fillStyle = '#5f3d23';
          ctx.fillRect(x - 2, py, w + 4, 18);
          ctx.strokeStyle = INK_COLOR;
          ctx.lineWidth = 2.4;
          ctx.strokeRect(x - 2, py, w + 4, 18);
        }
      }

      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 2.6;
      ctx.strokeRect(x, capY, w, capH);
      return;
    }

    if (obs.kind === 'boulder') {
      ctx.fillStyle = '#57534e';
      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(x, y - h + 8, w, d + h - 8, 18);
      ctx.fill();
      ctx.stroke();

      // Sunlit top facet
      ctx.fillStyle = '#78716c';
      ctx.beginPath();
      ctx.roundRect(x + 6, y - h + 12, w - 12, d * 0.72, 14);
      ctx.fill();

      // Moss patch
      ctx.fillStyle = '#4d7c0f';
      ctx.beginPath();
      ctx.arc(x + 18, y - h + 24, 9, 0, Math.PI * 2);
      ctx.arc(x + 28, y - h + 20, 6, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    // Golden Hay Bale (destructible & ignitable!)
    const flash = obs.hitFlash > 0;
    ctx.fillStyle = flash ? '#fef9c3' : '#a16207';
    ctx.fillRect(x, y + d - h, w, h);
    ctx.fillStyle = flash ? '#ffffff' : '#eab308';
    ctx.fillRect(x, y - h, w, d);

    // Twine binding straps
    ctx.fillStyle = '#78350f';
    ctx.fillRect(x + 12, y - h, 5, d + h);
    ctx.fillRect(x + w - 17, y - h, 5, d + h);

    ctx.strokeStyle = obs.burningTimer > 0 ? '#ef4444' : INK_COLOR;
    ctx.lineWidth = 2.6;
    ctx.strokeRect(x, y - h, w, d);
    ctx.strokeRect(x, y + d - h, w, h);
  }

  private drawPickup(ctx: CanvasRenderingContext2D, pk: SpellPickup): void {
    const def = SPELL_DEFS[pk.spellId];
    const bob = Math.sin(pk.bobPhase) * 5;
    const x = pk.x;
    const y = pk.y;

    ctx.save();
    // Pulsing arcane ground ring
    ctx.strokeStyle = def.color;
    ctx.globalAlpha = 0.55 + Math.sin(pk.bobPhase) * 0.25;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(x, y + 6, 20, 10, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Soft glow sprite
    const glow =
      pk.spellId === 'fireball'
        ? this.fireGlowCanvas
        : pk.spellId === 'freeze'
          ? this.frostGlowCanvas
          : this.waterGlowCanvas;
    ctx.globalAlpha = 0.5;
    ctx.drawImage(glow, x - 34, y - 38 + bob, 68, 68);
    ctx.globalAlpha = 1;

    // Floating rune orb / emblem
    ctx.translate(x, y - 8 + bob);
    ctx.fillStyle = def.color;
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner elemental icon
    ctx.fillStyle = def.accentColor;
    if (pk.spellId === 'fireball') {
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.quadraticCurveTo(8, 0, 0, 8);
      ctx.quadraticCurveTo(-8, 0, 0, -8);
      ctx.fill();
    } else if (pk.spellId === 'freeze') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(0, 7);
      ctx.moveTo(-7, 0);
      ctx.lineTo(7, 0);
      ctx.moveTo(-5, -5);
      ctx.lineTo(5, 5);
      ctx.moveTo(5, -5);
      ctx.lineTo(-5, 5);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.quadraticCurveTo(7, 2, 0, 7);
      ctx.quadraticCurveTo(-7, 2, 0, -8);
      ctx.fill();
    }

    // Crisp pickup label
    ctx.font = '700 11px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.strokeStyle = '#141210';
    ctx.lineWidth = 3.5;
    ctx.strokeText(def.name, 0, -24);
    ctx.fillStyle = '#faf6ec';
    ctx.fillText(def.name, 0, -24);
    ctx.restore();
  }

  private drawBearBreathTelegraphs(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.kind !== 'bear' || e.koTimer > 0) continue;
      if (e.breathWindupTimer <= 0 && e.breathActiveTimer <= 0) continue;

      const isActive = e.breathActiveTimer > 0;
      const range = 225;
      const half = 0.28;

      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, range, e.breathAngle - half, e.breathAngle + half);
      ctx.closePath();

      ctx.fillStyle = isActive
        ? 'rgba(249, 115, 22, 0.28)'
        : 'rgba(239, 68, 68, 0.26)';
      ctx.fill();
      ctx.strokeStyle = isActive ? '#fde047' : '#ef4444';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawSpawnTelegraphs(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.telegraphs.length; i++) {
      const t = this.telegraphs[i];
      const p = 1 - t.timer / t.duration;
      const color = t.kind === 'bear' ? '#f97316' : '#fef3c7';

      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(this.worldTime * 3);
      ctx.globalAlpha = 0.3 + p * 0.6;
      ctx.strokeStyle = color;
      ctx.lineWidth = t.kind === 'bear' ? 3.5 : 2.5;
      const r = t.radius * (1.7 - p * 0.55);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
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
      ctx.fillStyle = '#38bdf8';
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
      ctx.globalAlpha = 0.5 + p * 0.45;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(0, 0, e.radius * (1.45 - p * 0.3), e.radius * 0.85 * (1.45 - p * 0.3), 0, 0, Math.PI * 2);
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

    // Shadow
    ctx.fillStyle = 'rgba(20, 18, 15, 0.42)';
    ctx.beginPath();
    ctx.ellipse(0, 10, 18, 8.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (blinkHide) ctx.globalAlpha = 0.55;

    if (Math.sin(p.aimAngle) < -0.15) {
      this.drawWand(ctx, p);
    }

    ctx.save();
    ctx.scale(p.squashX, p.squashY);
    ctx.translate(0, -bob);

    const flash = p.hitFlash > 0;

    // Cloak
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

    // Face
    ctx.fillStyle = flash ? '#ffffff' : '#13131f';
    ctx.beginPath();
    ctx.arc(0, -18, 10.5, 0, Math.PI * 2);
    ctx.fill();

    if (!flash) {
      const lx = Math.cos(p.aimAngle) * 3.5;
      const ly = Math.sin(p.aimAngle) * 1.8;
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.ellipse(lx - 3.6, -18 + ly, 2.2, 2.8, 0, 0, Math.PI * 2);
      ctx.ellipse(lx + 3.6, -18 + ly, 2.2, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hat brim
    ctx.fillStyle = flash ? '#ffffff' : '#4052a6';
    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -24, 23, 9.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!flash) {
      ctx.fillStyle = '#f0c665';
      ctx.beginPath();
      ctx.ellipse(0, -25, 12.2, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hat cone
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

    ctx.restore();

    if (Math.sin(p.aimAngle) >= -0.15) {
      this.drawWand(ctx, p);
    }

    ctx.restore();
  }

  private drawWand(ctx: CanvasRenderingContext2D, p: Player): void {
    const active = this.wandSlots[this.activeWandIndex];
    const color = active ? SPELL_DEFS[active.id].color : '#cbd5e1';
    const glowSprite =
      active?.id === 'fireball'
        ? this.fireGlowCanvas
        : active?.id === 'freeze'
          ? this.frostGlowCanvas
          : this.waterGlowCanvas;

    ctx.save();
    ctx.translate(0, -8);
    ctx.rotate(p.aimAngle);
    const recoil = p.castRecoil * 6;

    ctx.strokeStyle = INK_COLOR;
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(10 - recoil, 0);
    ctx.lineTo(30 - recoil, 0);
    ctx.stroke();

    ctx.strokeStyle = '#9a6337';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(10 - recoil, 0);
    ctx.lineTo(30 - recoil, 0);
    ctx.stroke();

    const cx = 34 - recoil;
    const cy = Math.sin(this.worldTime * 5.2) * 1.4;
    const glowR = 14 + p.wandGlow * 10;

    ctx.save();
    ctx.globalAlpha = 0.6 + p.wandGlow * 0.3;
    ctx.drawImage(glowSprite, cx - glowR, cy - glowR, glowR * 2, glowR * 2);
    ctx.restore();

    ctx.fillStyle = color;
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
    const frozen = e.freezeTimer > 0;
    const hop = isKo || frozen ? 0 : Math.abs(Math.sin(e.hopPhase)) * (e.kind === 'bear' ? 4 : 6);
    const dirSign = e.facingX >= 0 ? 1 : -1;

    ctx.save();
    ctx.translate(e.x, e.y);

    // Shadow
    ctx.fillStyle = `rgba(20, 18, 15, ${0.42 * koRatio})`;
    ctx.beginPath();
    ctx.ellipse(0, e.radius * 0.58, e.radius * 0.96, e.radius * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = koRatio;
    ctx.scale(e.squashX * dirSign, e.squashY);
    ctx.translate(0, -hop);

    if (e.kind === 'wolf') {
      const stride = Math.sin(e.hopPhase * 1.5) * 5;
      // Running legs
      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-10, 6);
      ctx.lineTo(-14 - stride, 16);
      ctx.moveTo(8, 6);
      ctx.lineTo(12 + stride, 16);
      ctx.stroke();

      ctx.strokeStyle = flash ? '#ffffff' : '#44403c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-10, 6);
      ctx.lineTo(-14 - stride, 16);
      ctx.moveTo(8, 6);
      ctx.lineTo(12 + stride, 16);
      ctx.stroke();

      // Bushy wagging tail
      const wag = Math.sin(e.hopPhase * 1.4) * 5;
      ctx.fillStyle = flash ? '#ffffff' : '#57534e';
      ctx.strokeStyle = INK_COLOR;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-15, -2);
      ctx.quadraticCurveTo(-29, -10 + wag, -25, 3 + wag * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sleek feral wolf torso
      ctx.fillStyle = flash ? '#ffffff' : e.windupTimer > 0 ? '#6b5e54' : '#78716c';
      ctx.beginPath();
      ctx.ellipse(-2, -1, 20, 10.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Back ear
      ctx.fillStyle = flash ? '#ffffff' : '#44403c';
      ctx.beginPath();
      ctx.moveTo(13, -12);
      ctx.lineTo(17, -23);
      ctx.lineTo(20, -11);
      ctx.fill();
      ctx.stroke();

      // Ruff & head
      ctx.fillStyle = flash ? '#ffffff' : '#57534e';
      ctx.beginPath();
      ctx.ellipse(12, -5, 11.5, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Front ear
      ctx.beginPath();
      ctx.moveTo(5, -12);
      ctx.lineTo(8, -24);
      ctx.lineTo(13, -12);
      ctx.fill();
      ctx.stroke();

      // Snout & fang hint
      ctx.fillStyle = flash ? '#ffffff' : '#44403c';
      ctx.beginPath();
      ctx.moveTo(17, -8);
      ctx.lineTo(29, -2);
      ctx.lineTo(17, 3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (!flash) {
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.moveTo(23, 0);
        ctx.lineTo(25, 4);
        ctx.lineTo(21, 1);
        ctx.fill();

        // Glowing amber eye
        ctx.fillStyle = e.windupTimer > 0 ? '#ef4444' : '#fbbf24';
        ctx.beginPath();
        ctx.arc(15, -7, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // MASSIVE EMBER BEAR BOSS
      const bodyColor = flash ? '#ffffff' : e.breathWindupTimer > 0 || e.breathActiveTimer > 0 ? '#5c3322' : '#4a3225';

      // Broad hunched shoulders & torso
      ctx.fillStyle = bodyColor;
      ctx.strokeStyle = e.breathWindupTimer > 0 ? '#ef4444' : INK_COLOR;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.ellipse(-2, -6, 36, 28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Heavy front paws
      ctx.fillStyle = flash ? '#ffffff' : '#332018';
      ctx.beginPath();
      ctx.ellipse(16, 18, 12, 8, 0, 0, Math.PI * 2);
      ctx.ellipse(-16, 18, 12, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Round bear head
      ctx.fillStyle = flash ? '#ffffff' : '#523628';
      ctx.beginPath();
      ctx.arc(18, -22, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Round ears
      ctx.beginPath();
      ctx.arc(6, -38, 7.5, 0, Math.PI * 2);
      ctx.arc(28, -38, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Muzzle snout
      ctx.fillStyle = flash ? '#ffffff' : '#855840';
      ctx.beginPath();
      ctx.ellipse(30, -18, 11, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      if (!flash) {
        // Fiery ember eyes & glowing breath maw
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(22, -26, 3.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(22.5, -26.5, 1.5, 0, Math.PI * 2);
        ctx.fill();

        // Dark nose
        ctx.fillStyle = '#1c1917';
        ctx.beginPath();
        ctx.ellipse(37, -20, 4.2, 3, 0, 0, Math.PI * 2);
        ctx.fill();

        if (e.breathWindupTimer > 0 || e.breathActiveTimer > 0) {
          ctx.fillStyle = '#fb923c';
          ctx.beginPath();
          ctx.arc(34, -12, 5.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    ctx.restore();

    // Status overlays (unflipped)
    if (frozen && !isKo) {
      ctx.save();
      ctx.translate(e.x, e.y - 4);
      ctx.fillStyle = 'rgba(125, 211, 252, 0.45)';
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.6;
      const s = e.radius * 1.15;
      ctx.beginPath();
      ctx.roundRect(-s, -s * 1.05, s * 2, s * 1.9, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    } else if (e.wetTimer > 0 && !isKo) {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(e.x + e.radius * 0.65, e.y - e.radius * 0.9, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Small HP bar above damaged wolves
    if (!isKo && e.kind === 'wolf' && e.hp < e.maxHp) {
      const bw = 34;
      const bh = 5;
      const bx = e.x - bw / 2;
      const by = e.y - e.radius - 16;
      ctx.fillStyle = '#161311';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(bx, by, bw * clamp(e.hp / e.maxHp, 0, 1), bh);
    }
  }

  private drawProjectiles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.projectiles.length; i++) {
      const b = this.projectiles[i];
      const def = SPELL_DEFS[b.spellId];
      const glow =
        b.spellId === 'fireball'
          ? this.fireGlowCanvas
          : b.spellId === 'freeze'
            ? this.frostGlowCanvas
            : this.waterGlowCanvas;

      if (b.trail.length > 1) {
        ctx.save();
        ctx.lineCap = 'round';
        for (let t = 1; t < b.trail.length; t++) {
          const ratio = t / b.trail.length;
          ctx.strokeStyle = def.color;
          ctx.globalAlpha = ratio * 0.58;
          ctx.lineWidth = b.radius * 1.8 * ratio;
          ctx.beginPath();
          ctx.moveTo(b.trail[t - 1].x, b.trail[t - 1].y);
          ctx.lineTo(b.trail[t].x, b.trail[t].y);
          ctx.stroke();
        }
        ctx.restore();
      }

      const haloR = b.radius * 3.0;
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.drawImage(glow, b.x - haloR, b.y - haloR, haloR * 2, haloR * 2);
      ctx.restore();

      ctx.fillStyle = def.accentColor;
      ctx.strokeStyle = def.outlineColor;
      ctx.lineWidth = 2.6;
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
      ctx.globalAlpha = m.alpha * (0.65 + Math.sin(this.worldTime * 2 + m.phase) * 0.35);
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
      ctx.font = `700 ${Math.round(15 * f.scale)}px "JetBrains Mono", monospace`;
      ctx.strokeStyle = '#141210';
      ctx.lineWidth = 4;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
    }
    ctx.restore();
  }

  private drawReticle(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    const active = this.wandSlots[this.activeWandIndex];
    const color = active ? SPELL_DEFS[active.id].color : '#fef3c7';

    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = 'rgba(255, 250, 235, 0.92)';
    ctx.lineWidth = 2;
    const r = 10 + this.player.castRecoil * 5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
