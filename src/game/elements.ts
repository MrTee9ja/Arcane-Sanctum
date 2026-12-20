import type { FieldTile, SpellId, TileState } from './types';

export interface ElementReactionResult {
  nextState: TileState;
  changed: boolean;
  reaction: 'none' | 'ignite' | 'extinguish' | 'evaporate' | 'freeze' | 'melt' | 'refill';
}

/**
 * Pure elemental interaction table between spells/hazards and field terrain.
 * Fireball ignites wheat, evaporates water into flat dry dirt, and melts ice.
 * Freeze extinguishes fire, freezes water into solid ice.
 * Water Ball extinguishes fire and refills dry lake beds (or dampens charred ground).
 */
export function resolveTileElementInteraction(
  current: TileState,
  element: SpellId | 'fire_breath',
): ElementReactionResult {
  if (element === 'fireball' || element === 'fire_breath') {
    if (current === 'wheat') {
      return { nextState: 'burning', changed: true, reaction: 'ignite' };
    }
    if (current === 'water') {
      return { nextState: 'dry_bed', changed: true, reaction: 'evaporate' };
    }
    if (current === 'ice') {
      return { nextState: 'water', changed: true, reaction: 'melt' };
    }
    return { nextState: current, changed: false, reaction: 'none' };
  }

  if (element === 'freeze') {
    if (current === 'burning') {
      return { nextState: 'charred', changed: true, reaction: 'extinguish' };
    }
    if (current === 'water') {
      return { nextState: 'ice', changed: true, reaction: 'freeze' };
    }
    return { nextState: current, changed: false, reaction: 'none' };
  }

  if (element === 'waterball') {
    if (current === 'burning') {
      return { nextState: 'charred', changed: true, reaction: 'extinguish' };
    }
    if (current === 'dry_bed') {
      return { nextState: 'water', changed: true, reaction: 'refill' };
    }
    return { nextState: current, changed: false, reaction: 'none' };
  }

  return { nextState: current, changed: false, reaction: 'none' };
}

export interface EnemyElementResult {
  damageBonus: number;
  burnTimer: number;
  freezeTimer: number;
  wetTimer: number;
  reactionLabel: string | null;
}

/**
 * Pure elemental interaction table between spells and enemies.
 * Supports combos:
 * - Fireball on Frozen enemy -> Melt/Shatter bonus damage (+20), clears freeze
 * - Fireball on Wet enemy -> Steam burst bonus damage (+12), clears wet
 * - Freeze on Burning enemy -> Extinguish steam (+10), cancels burn
 * - Freeze on Wet enemy -> Deep Freeze (4.2s instead of 2.6s!)
 * - Water Ball on Burning enemy -> Extinguish steam (+10), clears burn & applies wet
 */
export function resolveEnemyElementInteraction(
  spellId: SpellId,
  current: { burnTimer: number; freezeTimer: number; wetTimer: number },
): EnemyElementResult {
  let { burnTimer, freezeTimer, wetTimer } = current;
  let damageBonus = 0;
  let reactionLabel: string | null = null;

  if (spellId === 'fireball') {
    if (freezeTimer > 0) {
      freezeTimer = 0;
      damageBonus = 22;
      reactionLabel = 'SHATTER!';
    } else if (wetTimer > 0) {
      wetTimer = 0;
      damageBonus = 12;
      reactionLabel = 'STEAM!';
    } else {
      burnTimer = Math.max(burnTimer, 3.6);
      reactionLabel = 'BURN';
    }
  } else if (spellId === 'freeze') {
    if (burnTimer > 0) {
      burnTimer = 0;
      damageBonus = 10;
      reactionLabel = 'DOUSE!';
    }
    if (wetTimer > 0) {
      wetTimer = 0;
      freezeTimer = Math.max(freezeTimer, 4.2);
      reactionLabel = 'DEEP FREEZE!';
    } else {
      freezeTimer = Math.max(freezeTimer, 2.6);
      if (!reactionLabel) reactionLabel = 'FROZEN';
    }
  } else if (spellId === 'waterball') {
    if (burnTimer > 0) {
      burnTimer = 0;
      damageBonus = 10;
      reactionLabel = 'STEAM!';
    } else {
      reactionLabel = 'SOAKED';
    }
    wetTimer = Math.max(wetTimer, 5.0);
  }

  return { damageBonus, burnTimer, freezeTimer, wetTimer, reactionLabel };
}

export function applyElementToTile(
  tile: FieldTile,
  element: SpellId | 'fire_breath',
): ElementReactionResult {
  const res = resolveTileElementInteraction(tile.state, element);
  if (!res.changed) return res;

  tile.state = res.nextState;
  tile.flashTimer = 0.28;
  if (res.nextState === 'burning') {
    tile.burnTimer = 9.0;
    tile.burnSpreadTimer = 2.6 + (tile.seed % 10) * 0.14;
  } else {
    tile.burnTimer = 0;
    tile.burnSpreadTimer = 0;
  }
  return res;
}
