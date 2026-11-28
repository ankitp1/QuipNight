import { useEffect } from 'react';
import { motion } from 'framer-motion';
import type { PlayerRecord } from '../../types/game';
import type { SpeechTone } from '../../hooks/useSpeech';
import { getChampionLine } from '../../lib/hostLines';
import { playWinnerFanfare } from '../../lib/soundEffects';
import { ConfettiBurst } from '../ConfettiBurst';

interface HostGameOverProps {
  players: PlayerRecord[];
  speak: (text: string, options?: { tone?: SpeechTone; queue?: boolean }) => void;
  soundEnabled: boolean;
  onNewRoom: () => void;
}

export function HostGameOver({ players, speak, soundEnabled, onNewRoom }: HostGameOverProps) {
  const ranked = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const winner = ranked[0];

  useEffect(() => {
    playWinnerFanfare(soundEnabled);
    speak(getChampionLine(winner?.name, winner?.score ?? 0), { tone: 'hype' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [winner?.id]);

  return (
    <div className="host-stage">
      <ConfettiBurst active={true} durationMs={5500} />

      <span className="pill pill-gold">GAME OVER</span>

      {winner && (
        <motion.div
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 220, damping: 16 }}
          style={{ textAlign: 'center' }}
        >
          <div style={{ fontSize: '1.4rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
            CHAMPION OF QUIP NIGHT
          </div>
          <h1 className="brand-title" style={{ marginTop: '8px' }}>
            {winner.name}
          </h1>
          <div className="display-font" style={{ fontSize: '2.2rem', color: 'var(--accent-gold)', marginTop: '6px' }}>
            {winner.score.toLocaleString()} pts
          </div>
        </motion.div>
      )}

      <div className="scoreboard-list">
        {ranked.map((p, idx) => (
          <div key={p.id} className={`scoreboard-row ${idx === 0 ? 'rank-1' : ''}`}>
            <div className="display-font" style={{ fontSize: '1.5rem' }}>
              {idx === 0 ? '👑' : `#${idx + 1}`}
            </div>
            <div className="player-avatar" style={{ background: p.avatarColor }}>
              {p.name.slice(0, 1).toUpperCase()}
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 700 }}>{p.name}</div>
            <div className="display-font" style={{ fontSize: '1.6rem', color: 'var(--accent-gold)' }}>
              {p.score.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      <button type="button" className="btn btn-primary btn-lg" onClick={onNewRoom}>
        Host a New Game
      </button>
    </div>
  );
}
