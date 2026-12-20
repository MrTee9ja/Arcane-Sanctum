import { useState } from 'react';
import { SPELL_DEFS } from '../game/rules';
import type { SpellItem } from '../game/types';
import { SpellIcon } from './SpellIcon';

interface WandModalProps {
  wandSlots: ReadonlyArray<SpellItem | null>;
  activeWandIndex: number;
  inventory: ReadonlyArray<SpellItem>;
  onEquipFromInventory: (itemUid: string, targetSlot: number) => void;
  onUnequipSlot: (slotIndex: number) => void;
  onSwapSlots: (fromSlot: number, toSlot: number) => void;
  onClose: () => void;
}

export function WandModal({
  wandSlots,
  activeWandIndex,
  inventory,
  onEquipFromInventory,
  onUnequipSlot,
  onSwapSlots,
  onClose,
}: WandModalProps) {
  const [selectedInvUid, setSelectedInvUid] = useState<string | null>(null);
  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number | null>(null);
  const [dragPayload, setDragPayload] = useState<
    { source: 'inventory'; uid: string } | { source: 'wand'; slotIndex: number } | null
  >(null);

  const handleSlotClick = (slotIndex: number) => {
    // 1. If an inventory spell is selected -> equip it into this slot
    if (selectedInvUid) {
      onEquipFromInventory(selectedInvUid, slotIndex);
      setSelectedInvUid(null);
      setSelectedSlotIdx(null);
      return;
    }

    // 2. If another wand slot was selected -> swap slots
    if (selectedSlotIdx !== null && selectedSlotIdx !== slotIndex) {
      onSwapSlots(selectedSlotIdx, slotIndex);
      setSelectedSlotIdx(null);
      return;
    }

    // 3. Clicking the already-selected occupied slot sends it back to inventory
    if (selectedSlotIdx === slotIndex && wandSlots[slotIndex]) {
      onUnequipSlot(slotIndex);
      setSelectedSlotIdx(null);
      return;
    }

    // 4. Select this occupied slot to swap or remove
    if (wandSlots[slotIndex]) {
      setSelectedSlotIdx(slotIndex);
    }
  };

  const handleInventoryClick = (uid: string) => {
    setSelectedSlotIdx(null);
    setSelectedInvUid((prev) => (prev === uid ? null : uid));
  };

  const handleSlotDrop = (targetSlot: number) => {
    if (!dragPayload) return;
    if (dragPayload.source === 'inventory') {
      onEquipFromInventory(dragPayload.uid, targetSlot);
    } else if (dragPayload.slotIndex !== targetSlot) {
      onSwapSlots(dragPayload.slotIndex, targetSlot);
    }
    setDragPayload(null);
    setSelectedInvUid(null);
    setSelectedSlotIdx(null);
  };

  const handleInventoryDrop = () => {
    if (dragPayload?.source === 'wand') {
      onUnequipSlot(dragPayload.slotIndex);
    }
    setDragPayload(null);
    setSelectedInvUid(null);
    setSelectedSlotIdx(null);
  };

  const selectedHint = selectedInvUid
    ? 'Click any wand slot (1–5) to equip this spell.'
    : selectedSlotIdx !== null
      ? 'Click another slot to swap, or click again to return to inventory.'
      : 'Click or drag spells between your inventory and the 5 wand slots.';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(14, 13, 10, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wand-modal-title"
    >
      <div
        className="animate-modal-enter flex w-full max-w-2xl flex-col gap-6 p-6 sm:p-7"
        style={{
          backgroundColor: '#1f1b17',
          border: '2px solid #d9b362',
          boxShadow: '0 8px 0 #0d0b09, 0 24px 60px rgba(0, 0, 0, 0.65)',
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="wand-modal-title"
              className="font-display text-2xl font-bold tracking-[0.08em] text-[#f5d07a] sm:text-3xl"
            >
              Wand Crafting
            </h2>
            <p className="mt-1 text-sm text-[#d4cbb8]">{selectedHint}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wand crafting"
            className="cursor-pointer border border-[#5f503c] bg-[#2c261f] px-3.5 py-2 text-xs font-semibold tracking-wider text-[#f3eee2] uppercase transition-colors hover:border-[#f5d07a]"
          >
            Done [Tab]
          </button>
        </div>

        {/* 1 Wand with 5 Sequential Cast Slots */}
        <section aria-label="Oak Wand slots" className="flex flex-col gap-3">
          <div className="flex items-center justify-between text-xs font-semibold tracking-[0.14em] text-[#c7baa0] uppercase">
            <span>Oak Wand · Fires Slots Left to Right</span>
            <span>5 Slots</span>
          </div>

          <div className="relative flex items-center justify-between gap-2 sm:gap-3">
            {/* Wooden wand bar linking all 5 rune sockets */}
            <div
              className="pointer-events-none absolute inset-x-4 top-1/2 h-2.5 -translate-y-1/2 rounded-full border border-[#141210] bg-[#785032]"
              aria-hidden="true"
            />

            {wandSlots.map((item, idx) => {
              const def = item ? SPELL_DEFS[item.id] : null;
              const isSelected = selectedSlotIdx === idx;
              const isActive = idx === activeWandIndex;
              const highlightDrop = Boolean(selectedInvUid);

              return (
                <button
                  key={idx}
                  type="button"
                  draggable={Boolean(item)}
                  onDragStart={() =>
                    item && setDragPayload({ source: 'wand', slotIndex: idx })
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleSlotDrop(idx)}
                  onClick={() => handleSlotClick(idx)}
                  aria-label={
                    def
                      ? `Wand slot ${idx + 1}: ${def.name}`
                      : `Wand slot ${idx + 1}: Empty`
                  }
                  className="relative z-10 flex h-24 w-full cursor-pointer flex-col items-center justify-center gap-1.5 border-2 transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-[#38bdf8]"
                  style={{
                    backgroundColor: '#161310',
                    borderColor: isSelected
                      ? '#38bdf8'
                      : highlightDrop
                        ? '#facc15'
                        : isActive && def
                          ? def.color
                          : '#5b4d3a',
                    boxShadow: '0 4px 0 #0b0a08',
                  }}
                >
                  <span className="font-num absolute left-1.5 top-1 text-[10px] font-semibold text-[#9c8e74]">
                    {idx + 1}
                  </span>
                  {def ? (
                    <>
                      <SpellIcon spellId={def.id} className="h-9 w-9" />
                      <span className="text-[11px] font-semibold text-[#f3eee2]">
                        {def.name}
                      </span>
                    </>
                  ) : (
                    <span className="text-[11px] text-[#7a6d59]">Empty</span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Spell Inventory */}
        <section
          aria-label="Spell inventory"
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleInventoryDrop}
          className="flex flex-col gap-3 border-t border-[#3b3329] pt-5"
        >
          <div className="flex items-center justify-between text-xs font-semibold tracking-[0.14em] text-[#c7baa0] uppercase">
            <span>Inventory</span>
            <span className="font-num">{inventory.length} Stored</span>
          </div>

          {inventory.length === 0 ? (
            <div className="flex h-24 items-center justify-center border border-dashed border-[#4d4234] bg-[#161310]/60 px-4 text-center text-sm text-[#9c8e74]">
              Walk over glowing spell orbs in the wheat field to collect spells into your inventory.
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {inventory.map((item) => {
                const def = SPELL_DEFS[item.id];
                const isSelected = selectedInvUid === item.uid;

                return (
                  <button
                    key={item.uid}
                    type="button"
                    draggable
                    onDragStart={() =>
                      setDragPayload({ source: 'inventory', uid: item.uid })
                    }
                    onClick={() => handleInventoryClick(item.uid)}
                    aria-label={`Select ${def.name} from inventory`}
                    className="flex cursor-pointer items-center gap-3 border-2 p-2.5 text-left transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-[#38bdf8]"
                    style={{
                      backgroundColor: '#161310',
                      borderColor: isSelected ? '#38bdf8' : '#4f4333',
                    }}
                  >
                    <SpellIcon spellId={def.id} className="h-8 w-8 shrink-0" />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm font-semibold text-[#f3eee2]">
                        {def.name}
                      </span>
                      <span className="text-[11px] leading-snug text-[#b3a790]">
                        {def.shortDesc}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Actions */}
        <div className="flex justify-end gap-3 border-t border-[#3b3329] pt-4">
          <button
            type="button"
            onClick={onClose}
            className="font-display cursor-pointer border-2 border-[#e6be6a] bg-[#2f4733] px-7 py-2.5 text-sm font-bold tracking-[0.12em] text-[#faf6ec] uppercase shadow-[0_4px_0_#0d0f18] transition-colors hover:bg-[#3a593f]"
          >
            Back to Battle
          </button>
        </div>
      </div>
    </div>
  );
}
