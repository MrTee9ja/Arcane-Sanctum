import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ENEMY_SPAWN_POINTS,
  PLAYER_SPAWN,
  createArenaObstacles,
  createFieldGrid,
  createInitialPickups,
} from './arena';
import {
  resolveEnemyElementInteraction,
  resolveTileElementInteraction,
} from './elements';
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
  INVENTORY_SLOT_COUNT,
  PLAYER_CONFIG,
  addItemToInventory,
  applyDamageToPlayer,
  buildWaveQueue,
  countInventoryItems,
  createEmptyInventory,
  createStarterWand,
  findNextOccupiedSlot,
  getWaveConfig,
  moveSpellBetweenContainers,
} from './rules';

test('clampDeltaTime clamps spikes and invalid values', () => {
  assert.equal(clampDeltaTime(0.016), 0.016);
  assert.equal(clampDeltaTime(0.5), 0.05);
  assert.equal(clampDeltaTime(-1), 0);
  assert.equal(clampDeltaTime(Number.NaN), 0);
});

test('wheat field grid contains golden wheat, clearing, and organic lakes', () => {
  const grid = createFieldGrid();
  let wheat = 0;
  let water = 0;
  for (const row of grid) {
    for (const tile of row) {
      if (tile.state === 'wheat') wheat++;
      if (tile.state === 'water') water++;
    }
  }
  assert.ok(wheat > 80, `expected generous wheat coverage, got ${wheat}`);
  assert.ok(water >= 12, `expected lake water patches, got ${water}`);
});

test('initial pickups include Fireball, Freeze, and Water Ball clear of obstacles', () => {
  const obstacles = createArenaObstacles();
  const pickups = createInitialPickups();
  const ids = new Set(pickups.map((p) => p.spellId));
  assert.equal(ids.has('fireball'), true);
  assert.equal(ids.has('freeze'), true);
  assert.equal(ids.has('waterball'), true);
  for (const p of pickups) {
    assert.equal(isPointClearOfObstacles(p.x, p.y, 18, obstacles), true);
  }
});

test('elemental terrain reactions work cleanly across wheat, fire, water, ice, and dry bed', () => {
  // Fireball interactions
  assert.equal(resolveTileElementInteraction('wheat', 'fireball').nextState, 'burning');
  assert.equal(resolveTileElementInteraction('water', 'fireball').nextState, 'dry_bed');
  assert.equal(resolveTileElementInteraction('ice', 'fireball').nextState, 'water');

  // Bear fire breath matches fireball ground reactions
  assert.equal(resolveTileElementInteraction('wheat', 'fire_breath').nextState, 'burning');
  assert.equal(resolveTileElementInteraction('water', 'fire_breath').nextState, 'dry_bed');

  // Freeze interactions
  assert.equal(resolveTileElementInteraction('burning', 'freeze').nextState, 'charred');
  assert.equal(resolveTileElementInteraction('water', 'freeze').nextState, 'ice');

  // Water Ball interactions
  assert.equal(resolveTileElementInteraction('burning', 'waterball').nextState, 'charred');
  assert.equal(resolveTileElementInteraction('dry_bed', 'waterball').nextState, 'water');
});

test('enemy elemental combos produce burn, freeze, deep freeze, shatter, and steam', () => {
  const burn = resolveEnemyElementInteraction('fireball', { burnTimer: 0, freezeTimer: 0, wetTimer: 0 });
  assert.ok(burn.burnTimer > 0);

  const shatter = resolveEnemyElementInteraction('fireball', { burnTimer: 0, freezeTimer: 2, wetTimer: 0 });
  assert.equal(shatter.freezeTimer, 0);
  assert.ok(shatter.damageBonus >= 20);
  assert.equal(shatter.reactionLabel, 'SHATTER!');

  const deepFreeze = resolveEnemyElementInteraction('freeze', { burnTimer: 0, freezeTimer: 0, wetTimer: 3 });
  assert.ok(deepFreeze.freezeTimer >= 4);
  assert.equal(deepFreeze.reactionLabel, 'DEEP FREEZE!');

  const douse = resolveEnemyElementInteraction('waterball', { burnTimer: 3, freezeTimer: 0, wetTimer: 0 });
  assert.equal(douse.burnTimer, 0);
  assert.ok(douse.wetTimer > 0);
});

