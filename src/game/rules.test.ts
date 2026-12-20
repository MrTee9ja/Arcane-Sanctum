import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ENEMY_SPAWN_POINTS,
  PLAYER_SPAWN,
  createArenaObstacles,
} from './arena';
import {
  clampDeltaTime,
  computeEnemySteering,
  isPointClearOfObstacles,
  pickSafeSpawnPoint,
  resolveCircleAABB,
  resolveCircleObstacles,
  segmentIntersectsAABB,
} from './physics';
import {
  PLAYER_CONFIG,
  applyDamageToPlayer,
  buildWaveQueue,
  calculateKillScore,
  getWaveConfig,
} from './rules';

test('clampDeltaTime clamps spikes and invalid values', () => {
  assert.equal(clampDeltaTime(0.016), 0.016);
  assert.equal(clampDeltaTime(0.5), 0.05);
  assert.equal(clampDeltaTime(-1), 0);
  assert.equal(clampDeltaTime(Number.NaN), 0);
});

test('player spawn sits in open arena center clear of every obstacle', () => {
  const obstacles = createArenaObstacles();
  assert.equal(
    isPointClearOfObstacles(PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_CONFIG.radius + 16, obstacles),
    true,
  );
  // Every obstacle stays inside the arena bounds
  for (const obs of obstacles) {
    assert.ok(obs.x >= 0 && obs.y >= 0);
    assert.ok(obs.x + obs.w <= ARENA_WIDTH);
    assert.ok(obs.y + obs.h <= ARENA_HEIGHT);
  }
});

test('resolveCircleAABB pushes overlapping circle cleanly outside wall', () => {
  const wall = { x: 100, y: 100, w: 60, h: 60 };
  const result = resolveCircleAABB(92, 130, 16, wall);
  assert.equal(result.hit, true);
  assert.ok(result.x <= 84.001, `expected pushed left <= 84, got ${result.x}`);
  assert.equal(result.normalX, -1);

  // Circle far away should not collide
  const miss = resolveCircleAABB(20, 20, 10, wall);
  assert.equal(miss.hit, false);
});

test('resolveCircleAABB ejects circle whose center is inside obstacle', () => {
  const box = { x: 200, y: 200, w: 80, h: 80 };
  const result = resolveCircleAABB(210, 240, 15, box);
  assert.equal(result.hit, true);
  assert.equal(result.x, 185);
});

test('segmentIntersectsAABB catches fast projectiles crossing pillars', () => {
  const pillar = { x: 300, y: 300, w: 60, h: 60 };
  assert.equal(segmentIntersectsAABB(200, 330, 450, 330, pillar), true);
  assert.equal(segmentIntersectsAABB(200, 100, 450, 100, pillar), false);
});

test('enemy steering detours around a pillar blocking direct line to player', () => {
  const obstacles = createArenaObstacles();
  const pillar = obstacles.find((o) => o.id === 'pillar-nw')!;
  const enemyX = pillar.x - 28;
  const enemyY = pillar.y + pillar.h / 2;
  const playerX = pillar.x + pillar.w + 180;
  const playerY = pillar.y + pillar.h / 2;

  const steer = computeEnemySteering(enemyX, enemyY, 18, playerX, playerY, 1, obstacles);
  assert.ok(Math.abs(steer.y) > 0.4, `expected lateral detour around pillar, got dy=${steer.y}`);
});

test('resolveCircleObstacles prevents sliding past perimeter walls', () => {
  const obstacles = createArenaObstacles();
  const clamped = resolveCircleObstacles(68, 400, 17, obstacles);
  assert.equal(clamped.hit, true);
  assert.ok(clamped.x >= 64 + 17 - 0.01);
});

test('pickSafeSpawnPoint keeps enemies far from player and outside walls', () => {
  const obstacles = createArenaObstacles();
  const spawn = pickSafeSpawnPoint(
    ENEMY_SPAWN_POINTS,
    PLAYER_SPAWN.x,
    PLAYER_SPAWN.y,
    240,
    24,
    obstacles,
    0,
  );
  const dist = Math.hypot(spawn.x - PLAYER_SPAWN.x, spawn.y - PLAYER_SPAWN.y);
  assert.ok(dist >= 240);
  assert.equal(isPointClearOfObstacles(spawn.x, spawn.y, 24, obstacles), true);
});

test('wave queues match configured enemy totals and escalate across waves', () => {
  const w1 = getWaveConfig(1);
  const q1 = buildWaveQueue(w1);
  assert.equal(q1.length, w1.slimes + w1.wisps + w1.brutes);

  const w5 = getWaveConfig(5);
  const q5 = buildWaveQueue(w5);
  assert.equal(q5.length, w5.slimes + w5.wisps + w5.brutes);
  assert.ok(q5.length > q1.length);
  assert.ok(q5.includes('brute'));
  assert.ok(q5.includes('wisp'));
});

test('player damage respects invulnerability frames and reaches death cleanly', () => {
  const blocked = applyDamageToPlayer(3, 1, 0.5);
  assert.equal(blocked.damaged, false);
  assert.equal(blocked.hp, 3);

  const hit = applyDamageToPlayer(2, 1, 0);
  assert.equal(hit.damaged, true);
  assert.equal(hit.hp, 1);
  assert.equal(hit.isDead, false);

  const lethal = applyDamageToPlayer(1, 1, 0);
  assert.equal(lethal.damaged, true);
  assert.equal(lethal.hp, 0);
  assert.equal(lethal.isDead, true);
});

test('kill scoring scales cleanly with wave number', () => {
  assert.equal(calculateKillScore(100, 1), 100);
  assert.ok(calculateKillScore(100, 3) > calculateKillScore(100, 1));
});
