import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import type { PlayerRecord, RoomData } from '../../types/game';
import { useAutoAdvance } from '../../hooks/useAutoAdvance';
import { useServerCountdown } from '../../hooks/useServerCountdown';
import type { SpeechTone } from '../../hooks/useSpeech';
import {
  getAnswerReadoutLine,
  getMatchupIntroLine,
  getMatchupResultLine,
  getVotingOpenLine,
} from '../../lib/hostLines';
import {
  playComebackSting,
  playRevealPop,
  playSweepFanfare,
  playTick,
  playVoteResult,
} from '../../lib/soundEffects';
import { ConfettiBurst } from '../ConfettiBurst';

interface HostRevealProps {
  room: RoomData;
  players: PlayerRecord[];
  audience: PlayerRecord[];
  speak: (text: string, options?: { tone?: SpeechTone; queue?: boolean }) => void;
  soundEnabled: boolean;
  onSetRevealCount: (count: number) => void;
  onStartVoting: () => void;
  onEnterVoteCheckIn: () => void;
  onGrantVoteExtension: () => void;
  onFinishVoting: () => void;
  onNextMatchup: () => void;
}

export function HostReveal({
  room,
  players,
  audience,
  speak,
  soundEnabled,
  onSetRevealCount,
  onStartVoting,
  onEnterVoteCheckIn,
  onGrantVoteExtension,
  onFinishVoting,
  onNextMatchup,
}: HostRevealProps) {
  const round = room.state.round;
  const idx = room.state.revealIndex;
  const step = room.state.revealStep;
  const revealCount = room.state.answerRevealCount ?? 0;
  const awaitingCheckIn = Boolean(room.state.awaitingCheckIn);
  const graceUsed = Boolean(room.state.graceUsed);
  const extensionRequestCount = Object.keys(room.extensionRequests ?? {}).length;

  const matchups = room.matchups?.[String(round)] ?? [];
  const matchup = matchups[idx];
  const votes = room.votes?.[String(round)]?.[String(idx)] ?? {};
  const voteFinishTriggeredRef = useRef(false);
  const lastTickSecRef = useRef<number | null>(null);

  // Eligible connected voters = all connected non-kicked players + audience except authorA & authorB
  const eligibleConnectedVoters = matchup
    ? [...players, ...audience].filter(
        (p) => p.connected && p.id !== matchup.authorA && p.id !== matchup.authorB
      )
    : [];
  const voteCount = Object.keys(votes).length;
  const allEligibleVoted =
    eligibleConnectedVoters.length > 0 &&
    eligibleConnectedVoters.every((v) => Boolean(votes[v.id]));

  const triggerFinishVoting = () => {
    if (voteFinishTriggeredRef.current) return;
    voteFinishTriggeredRef.current = true;
    onFinishVoting();
  };

  const handleVoteExpire = () => {
    // If zero votes arrived and we haven't checked in yet, ask if voters are still there
    if (voteCount === 0 && !awaitingCheckIn && !graceUsed) {
      speak('No votes yet! Are you still there? Tap your phone to vote!', { tone: 'hype' });
      onEnterVoteCheckIn();
      return;
    }
    triggerFinishVoting();
  };

  const { remainingSec } = useServerCountdown(
    step === 'VOTING' ? room.state.deadlineAt : null,
    room.state.paused,
    room.state.pausedRemainingMs,
    step === 'VOTING' ? handleVoteExpire : undefined
  );

  useEffect(() => {
    if (step === 'VOTING' && awaitingCheckIn && extensionRequestCount > 0) {
      speak('Adding 15 extra seconds for voting!', { tone: 'hype' });
      onGrantVoteExtension();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, awaitingCheckIn, extensionRequestCount]);

  // Hands-free auto-advance after results (longer on SWEEP! so confetti + voice finish)
  const resultsAutoSec = useAutoAdvance(
    step === 'RESULTS' && Boolean(matchup),
    matchup?.sweepWinner ? 9 : 7,
    Boolean(room.state.paused),
    `${round}-${idx}-${step}`,
    onNextMatchup
  );

  // Reset guard on matchup change
  useEffect(() => {
    voteFinishTriggeredRef.current = false;
    lastTickSecRef.current = null;
  }, [round, idx, step]);

  // Speak matchup intro + prompt when entering SHOW_ANSWERS for a new matchup
  useEffect(() => {
    if (step === 'SHOW_ANSWERS' && matchup && revealCount === 0) {
      speak(getMatchupIntroLine(idx + 1, matchup.promptText), { tone: 'hype' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, idx, step]);

  // Automatic staggered reveal: 0 -> 1 -> 2 -> VOTING with live readout & SFX
  useEffect(() => {
    if (step !== 'SHOW_ANSWERS' || !matchup || room.state.paused) return;

    if (revealCount === 0) {
      const t = window.setTimeout(() => {
        onSetRevealCount(1);
        playRevealPop(soundEnabled);
        if (matchup.answerA) {
          speak(getAnswerReadoutLine('A', matchup.answerA), { tone: 'dramatic' });
        }
        if (matchup.comebackA) {
          window.setTimeout(() => {
            playComebackSting(soundEnabled);
            speak(matchup.comebackA!, { tone: 'quip', queue: true });
          }, 900);
        }
      }, 2800);
      return () => window.clearTimeout(t);
    }

    if (revealCount === 1) {
      const t = window.setTimeout(() => {
        onSetRevealCount(2);
        playRevealPop(soundEnabled);
        if (matchup.answerB) {
          speak(getAnswerReadoutLine('B', matchup.answerB), { tone: 'dramatic' });
        }
        if (matchup.comebackB) {
          window.setTimeout(() => {
            playComebackSting(soundEnabled);
            speak(matchup.comebackB!, { tone: 'quip', queue: true });
          }, 900);
        }
      }, matchup.comebackA ? 4400 : 2800);
      return () => window.clearTimeout(t);
    }

    if (revealCount >= 2) {
      const t = window.setTimeout(() => {
        onStartVoting();
      }, matchup.comebackB ? 4200 : 2600);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, revealCount, idx, round, room.state.paused]);

  // Announce voting open
  useEffect(() => {
    if (step === 'VOTING') {
      speak(getVotingOpenLine(), { tone: 'hype' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, idx, round]);

  // Countdown tick in final 5 seconds of voting
  useEffect(() => {
    if (step !== 'VOTING' || room.state.paused) return;
    if (remainingSec > 0 && remainingSec <= 5 && lastTickSecRef.current !== remainingSec) {
      lastTickSecRef.current = remainingSec;
      playTick(soundEnabled, remainingSec <= 3);
    }
  }, [step, remainingSec, room.state.paused, soundEnabled]);

  // Auto-finish voting when everyone has voted
  useEffect(() => {
    if (step === 'VOTING' && allEligibleVoted && !room.state.paused) {
      const t = window.setTimeout(triggerFinishVoting, 700);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, allEligibleVoted, room.state.paused]);

  // Announce matchup results / SWEEP!
  useEffect(() => {
    if (step !== 'RESULTS' || !matchup) return;
    const nameA = room.players?.[matchup.authorA]?.name ?? 'Player A';
    const nameB = room.players?.[matchup.authorB]?.name ?? 'Player B';
    const isTie = matchup.votesA > 0 && matchup.votesA === matchup.votesB;
    const winnerName =
      matchup.pointsA > matchup.pointsB
        ? nameA
        : matchup.pointsB > matchup.pointsA
        ? nameB
        : null;
    const winnerPoints = Math.max(matchup.pointsA, matchup.pointsB);

    if (matchup.sweepWinner) {
      playSweepFanfare(soundEnabled);
    } else {
      playVoteResult(soundEnabled);
    }
    speak(
      getMatchupResultLine({
        sweepWinner: matchup.sweepWinner,
        winnerName,
        points: winnerPoints,
        isTie,
      }),
      { tone: matchup.sweepWinner ? 'hype' : 'normal' }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, idx, round]);

  if (!matchup) return null;

  const authorAName = room.players?.[matchup.authorA]?.name ?? 'Player A';
  const authorBName = room.players?.[matchup.authorB]?.name ?? 'Player B';
  const authorAColor = room.players?.[matchup.authorA]?.avatarColor ?? 'var(--accent-pink)';
  const authorBColor = room.players?.[matchup.authorB]?.avatarColor ?? 'var(--accent-cyan)';

  const totalVotes = matchup.votesA + matchup.votesB;
  const pctA = totalVotes > 0 ? Math.round((matchup.votesA / totalVotes) * 100) : 0;
  const pctB = totalVotes > 0 ? Math.round((matchup.votesB / totalVotes) * 100) : 0;

  return (
    <div className="host-stage">
      <ConfettiBurst active={step === 'RESULTS' && Boolean(matchup.sweepWinner)} />

      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
        <span className="pill pill-pink">
          Round {round} • Matchup {idx + 1} of {matchups.length}
        </span>
        {step === 'VOTING' && (
          <span className="pill pill-cyan">
            Votes: {voteCount}/{eligibleConnectedVoters.length}
          </span>
        )}
      </div>

      <h1 className="host-prompt-banner">{matchup.promptText}</h1>

      {step === 'VOTING' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap', justifyContent: 'center' }}>
          <span style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--accent-gold)' }}>
            {awaitingCheckIn ? 'No votes yet — still there? Tap to vote!' : 'Vote on your phone now!'}
          </span>
          <div className={`host-timer-ring ${remainingSec <= 5 && !room.state.paused ? 'urgent' : ''}`}>
            {room.state.paused ? 'PAUSED' : `${remainingSec}s`}
          </div>
          {awaitingCheckIn && (
            <button type="button" className="btn btn-gold btn-sm" onClick={onGrantVoteExtension}>
              +15s Voting
            </button>
          )}
        </div>
      )}

      {step === 'RESULTS' && matchup.sweepWinner && (
        <motion.div
          initial={{ scale: 0.4, rotate: -6, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 280, damping: 16 }}
          className="sweep-banner"
        >
          SWEEP! +250 BONUS!
        </motion.div>
      )}

      <div className="matchup-arena">
        {/* Answer A */}
        <AnimatePresence>
          {(revealCount >= 1 || step !== 'SHOW_ANSWERS') && (
            <motion.div
              key={`${idx}-A`}
              initial={{ opacity: 0, y: 36, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20 }}
              className={`card quip-card ${
                step === 'RESULTS' && matchup.pointsA > matchup.pointsB ? 'winner' : ''
              }`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="pill pill-pink">Option A</span>
                {step === 'RESULTS' && (
                  <span style={{ fontWeight: 800, color: authorAColor, fontSize: '1.25rem' }}>
                    {authorAName}
                  </span>
                )}
              </div>

              <div className="quip-text">{matchup.answerA}</div>

              {matchup.comebackA && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.85, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  className="host-comeback-bubble"
                >
                  Host Quip: “{matchup.comebackA}”
                </motion.div>
              )}

              {step === 'RESULTS' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>
                      {matchup.votesA} vote{matchup.votesA === 1 ? '' : 's'} ({pctA}%)
                    </span>
                    <span style={{ color: 'var(--accent-gold)' }}>+{matchup.pointsA} pts</span>
                  </div>
                  <div className="vote-bar-track">
                    <div
                      className="vote-bar-fill"
                      style={{ width: `${pctA}%`, background: 'linear-gradient(90deg, #ff3d8b, #ffc42e)' }}
                    />
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Answer B */}
        <AnimatePresence>
          {(revealCount >= 2 || step !== 'SHOW_ANSWERS') && (
            <motion.div
              key={`${idx}-B`}
              initial={{ opacity: 0, y: 36, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20 }}
              className={`card quip-card ${
                step === 'RESULTS' && matchup.pointsB > matchup.pointsA ? 'winner' : ''
              }`}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="pill pill-cyan">Option B</span>
                {step === 'RESULTS' && (
                  <span style={{ fontWeight: 800, color: authorBColor, fontSize: '1.25rem' }}>
                    {authorBName}
                  </span>
                )}
              </div>

              <div className="quip-text">{matchup.answerB}</div>

              {matchup.comebackB && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.85, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  className="host-comeback-bubble"
                >
                  Host Quip: “{matchup.comebackB}”
                </motion.div>
              )}

              {step === 'RESULTS' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>
                      {matchup.votesB} vote{matchup.votesB === 1 ? '' : 's'} ({pctB}%)
                    </span>
                    <span style={{ color: 'var(--accent-gold)' }}>+{matchup.pointsB} pts</span>
                  </div>
                  <div className="vote-bar-track">
                    <div
                      className="vote-bar-fill"
                      style={{ width: `${pctB}%`, background: 'linear-gradient(90deg, #00e0ff, #8b5cf6)' }}
                    />
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {step === 'RESULTS' && (
        <button type="button" className="btn btn-gold btn-lg" onClick={onNextMatchup}>
          {idx + 1 < matchups.length ? 'Next Matchup →' : 'See Scoreboard →'}{' '}
          {!room.state.paused && resultsAutoSec > 0 ? `(${resultsAutoSec}s)` : ''}
        </button>
      )}
    </div>
  );
}
