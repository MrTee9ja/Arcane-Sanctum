import { SPELL_DEFS } from '../game/rules';
import type { HudSnapshot } from '../game/types';
import { SpellIcon } from './SpellIcon';

interface GameHudProps {
  hud: HudSnapshot;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onOpenWand: () => void;
}

export function GameHud({
  hud,
  onToggleMute,
  onPause,
  onRestart,
  onOpenWand,
}: GameHudProps) {
  const hpSockets = Array.from({ length: hud.maxHp }, (_, idx) => idx);
  const hasBoss = hud.bossName && hud.bossMaxHp > 0;
  const bossPct = hasBoss ? Math.max(0, Math.min(100, (hud.bossHp / hud.bossMaxHp) * 100)) : 0;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Ruby Vitality Sockets & Score */}
        <div className="flex flex-col gap-2">
          <div
            className="flex items-center gap-2 px-3 py-2"
            style={{
              backgroundColor: 'rgba(24, 20, 16, 0.9)',
              border: '2px solid #594a36',
              boxShadow: '0 4px 0 #0d0b09',
            }}
            aria-label={`Health ${hud.hp} of ${hud.maxHp}`}
          >
            <div className="flex items-center gap-1">
              {hpSockets.map((i) => {
                const filled = i < hud.hp;
                const ghost = !filled && i < Math.ceil(hud.ghostHp);
                return (
                  <svg
                    key={i}
                    viewBox="0 0 24 24"
                    className="h-5 w-5 sm:h-6 sm:w-6"
                    aria-hidden="true"
                  >
                    <path
                      d="M12 21s-7.5-4.7-9.6-9.2C.9 8.5 2.7 4.8 6.4 4.4c2.1-.2 4 .9 5.6 2.8 1.6-1.9 3.5-3 5.6-2.8 3.7.4 5.5 4.1 4 7.4C19.5 16.3 12 21 12 21z"
                      fill={filled ? '#dc2626' : ghost ? '#7f1d1d' : '#2c2522'}
                      stroke="#14110e"
                      strokeWidth="2.2"
                      strokeLinejoin="round"
                    />
                    {filled && (
                      <path
                        d="M7.2 7.8c-.9.3-1.6 1-1.9 2"
                        stroke="#fca5a5"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        fill="none"
                      />
                    )}
                  </svg>
                );
              })}
            </div>
            <span className="font-num ml-1 text-sm font-semibold text-[#f3eee2]">
              {Math.round(hud.hp)}/{Math.round(hud.maxHp)}
            </span>
          </div>

          <div className="flex items-center gap-3 pl-1">
            <div className="flex items-baseline gap-2">
              <span className="text-[11px] font-semibold tracking-[0.16em] text-[#e0d6be] uppercase">
                Score
              </span>
              <span
                className="font-num text-stroke-dark text-2xl font-bold leading-none text-[#f5d07a]"
                aria-label={`Score ${Math.round(hud.score)}`}
              >
                {Math.round(hud.score)}
              </span>
            </div>
            {hud.playerBurning && (
              <span className="text-xs font-bold tracking-wide text-[#fb923c] uppercase">
                Burning
              </span>
            )}
            {hud.playerWet && (
              <span className="text-xs font-bold tracking-wide text-[#38bdf8] uppercase">
                Wet
              </span>
            )}
          </div>
        </div>

        {/* Top-Center: Boss Bar OR Wave/Foes Counter */}
        {hasBoss ? (
          <div
            className="flex min-w-[220px] flex-col gap-1 px-4 py-2 sm:min-w-[300px]"
            style={{
              backgroundColor: 'rgba(24, 20, 16, 0.92)',
              border: '2px solid #b45309',
              boxShadow: '0 4px 0 #0d0b09',
            }}
          >
            <div className="flex items-center justify-between text-xs font-bold tracking-[0.12em] text-[#fde68a] uppercase">
              <span>{hud.bossName}</span>
              <span className="font-num text-[11px] text-[#f3eee2]">
                {hud.bossFrozen ? 'Frozen' : hud.bossBurning ? 'Burning' : `${Math.round(hud.bossHp)}/${Math.round(hud.bossMaxHp)}`}
              </span>
            </div>
            <div className="h-3 w-full overflow-hidden border border-[#14110e] bg-[#2c2119]">
              <div
                className="h-full transition-[width] duration-100"
                style={{
                  width: `${bossPct}%`,
                  backgroundColor: hud.bossFrozen ? '#38bdf8' : '#ea580c',
                }}
              />
            </div>
          </div>
        ) : (
          <div
            className="flex items-center gap-4 px-4 py-1.5"
            style={{
              backgroundColor: 'rgba(24, 20, 16, 0.9)',
              border: '2px solid #594a36',
              boxShadow: '0 4px 0 #0d0b09',
            }}
          >
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] font-semibold tracking-[0.16em] text-[#d4cbb8] uppercase">
                Wave
              </span>
              <span className="font-num text-xl font-bold leading-none text-[#f4efe3]">
                {Math.round(hud.wave)}/{Math.round(hud.maxWaves)}
              </span>
            </div>
            <span className="h-4 w-px bg-[#594a36]" aria-hidden="true" />
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] font-semibold tracking-[0.16em] text-[#d4cbb8] uppercase">
                Foes
              </span>
              <span className="font-num text-xl font-bold leading-none text-[#fde047]">
                {Math.round(hud.enemiesRemaining)}
              </span>
            </div>
          </div>
        )}

        {/* Top-Right: Compact Utility Controls */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={hud.muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
            className="flex h-10 w-10 cursor-pointer items-center justify-center border-2 border-[#594a36] bg-[#1c1814]/92 text-[#f1eadb] shadow-[0_3px_0_#0d0b09] transition-colors hover:border-[#f5d07a] hover:text-[#f5d07a]"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" fillOpacity="0.2" />
              {hud.muted ? (
                <>
                  <line x1="22" y1="9" x2="16" y2="15" />
                  <line x1="16" y1="9" x2="22" y2="15" />
                </>
              ) : (
                <>
                  <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                  <path d="M18.8 5.2a9 9 0 0 1 0 13.6" />
                </>
              )}
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            aria-label="Restart run (R)"
            className="flex h-10 w-10 cursor-pointer items-center justify-center border-2 border-[#594a36] bg-[#1c1814]/92 text-[#f1eadb] shadow-[0_3px_0_#0d0b09] transition-colors hover:border-[#f5d07a] hover:text-[#f5d07a]"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <polyline points="3 3 3 8 8 8" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause game (Esc)"
            className="flex h-10 w-10 cursor-pointer items-center justify-center border-2 border-[#594a36] bg-[#1c1814]/92 text-[#f1eadb] shadow-[0_3px_0_#0d0b09] transition-colors hover:border-[#f5d07a] hover:text-[#f5d07a]"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          </button>
        </div>
      </div>

      {/* Transient Wave Banner */}
      {hud.waveBanner && (
        <div className="pointer-events-none fixed inset-x-0 top-20 flex justify-center">
          <div className="font-display text-stroke-dark text-2xl font-bold tracking-[0.14em] text-[#fde68a] uppercase sm:text-3xl">
            {hud.waveBanner}
          </div>
        </div>
      )}

      {/* Subtle Pickup Toast above bottom bar */}
      {hud.pickupToast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 flex justify-center">
          <div
            className="px-4 py-1.5 text-sm font-semibold text-[#fef3c7]"
            style={{
              backgroundColor: 'rgba(24, 20, 16, 0.92)',
              border: '1.5px solid #d9b362',
              boxShadow: '0 3px 0 #0d0b09',
            }}
          >
            {hud.pickupToast}
          </div>
        </div>
      )}

      {/* Bottom Perimeter Row: 5-Slot Wand Strip + Open Wand Crafting Button */}
      <div className="flex items-end justify-between gap-4">
        <div className="flex items-center gap-1.5 sm:gap-2">
          {hud.wandSlots.map((slot, idx) => {
            const def = slot ? SPELL_DEFS[slot.id] : null;
            const isNext = idx === hud.activeWandIndex;

            return (
              <div
                key={idx}
                className="relative flex h-12 w-12 items-center justify-center sm:h-14 sm:w-14"
                style={{
                  backgroundColor: 'rgba(24, 20, 16, 0.9)',
                  border: `2px solid ${isNext && def ? def.color : isNext ? '#e6be6a' : '#4a3e2e'}`,
                  boxShadow: '0 4px 0 #0d0b09',
                }}
              >
                <span className="font-num absolute left-1 top-0.5 text-[9px] text-[#a69880]">
                  {idx + 1}
                </span>
                {def ? (
                  <SpellIcon spellId={def.id} className="h-7 w-7 sm:h-8 sm:w-8" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4a3e2e]" />
                )}
              </div>
            );
          })}
        </div>

        {/* Open Wand Crafting / Inventory Button */}
        <div className="pointer-events-auto flex items-center gap-2.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenWand();
            }}
            aria-label={`Open Wand crafting (${hud.inventory.length} spells in inventory)`}
            className="flex cursor-pointer items-center gap-2.5 border-2 border-[#d9b362] bg-[#24201b]/95 px-4 py-2.5 text-sm font-semibold text-[#faf6ec] shadow-[0_4px_0_#0d0b09] transition-colors hover:bg-[#322c24]"
          >
            <span>Wand [Tab]</span>
            {hud.inventory.length > 0 && (
              <span className="font-num text-xs font-bold text-[#fde047]">
                · {hud.inventory.length} Stored
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
