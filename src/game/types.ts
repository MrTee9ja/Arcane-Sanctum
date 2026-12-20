export type GamePhase = 'title' | 'playing' | 'paused' | 'victory' | 'gameover';

export type ObstacleKind = 'wall' | 'pillar' | 'crate' | 'barricade';

export type EnemyKind = 'slime' | 'wisp' | 'brute';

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
  /** Visual extruded height in pixels for 2.5D top-down wall depth. */
  height: number;
  destructible: boolean;
  hp: number;
  maxHp: number;
  hitFlash: number;
  /** Optional rune tint for carved pillars. */
  runeColor?: string;
}

export interface Brazier {
  x: number;
  y: number;
  phase: number;
  radius: number;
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
  /** Trailing ghost health shown behind ruby pips/bar. */
  ghostHp: number;
  wandGlow: number;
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
  /** Steering side bias (-1 or 1) so chasers flow cleanly around pillars. */
  avoidBias: number;
  /** Attack windup state for visible telegraphing. */
  windupTimer: number;
  windupDuration: number;
  attackCooldown: number;
  lungeTimer: number;
  lungeDirX: number;
  lungeDirY: number;
  /** Non-null during KO topple/dissolve animation before removal. */
  koTimer: number;
  koDuration: number;
  squashX: number;
  squashY: number;
  /** Subtle curve phase for flanker wisps. */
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
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  knockback: number;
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
  spellName: string;
}

export interface WaveConfig {
  wave: number;
  slimes: number;
  wisps: number;
  brutes: number;
  spawnInterval: number;
  maxConcurrent: number;
  speedMult: number;
}
