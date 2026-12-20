import type { EnemyKind, SpellDef, SpellId, SpellItem, WaveConfig } from './types';

export const WAND_SLOT_COUNT = 5;

export const SPELL_DEFS: Record<SpellId, SpellDef> = {
  fireball: {
    id: 'fireball',
    name: 'Fireball',
    shortDesc: 'Ignites wheat & enemies · Evaporates water',
    damage: 28,
    speed: 590,
    radius: 10,
    cooldown: 0.34,
    knockback: 210,
    maxLife: 1.6,
    aoeRadius: 68,
    color: '#fb923c',
    accentColor: '#fef08a',
    outlineColor: '#9a3412',
  },
  freeze: {
    id: 'freeze',
    name: 'Freeze',
    shortDesc: 'Freezes foes & lakes · Douses fire',
    damage: 18,
    speed: 650,
    radius: 9,
    cooldown: 0.3,
    knockback: 140,
    maxLife: 1.5,
    aoeRadius: 72,
    color: '#38bdf8',
    accentColor: '#e0f2fe',
    outlineColor: '#0c4a6e',
  },
  waterball: {
    id: 'waterball',
    name: 'Water Ball',
    shortDesc: 'Douses fire · Soaks foes · Refills lakes',
    damage: 16,
    speed: 560,
    radius: 11,
    cooldown: 0.28,
    knockback: 310,
    maxLife: 1.55,
    aoeRadius: 78,
    color: '#3b82f6',
    accentColor: '#bae6fd',
    outlineColor: '#1e3a8a',
  },
};

export const PLAYER_CONFIG = {
  radius: 17,
  maxHp: 6,
  moveSpeed: 268,
  accel: 19,
  drag: 16,
  dashSpeed: 760,
  dashDuration: 0.16,
  dashCooldown: 0.85,
  dashBufferWindow: 0.12,
  invulnOnHit: 0.95,
  burnDamagePerTick: 1,
  burnTickInterval: 1.15,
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
  wolf: {
    radius: 18,
    hp: 46,
    speed: 146,
    damage: 1,
    scoreValue: 120,
    windupDuration: 0.32,
    attackRange: 80,
    lungeSpeed: 330,
  },
  bear: {
    radius: 36,
    hp: 340,
    speed: 88,
    damage: 1,
    scoreValue: 1200,
    windupDuration: 0.5,
    attackRange: 108,
    lungeSpeed: 300,
  },
};

export const WAVE_CONFIGS: ReadonlyArray<WaveConfig> = [
  { wave: 1, wolves: 5, bears: 0, spawnInterval: 1.15, maxConcurrent: 4, speedMult: 1.0 },
  { wave: 2, wolves: 7, bears: 0, spawnInterval: 0.95, maxConcurrent: 5, speedMult: 1.08 },
  { wave: 3, wolves: 2, bears: 1, spawnInterval: 1.2, maxConcurrent: 4, speedMult: 1.08 },
];

export const MAX_WAVES = WAVE_CONFIGS.length;

export function buildWaveQueue(config: WaveConfig): EnemyKind[] {
  const queue: EnemyKind[] = [];
  if (config.bears > 0) {
    // Spawn the Ember Bear early in Wave 3 flanked by a pack of feral wolves
    queue.push('bear');
  }
  for (let i = 0; i < config.wolves; i++) {
    queue.push('wolf');
  }
  for (let i = 1; i < config.bears; i++) {
    queue.push('bear');
  }
  return queue;
}

export function getWaveConfig(waveNumber: number): WaveConfig {
  const idx = Math.max(0, Math.min(WAVE_CONFIGS.length - 1, waveNumber - 1));
  return WAVE_CONFIGS[idx];
}

export function createStarterWand(): Array<SpellItem | null> {
  return [
    { uid: 'starter-fireball', id: 'fireball' },
    null,
    null,
    null,
    null,
  ];
}

/**
 * Pure helper to advance the wand to the next occupied slot cyclically.
 */
export function findNextOccupiedSlot(
  slots: ReadonlyArray<SpellItem | null>,
  currentIndex: number,
): number {
  const n = slots.length;
  if (n === 0) return 0;
  for (let offset = 1; offset <= n; offset++) {
    const idx = (currentIndex + offset) % n;
    if (slots[idx] !== null) return idx;
  }
  return 0;
}

export function moveInventoryToWandSlot(
  inventory: ReadonlyArray<SpellItem>,
  wandSlots: ReadonlyArray<SpellItem | null>,
  itemUid: string,
  targetSlot: number,
): { inventory: SpellItem[]; wandSlots: Array<SpellItem | null> } {
  const itemIdx = inventory.findIndex((s) => s.uid === itemUid);
  if (itemIdx === -1 || targetSlot < 0 || targetSlot >= wandSlots.length) {
    return { inventory: [...inventory], wandSlots: [...wandSlots] };
  }
  const nextInv = [...inventory];
  const nextSlots = [...wandSlots];
  const [picked] = nextInv.splice(itemIdx, 1);
  const displaced = nextSlots[targetSlot];
  nextSlots[targetSlot] = picked;
  if (displaced) {
    nextInv.push(displaced);
  }
  return { inventory: nextInv, wandSlots: nextSlots };
}

export function moveWandSlotToInventory(
  inventory: ReadonlyArray<SpellItem>,
  wandSlots: ReadonlyArray<SpellItem | null>,
  sourceSlot: number,
): { inventory: SpellItem[]; wandSlots: Array<SpellItem | null> } {
  if (sourceSlot < 0 || sourceSlot >= wandSlots.length) {
    return { inventory: [...inventory], wandSlots: [...wandSlots] };
  }
  const item = wandSlots[sourceSlot];
  if (!item) {
    return { inventory: [...inventory], wandSlots: [...wandSlots] };
  }
  const nextSlots = [...wandSlots];
  nextSlots[sourceSlot] = null;
  return { inventory: [...inventory, item], wandSlots: nextSlots };
}

export function swapWandSlots(
  wandSlots: ReadonlyArray<SpellItem | null>,
  fromSlot: number,
  toSlot: number,
): Array<SpellItem | null> {
  if (
    fromSlot < 0 ||
    toSlot < 0 ||
    fromSlot >= wandSlots.length ||
    toSlot >= wandSlots.length ||
    fromSlot === toSlot
  ) {
    return [...wandSlots];
  }
  const next = [...wandSlots];
  const tmp = next[fromSlot];
  next[fromSlot] = next[toSlot];
  next[toSlot] = tmp;
  return next;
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

export const BEST_SCORE_STORAGE_KEY = 'arcane_sanctum_best_score_v2';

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
