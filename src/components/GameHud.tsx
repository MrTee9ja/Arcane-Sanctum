import type { HudSnapshot, SpellSlotRef } from '../game/types';
import { MobileControls } from './MobileControls';
import { SpellDock } from './SpellDock';

interface GameHudProps {
  hud: HudSnapshot;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onMoveSpell: (from: SpellSlotRef, to: SpellSlotRef) => void;
  onMoveStick: (dx: number, dy: number) => void;
  onAimStick: (dx: number, dy: number, active: boolean) => void;
  onDash: () => void;
}

export function GameHud({
  hud,
  onToggleMute,
  onPause,
  onRestart,
  onMoveSpell,
  onMoveStick,
  onAimStick,
  onDash,
}: GameHudProps) {
  const hpSockets = Array.from({ length: hud.maxHp }, (_, idx) => idx);
  const hasBoss = Boolean(hud.bossName && hud.bossMaxHp > 0);
  const bossPct = hasBoss ? Math.max(0, Math.min(100, (hud.bossHp / hud.bossMaxHp) * 100)) : 0;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-2.5 sm:p-4">
      {/* Top Perimeter Row */}
      <div className="flex flex-wrap items-start justify-between gap-2 sm:flex-nowrap sm:gap-3">
        {/* Top-Left: 10-box Spell Inventory & Oak Wand with 5 slots in front */}
        <div className="shrink-0">
          <SpellDock
            inventory={hud.inventory}
            wandSlots={hud.wandSlots}
            activeWandIndex={hud.activeWandIndex}
            onMoveSpell={onMoveSpell}
          />
        </div>

        {/* Top-Center: Compact Vitality Hearts, Score & Wave/Boss */}
        <div className="order-3 flex w-full flex-col items-center gap-1.5 sm:order-2 sm:w-auto sm:flex-1">
          <div className="flex flex-wrap items-center justify-center gap-2">
            {/* Ruby Vitality Sockets */}
            <div
              className="flex items-center gap-1 px-2.5 py-1.5"
              style={{
                backgroundColor: 'rgba(24, 20, 16, 0.88)',
                border: '2px solid #594a36',
                boxShadow: '0 3px 0 #0d0b09',
              }}
              aria-label={`Health ${hud.hp} of ${hud.maxHp}`}
            >
              <div className="flex items-center gap-0.5">
                {hpSockets.map((i) => {
                  const filled = i < hud.hp;
                  const ghost = !filled && i < Math.ceil(hud.ghostHp);
                  return (
                    <svg
                      key={i}
                      viewBox="0 0 24 24"
                      className="h-4 w-4 sm:h-5 sm:w-5"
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
              <span className="font-num ml-1 text-xs font-semibold text-[#f3eee2] sm:text-sm">
                {Math.round(hud.hp)}/{Math.round(hud.maxHp)}
              </span>
            </div>

            {/* Score & Wave/Foes Compact Bar */}
            {!hasBoss && (
              <div
                className="flex items-center gap-2.5 px-3 py-1"
                style={{
                  backgroundColor: 'rgba(24, 20, 16, 0.88)',
                  border: '2px solid #594a36',
                  boxShadow: '0 3px 0 #0d0b09',
                }}
              >
                <div className="flex items-baseline gap-1">
                  <span className="text-[10px] font-semibold tracking-[0.12em] text-[#d4cbb8] uppercase">
                    Wave
                  </span>
                  <span className="font-num text-sm font-bold leading-none text-[#f4efe3] sm:text-base">
                    {Math.round(hud.wave)}/{Math.round(hud.maxWaves)}
                  </span>
                </div>
                <span className="h-3.5 w-px bg-[#594a36]" aria-hidden="true" />
                <div className="flex items-baseline gap-1">
                  <span className="text-[10px] font-semibold tracking-[0.12em] text-[#d4cbb8] uppercase">
                    Foes
                  </span>
                  <span className="font-num text-sm font-bold leading-none text-[#fde047] sm:text-base">
                    {Math.round(hud.enemiesRemaining)}
                  </span>
                </div>
                <span className="h-3.5 w-px bg-[#594a36]" aria-hidden="true" />
                <div className="flex items-baseline gap-1">
                  <span className="text-[10px] font-semibold tracking-[0.12em] text-[#d4cbb8] uppercase">
                    Score
                  </span>
                  <span
                    className="font-num text-sm font-bold leading-none text-[#f5d07a] sm:text-base"
                    aria-label={`Score ${Math.round(hud.score)}`}
                  >
                    {Math.round(hud.score)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {hasBoss && (
            <div
              className="flex w-full max-w-[280px] flex-col gap-1 px-3 py-1.5"
              style={{
                backgroundColor: 'rgba(24, 20, 16, 0.92)',
                border: '2px solid #b45309',
                boxShadow: '0 3px 0 #0d0b09',
              }}
            >
              <div className="flex items-center justify-between text-[11px] font-bold tracking-[0.12em] text-[#fde68a] uppercase">
                <span>{hud.bossName}</span>
                <span className="font-num text-[10px] text-[#f3eee2]">
                  {hud.bossFrozen
                    ? 'Frozen'
                    : hud.bossBurning
                      ? 'Burning'
                      : `${Math.round(hud.bossHp)}/${Math.round(hud.bossMaxHp)}`}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden border border-[#14110e] bg-[#2c2119]">
                <div
                  className="h-full transition-[width] duration-100"
                  style={{
                    width: `${bossPct}%`,
                    backgroundColor: hud.bossFrozen ? '#38bdf8' : '#ea580c',
                  }}
                />
              </div>
            </div>
          )}

          {(hud.playerBurning || hud.playerWet) && (
            <div className="flex items-center gap-3">
              {hud.playerBurning && (
                <span className="text-stroke-dark text-xs font-bold tracking-wide text-[#fb923c] uppercase">
                  Burning
                </span>
              )}
              {hud.playerWet && (
                <span className="text-stroke-dark text-xs font-bold tracking-wide text-[#38bdf8] uppercase">
                  Wet
                </span>
              )}
            </div>
          )}
        </div>

        {/* Top-Right: Compact Utility Controls */}
        <div className="pointer-events-auto order-2 flex shrink-0 items-center gap-1.5 sm:order-3 sm:gap-2">
          <button
            type="button"
            tabIndex={-1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={hud.muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
            className="flex h-9 w-9 cursor-pointer items-center justify-center border-2 border-[#594a36] bg-[#1c1814]/92 text-[#f1eadb] shadow-[0_3px_0_#0d0b09] transition-colors hover:border-[#f5d07a] hover:text-[#f5d07a] sm:h-10 sm:w-10"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 sm:h-5 sm:w-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            aria-label="Restart run (R)"
            className="flex h-9 w-9 cursor-pointer items-center justify-center border-2 border-[#594a36] bg-[#1c1814]/92 text-[#f1eadb] shadow-[0_3px_0_#0d0b09] transition-colors hover:border-[#f5d07a] hover:text-[#f5d07a] sm:h-10 sm:w-10"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 sm:h-5 sm:w-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <polyline points="3 3 3 8 8 8" />
            </svg>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause game (Esc)"
            className="flex h-9 w-9 cursor-pointer items-center justify-center border-2 border-[#594a36] bg-[#1c1814]/92 text-[#f1eadb] shadow-[0_3px_0_#0d0b09] transition-colors hover:border-[#f5d07a] hover:text-[#f5d07a] sm:h-10 sm:w-10"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 sm:h-5 sm:w-5" fill="currentColor" aria-hidden="true">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          </button>
        </div>
      </div>

      {/* Transient Wave Banner */}
      {hud.waveBanner && (
        <div className="pointer-events-none fixed inset-x-0 top-24 flex justify-center sm:top-20">
          <div className="font-display text-stroke-dark text-xl font-bold tracking-[0.14em] text-[#fde68a] uppercase sm:text-3xl">
            {hud.waveBanner}
          </div>
        </div>
      )}

      {/* Subtle Pickup Toast tucked cleanly above center-bottom */}
      {hud.pickupToast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 flex justify-center">
          <div
            className="px-3.5 py-1 text-xs font-semibold text-[#fef3c7] sm:text-sm"
            style={{
              backgroundColor: 'rgba(24, 20, 16, 0.9)',
              border: '1.5px solid #d9b362',
              boxShadow: '0 3px 0 #0d0b09',
            }}
          >
            {hud.pickupToast}
          </div>
        </div>
      )}

      {/* Bottom Perimeter Row: Twin Virtual Joysticks & Dash Button */}
      {hud.phase === 'playing' && (
        <MobileControls
          dashReadyRatio={hud.dashReadyRatio}
          onMoveStick={onMoveStick}
          onAimStick={onAimStick}
          onDash={onDash}
        />
      )}
    </div>
  );
}
