import { useCallback, useEffect, useRef, useState } from 'react';

interface MobileControlsProps {
  dashReadyRatio: number;
  onMoveStick: (dx: number, dy: number) => void;
  onAimStick: (dx: number, dy: number, active: boolean) => void;
  onDash: () => void;
}

interface StickOffset {
  x: number;
  y: number;
  active: boolean;
}

const MAX_RADIUS = 36;
const DEADZONE = 0.16;

function clampStick(dx: number, dy: number): { nx: number; ny: number; vx: number; vy: number } {
  const dist = Math.hypot(dx, dy);
  const clampedDist = Math.min(dist, MAX_RADIUS);
  const angle = Math.atan2(dy, dx);
  const vx = dist > 0.001 ? Math.cos(angle) * clampedDist : 0;
  const vy = dist > 0.001 ? Math.sin(angle) * clampedDist : 0;
  const mag = clampedDist / MAX_RADIUS;
  if (mag < DEADZONE) {
    return { nx: 0, ny: 0, vx, vy };
  }
  const scaled = (mag - DEADZONE) / (1 - DEADZONE);
  return {
    nx: Math.cos(angle) * scaled,
    ny: Math.sin(angle) * scaled,
    vx,
    vy,
  };
}

export function MobileControls({
  dashReadyRatio,
  onMoveStick,
  onAimStick,
  onDash,
}: MobileControlsProps) {
  const movePadRef = useRef<HTMLDivElement | null>(null);
  const aimPadRef = useRef<HTMLDivElement | null>(null);
  const movePointerId = useRef<number | null>(null);
  const aimPointerId = useRef<number | null>(null);

  const [moveKnob, setMoveKnob] = useState<StickOffset>({ x: 0, y: 0, active: false });
  const [aimKnob, setAimKnob] = useState<StickOffset>({ x: 0, y: 0, active: false });

  const onMoveRef = useRef(onMoveStick);
  const onAimRef = useRef(onAimStick);
  onMoveRef.current = onMoveStick;
  onAimRef.current = onAimStick;

  const updateStick = useCallback(
    (
      pad: HTMLDivElement | null,
      clientX: number,
      clientY: number,
      kind: 'move' | 'aim',
    ) => {
      if (!pad) return;
      const rect = pad.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const { nx, ny, vx, vy } = clampStick(clientX - cx, clientY - cy);

      if (kind === 'move') {
        setMoveKnob({ x: vx, y: vy, active: true });
        onMoveRef.current(nx, ny);
      } else {
        const firing = Math.hypot(nx, ny) > 0;
        setAimKnob({ x: vx, y: vy, active: true });
        onAimRef.current(nx, ny, firing);
      }
    },
    [],
  );

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      if (e.pointerId === movePointerId.current) {
        updateStick(movePadRef.current, e.clientX, e.clientY, 'move');
      } else if (e.pointerId === aimPointerId.current) {
        updateStick(aimPadRef.current, e.clientX, e.clientY, 'aim');
      }
    };

    const handleEnd = (e: PointerEvent) => {
      if (e.pointerId === movePointerId.current) {
        movePointerId.current = null;
        setMoveKnob({ x: 0, y: 0, active: false });
        onMoveRef.current(0, 0);
      } else if (e.pointerId === aimPointerId.current) {
        aimPointerId.current = null;
        setAimKnob({ x: 0, y: 0, active: false });
        onAimRef.current(0, 0, false);
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleEnd);
      onMoveRef.current(0, 0);
      onAimRef.current(0, 0, false);
    };
  }, [updateStick]);

  const handleMoveDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (movePointerId.current !== null) return;
    movePointerId.current = e.pointerId;
    updateStick(movePadRef.current, e.clientX, e.clientY, 'move');
  };

  const handleAimDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (aimPointerId.current !== null) return;
    aimPointerId.current = e.pointerId;
    updateStick(aimPadRef.current, e.clientX, e.clientY, 'aim');
  };

  const dashReady = dashReadyRatio >= 0.99;
  const ringCircumference = 2 * Math.PI * 28;
  const ringOffset = ringCircumference * (1 - Math.max(0, Math.min(1, dashReadyRatio)));

  return (
    <div className="pointer-events-none flex w-full items-end justify-between">
      {/* Bottom-Left: Movement Virtual Joystick */}
      <div
        ref={movePadRef}
        data-testid="joystick-move"
        aria-label="Movement joystick"
        onPointerDown={handleMoveDown}
        className="pointer-events-auto relative flex h-24 w-24 cursor-pointer items-center justify-center rounded-full sm:h-28 sm:w-28"
        style={{
          backgroundColor: 'rgba(20, 17, 13, 0.45)',
          border: `2px solid ${moveKnob.active ? '#e6be6a' : 'rgba(217, 179, 98, 0.55)'}`,
          boxShadow: 'inset 0 0 18px rgba(0,0,0,0.45)',
          opacity: moveKnob.active ? 1 : 0.78,
          touchAction: 'none',
        }}
      >
        {/* Subtle cardinal direction ticks */}
        <span className="pointer-events-none absolute top-2 h-2 w-0.5 bg-[#e6be6a]/45" aria-hidden="true" />
        <span className="pointer-events-none absolute bottom-2 h-2 w-0.5 bg-[#e6be6a]/45" aria-hidden="true" />
        <span className="pointer-events-none absolute left-2 h-0.5 w-2 bg-[#e6be6a]/45" aria-hidden="true" />
        <span className="pointer-events-none absolute right-2 h-0.5 w-2 bg-[#e6be6a]/45" aria-hidden="true" />

        <div
          className="pointer-events-none h-10 w-10 rounded-full sm:h-11 sm:w-11"
          style={{
            transform: `translate(${moveKnob.x}px, ${moveKnob.y}px)`,
            backgroundColor: moveKnob.active ? 'rgba(230, 190, 106, 0.9)' : 'rgba(214, 194, 152, 0.65)',
            border: '2px solid #161311',
            boxShadow: '0 3px 8px rgba(0,0,0,0.5)',
          }}
        />
      </div>

      {/* Bottom-Right: Dash Button + Shooting Direction Virtual Joystick */}
      <div className="flex items-end gap-3 sm:gap-4">
        {/* Dash Button tucked comfortably beside the right thumb arc */}
        <button
          type="button"
          tabIndex={-1}
          data-testid="btn-dash"
          aria-label="Dash"
          onPointerDown={(e) => {
            e.stopPropagation();
            e.preventDefault();
            onDash();
          }}
          onClick={(e) => {
            e.stopPropagation();
            e.currentTarget.blur();
          }}
          className="pointer-events-auto relative mb-2 flex h-16 w-16 cursor-pointer items-center justify-center rounded-full active:scale-95 sm:h-[68px] sm:w-[68px]"
          style={{
            backgroundColor: dashReady ? 'rgba(24, 34, 48, 0.85)' : 'rgba(22, 19, 16, 0.68)',
            border: `2px solid ${dashReady ? '#48e5ff' : '#594a36'}`,
            boxShadow: '0 4px 0 rgba(13, 11, 9, 0.85)',
            touchAction: 'none',
          }}
        >
          {/* Radial cooldown ring */}
          <svg
            viewBox="0 0 64 64"
            className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="32"
              cy="32"
              r="28"
              fill="none"
              stroke={dashReady ? '#48e5ff' : '#f5d07a'}
              strokeWidth="3"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringOffset}
              strokeOpacity={dashReady ? 0.8 : 0.65}
            />
          </svg>

          <svg
            viewBox="0 0 24 24"
            className="pointer-events-none h-7 w-7"
            fill="none"
            stroke={dashReady ? '#e0f2fe' : '#a8a29e'}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12h11" />
            <path d="M12 6l6 6-6 6" />
            <path d="M3 8h4M3 16h5" strokeOpacity="0.6" />
          </svg>
        </button>

        {/* Right-Hand Aim & Shoot Virtual Joystick */}
        <div
          ref={aimPadRef}
          data-testid="joystick-aim"
          aria-label="Aim and shoot joystick"
          onPointerDown={handleAimDown}
          className="pointer-events-auto relative flex h-24 w-24 cursor-pointer items-center justify-center rounded-full sm:h-28 sm:w-28"
          style={{
            backgroundColor: aimKnob.active ? 'rgba(42, 24, 16, 0.6)' : 'rgba(20, 17, 13, 0.45)',
            border: `2px solid ${aimKnob.active ? '#fb923c' : 'rgba(251, 146, 60, 0.55)'}`,
            boxShadow: 'inset 0 0 18px rgba(0,0,0,0.45)',
            opacity: aimKnob.active ? 1 : 0.78,
            touchAction: 'none',
          }}
        >
          {/* Crosshair hairlines */}
          <span className="pointer-events-none absolute top-2 h-2.5 w-0.5 bg-[#fb923c]/60" aria-hidden="true" />
          <span className="pointer-events-none absolute bottom-2 h-2.5 w-0.5 bg-[#fb923c]/60" aria-hidden="true" />
          <span className="pointer-events-none absolute left-2 h-0.5 w-2.5 bg-[#fb923c]/60" aria-hidden="true" />
          <span className="pointer-events-none absolute right-2 h-0.5 w-2.5 bg-[#fb923c]/60" aria-hidden="true" />

          <div
            className="pointer-events-none flex h-10 w-10 items-center justify-center rounded-full sm:h-11 sm:w-11"
            style={{
              transform: `translate(${aimKnob.x}px, ${aimKnob.y}px)`,
              backgroundColor: aimKnob.active ? 'rgba(251, 146, 60, 0.92)' : 'rgba(245, 178, 120, 0.68)',
              border: '2px solid #161311',
              boxShadow: '0 3px 8px rgba(0,0,0,0.5)',
            }}
          >
            <span className="h-2 w-2 rounded-full bg-[#fef3c7]" aria-hidden="true" />
          </div>
        </div>
      </div>
    </div>
  );
}
