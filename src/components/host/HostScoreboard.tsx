import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { PlayerRecord } from '../../types/game';
import { useAutoAdvance } from '../../hooks/useAutoAdvance';
import type { SpeechTone } from '../../hooks/useSpeech';
import { getScoreboardLine } from '../../lib/hostLines';

interface HostScoreboardProps {
  round: number;
  players: PlayerRecord[];
  paused: boolean;
  speak: (text: string, options?: { tone?: SpeechTone; queue?: boolean }) => void;
  onContinue: () => void;
  busy: boolean;
}

export function HostScoreboard({
  round,
  players,
  paused,
  speak,
  onContinue,
  busy,
}: HostScoreboardProps) {
  // Start in previous-score order, then animate into new-score order after 600ms
  const [showUpdated, setShowUpdated] = useState(false);

  const autoSec = useAutoAdvance(!busy, 9, paused, `scoreboard-${round}`, onContinue);

  const nextOrder = [...players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  useEffect(() => {
    setShowUpdated(false);
    const t = window.setTimeout(() => {
      setShowUpdated(true);
      speak(getScoreboardLine(round, nextOrder[0]?.name), { tone: 'hype' });
    }, 650);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  const prevOrder = [...players].sort((a, b) => b.prevScore - a.prevScore || a.name.localeCompare(b.name));

  const prevRankMap = new Map(prevOrder.map((p, i) => [p.id, i + 1]));
  const displayed = showUpdated ? nextOrder : prevOrder;

  return (
    <div className="host-stage">
      <span className="pill pill-gold">After Round {round}</span>
      <h1 className="host-prompt-banner">Standings</h1>

      <div className="scoreboard-list">
        {displayed.map((p, idx) => {
          const rank = idx + 1;
          const prevRank = prevRankMap.get(p.id) ?? rank;
          const rankDelta = prevRank - rank;
          const scoreDelta = p.score - p.prevScore;

          return (
            <motion.div
              key={p.id}
              layout
              transition={{ type: 'spring', stiffness: 260, damping: 24 }}
              className={`scoreboard-row ${rank === 1 ? 'rank-1' : ''}`}
            >
              <div className="display-font" style={{ fontSize: '1.6rem', color: rank === 1 ? 'var(--accent-gold)' : 'var(--text-secondary)' }}>
                #{rank}
              </div>

              <div className="player-avatar" style={{ background: p.avatarColor }}>
                {p.name.slice(0, 1).toUpperCase()}
              </div>

              <div>
                <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{p.name}</div>
                {showUpdated && rankDelta !== 0 && (
                  <div
                    style={{
                      fontSize: '0.85rem',
                      fontWeight: 700,
                      color: rankDelta > 0 ? 'var(--accent-green)' : 'var(--accent-danger)',
                    }}
                  >
                    {rankDelta > 0 ? `▲ Up ${rankDelta}` : `▼ Down ${Math.abs(rankDelta)}`}
                  </div>
                )}
              </div>

              <div style={{ textAlign: 'right' }}>
                <div className="display-font" style={{ fontSize: '1.8rem', color: 'var(--accent-gold)' }}>
                  {(showUpdated ? p.score : p.prevScore).toLocaleString()}
                </div>
                {showUpdated && scoreDelta > 0 && (
                  <div style={{ fontSize: '0.85rem', color: 'var(--accent-green)', fontWeight: 700 }}>
                    +{scoreDelta.toLocaleString()}
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>

      <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={onContinue}>
        {busy
          ? 'Loading...'
          : round === 1
          ? `Start Round 2 (Double Points!) → ${!paused && autoSec > 0 ? `(${autoSec}s)` : ''}`
          : `Start Final Round! → ${!paused && autoSec > 0 ? `(${autoSec}s)` : ''}`}
      </button>
    </div>
  );
}
