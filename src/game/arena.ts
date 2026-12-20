import type { FieldTile, Obstacle, SpellPickup, Vec2 } from './types';

export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 800;
export const WALL_THICKNESS = 64;
export const TILE_SIZE = 64;
export const GRID_COLS = 18; // 18 * 64 = 1152 (inside fences at x=64..1216)
export const GRID_ROWS = 10; // 10 * 64 = 640 (inside fences at y=64..704... wait let's fit full playable cleanly)

export const FIELD_ORIGIN_X = 64;
export const FIELD_ORIGIN_Y = 64;
export const PLAYABLE_MAX_X = FIELD_ORIGIN_X + GRID_COLS * TILE_SIZE; // 1216
export const PLAYABLE_MAX_Y = ARENA_HEIGHT - WALL_THICKNESS; // 736
export const TILE_H = (PLAYABLE_MAX_Y - FIELD_ORIGIN_Y) / GRID_ROWS; // 67.2px crisp fill!

export const PLAYABLE_BOUNDS = {
  minX: WALL_THICKNESS,
  minY: WALL_THICKNESS,
  maxX: ARENA_WIDTH - WALL_THICKNESS,
  maxY: ARENA_HEIGHT - WALL_THICKNESS,
};

export const PLAYER_SPAWN: Vec2 = {
  x: ARENA_WIDTH / 2,
  y: ARENA_HEIGHT / 2,
};

/**
 * Check if a tile coord belongs to one of the three organic lake patches
 * nestled inside the golden wheat field.
 */
function isLakeCell(col: number, row: number): boolean {
  // Upper-left pond
  if (
    (col === 2 && row === 1) ||
    (col === 3 && row === 1) ||
    (col === 2 && row === 2) ||
    (col === 3 && row === 2) ||
    (col === 4 && row === 2) ||
    (col === 3 && row === 3)
  ) {
    return true;
  }
  // Right-side pond
  if (
    (col === 13 && row === 3) ||
    (col === 14 && row === 3) ||
    (col === 15 && row === 3) ||
    (col === 13 && row === 4) ||
    (col === 14 && row === 4) ||
    (col === 15 && row === 4) ||
    (col === 14 && row === 5)
  ) {
    return true;
  }
  // Lower-left shallow lake
  if (
    (col === 4 && row === 7) ||
    (col === 5 && row === 7) ||
    (col === 6 && row === 7) ||
    (col === 4 && row === 8) ||
    (col === 5 && row === 8) ||
    (col === 6 && row === 8)
  ) {
    return true;
  }
  return false;
}

/**
 * Generates the interactive wheat field + lake tile grid.
 * A small dirt clearing sits in the center for the wizard and initial pickups.
 */
export function createFieldGrid(): FieldTile[][] {
  const grid: FieldTile[][] = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    const row: FieldTile[] = [];
    for (let c = 0; c < GRID_COLS; c++) {
      const seed = (r * 73 + c * 137 + 19) % 1000;
      const inCenterClearing = c >= 7 && c <= 10 && r >= 3 && r <= 6;
      const lake = isLakeCell(c, r);

      row.push({
        col: c,
        row: r,
        state: lake ? 'water' : inCenterClearing ? 'dirt' : 'wheat',
        burnTimer: 0,
        burnSpreadTimer: 0,
        seed,
        isLakeOrigin: lake,
        flashTimer: 0,
      });
    }
    grid.push(row);
  }
  return grid;
}

export function worldToTileCoords(x: number, y: number): { col: number; row: number } | null {
  const col = Math.floor((x - FIELD_ORIGIN_X) / TILE_SIZE);
  const row = Math.floor((y - FIELD_ORIGIN_Y) / TILE_H);
  if (col < 0 || col >= GRID_COLS || row < 0 || row >= GRID_ROWS) return null;
  return { col, row };
}

export function tileCenter(col: number, row: number): Vec2 {
  return {
    x: FIELD_ORIGIN_X + (col + 0.5) * TILE_SIZE,
    y: FIELD_ORIGIN_Y + (row + 0.5) * TILE_H,
  };
}

