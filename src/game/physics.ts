import type { Obstacle, Rect, Vec2 } from './types';

export const MAX_DT = 0.05;

export function clampDeltaTime(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt < 0) return 0;
  return Math.min(rawDt, MAX_DT);
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function normalizeVec(x: number, y: number): Vec2 {
  const len = Math.hypot(x, y);
  if (len <= 1e-6) return { x: 0, y: 0 };
  return { x: x / len, y: y / len };
}

export function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export interface CircleAABBResult {
  x: number;
  y: number;
  hit: boolean;
  normalX: number;
  normalY: number;
  penetration: number;
}

/**
 * Push a circle out of an axis-aligned rectangle along the minimum translation vector.
 * Handles centers both outside and strictly inside the rectangle.
 */
export function resolveCircleAABB(
  cx: number,
  cy: number,
  radius: number,
  rect: Rect,
): CircleAABBResult {
  const closestX = clamp(cx, rect.x, rect.x + rect.w);
  const closestY = clamp(cy, rect.y, rect.y + rect.h);

  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= radius * radius) {
    return { x: cx, y: cy, hit: false, normalX: 0, normalY: 0, penetration: 0 };
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    const pen = radius - dist;
    return {
      x: cx + nx * pen,
      y: cy + ny * pen,
      hit: true,
      normalX: nx,
      normalY: ny,
      penetration: pen,
    };
  }

  // Circle center is inside the rectangle — eject along nearest edge.
  const leftDist = cx - rect.x;
  const rightDist = rect.x + rect.w - cx;
  const topDist = cy - rect.y;
  const bottomDist = rect.y + rect.h - cy;
  const minEdge = Math.min(leftDist, rightDist, topDist, bottomDist);

  if (minEdge === leftDist) {
    return {
      x: rect.x - radius,
      y: cy,
      hit: true,
      normalX: -1,
      normalY: 0,
      penetration: leftDist + radius,
    };
  }
  if (minEdge === rightDist) {
    return {
      x: rect.x + rect.w + radius,
      y: cy,
      hit: true,
      normalX: 1,
      normalY: 0,
      penetration: rightDist + radius,
    };
  }
  if (minEdge === topDist) {
    return {
      x: cx,
      y: rect.y - radius,
      hit: true,
      normalX: 0,
      normalY: -1,
      penetration: topDist + radius,
    };
  }
  return {
    x: cx,
    y: rect.y + rect.h + radius,
    hit: true,
    normalX: 0,
    normalY: 1,
    penetration: bottomDist + radius,
  };
}

export function resolveCircleObstacles(
  cx: number,
  cy: number,
  radius: number,
  obstacles: ReadonlyArray<Obstacle>,
): { x: number; y: number; hit: boolean; hitObstacle: Obstacle | null; normalX: number; normalY: number } {
  let x = cx;
  let y = cy;
  let hit = false;
  let hitObstacle: Obstacle | null = null;
  let normalX = 0;
  let normalY = 0;

  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    const res = resolveCircleAABB(x, y, radius, obs);
    if (res.hit) {
      x = res.x;
      y = res.y;
      hit = true;
      hitObstacle = obs;
      normalX = res.normalX;
      normalY = res.normalY;
    }
  }

  return { x, y, hit, hitObstacle, normalX, normalY };
}

/**
 * Exact slab test for segment (p0 -> p1) against an AABB, used to prevent
 * fast projectiles from tunneling and to check enemy line-of-sight.
 */
export function segmentIntersectsAABB(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rect: Rect,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-8) {
    if (x1 < rect.x || x1 > rect.x + rect.w) return false;
  } else {
    const invD = 1 / dx;
    let t1 = (rect.x - x1) * invD;
    let t2 = (rect.x + rect.w - x1) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dy) < 1e-8) {
    if (y1 < rect.y || y1 > rect.y + rect.h) return false;
  } else {
    const invD = 1 / dy;
    let t1 = (rect.y - y1) * invD;
    let t2 = (rect.y + rect.h - y1) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return true;
}

