import type { SpellId } from '../game/types';

interface SpellIconProps {
  spellId: SpellId;
  className?: string;
}

export function SpellIcon({ spellId, className = 'h-6 w-6' }: SpellIconProps) {
  if (spellId === 'fireball') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <path
          d="M12 2c2.5 3.6 7 6.8 7 12a7 7 0 0 1-14 0c0-3 1.8-5.4 3.4-7 .3 1.7 1 2.7 2 3.2C10.5 7 11 4.4 12 2z"
          fill="#fb923c"
          stroke="#141210"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M12 9.5c1.3 2 3.2 3.2 3.2 5.4a3.2 3.2 0 0 1-6.4 0c0-1.9 1.7-3.4 3.2-5.4z"
          fill="#fef08a"
        />
      </svg>
    );
  }

  if (spellId === 'freeze') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="#0284c7" stroke="#141210" strokeWidth="2" />
        <g stroke="#e0f2fe" strokeWidth="2.1" strokeLinecap="round">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
          <line x1="7.2" y1="7.2" x2="16.8" y2="16.8" />
          <line x1="16.8" y1="7.2" x2="7.2" y2="16.8" />
        </g>
        <circle cx="12" cy="12" r="2.2" fill="#ffffff" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M12 3s7 7.6 7 12a7 7 0 0 1-14 0c0-4.4 7-12 7-12z"
        fill="#3b82f6"
        stroke="#141210"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M8.8 14.5c0 1.8 1.2 3.1 2.9 3.4"
        stroke="#bae6fd"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}