/**
 * Rustic timber ranch perimeter fencing, mossy field boulders, and hay bales
 * giving clear cover and sightlines across the golden wheat meadow.
 */
export function createArenaObstacles(): Obstacle[] {
  const t = WALL_THICKNESS;
  const w = ARENA_WIDTH;
  const h = ARENA_HEIGHT;

  return [
    // Perimeter timber fences
    {
      id: 'fence-north',
      kind: 'fence',
      x: 0,
      y: 0,
      w,
      h: t,
      height: 24,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      burningTimer: 0,
    },
    {
      id: 'fence-south',
      kind: 'fence',
      x: 0,
      y: h - t,
      w,
      h: t,
      height: 20,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      burningTimer: 0,
    },
    {
      id: 'fence-west',
      kind: 'fence',
      x: 0,
      y: t,
      w: t,
      h: h - t * 2,
      height: 24,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      burningTimer: 0,
    },
    {
      id: 'fence-east',
      kind: 'fence',
      x: w - t,
      y: t,
      w: t,
      h: h - t * 2,
      height: 24,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      burningTimer: 0,
    },

    // Mossy field boulders as solid cover
    {
      id: 'boulder-ne',
      kind: 'boulder',
      x: 840,
      y: 168,
      w: 66,
      h: 58,
      height: 30,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      burningTimer: 0,
    },
    {
      id: 'boulder-sw',
      kind: 'boulder',
      x: 196,
      y: 446,
      w: 66,
      h: 56,
      height: 28,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      burningTimer: 0,
    },
    {
      id: 'boulder-se',
      kind: 'boulder',
      x: 874,
      y: 556,
      w: 72,
      h: 58,
      height: 30,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      burningTimer: 0,
    },

    // Destructible golden hay bales (can be shattered or set aflame!)
    {
      id: 'hay-nw',
      kind: 'haybale',
      x: 416,
      y: 196,
      w: 54,
      h: 44,
      height: 22,
      destructible: true,
      hp: 36,
      maxHp: 36,
      hitFlash: 0,
      burningTimer: 0,
    },
    {
      id: 'hay-e',
      kind: 'haybale',
      x: 830,
      y: 376,
      w: 54,
      h: 44,
      height: 22,
      destructible: true,
      hp: 36,
      maxHp: 36,
      hitFlash: 0,
      burningTimer: 0,
    },
    {
      id: 'hay-sw',
      kind: 'haybale',
      x: 520,
      y: 598,
      w: 54,
      h: 44,
      height: 22,
      destructible: true,
      hp: 36,
      maxHp: 36,
      hitFlash: 0,
      burningTimer: 0,
    },
  ];
}

/**
 * Initial elemental spell rune pickups placed invitingly around the meadow
 * clearing so players can scoop them into their inventory and slot them into
 * the 5-slot wand!
 */
export function createInitialPickups(): SpellPickup[] {
  return [
    {
      uid: 'pickup-freeze-1',
      spellId: 'freeze',
      x: PLAYER_SPAWN.x - 108,
      y: PLAYER_SPAWN.y - 24,
      bobPhase: 0.4,
      collected: false,
    },
    {
      uid: 'pickup-water-1',
      spellId: 'waterball',
      x: PLAYER_SPAWN.x + 108,
      y: PLAYER_SPAWN.y - 24,
      bobPhase: 1.7,
      collected: false,
    },
    {
      uid: 'pickup-fire-extra',
      spellId: 'fireball',
      x: PLAYER_SPAWN.x,
      y: PLAYER_SPAWN.y + 92,
      bobPhase: 2.9,
      collected: false,
    },
  ];
}

/** Curated wolf & bear spawn locations around the meadow edge (away from ponds & boulders). */
export const ENEMY_SPAWN_POINTS: ReadonlyArray<Vec2> = [
  { x: 640, y: 120 },
  { x: 1080, y: 136 },
  { x: 140, y: 310 },
  { x: 140, y: 580 },
  { x: 1140, y: 510 },
  { x: 1080, y: 650 },
  { x: 740, y: 676 },
  { x: 380, y: 126 },
  { x: 1152, y: 204 },
  { x: 224, y: 668 },
];
