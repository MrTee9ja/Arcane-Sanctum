export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type SpellId = 'fireball' | 'freeze' | 'waterball';

export type TileState =
  | 'wheat'
  | 'burning'
  | 'charred'
  | 'water'
  | 'ice'
  | 'dry_bed'
  | 'dirt';

export type ObstacleKind = 'fence' | 'boulder' | 'haybale';

export type EnemyKind = 'wolf' | 'bear';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Obstacle extends Rect {
  id: string;
  kind: ObstacleKind;
  height: number;
  destructible: boolean;
  hp: number;
  maxHp: number;
  hitFlash: number;
  burningTimer: number;
}

export interface SpellItem {
  uid: string;
  id: SpellId;
}

export type SpellContainerKind = 'inventory' | 'wand';

export interface SpellSlotRef {
  kind: SpellContainerKind;
  index: number;
}

export interface SpellDef {
  id: SpellId;
  name: string;
  shortDesc: string;
  damage: number;
  speed: number;
  radius: number;
  cooldown: number;
  knockback: number;
  maxLife: number;
  aoeRadius: number;
  color: string;
  accentColor: string;
  outlineColor: string;
}

export interface SpellPickup {
  uid: string;
  spellId: SpellId;
  x: number;
  y: number;
  bobPhase: number;
  collected: boolean;
}

export interface FieldTile {
  col: number;
  row: number;
  state: TileState;
  burnTimer: number;
  burnSpreadTimer: number;
  seed: number;
  /** True if originally part of a lake patch (visual rim & refill context). */
  isLakeOrigin: boolean;
  /** Brief flash when a tile changes elemental state. */
  flashTimer: number;
}

export interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  invulnTimer: number;
  hitFlash: number;
  burnTimer: number;
  burnTickTimer: number;
  wetTimer: number;
  onIce: boolean;
  castCooldown: number;
  castMaxCooldown: number;
  castBufferTimer: number;
  castRecoil: number;
  dashCooldown: number;
  dashMaxCooldown: number;
  dashTimer: number;
  dashDirX: number;
  dashDirY: number;
  dashBufferTimer: number;
  walkDistance: number;
  squashX: number;
  squashY: number;
  hatLagX: number;
  hatLagY: number;
  ghostHp: number;
  wandGlow: number;
  wandGlowColor: string;
}

export interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  scoreValue: number;
  hitFlash: number;
  hopPhase: number;
  facingX: number;
  facingY: number;
  avoidBias: number;
  /** Elemental status effects on enemy */
  burnTimer: number;
  burnTickTimer: number;
  freezeTimer: number;
  wetTimer: number;
  /** Melee / breath attack state */
  windupTimer: number;
  windupDuration: number;
  attackCooldown: number;
  lungeTimer: number;
  lungeDirX: number;
  lungeDirY: number;
  /** Bear-only fire breath cone attack */
  breathWindupTimer: number;
  breathActiveTimer: number;
  breathCooldown: number;
  breathAngle: number;
  breathSweepDir: number;
  koTimer: number;
  koDuration: number;
  squashX: number;
  squashY: number;
  orbitPhase: number;
}

export interface SpawnTelegraph {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  timer: number;
  duration: number;
  radius: number;
}

export interface Projectile {
  id: number;
  spellId: SpellId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  knockback: number;
  aoeRadius: number;
  life: number;
  maxLife: number;
  trail: Array<{ x: number; y: number }>;
}

export interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface DashGhost {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  aimAngle: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  hp: number;
  maxHp: number;
  ghostHp: number;
  score: number;
  bestScore: number;
  wave: number;
  maxWaves: number;
  kills: number;
  enemiesRemaining: number;
  castReadyRatio: number;
  dashReadyRatio: number;
  muted: boolean;
  elapsedSeconds: number;
  damageTaken: number;
  waveBanner: string | null;
  pickupToast: string | null;
  wandSlots: ReadonlyArray<SpellItem | null>;
  activeWandIndex: number;
  inventory: ReadonlyArray<SpellItem | null>;
  playerBurning: boolean;
  playerWet: boolean;
  bossHp: number;
  bossMaxHp: number;
  bossName: string | null;
  bossFrozen: boolean;
  bossBurning: boolean;
}

export interface WaveConfig {
  wave: number;
  wolves: number;
  bears: number;
  spawnInterval: number;
  maxConcurrent: number;
  speedMult: number;
}
