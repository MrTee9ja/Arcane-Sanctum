import type { HudSnapshot } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export function StatusModal({ hud, onResume, onRestart, onTitle }: StatusModalProps) {
  const isPaused = hud.phase === 'paused';
  const isVictory = hud.phase === 'victory';

  const heading = isPaused
    ? 'Paused'
    : isVictory
      ? 'Sanctum Cleared'
      : 'Fallen in Battle';

  const accentColor = isPaused
    ? '#e6be6a'
    : isVictory
      ? '#48e5ff'
      : '#ef4444';

  const clearSeconds = Math.round(hud.elapsedSeconds);
  const minutes = Math.floor(clearSeconds / 60);
  const seconds = String(clearSeconds % 60).padStart(2, '0');

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 11, 18, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="status-modal-title"
    >
      <div
        className="animate-modal-enter flex w-full max-w-md flex-col gap-6 p-7"
        style={{
          backgroundColor: '#191c29',
          border: `2px solid ${accentColor}`,
          boxShadow: '0 8px 0 #0c0d14, 0 24px 60px rgba(0, 0, 0, 0.6)',
        }}
      >
        <div className="flex flex-col items-center gap-1.5 text-center">
          <h2
            id="status-modal-title"
            className="font-display text-3xl font-bold tracking-[0.08em]"
            style={{ color: accentColor }}
          >
            {heading}
          </h2>
          <p className="text-sm text-[#c7bfa8]">
            {isPaused
              ? 'Take a breath before returning to the meadow.'
              : isVictory
                ? 'The Ember Bear and its pack have been defeated.'
                : `Reached Wave ${Math.round(hud.wave)} of ${Math.round(hud.maxWaves)}`}
          </p>
        </div>

        {/* Clean Tabular Run Metrics */}
        <div className="grid grid-cols-3 gap-3 border-y border-[#32374d] py-4 text-center">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold tracking-[0.14em] text-[#9aa0b4] uppercase">
              Score
            </span>
            <span className="font-num text-xl font-bold text-[#f5d07a]">
              {Math.round(hud.score)}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold tracking-[0.14em] text-[#9aa0b4] uppercase">
              Best
            </span>
            <span className="font-num text-xl font-bold text-[#f4efe3]">
              {Math.round(hud.bestScore)}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold tracking-[0.14em] text-[#9aa0b4] uppercase">
              {isVictory ? 'Time' : 'Defeated'}
            </span>
            <span className="font-num text-xl font-bold text-[#6ee7b7]">
              {isVictory ? `${minutes}:${seconds}` : Math.round(hud.kills)}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col gap-2.5">
          {isPaused ? (
            <button
              type="button"
              onClick={onResume}
              className="font-display cursor-pointer border-2 border-[#e6be6a] bg-[#2c3668] px-6 py-3 text-base font-bold tracking-[0.12em] text-[#faf6ec] uppercase shadow-[0_4px_0_#0d0f18] transition-colors hover:bg-[#384482]"
            >
              Resume
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="font-display cursor-pointer border-2 border-[#e6be6a] bg-[#2c3668] px-6 py-3 text-base font-bold tracking-[0.12em] text-[#faf6ec] uppercase shadow-[0_4px_0_#0d0f18] transition-colors hover:bg-[#384482]"
            >
              {isVictory ? 'Play Again' : 'Try Again'}
            </button>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            {isPaused && (
              <button
                type="button"
                onClick={onRestart}
                className="cursor-pointer border border-[#444b66] bg-[#222638] px-4 py-2.5 text-sm font-medium text-[#e6e1d4] transition-colors hover:border-[#e6be6a] hover:text-[#faf6ec]"
              >
                Restart
              </button>
            )}
            <button
              type="button"
              onClick={onTitle}
              className={`cursor-pointer border border-[#444b66] bg-[#222638] px-4 py-2.5 text-sm font-medium text-[#e6e1d4] transition-colors hover:border-[#e6be6a] hover:text-[#faf6ec] ${
                isPaused ? '' : 'col-span-2'
              }`}
            >
              Title Screen
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
