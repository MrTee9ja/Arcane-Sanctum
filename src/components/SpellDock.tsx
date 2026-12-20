import { useCallback, useEffect, useRef, useState } from 'react';
import { SPELL_DEFS } from '../game/rules';
import type { SpellContainerKind, SpellItem, SpellSlotRef } from '../game/types';
import { SpellIcon } from './SpellIcon';

interface SpellDockProps {
  inventory: ReadonlyArray<SpellItem | null>;
  wandSlots: ReadonlyArray<SpellItem | null>;
  activeWandIndex: number;
  onMoveSpell: (from: SpellSlotRef, to: SpellSlotRef) => void;
}

interface DragState {
  pointerId: number;
  from: SpellSlotRef;
  item: SpellItem;
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  moved: boolean;
  hoverTarget: SpellSlotRef | null;
}

function slotKey(ref: SpellSlotRef): string {
  return `${ref.kind}-${ref.index}`;
}

function findSlotUnderPoint(x: number, y: number): SpellSlotRef | null {
  if (typeof document === 'undefined' || !document.elementsFromPoint) return null;
  const elements = document.elementsFromPoint(x, y);
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i] as HTMLElement;
    const kind = el.dataset?.slotKind;
    const idxRaw = el.dataset?.slotIndex;
    if ((kind === 'inventory' || kind === 'wand') && idxRaw !== undefined) {
      const index = Number.parseInt(idxRaw, 10);
      if (Number.isFinite(index)) {
        return { kind: kind as SpellContainerKind, index };
      }
    }
  }
  return null;
}

