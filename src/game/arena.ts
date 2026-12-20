import type { Brazier, Obstacle, Vec2 } from './types';

export const ARENA_WIDTH = 1280;
export const ARENA_HEIGHT = 800;
export const WALL_THICKNESS = 64;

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
 * Hand-crafted single-map sanctuary courtyard with clear sightlines,
 * wide kiting lanes (>= 96px around every obstacle), four carved rune
 * pillars, two flank barricades, and destructible wooden supply crates.
 */
export function createArenaObstacles(): Obstacle[] {
  const t = WALL_THICKNESS;
  const w = ARENA_WIDTH;
  const h = ARENA_HEIGHT;

  return [
    // Perimeter stone masonry walls
    {
      id: 'wall-north',
      kind: 'wall',
      x: 0,
      y: 0,
      w,
      h: t,
      height: 28,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },
    {
      id: 'wall-south',
      kind: 'wall',
      x: 0,
      y: h - t,
      w,
      h: t,
      height: 22,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },
    {
      id: 'wall-west',
      kind: 'wall',
      x: 0,
      y: t,
      w: t,
      h: h - t * 2,
      height: 28,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },
    {
      id: 'wall-east',
      kind: 'wall',
      x: w - t,
      y: t,
      w: t,
      h: h - t * 2,
      height: 28,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },

    // Four carved corner alcove buttresses for architectural framing
    {
      id: 'buttress-nw',
      kind: 'wall',
      x: t,
      y: t,
      w: 56,
      h: 56,
      height: 30,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },
    {
      id: 'buttress-ne',
      kind: 'wall',
      x: w - t - 56,
      y: t,
      w: 56,
      h: 56,
      height: 30,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },
    {
      id: 'buttress-sw',
      kind: 'wall',
      x: t,
      y: h - t - 56,
      w: 56,
      h: 56,
      height: 26,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },
    {
      id: 'buttress-se',
      kind: 'wall',
      x: w - t - 56,
      y: h - t - 56,
      w: 56,
      h: 56,
      height: 26,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },

    // Four symmetrical carved Rune Pillars framing the central ritual circle
    {
      id: 'pillar-nw',
      kind: 'pillar',
      x: 344,
      y: 216,
      w: 68,
      h: 68,
      height: 44,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      runeColor: '#48e5ff',
    },
    {
      id: 'pillar-ne',
      kind: 'pillar',
      x: w - 344 - 68,
      y: 216,
      w: 68,
      h: 68,
      height: 44,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      runeColor: '#f59e0b',
    },
    {
      id: 'pillar-sw',
      kind: 'pillar',
      x: 344,
      y: h - 216 - 68,
      w: 68,
      h: 68,
      height: 44,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      runeColor: '#f59e0b',
    },
    {
      id: 'pillar-se',
      kind: 'pillar',
      x: w - 344 - 68,
      y: h - 216 - 68,
      w: 68,
      h: 68,
      height: 44,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
      runeColor: '#48e5ff',
    },

    // Two low stone cover barricades on the east & west flanks
    {
      id: 'barricade-west',
      kind: 'barricade',
      x: 196,
      y: h / 2 - 64,
      w: 44,
      h: 128,
      height: 24,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },
    {
      id: 'barricade-east',
      kind: 'barricade',
      x: w - 196 - 44,
      y: h / 2 - 64,
      w: 44,
      h: 128,
      height: 24,
      destructible: false,
      hp: 9999,
      maxHp: 9999,
      hitFlash: 0,
    },

    // Destructible oak supply crates tucked near the cover lanes
    {
      id: 'crate-1',
      kind: 'crate',
      x: 422,
      y: 232,
      w: 44,
      h: 44,
      height: 20,
      destructible: true,
      hp: 30,
      maxHp: 30,
      hitFlash: 0,
    },
    {
      id: 'crate-2',
      kind: 'crate',
      x: w - 422 - 44,
      y: h - 232 - 44,
      w: 44,
      h: 44,
      height: 20,
      destructible: true,
      hp: 30,
      maxHp: 30,
      hitFlash: 0,
    },
    {
      id: 'crate-3',
      kind: 'crate',
      x: 246,
      y: h / 2 + 24,
      w: 40,
      h: 40,
      height: 18,
      destructible: true,
      hp: 30,
      maxHp: 30,
      hitFlash: 0,
    },
    {
      id: 'crate-4',
      kind: 'crate',
      x: w - 246 - 40,
      y: h / 2 - 64,
      w: 40,
      h: 40,
      height: 18,
      destructible: true,
      hp: 30,
      maxHp: 30,
      hitFlash: 0,
    },
  ];
}

export function createArenaBraziers(): Brazier[] {
  return [
    { x: 168, y: 152, phase: 0.4, radius: 185 },
    { x: ARENA_WIDTH - 168, y: 152, phase: 1.9, radius: 185 },
    { x: 168, y: ARENA_HEIGHT - 152, phase: 3.1, radius: 185 },
    { x: ARENA_WIDTH - 168, y: ARENA_HEIGHT - 152, phase: 4.8, radius: 185 },
  ];
}

/** Curated safe spawn points distributed around the courtyard perimeter lanes. */
export const ENEMY_SPAWN_POINTS: ReadonlyArray<Vec2> = [
  { x: 640, y: 132 },
  { x: 640, y: ARENA_HEIGHT - 132 },
  { x: 140, y: 240 },
  { x: 140, y: 560 },
  { x: ARENA_WIDTH - 140, y: 240 },
  { x: ARENA_WIDTH - 140, y: 560 },
  { x: 268, y: 140 },
  { x: ARENA_WIDTH - 268, y: 140 },
  { x: 268, y: ARENA_HEIGHT - 140 },
  { x: ARENA_WIDTH - 268, y: ARENA_HEIGHT - 140 },
  { x: 496, y: 144 },
  { x: ARENA_WIDTH - 496, y: ARENA_HEIGHT - 144 },
];
