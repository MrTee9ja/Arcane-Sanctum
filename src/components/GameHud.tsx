import type { HudSnapshot } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
}

export function GameHud({ hud, onToggleMute, onPause, onRestart }: GameHudProps) {
  const hpSockets = Array.from({ length: hud.maxHp }, (_, idx) => idx);
  const castReady = hud.castReadyRatio >= 0.99;
  const dashReady = hud.dashReadyRatio >= 0.99;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 sm:p-5">
      {/* Top Perimeter Row */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Vitality Sockets & Score */}
        <div className="flex flex-col gap-2">
          <div
            className="flex items-center gap-2 px-3 py-2"
            style={{
              backgroundColor: 'rgba(18, 20, 30, 0.88)',
              border: '2px solid #4c4338',
              boxShadow: '0 4px 0 #0c0d14',
            }}
            aria-label={`Health ${hud.hp} of ${hud.maxHp}`}
          >
            <div className="flex items-center gap-1.5">
              {hpSockets.map((i) => {
                const filled = i < hud.hp;
                const ghost = !filled && i < Math.ceil(hud.ghostHp);
                return (
                  <svg
                    key={i}
                    viewBox="0 0 24 24"
                    className="h-6 w-6"
                    aria-hidden="true"
                  >
                    <path
                      d="M12 21s-7.5-4.7-9.6-9.2C.9 8.5 2.7 4.8 6.4 4.4c2.1-.2 4 .9 5.6 2.8 1.6-1.9 3.5-3 5.6-2.8 3.7.4 5.5 4.1 4 7.4C19.5 16.3 12 21 12 21z"
                      fill={filled ? '#dc2626' : ghost ? '#7f1d1d' : '#26232b'}
                      stroke="#0f1018"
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

          <div className="flex items-baseline gap-2 pl-1">
            <span className="text-[11px] font-semibold tracking-[0.16em] text-[#c7bfa8] uppercase">
              Score
            </span>
            <span
              className="font-num text-stroke-dark text-2xl font-bold leading-none text-[#f5d07a]"
              aria-label={`Score ${Math.round(hud.score)}`}
            >
              {Math.round(hud.score)}
            </span>
          </div>
        </div>

        {/* Top-Center: Wave & Enemies Counter */}
        <div
          className="flex items-center gap-4 px-4 py-1.5"
          style={{
            backgroundColor: 'rgba(18, 20, 30, 0.88)',
            border: '2px solid #4c4338',
            boxShadow: '0 4px 0 #0c0d14',
          }}
        >
          <div className="flex items-baseline gap-1.5">
            <span className="text-[10px] font-semibold tracking-[0.16em] text-[#c7bfa8] uppercase">
              Wave
            </span>
            <span className="font-num text-xl font-bold leading-none text-[#f4efe3]">
              {Math.round(hud.wave)}/{Math.round(hud.maxWaves)}
            </span>
          </div>
          <span className="h-4 w-px bg-[#4c4338]" aria-hidden="true" />
          <div className="flex items-baseline gap-1.5">
            <span className="text-[10px] font-semibold tracking-[0.16em] text-[#c7bfa8] uppercase">
              Foes
            </span>
            <span className="font-num text-xl font-bold leading-none text-[#6ee7b7]">
              {Math.round(hud.enemiesRemaining)}
            </span>
          </div>
        </div>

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
            title={hud.muted ? 'Unmute (M)' : 'Mute (M)'}
            className="flex h-10 w-10 cursor-pointer items-center justify-center border-2 border-[#4c4338] bg-[#161926]/92 text-[#ece6d8] shadow-[0_3px_0_#0c0d14] transition-colors hover:border-[#e6be6a] hover:text-[#e6be6a]"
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
            title="Restart (R)"
            className="flex h-10 w-10 cursor-pointer items-center justify-center border-2 border-[#4c4338] bg-[#161926]/92 text-[#ece6d8] shadow-[0_3px_0_#0c0d14] transition-colors hover:border-[#e6be6a] hover:text-[#e6be6a]"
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
            title="Pause (Esc)"
            className="flex h-10 w-10 cursor-pointer items-center justify-center border-2 border-[#4c4338] bg-[#161926]/92 text-[#ece6d8] shadow-[0_3px_0_#0c0d14] transition-colors hover:border-[#e6be6a] hover:text-[#e6be6a]"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
              <rect x="6" y="4" width="4" height="16" rx="1" />
              <rect x="14" y="4" width="4" height="16" rx="1" />
            </svg>
          </button>
        </div>
      </div>

      {/* Transient Wave Announcement Banner */}
      {hud.waveBanner && (
        <div className="pointer-events-none fixed inset-x-0 top-20 flex justify-center">
          <div className="font-display text-stroke-dark text-2xl font-bold tracking-[0.16em] text-[#f5d07a] uppercase sm:text-3xl">
            {hud.waveBanner}
          </div>
        </div>
      )}

      {/* Bottom Perimeter Row: Compact Wand Spell Socket & Dash Readiness */}
      <div className="flex items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          {/* Active Crafted Spell Slot */}
          <div
            className="flex items-center gap-3 px-3 py-2"
            style={{
              backgroundColor: 'rgba(18, 20, 30, 0.88)',
              border: `2px solid ${castReady ? '#48e5ff' : '#3a4254'}`,
              boxShadow: '0 4px 0 #0c0d14',
            }}
          >
            <div className="relative flex h-10 w-10 items-center justify-center overflow-hidden border border-[#2f364d] bg-[#101320]">
              <div
                className="absolute inset-x-0 bottom-0 bg-[#48e5ff]/25"
                style={{
                  height: `${Math.round(hud.castReadyRatio * 100)}%`,
                }}
              />
              <svg viewBox="0 0 24 24" className="relative h-6 w-6" aria-hidden="true">
                <polygon
                  points="12,3 19,12 12,21 5,12"
                  fill={castReady ? '#48e5ff' : '#3b6d82'}
                  stroke="#0f1018"
                  strokeWidth="2"
                />
                <polygon points="12,7 15.5,12 12,17 8.5,12" fill="#e0f2fe" />
              </svg>
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-xs font-semibold text-[#f3eee2]">{hud.spellName}</span>
              <span className="text-[10px] tracking-wider text-[#9db4c4] uppercase">
                LMB / Space
              </span>
            </div>
          </div>

          {/* Dodge Dash Slot */}
          <div
            className="flex items-center gap-2.5 px-3 py-2"
            style={{
              backgroundColor: 'rgba(18, 20, 30, 0.88)',
              border: `2px solid ${dashReady ? '#d9b362' : '#3a4254'}`,
              boxShadow: '0 4px 0 #0c0d14',
            }}
          >
            <div className="relative flex h-9 w-9 items-center justify-center overflow-hidden border border-[#2f364d] bg-[#101320]">
              <div
                className="absolute inset-x-0 bottom-0 bg-[#e6be6a]/25"
                style={{
                  height: `${Math.round(hud.dashReadyRatio * 100)}%`,
                }}
              />
              <svg viewBox="0 0 24 24" className="relative h-5 w-5" fill="none" stroke={dashReady ? '#f5d07a' : '#736a55'} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="6 17 11 12 6 7" />
                <polyline points="13 17 18 12 13 7" />
              </svg>
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-xs font-semibold text-[#f3eee2]">Dash</span>
              <span className="text-[10px] tracking-wider text-[#c7bfa8] uppercase">
                Shift / RMB
              </span>
            </div>
          </div>
        </div>

        {/* Quiet bottom-right kill tally */}
        <div className="hidden items-baseline gap-2 pr-1 sm:flex">
          <span className="text-[10px] font-semibold tracking-[0.16em] text-[#c7bfa8] uppercase">
            Defeated
          </span>
          <span className="font-num text-stroke-dark text-xl font-bold leading-none text-[#e5e0d4]">
            {Math.round(hud.kills)}
          </span>
        </div>
      </div>
    </div>
  );
}