test('10-slot inventory and 5-slot wand drag-and-drop moves and swaps preserve items', () => {
  const wand = createStarterWand();
  assert.equal(wand.length, 5);
  assert.equal(wand[0]?.id, 'fireball');

  let inv = createEmptyInventory();
  assert.equal(inv.length, INVENTORY_SLOT_COUNT);
  assert.equal(inv.length, 10);

  const a1 = addItemToInventory(inv, { uid: 'f-1', id: 'freeze' });
  assert.equal(a1.placedIndex, 0);
  const a2 = addItemToInventory(a1.inventory, { uid: 'w-1', id: 'waterball' });
  assert.equal(a2.placedIndex, 1);
  inv = a2.inventory;
  assert.equal(countInventoryItems(inv), 2);

  // Drag Freeze from inventory box 0 -> wand slot 1
  const s1 = moveSpellBetweenContainers(
    inv,
    wand,
    { kind: 'inventory', index: 0 },
    { kind: 'wand', index: 1 },
  );
  assert.equal(s1.changed, true);
  assert.equal(s1.wandSlots[1]?.id, 'freeze');
  assert.equal(s1.inventory[0], null);

  // Drag Water Ball from inventory box 1 -> occupied wand slot 0 (swaps Fireball back to box 1)
  const s2 = moveSpellBetweenContainers(
    s1.inventory,
    s1.wandSlots,
    { kind: 'inventory', index: 1 },
    { kind: 'wand', index: 0 },
  );
  assert.equal(s2.wandSlots[0]?.id, 'waterball');
  assert.equal(s2.inventory[1]?.id, 'fireball');

  // Cyclic wand slot stepping skips empty slots
  assert.equal(findNextOccupiedSlot(s2.wandSlots, 0), 1);
  assert.equal(findNextOccupiedSlot(s2.wandSlots, 1), 0);

  // Drag within inventory (box 1 -> box 9)
  const s3 = moveSpellBetweenContainers(
    s2.inventory,
    s2.wandSlots,
    { kind: 'inventory', index: 1 },
    { kind: 'inventory', index: 9 },
  );
  assert.equal(s3.inventory[1], null);
  assert.equal(s3.inventory[9]?.id, 'fireball');

  // Drag within wand (slot 0 -> slot 4)
  const s4 = moveSpellBetweenContainers(
    s3.inventory,
    s3.wandSlots,
    { kind: 'wand', index: 0 },
    { kind: 'wand', index: 4 },
  );
  assert.equal(s4.wandSlots[4]?.id, 'waterball');
  assert.equal(s4.wandSlots[0], null);

  // Drag wand slot 4 -> inventory box 0
  const s5 = moveSpellBetweenContainers(
    s4.inventory,
    s4.wandSlots,
    { kind: 'wand', index: 4 },
    { kind: 'inventory', index: 0 },
  );
  assert.equal(s5.wandSlots[4], null);
  assert.equal(s5.inventory[0]?.id, 'waterball');
  assert.equal(countInventoryItems(s5.inventory), 2);

  // Full inventory guard rejects 11th pickup without overwriting slots
  let full = createEmptyInventory();
  for (let i = 0; i < 10; i++) {
    const res = addItemToInventory(full, { uid: `fill-${i}`, id: 'fireball' });
    assert.equal(res.placedIndex, i);
    full = res.inventory;
  }
  const overflow = addItemToInventory(full, { uid: 'overflow', id: 'freeze' });
  assert.equal(overflow.placedIndex, -1);
  assert.equal(countInventoryItems(overflow.inventory), 10);
});

test('player spawn, fences, obstacles, and wave boss queues are valid', () => {
  const obstacles = createArenaObstacles();
  assert.equal(
    isPointClearOfObstacles(PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_CONFIG.radius + 12, obstacles),
    true,
  );
  for (const obs of obstacles) {
    assert.ok(obs.x >= 0 && obs.y >= 0);
    assert.ok(obs.x + obs.w <= ARENA_WIDTH);
    assert.ok(obs.y + obs.h <= ARENA_HEIGHT);
  }

  const clamped = resolveCircleObstacles(68, 400, 17, obstacles);
  assert.equal(clamped.hit, true);
  assert.ok(clamped.x >= 64 + 17 - 0.01);

  const wave1 = buildWaveQueue(getWaveConfig(1));
  assert.ok(wave1.every((k) => k === 'wolf'));

  const wave3 = buildWaveQueue(getWaveConfig(3));
  assert.equal(wave3[0], 'bear');
  assert.ok(wave3.includes('wolf'));
});

test('collision helpers and enemy steering around boulders work', () => {
  const obstacles = createArenaObstacles();
  const boulder = obstacles.find((o) => o.id === 'boulder-ne')!;
  assert.equal(resolveCircleAABB(boulder.x - 5, boulder.y + 20, 15, boulder).hit, true);
  assert.equal(segmentIntersectsAABB(boulder.x - 40, boulder.y + 20, boulder.x + 80, boulder.y + 20, boulder), true);

  const steer = computeEnemySteering(
    boulder.x - 24,
    boulder.y + boulder.h / 2,
    18,
    boulder.x + boulder.w + 180,
    boulder.y + boulder.h / 2,
    1,
    obstacles,
  );
  assert.ok(Math.abs(steer.y) > 0.35);

  const safe = pickSafeSpawnPoint(ENEMY_SPAWN_POINTS, PLAYER_SPAWN.x, PLAYER_SPAWN.y, 240, 24, obstacles, 0);
  assert.ok(Math.hypot(safe.x - PLAYER_SPAWN.x, safe.y - PLAYER_SPAWN.y) >= 240);

  const hit = applyDamageToPlayer(1, 1, 0);
  assert.equal(hit.isDead, true);
});
