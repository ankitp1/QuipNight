import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import type { PlayerRecord, RoomData } from '../../types/game';
import { useServerCountdown } from '../../hooks/useServerCountdown';
import type { SpeechTone } from '../../hooks/useSpeech';
import { getRoundStartLine, getTenSecondWarningLine } from '../../lib/hostLines';
import { playRoundStart, playTick } from '../../lib/soundEffects';

interface HostAnsweringProps {
  room: RoomData;
  players: PlayerRecord[];
  speak: (text: string, options?: { tone?: SpeechTone; queue?: boolean }) => void;
  soundEnabled: boolean;
  onAllDoneOrTimeout: () => void;
}

export function HostAnswering({
  room,
  players,
  speak,
  soundEnabled,
  onAllDoneOrTimeout,
}: HostAnsweringProps) {
  const triggeredRef = useRef(false);
  const warnedTenSecRef = useRef(false);
  const lastTickSecRef = useRef<number | null>(null);
  const round = room.state.round;
  const assignments = room.assignments?.[String(round)] ?? {};
  const roundAnswers = room.answers?.[String(round)] ?? {};

  const playerProgress = players.map((p) => {
    const assignedPromptIds = Object.keys(assignments[p.id] ?? {});
    const submittedCount = assignedPromptIds.filter(
      (pid) => Boolean(roundAnswers[pid]?.[p.id]?.text?.trim())
    ).length;
    return {
      player: p,
      submitted: submittedCount,
      total: assignedPromptIds.length || 2,
      done: assignedPromptIds.length > 0 && submittedCount >= assignedPromptIds.length,
    };
  });

  const connectedPlayers = playerProgress.filter((item) => item.player.connected);
  const allConnectedDone =
    connectedPlayers.length > 0 && connectedPlayers.every((item) => item.done);

  const fireAdvance = () => {
    if (triggeredRef.current) return;
    triggeredRef.current = true;
    onAllDoneOrTimeout();
  };

  const { remainingSec } = useServerCountdown(
    room.state.deadlineAt,
    room.state.paused,
    room.state.pausedRemainingMs,
    fireAdvance
  );

  useEffect(() => {
    triggeredRef.current = false;
    warnedTenSecRef.current = false;
    lastTickSecRef.current = null;
    playRoundStart(soundEnabled);
    speak(getRoundStartLine(round), { tone: 'hype' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  useEffect(() => {
    if (room.state.paused) return;
    if (remainingSec === 10 && !warnedTenSecRef.current) {
      warnedTenSecRef.current = true;
      speak(getTenSecondWarningLine(), { tone: 'hype' });
    }
    if (remainingSec > 0 && remainingSec <= 5 && lastTickSecRef.current !== remainingSec) {
      lastTickSecRef.current = remainingSec;
      playTick(soundEnabled, remainingSec <= 3);
    }
  }, [remainingSec, room.state.paused, soundEnabled, speak]);

  useEffect(() => {
    if (allConnectedDone && !room.state.paused) {
      const t = window.setTimeout(fireAdvance, 900);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allConnectedDone, room.state.paused]);

  return (
    <div className="host-stage">
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        <span className="pill pill-pink">Round {round} of 2</span>
        <span className="pill pill-gold">{round === 1 ? '1,000 pts / matchup' : 'DOUBLE POINTS — 2,000 pts'}</span>
      </div>

      <h1 className="host-prompt-banner">Answer the 2 prompts on your phone!</h1>

      <div className={`host-timer-ring ${remainingSec <= 15 && !room.state.paused ? 'urgent' : ''}`}>
        {room.state.paused ? 'PAUSED' : `${remainingSec}s`}
      </div>

      <div className="player-grid" style={{ maxWidth: '960px', marginTop: '12px' }}>
        {playerProgress.map(({ player, submitted, total, done }) => (
          <motion.div
            key={player.id}
            layout
            className={`player-chip ${player.connected ? '' : 'disconnected'}`}
            style={{
              borderColor: done ? 'var(--accent-green)' : undefined,
              background: done ? 'rgba(34, 229, 139, 0.14)' : undefined,
            }}
          >
            <div className="player-avatar" style={{ background: player.avatarColor }}>
              {done ? '✓' : player.name.slice(0, 1).toUpperCase()}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {player.name}
              </div>
              <div style={{ fontSize: '0.85rem', color: done ? 'var(--accent-green)' : 'var(--text-secondary)' }}>
                {!player.connected ? 'Offline' : done ? 'Locked in!' : `${submitted}/${total} answered`}
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
