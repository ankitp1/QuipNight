import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import type { PlayerRecord, RoomData } from '../../types/game';
import { useAutoAdvance } from '../../hooks/useAutoAdvance';
import { useServerCountdown } from '../../hooks/useServerCountdown';
import type { SpeechTone } from '../../hooks/useSpeech';
import { getFinalRoundIntroLine, getFinalVotingLine } from '../../lib/hostLines';
import { playRoundStart, playTick, playVoteResult } from '../../lib/soundEffects';

interface HostFinalRoundProps {
  room: RoomData;
  players: PlayerRecord[];
  audience: PlayerRecord[];
  speak: (text: string, options?: { tone?: SpeechTone; queue?: boolean }) => void;
  soundEnabled: boolean;
  onBeginFinalReveal: () => void;
  onStartFinalVoting: () => void;
  onFinishFinalVoting: () => void;
  onFinishGame: () => void;
}

export function HostFinalRound({
  room,
  players,
  audience,
  speak,
  soundEnabled,
  onBeginFinalReveal,
  onStartFinalVoting,
  onFinishFinalVoting,
  onFinishGame,
}: HostFinalRoundProps) {
  const step = room.state.finalStep;
  const finalRound = room.finalRound;
  const guardRef = useRef(false);
  const lastTickSecRef = useRef<number | null>(null);

  const finalSubmissions = finalRound
    ? room.answers?.['3']?.[finalRound.promptId] ?? {}
    : {};

  const connectedPlayers = players.filter((p) => p.connected);
  const allAnswered =
    connectedPlayers.length > 0 &&
    connectedPlayers.every((p) => Boolean(finalSubmissions[p.id]?.text?.trim()));

  const finalVotes = room.finalVotes ?? {};
  const connectedVoters = [...players, ...audience].filter((p) => p.connected);
  const allVoted =
    connectedVoters.length > 0 && connectedVoters.every((v) => Boolean(finalVotes[v.id]));

  useEffect(() => {
    guardRef.current = false;
    lastTickSecRef.current = null;
  }, [step]);

  useEffect(() => {
    if (!finalRound) return;
    if (step === 'ANSWERING') {
      playRoundStart(soundEnabled);
      speak(getFinalRoundIntroLine(finalRound.promptText), { tone: 'hype' });
    } else if (step === 'VOTING') {
      speak(getFinalVotingLine(), { tone: 'hype' });
    } else if (step === 'RESULTS') {
      playVoteResult(soundEnabled);
      speak('The final votes are in! Look at those points!', { tone: 'hype' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, finalRound?.promptId]);

  const handleTimerExpire = () => {
    if (guardRef.current) return;
    guardRef.current = true;
    if (step === 'ANSWERING') onBeginFinalReveal();
    else if (step === 'VOTING') onFinishFinalVoting();
  };

  const { remainingSec } = useServerCountdown(
    step === 'ANSWERING' || step === 'VOTING' ? room.state.deadlineAt : null,
    room.state.paused,
    room.state.pausedRemainingMs,
    handleTimerExpire
  );

  const showAnswersAutoSec = useAutoAdvance(
    step === 'SHOW_ANSWERS',
    8,
    Boolean(room.state.paused),
    `final-${step}`,
    onStartFinalVoting
  );

  const resultsAutoSec = useAutoAdvance(
    step === 'RESULTS',
    9,
    Boolean(room.state.paused),
    `final-${step}`,
    onFinishGame
  );

  useEffect(() => {
    if ((step !== 'ANSWERING' && step !== 'VOTING') || room.state.paused) return;
    if (remainingSec > 0 && remainingSec <= 5 && lastTickSecRef.current !== remainingSec) {
      lastTickSecRef.current = remainingSec;
      playTick(soundEnabled, remainingSec <= 3);
    }
  }, [step, remainingSec, room.state.paused, soundEnabled]);

  useEffect(() => {
    if (step === 'ANSWERING' && allAnswered && !room.state.paused) {
      const t = window.setTimeout(handleTimerExpire, 800);
      return () => window.clearTimeout(t);
    }
    if (step === 'VOTING' && allVoted && !room.state.paused) {
      const t = window.setTimeout(handleTimerExpire, 800);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, allAnswered, allVoted, room.state.paused]);

  if (!finalRound) return null;

  return (
    <div className="host-stage">
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
        <span className="pill pill-gold">FINAL ROUND • 300 pts per vote</span>
        {step === 'VOTING' && (
          <span className="pill pill-cyan">
            Ballots cast: {Object.keys(finalVotes).length}/{connectedVoters.length}
          </span>
        )}
      </div>

      <h1 className="host-prompt-banner">{finalRound.promptText}</h1>

      {(step === 'ANSWERING' || step === 'VOTING') && (
        <div className={`host-timer-ring ${remainingSec <= 10 && !room.state.paused ? 'urgent' : ''}`}>
          {room.state.paused ? 'PAUSED' : `${remainingSec}s`}
        </div>
      )}

      {step === 'ANSWERING' && (
        <div className="player-grid" style={{ maxWidth: '960px' }}>
          {players.map((p) => {
            const done = Boolean(finalSubmissions[p.id]?.text?.trim());
            return (
              <div
                key={p.id}
                className={`player-chip ${p.connected ? '' : 'disconnected'}`}
                style={{ borderColor: done ? 'var(--accent-green)' : undefined }}
              >
                <div className="player-avatar" style={{ background: p.avatarColor }}>
                  {done ? '✓' : p.name.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontWeight: 700 }}>{p.name}</div>
                  <div style={{ fontSize: '0.85rem', color: done ? 'var(--accent-green)' : 'var(--text-muted)' }}>
                    {done ? 'Submitted!' : p.connected ? 'Typing...' : 'Offline'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(step === 'SHOW_ANSWERS' || step === 'VOTING' || step === 'RESULTS') && (
        <>
          {step === 'VOTING' && (
            <p style={{ color: 'var(--accent-gold)', fontSize: '1.3rem', fontWeight: 700, margin: 0 }}>
              Give out your 3 votes on your phone! (You can stack them or spread them!)
            </p>
          )}

          <div className="final-answers-grid">
            {(finalRound.authorOrder ?? []).map((uid, idx) => {
              const entry = finalRound.answers?.[uid];
              const res = finalRound.results?.[uid];
              const author = room.players?.[uid];
              if (!entry) return null;

              return (
                <motion.div
                  key={uid}
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.1 }}
                  className="card"
                  style={{ padding: '22px', display: 'flex', flexDirection: 'column', gap: '12px' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span className="pill pill-pink">Quip #{idx + 1}</span>
                    {step === 'RESULTS' && author && (
                      <span style={{ fontWeight: 800, color: author.avatarColor }}>
                        {author.name}
                      </span>
                    )}
                  </div>

                  <div className="display-font" style={{ fontSize: '1.55rem', lineHeight: 1.25 }}>
                    {entry.text}
                  </div>

                  {entry.comeback && (
                    <div className="host-comeback-bubble" style={{ fontSize: '0.95rem', padding: '10px 14px' }}>
                      Host Quip: “{entry.comeback}”
                    </div>
                  )}

                  {step === 'RESULTS' && res && (
                    <div
                      style={{
                        marginTop: 'auto',
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontWeight: 800,
                        paddingTop: '10px',
                        borderTop: '1px solid var(--border-subtle)',
                      }}
                    >
                      <span>{res.votes} vote{res.votes === 1 ? '' : 's'}</span>
                      <span style={{ color: 'var(--accent-gold)' }}>+{res.points} pts</span>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>

          {step === 'SHOW_ANSWERS' && (
            <button type="button" className="btn btn-gold btn-lg" onClick={onStartFinalVoting}>
              Open Final Voting → {!room.state.paused && showAnswersAutoSec > 0 ? `(${showAnswersAutoSec}s)` : ''}
            </button>
          )}

          {step === 'RESULTS' && (
            <button type="button" className="btn btn-primary btn-lg" onClick={onFinishGame}>
              Crown the Winner! → {!room.state.paused && resultsAutoSec > 0 ? `(${resultsAutoSec}s)` : ''}
            </button>
          )}
        </>
      )}
    </div>
  );
}