export function SpellDock({
  inventory,
  wandSlots,
  activeWandIndex,
  onMoveSpell,
}: SpellDockProps) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const [selected, setSelected] = useState<SpellSlotRef | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const onMoveSpellRef = useRef(onMoveSpell);
  onMoveSpellRef.current = onMoveSpell;

  const finishDrag = useCallback((pointerId: number, clientX: number, clientY: number) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== pointerId) return;

    dragRef.current = null;
    setDrag(null);

    const dropTarget = findSlotUnderPoint(clientX, clientY);

    if (active.moved) {
      if (
        dropTarget &&
        !(dropTarget.kind === active.from.kind && dropTarget.index === active.from.index)
      ) {
        onMoveSpellRef.current(active.from, dropTarget);
      }
      setSelected(null);
    }
  }, []);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const active = dragRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      const dist = Math.hypot(e.clientX - active.startX, e.clientY - active.startY);
      const moved = active.moved || dist > 6;
      const hoverTarget = moved ? findSlotUnderPoint(e.clientX, e.clientY) : null;
      const next: DragState = {
        ...active,
        curX: e.clientX,
        curY: e.clientY,
        moved,
        hoverTarget,
      };
      dragRef.current = next;
      setDrag(next);
    };

    const handlePointerUp = (e: PointerEvent) => {
      finishDrag(e.pointerId, e.clientX, e.clientY);
    };

    const handlePointerCancel = (e: PointerEvent) => {
      const active = dragRef.current;
      if (!active || active.pointerId !== e.pointerId) return;
      dragRef.current = null;
      setDrag(null);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [finishDrag]);

  const handleSlotPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    ref: SpellSlotRef,
    item: SpellItem | null,
  ) => {
    // Prevent canvas underneath from firing a shot when touching/dragging HUD slots
    e.stopPropagation();
    if (!item || e.button === 2) return;
    e.preventDefault();

    const next: DragState = {
      pointerId: e.pointerId,
      from: ref,
      item,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      moved: false,
      hoverTarget: null,
    };
    dragRef.current = next;
    setDrag(next);
  };

  const handleSlotClick = (
    e: React.MouseEvent<HTMLButtonElement>,
    ref: SpellSlotRef,
    item: SpellItem | null,
  ) => {
    e.stopPropagation();
    e.currentTarget.blur();

    // Tap-to-move fallback (works cleanly alongside mouse & touch dragging)
    if (selected) {
      if (selected.kind === ref.kind && selected.index === ref.index) {
        setSelected(null);
        return;
      }
      onMoveSpell(selected, ref);
      setSelected(null);
      return;
    }

    if (item) {
      setSelected(ref);
    }
  };

  const activeWandSpell = wandSlots[activeWandIndex];
  const wandTipColor = activeWandSpell ? SPELL_DEFS[activeWandSpell.id].color : '#e6be6a';

  return (
    <div
      className="pointer-events-auto flex flex-col items-start gap-2 select-none"
      style={{ touchAction: 'none' }}
    >
      {/* Top-Left 10-Box Inventory Grid (5 × 2 compact boxes) */}
      <div
        role="region"
        aria-label="Spell inventory (10 slots)"
        className="grid grid-cols-5 gap-1 p-1.5"
        style={{
          backgroundColor: 'rgba(24, 20, 16, 0.86)',
          border: '2px solid #5c4b34',
          boxShadow: '0 4px 0 rgba(13, 11, 9, 0.9)',
        }}
      >
        {inventory.map((item, idx) => {
          const ref: SpellSlotRef = { kind: 'inventory', index: idx };
          const def = item ? SPELL_DEFS[item.id] : null;
          const isSelected = selected?.kind === 'inventory' && selected.index === idx;
          const isDragSource =
            drag?.moved && drag.from.kind === 'inventory' && drag.from.index === idx;
          const isHover =
            drag?.moved &&
            drag.hoverTarget?.kind === 'inventory' &&
            drag.hoverTarget.index === idx;

          return (
            <button
              key={slotKey(ref)}
              type="button"
              tabIndex={-1}
              data-slot-kind="inventory"
              data-slot-index={idx}
              aria-label={`Inventory slot ${idx + 1}: ${def ? def.name : 'Empty'}`}
              onPointerDown={(e) => handleSlotPointerDown(e, ref, item)}
              onClick={(e) => handleSlotClick(e, ref, item)}
              className="relative flex h-8 w-8 cursor-grab items-center justify-center active:cursor-grabbing sm:h-9 sm:w-9"
              style={{
                backgroundColor: isHover
                  ? 'rgba(72, 58, 36, 0.95)'
                  : def
                    ? 'rgba(38, 31, 24, 0.95)'
                    : 'rgba(18, 15, 12, 0.9)',
                border: `2px solid ${
                  isHover
                    ? '#fde047'
                    : isSelected
                      ? '#48e5ff'
                      : def
                        ? def.outlineColor
                        : '#3d3326'
                }`,
                touchAction: 'none',
              }}
            >
              {def ? (
                <div className={isDragSource ? 'opacity-25' : 'opacity-100'}>
                  <SpellIcon spellId={def.id} className="h-5 w-5 sm:h-6 sm:w-6" />
                </div>
              ) : (
                <span className="h-1 w-1 rounded-full bg-[#3f3528]" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>

      {/* Player's Oak Wand directly under the inventory, with 5 spell slots arranged in front of the wand tip */}
      <div
        role="region"
        aria-label="Oak Wand (5 slots)"
        className="flex items-center gap-0 pl-0.5"
        style={{
          filter: 'drop-shadow(0 3px 0 rgba(13, 11, 9, 0.85))',
        }}
      >
        {/* Illustrated horizontal Oak Wand pointing straight into Slot 1 */}
        <svg
          viewBox="0 0 64 36"
          className="h-8 w-12 shrink-0 sm:h-9 sm:w-14"
          aria-hidden="true"
        >
          {/* Wand wooden shaft */}
          <path
            d="M4 22 L52 17 L52 21 L4 26 Z"
            fill="#6b4423"
            stroke="#161311"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M6 22.8 L50 18.2" stroke="#9c6b3d" strokeWidth="1.2" strokeLinecap="round" />
          {/* Leather grip wrap */}
          <path d="M9 21.5 L11 25.4 M14 21 L16 24.9 M19 20.5 L21 24.4" stroke="#3b2313" strokeWidth="2" />
          {/* Brass ferrule */}
          <rect x="44" y="16" width="6" height="6.2" rx="1" fill="#d9b362" stroke="#161311" strokeWidth="1.6" />
          {/* Glowing rune crystal tip */}
          <polygon
            points="51,19 57,13 63,19 57,25"
            fill={wandTipColor}
            stroke="#161311"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <circle cx="57" cy="19" r="2.2" fill="#ffffff" fillOpacity="0.85" />
        </svg>

        {/* Energy line connecting wand tip straight across the 5 slots in front of it */}
        <div className="relative flex items-center gap-1 py-1 pl-1 pr-1.5" style={{
          backgroundColor: 'rgba(24, 20, 16, 0.86)',
          border: '2px solid #755b39',
          borderLeft: `2px solid ${wandTipColor}`,
        }}>
          <div
            className="pointer-events-none absolute inset-x-1 top-1/2 h-[2px] -translate-y-1/2"
            style={{ backgroundColor: wandTipColor, opacity: 0.35 }}
            aria-hidden="true"
          />

          {wandSlots.map((item, idx) => {
            const ref: SpellSlotRef = { kind: 'wand', index: idx };
            const def = item ? SPELL_DEFS[item.id] : null;
            const isNext = idx === activeWandIndex;
            const isSelected = selected?.kind === 'wand' && selected.index === idx;
            const isDragSource =
              drag?.moved && drag.from.kind === 'wand' && drag.from.index === idx;
            const isHover =
              drag?.moved && drag.hoverTarget?.kind === 'wand' && drag.hoverTarget.index === idx;

            return (
              <button
                key={slotKey(ref)}
                type="button"
                tabIndex={-1}
                data-slot-kind="wand"
                data-slot-index={idx}
                aria-label={`Wand slot ${idx + 1}: ${def ? def.name : 'Empty'}`}
                onPointerDown={(e) => handleSlotPointerDown(e, ref, item)}
                onClick={(e) => handleSlotClick(e, ref, item)}
                className="relative z-10 flex h-8 w-8 cursor-grab items-center justify-center active:cursor-grabbing sm:h-9 sm:w-9"
                style={{
                  backgroundColor: isHover
                    ? 'rgba(78, 60, 32, 0.96)'
                    : def
                      ? 'rgba(40, 33, 24, 0.96)'
                      : 'rgba(18, 15, 12, 0.92)',
                  border: `2px solid ${
                    isHover
                      ? '#fde047'
                      : isSelected
                        ? '#48e5ff'
                        : isNext && def
                          ? def.color
                          : isNext
                            ? '#e6be6a'
                            : '#4a3d2d'
                  }`,
                  touchAction: 'none',
                }}
              >
                <span
                  className="font-num pointer-events-none absolute left-0.5 top-0 text-[8px] leading-none text-[#a89982]"
                  aria-hidden="true"
                >
                  {idx + 1}
                </span>
                {def ? (
                  <div className={isDragSource ? 'opacity-25' : 'opacity-100'}>
                    <SpellIcon spellId={def.id} className="h-5 w-5 sm:h-6 sm:w-6" />
                  </div>
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4a3d2d]" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Floating dragged spell preview tracking finger/cursor */}
      {drag?.moved && (
        <div
          className="pointer-events-none fixed z-50 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-sm"
          style={{
            left: drag.curX,
            top: drag.curY,
            backgroundColor: 'rgba(28, 22, 16, 0.95)',
            border: `2px solid ${SPELL_DEFS[drag.item.id].color}`,
            boxShadow: '0 6px 18px rgba(0, 0, 0, 0.65)',
          }}
        >
          <SpellIcon spellId={drag.item.id} className="h-7 w-7" />
        </div>
      )}
    </div>
  );
}