export function circleIntersectsCircle(
  ax: number,
  ay: number,
  ar: number,
  bx: number,
  by: number,
  br: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  const sumR = ar + br;
  return dx * dx + dy * dy <= sumR * sumR;
}

/**
 * Steering helper for chasing enemies: moves toward the player directly when
 * clear, or blends a tangential wall-slide vector around obstacles ahead so
 * enemies never snag behind pillars or barricades.
 */
export function computeEnemySteering(
  ex: number,
  ey: number,
  enemyRadius: number,
  px: number,
  py: number,
  avoidBias: number,
  obstacles: ReadonlyArray<Obstacle>,
): Vec2 {
  const toPlayer = normalizeVec(px - ex, py - ey);
  if (toPlayer.x === 0 && toPlayer.y === 0) return { x: 0, y: 0 };

  const feelerDist = enemyRadius + 46;
  const probeX = ex + toPlayer.x * feelerDist;
  const probeY = ey + toPlayer.y * feelerDist;

  let blocked = false;
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i];
    if (obs.kind === 'fence') continue;
    const expanded: Rect = {
      x: obs.x - enemyRadius * 0.65,
      y: obs.y - enemyRadius * 0.65,
      w: obs.w + enemyRadius * 1.3,
      h: obs.h + enemyRadius * 1.3,
    };
    if (segmentIntersectsAABB(ex, ey, probeX, probeY, expanded)) {
      blocked = true;
      break;
    }
  }

  if (!blocked) {
    return toPlayer;
  }

  // Test both perpendicular detours and prefer the clearer one (breaking ties with avoidBias).
  const perpAX = -toPlayer.y * avoidBias;
  const perpAY = toPlayer.x * avoidBias;
  const perpBX = -perpAX;
  const perpBY = -perpAY;

  const isClear = (dx: number, dy: number): boolean => {
    const tx = ex + dx * (enemyRadius + 54);
    const ty = ey + dy * (enemyRadius + 54);
    for (let i = 0; i < obstacles.length; i++) {
      const obs = obstacles[i];
      if (segmentIntersectsAABB(ex, ey, tx, ty, obs)) {
        return false;
      }
    }
    return true;
  };

  if (isClear(perpAX, perpAY)) {
    return normalizeVec(toPlayer.x * 0.35 + perpAX, toPlayer.y * 0.35 + perpAY);
  }
  if (isClear(perpBX, perpBY)) {
    return normalizeVec(toPlayer.x * 0.35 + perpBX, toPlayer.y * 0.35 + perpBY);
  }
  return normalizeVec(perpAX, perpAY);
}

export function isPointClearOfObstacles(
  x: number,
  y: number,
  radius: number,
  obstacles: ReadonlyArray<Obstacle>,
): boolean {
  for (let i = 0; i < obstacles.length; i++) {
    if (resolveCircleAABB(x, y, radius, obstacles[i]).hit) {
      return false;
    }
  }
  return true;
}

export function pickSafeSpawnPoint(
  candidates: ReadonlyArray<Vec2>,
  playerX: number,
  playerY: number,
  minPlayerDist: number,
  spawnRadius: number,
  obstacles: ReadonlyArray<Obstacle>,
  rngIndex: number,
): Vec2 {
  const count = candidates.length;
  const start = ((rngIndex % count) + count) % count;

  for (let offset = 0; offset < count; offset++) {
    const pt = candidates[(start + offset) % count];
    if (
      distance(pt.x, pt.y, playerX, playerY) >= minPlayerDist &&
      isPointClearOfObstacles(pt.x, pt.y, spawnRadius, obstacles)
    ) {
      return pt;
    }
  }

  // Fallback: pick farthest clear candidate from the player.
  let best = candidates[0];
  let bestDist = -1;
  for (let i = 0; i < count; i++) {
    const pt = candidates[i];
    const d = distance(pt.x, pt.y, playerX, playerY);
    if (d > bestDist && isPointClearOfObstacles(pt.x, pt.y, spawnRadius, obstacles)) {
      bestDist = d;
      best = pt;
    }
  }
  return best;
}
