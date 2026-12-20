import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { StatusModal } from './components/StatusModal';
import { TitleScreen } from './components/TitleScreen';
import { WandModal } from './components/WandModal';
import { ArcaneGameEngine } from './game/engine';
import { MAX_WAVES, PLAYER_CONFIG, createStarterWand, loadBestScore } from './game/rules';
import type { HudSnapshot } from './game/types';

function createInitialHud(): HudSnapshot {
  return {
    phase: 'title',
    hp: PLAYER_CONFIG.maxHp,
    maxHp: PLAYER_CONFIG.maxHp,
    ghostHp: PLAYER_CONFIG.maxHp,
    score: 0,
    bestScore: typeof window !== 'undefined' ? loadBestScore() : 0,
    wave: 1,
    maxWaves: MAX_WAVES,
    kills: 0,
    enemiesRemaining: 5,
    castReadyRatio: 1,
    dashReadyRatio: 1,
    muted: false,
    elapsedSeconds: 0,
    damageTaken: 0,
    waveBanner: null,
    pickupToast: null,
    wandSlots: createStarterWand(),
    activeWandIndex: 0,
    inventory: [],
    playerBurning: false,
    playerWet: false,
    bossHp: 0,
    bossMaxHp: 0,
    bossName: null,
    bossFrozen: false,
    bossBurning: false,
  };
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<ArcaneGameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(createInitialHud);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new ArcaneGameEngine(canvas, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    engine.startLoop();

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startNewGame(true);
    }

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  const handleStart = useCallback(() => {
    engineRef.current?.startNewGame();
    canvasRef.current?.focus();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeGame();
    canvasRef.current?.focus();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pauseGame();
  }, []);

  const handleOpenWand = useCallback(() => {
    engineRef.current?.openWand();
  }, []);

  const handleTitle = useCallback(() => {
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleMute = useCallback(() => {
    engineRef.current?.toggleMute();
  }, []);

  const handleEquip = useCallback((uid: string, slot: number) => {
    engineRef.current?.equipFromInventory(uid, slot);
  }, []);

  const handleUnequip = useCallback((slot: number) => {
    engineRef.current?.unequipWandSlot(slot);
  }, []);

  const handleSwap = useCallback((from: number, to: number) => {
    engineRef.current?.swapWandSlots(from, to);
  }, []);

  const isStatusModalOpen =
    hud.phase === 'paused' || hud.phase === 'victory' || hud.phase === 'gameover';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#22281c]">
      <canvas
        ref={canvasRef}
        data-testid="game-canvas"
        tabIndex={0}
        className={`block h-full w-full outline-none ${
          hud.phase === 'playing' ? 'cursor-none' : 'cursor-default'
        }`}
      />

      {hud.phase === 'title' && (
        <TitleScreen bestScore={hud.bestScore} onStart={handleStart} />
      )}

      {hud.phase !== 'title' && (
        <GameHud
          hud={hud}
          onToggleMute={handleToggleMute}
          onPause={handlePause}
          onRestart={handleStart}
          onOpenWand={handleOpenWand}
        />
      )}

      {hud.phase === 'wand' && (
        <WandModal
          wandSlots={hud.wandSlots}
          activeWandIndex={hud.activeWandIndex}
          inventory={hud.inventory}
          onEquipFromInventory={handleEquip}
          onUnequipSlot={handleUnequip}
          onSwapSlots={handleSwap}
          onClose={handleResume}
        />
      )}

      {isStatusModalOpen && (
        <StatusModal
          hud={hud}
          onResume={handleResume}
          onRestart={handleStart}
          onTitle={handleTitle}
        />
      )}
    </div>
  );
}
