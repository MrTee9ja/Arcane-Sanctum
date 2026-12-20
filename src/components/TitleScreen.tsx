interface TitleScreenProps {
  bestScore: number;
  onStart: () => void;
}

const TITLE_ART_URL = '/src/assets/images/title_bg_meadow_1797795007270.jpg';

export function TitleScreen({ bestScore, onStart }: TitleScreenProps) {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 72% 48%, #222638 0%, #141622 60%, #0d0e16 100%)',
      }}
    >
      {/* Illustrated Magicraft-inspired key art backdrop */}
      <img
        src={TITLE_ART_URL}
        alt="Hooded wizard holding fire, ice, and water runes in a golden wheat field beside a pond, feral wolves, and an ember bear"
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
      />

      {/* Measured dark left scrim so title lockup reads effortlessly */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(90deg, rgba(13,14,22,0.88) 0%, rgba(13,14,22,0.68) 38%, rgba(13,14,22,0.12) 68%, rgba(13,14,22,0.35) 100%)',
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(13,14,22,0.45) 0%, rgba(13,14,22,0) 24%, rgba(13,14,22,0) 76%, rgba(13,14,22,0.72) 100%)',
        }}
      />

      {/* Left-third negative-space title emblem & primary action */}
      <main className="relative z-10 flex flex-1 items-center px-8 sm:px-14 md:px-20">
        <div className="flex max-w-lg flex-col items-start gap-7">
          {/* Custom inline SVG Title Lockup */}
          <div className="flex flex-col items-start gap-3">
            <svg
              viewBox="0 0 420 132"
              className="h-auto w-[300px] sm:w-[370px] md:w-[410px]"
              role="img"
              aria-label="Arcane Sanctum"
            >
              <defs>
                <filter id="emblemShadow" x="-10%" y="-10%" width="120%" height="130%">
                  <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#090a12" floodOpacity="0.9" />
                </filter>
              </defs>
              <g filter="url(#emblemShadow)">
                {/* Ornate arcane crystal crest & brass rules */}
                <line x1="2" y1="22" x2="148" y2="22" stroke="#d9b362" strokeWidth="1.5" strokeOpacity="0.65" />
                <line x1="204" y1="22" x2="350" y2="22" stroke="#d9b362" strokeWidth="1.5" strokeOpacity="0.65" />
                <polygon
                  points="176,4 188,22 176,40 164,22"
                  fill="#48e5ff"
                  stroke="#11121a"
                  strokeWidth="2.5"
                />
                <polygon
                  points="176,10 182,22 176,34 170,22"
                  fill="#e0f2fe"
                  opacity="0.85"
                />

                {/* Display wordmark */}
                <text
                  x="2"
                  y="82"
                  fill="#f4efe3"
                  stroke="#10111a"
                  strokeWidth="5"
                  paintOrder="stroke fill"
                  style={{
                    fontFamily: "'Cinzel', Georgia, serif",
                    fontWeight: 700,
                    fontSize: '52px',
                    letterSpacing: '0.06em',
                  }}
                >
                  ARCANE
                </text>
                <text
                  x="4"
                  y="122"
                  fill="#e6be6a"
                  stroke="#10111a"
                  strokeWidth="4.5"
                  paintOrder="stroke fill"
                  style={{
                    fontFamily: "'Cinzel', Georgia, serif",
                    fontWeight: 600,
                    fontSize: '39px',
                    letterSpacing: '0.2em',
                  }}
                >
                  SANCTUM
                </text>
              </g>
            </svg>
          </div>

          {/* Single crisp Primary Start CTA */}
          <div className="flex flex-col items-start gap-4">
            <button
              type="button"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onStart();
              }}
              className="font-display group relative cursor-pointer border-2 border-[#e6be6a] bg-[#2a335e] px-10 py-3.5 text-lg font-bold tracking-[0.14em] text-[#faf6ec] uppercase shadow-[0_6px_0_#10121c,0_12px_28px_rgba(0,0,0,0.55)] transition-transform duration-150 ease-out hover:-translate-y-0.5 hover:bg-[#354078] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#48e5ff] active:translate-y-0.5"
            >
              Start Game
            </button>

            {bestScore > 0 && (
              <div className="text-sm text-[#cfc8b8]">
                <span>Best Score</span>
                <span className="mx-2 opacity-40" aria-hidden="true">
                  ·
                </span>
                <span className="font-num font-semibold text-[#e6be6a]">
                  {Math.round(bestScore)}
                </span>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Single flat, borderless control-hint line in the bottom safe margin */}
      <footer className="relative z-10 px-8 pb-6 text-xs tracking-wide text-[#d4cfc3]/85 sm:px-14 md:px-20">
        <p className="whitespace-nowrap">
          Left Stick / WASD Move · Right Stick / Click Cast · Drag Spells to Wand · Dash
        </p>
      </footer>
    </div>
  );
}
