import type { EnemyKind, WaveConfig } from './types';

export const SPELL_CONFIG = {
  name: 'Arcane Bolt',
  damage: 25,
  speed: 710,
  radius: 8,
  cooldown: 0.24,
  knockback: 230,
  maxLife: 1.55,
  bufferWindow: 0.12,
} as const;

export const PLAYER_CONFIG = {
  radius: 17,
  maxHp: 5,
  moveSpeed: 268,
  accel: 19,
  drag: 16,
  dashSpeed: 760,
  dashDuration: 0.16,
  dashCooldown: 0.85,
  dashBufferWindow: 0.12,
  invulnOnHit: 0.95,
} as const;

export const ENEMY_STATS: Record<
  EnemyKind,
  {
    radius: number;
    hp: number;
    speed: number;
    damage: number;
    scoreValue: number;
    windupDuration: number;
    attackRange: number;
    lungeSpeed: number;
  }
> = {
  slime: {
    radius: 18,
    hp: 50,
    speed: 118,
    damage: 1,
    scoreValue: 100,
    windupDuration: 0.3,
    attackRange: 66,
    lungeSpeed: 300,
  },
  wisp: {
    radius: 14,
    hp: 25,
    speed: 168,
    damage: 1,
    scoreValue: 150,
    windupDuration: 0.26,
    attackRange: 60,
    lungeSpeed: 340,
  },
  brute: {
    radius: 25,
    hp: 125,
    speed: 82,
    damage: 1,
    scoreValue: 250,
    windupDuration: 0.45,
    attackRange: 88,
    lungeSpeed: 330,
  },
};

export const WAVE_CONFIGS: ReadonlyArray<WaveConfig> = [
  { wave: 1, slimes: 5, wisps: 0, brutes: 0, spawnInterval: 1.15, maxConcurrent: 4, speedMult: 1.0 },
  { wave: 2, slimes: 6, wisps: 3, brutes: 0, spawnInterval: 0.95, maxConcurrent: 5, speedMult: 1.06 },
  { wave: 3, slimes: 5, wisps: 4, brutes: 1, spawnInterval: 0.9, maxConcurrent: 6, speedMult: 1.12 },
  { wave: 4, slimes: 6, wisps: 5, brutes: 2, spawnInterval: 0.8, maxConcurrent: 7, speedMult: 1.18 },
  { wave: 5, slimes: 7, wisps: 6, brutes: 3, spawnInterval: 0.72, maxConcurrent: 8, speedMult: 1.24 },
];

export const MAX_WAVES = WAVE_CONFIGS.length;

export function buildWaveQueue(config: WaveConfig): EnemyKind[] {
  const queue: EnemyKind[] = [];
  for (let i = 0; i < config.slimes; i++) queue.push('slime');
  for (let i = 0; i < config.wisps; i++) queue.push('wisp');
  for (let i = 0; i < config.brutes; i++) queue.push('brute');

  // Interleave deterministically so waves feel varied without relying on Math.random in tests.
  const mixed: EnemyKind[] = [];
  const slimes = queue.filter((k) => k === 'slime');
  const wisps = queue.filter((k) => k === 'wisp');
  const brutes = queue.filter((k) => k === 'brute');

  while (slimes.length > 0 || wisps.length > 0 || brutes.length > 0) {
    if (slimes.length > 0) mixed.push(slimes.shift()!);
    if (slimes.length > 0) mixed.push(slimes.shift()!);
    if (wisps.length > 0) mixed.push(wisps.shift()!);
    if (brutes.length > 0) mixed.push(brutes.shift()!);
  }
  return mixed;
}

export function getWaveConfig(waveNumber: number): WaveConfig {
  const idx = Math.max(0, Math.min(WAVE_CONFIGS.length - 1, waveNumber - 1));
  return WAVE_CONFIGS[idx];
}

export function applyDamageToPlayer(currentHp: number, damage: number, invulnTimer: number): {
  hp: number;
  damaged: boolean;
  isDead: boolean;
} {
  if (invulnTimer > 0 || damage <= 0 || currentHp <= 0) {
    return { hp: currentHp, damaged: false, isDead: currentHp <= 0 };
  }
  const nextHp = Math.max(0, currentHp - damage);
  return { hp: nextHp, damaged: true, isDead: nextHp === 0 };
}

export function calculateKillScore(baseScore: number, wave: number): number {
  return Math.round(baseScore * (1 + (Math.max(1, wave) - 1) * 0.15));
}

export const BEST_SCORE_STORAGE_KEY = 'arcane_sanctum_best_score_v1';

export function loadBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function saveBestScore(score: number): number {
  const current = loadBestScore();
  const best = Math.max(current, Math.round(score));
  try {
    window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(best));
  } catch {
    // Ignore quota or privacy mode errors.
  }
  return best;
}
