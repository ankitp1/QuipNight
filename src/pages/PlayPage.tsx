import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ensureAnonymousAuth, startServerOffsetListener } from '../lib/firebase';
import {
  attachPlayerPresence,
  getActivePlayers,
  joinRoomAsPlayer,
  requestGraceExtension,
  submitAnswer,
  submitFinalVotes,
  submitMatchupVote,
  subscribeRoom,
} from '../lib/roomService';
import { logGameError } from '../lib/errorLogger';
import {
  clearDraftAnswer,
  clearPlayerSession,
  loadDraftAnswer,
  loadPlayerSession,
  saveDraftAnswer,
  savePlayerSession,
} from '../lib/storage';
import { DEFAULT_ROOM_CODE, normalizeRoomCode } from '../lib/roomCode';
import { getPromptById } from '../lib/prompts';
import type { RoomData } from '../types/game';
import { useServerCountdown } from '../hooks/useServerCountdown';
import { useWakeLock } from '../hooks/useWakeLock';
import { FINAL_ROUND_MAX_VOTES_PER_VOTER } from '../lib/scoring';

export function PlayPage({
  initialRoomCode,
  onNavigate,
}: {
  initialRoomCode?: string;
  onNavigate: (path: string) => void;
}) {
  const targetRoomCode = normalizeRoomCode(initialRoomCode ?? '') || DEFAULT_ROOM_CODE;
  const [uid, setUid] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomData | null>(null);
  const [isConnected, setIsConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Answer text buffer
  const [draftAnswer, setDraftAnswer] = useState('');
  // Final round 3-vote allocations: targetUid -> count
  const [finalAllocations, setFinalAllocations] = useState<Record<string, number>>({});

  const answerFormRef = useRef<HTMLFormElement | null>(null);
  const nameFieldId = useId();
  const answerFieldId = useId();

  // Keep phone screen awake while actively in a room
  const wakeLocked = useWakeLock(Boolean(activeCode));

  // Sync host's chosen theme (Neon vs Claude's Marquee design) to phone UI
  const activeTheme = room?.settings.theme ?? 'neon';
  useEffect(() => {
    document.documentElement.dataset.theme = activeTheme;
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [activeTheme]);

  useEffect(() => {
    startServerOffsetListener();
    let cancelled = false;
    ensureAnonymousAuth()
      .then(async (user) => {
        if (cancelled) return;
        setUid(user.uid);

        const saved = loadPlayerSession();

        // Auto-rejoin if same browser session matches saved room (e.g. after phone lock or tab reload)
        if (saved && saved.playerId === user.uid && saved.roomCode === targetRoomCode) {
          setNameInput(saved.name);
          try {
            const res = await joinRoomAsPlayer(saved.roomCode, user.uid, saved.name);
            if (!cancelled) {
              setActiveCode(res.code);
            }
          } catch {
            clearPlayerSession();
          }
        } else if (saved?.name) {
          setNameInput(saved.name);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to connect.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [targetRoomCode]);

  useEffect(() => {
    if (!activeCode || !uid) return;
    const unsubRoom = subscribeRoom(activeCode, (data) => {
      if (!data) {
        setRoom(null);
        setActiveCode(null);
        clearPlayerSession();
        setError('This game has ended or expired.');
        return;
      }
      setRoom(data);
    });
    const unsubPresence = attachPlayerPresence(activeCode, uid, setIsConnected);
    return () => {
      unsubRoom();
      unsubPresence();
    };
  }, [activeCode, uid]);

  const { remainingSec } = useServerCountdown(
    room?.state.deadlineAt,
    room?.state.paused,
    room?.state.pausedRemainingMs
  );

  // Derive active prompt ID unconditionally so hooks stay above early returns
  const phaseForDraft = room?.state.phase;
  const roundForDraft = room?.state.round ?? 0;
  const assignedIdsForDraft =
    phaseForDraft === 'ANSWERING' && uid
      ? Object.keys(room?.assignments?.[String(roundForDraft)]?.[uid] ?? {})
      : [];
  const roundAnswersForDraft = room?.answers?.[String(roundForDraft)] ?? {};
  const nextUnansweredForDraft = uid
    ? assignedIdsForDraft.find((pid) => !roundAnswersForDraft[pid]?.[uid]?.text?.trim())
    : undefined;
  const activeDraftPromptId =
    phaseForDraft === 'ANSWERING'
      ? nextUnansweredForDraft
      : phaseForDraft === 'FINAL_ROUND' && room?.state.finalStep === 'ANSWERING'
      ? room?.finalRound?.promptId
      : undefined;

  // Restore saved draft if phone locked & Safari reloaded the tab mid-answer,
  // or clear draft when moving to a new prompt/phase.
  useEffect(() => {
    setFinalAllocations({});
    if (activeCode && activeDraftPromptId) {
      setDraftAnswer(loadDraftAnswer(activeCode, roundForDraft, activeDraftPromptId));
    } else {
      setDraftAnswer('');
    }
  }, [activeCode, roundForDraft, activeDraftPromptId, phaseForDraft, room?.state.finalStep]);

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!uid) return;
    setError(null);
    setJoining(true);
    try {
      const res = await joinRoomAsPlayer(targetRoomCode, uid, nameInput);
      savePlayerSession({
        roomCode: res.code,
        playerId: uid,
        name: nameInput.trim().slice(0, 24),
      });
      setActiveCode(res.code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join game.');
    } finally {
      setJoining(false);
    }
  };

  const handleLeave = () => {
    clearPlayerSession();
    setActiveCode(null);
    setRoom(null);
    setError(null);
  };

  // IME-safe Enter-to-submit for answer textareas (including Safari keyCode === 229 fallback)
  const handleTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (event.nativeEvent.isComposing || event.keyCode === 229) {
        return;
      }
      answerFormRef.current?.requestSubmit();
    }
  };

  // Not yet joined
  if (!activeCode || !room || !uid) {
    return (
      <div className="phone-shell">
        <header className="phone-header">
          <button
            type="button"
            className="display-font"
            style={{ fontSize: '1.4rem' }}
            onClick={() => onNavigate('/')}
          >
            Quip Night
          </button>
          <span className="pill pill-pink">Player</span>
        </header>

        <main className="phone-main">
          <div className="card" style={{ padding: '26px 22px' }}>
            <h1 style={{ fontSize: '2rem', marginBottom: '6px' }}>Join Quip Night</h1>
            <p style={{ color: 'var(--text-secondary)', marginTop: 0, marginBottom: '22px' }}>
              Enter your name to jump right into the game on the TV.
            </p>

            <form onSubmit={handleJoin} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div className="field-group">
                <label className="field-label" htmlFor={nameFieldId}>
                  Your Name
                </label>
                <input
                  id={nameFieldId}
                  type="text"
                  maxLength={24}
                  autoComplete="nickname"
                  placeholder="e.g. Alex"
                  className="text-input"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  required
                />
              </div>

              {error && <div className="error-box">{error}</div>}

              <button
                type="submit"
                className="btn btn-primary btn-lg"
                disabled={joining || !uid || !nameInput.trim()}
              >
                {joining ? 'Joining...' : 'Join Game'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  const me = room.players?.[uid];
  if (me?.kicked) {
    return (
      <div className="phone-shell">
        <main className="phone-main" style={{ textAlign: 'center' }}>
          <div className="error-box">You were removed from the game by the host.</div>
          <button type="button" className="btn btn-primary" onClick={handleLeave}>
            Back to Join Screen
          </button>
        </main>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="phone-shell">
        <main className="phone-main" style={{ textAlign: 'center' }}>
          <div className="warning-box">The host started a fresh lobby. Tap below to jump back in!</div>
          <button type="button" className="btn btn-primary btn-lg" onClick={handleLeave}>
            Rejoin Game
          </button>
        </main>
      </div>
    );
  }

  const isAudience = me.role === 'audience';
  const phase = room.state.phase;
  const round = room.state.round;

  // Regular round answering state
  const myAssignedIds =
    phase === 'ANSWERING' ? Object.keys(room.assignments?.[String(round)]?.[uid] ?? {}) : [];
  const myRoundAnswers = room.answers?.[String(round)] ?? {};
  const nextUnansweredId = myAssignedIds.find((pid) => !myRoundAnswers[pid]?.[uid]?.text?.trim());
  const answeredCount = myAssignedIds.length - (nextUnansweredId ? myAssignedIds.filter((pid) => !myRoundAnswers[pid]?.[uid]?.text?.trim()).length : 0);

  const handleSubmitRegularAnswer = async (e: FormEvent) => {
    e.preventDefault();
    if (!nextUnansweredId || !draftAnswer.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await submitAnswer(activeCode, round, nextUnansweredId, uid, draftAnswer);
      clearDraftAnswer(activeCode, round, nextUnansweredId);
      setDraftAnswer('');
    } catch (err) {
      const diag = await logGameError({
        roomCode: activeCode,
        device: 'phone',
        uid,
        action: 'submitAnswer',
        error: err,
        room,
        targetPath: `rooms/${activeCode}/answers/${round}/${nextUnansweredId}/${uid}`,
      });
      setError(diag.diagnosis);
    } finally {
      setSubmitting(false);
    }
  };

  // Final round answering state
  const finalPromptId = room.finalRound?.promptId;
  const myFinalAnswer =
    finalPromptId ? room.answers?.['3']?.[finalPromptId]?.[uid]?.text : undefined;

  const handleDraftChange = (val: string) => {
    setDraftAnswer(val);
    if (activeCode && activeDraftPromptId) {
      saveDraftAnswer(activeCode, round, activeDraftPromptId, val);
    }
  };

  const handleSubmitFinalAnswer = async (e: FormEvent) => {
    e.preventDefault();
    if (!finalPromptId || !draftAnswer.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await submitAnswer(activeCode, 3, finalPromptId, uid, draftAnswer);
      clearDraftAnswer(activeCode, 3, finalPromptId);
      setDraftAnswer('');
    } catch (err) {
      const diag = await logGameError({
        roomCode: activeCode,
        device: 'phone',
        uid,
        action: 'submitAnswer',
        error: err,
        room,
        targetPath: `rooms/${activeCode}/answers/3/${finalPromptId}/${uid}`,
      });
      setError(diag.diagnosis);
    } finally {
      setSubmitting(false);
    }
  };

  // Reveal / voting state
  const currentMatchup =
    phase === 'REVEAL' ? room.matchups?.[String(round)]?.[room.state.revealIndex] : undefined;
  const myMatchupVote =
    phase === 'REVEAL'
      ? room.votes?.[String(round)]?.[String(room.state.revealIndex)]?.[uid]
      : undefined;
  const isMyMatchup = Boolean(
    currentMatchup && (currentMatchup.authorA === uid || currentMatchup.authorB === uid)
  );

  const handleCastMatchupVote = async (choice: 'A' | 'B') => {
    if (submitting || myMatchupVote || isMyMatchup) return;
    setSubmitting(true);
    setError(null);
    try {
      await submitMatchupVote(activeCode, round, room.state.revealIndex, uid, choice);
    } catch (err) {
      const diag = await logGameError({
        roomCode: activeCode,
        device: 'phone',
        uid,
        action: 'submitMatchupVote',
        error: err,
        room,
        targetPath: `rooms/${activeCode}/votes/${round}/${room.state.revealIndex}/${uid}`,
      });
      setError(diag.diagnosis);
    } finally {
      setSubmitting(false);
    }
  };

  // Final round 3-vote ballot
  const myFinalBallot = room.finalVotes?.[uid];
  const totalAllocated = Object.values(finalAllocations).reduce((acc, v) => acc + v, 0);

  const adjustFinalVote = (targetUid: string, delta: number) => {
    setFinalAllocations((prev) => {
      const current = prev[targetUid] ?? 0;
      const nextVal = current + delta;
      if (nextVal < 0) return prev;
      if (delta > 0 && totalAllocated >= FINAL_ROUND_MAX_VOTES_PER_VOTER) return prev;
      return { ...prev, [targetUid]: nextVal };
    });
  };

  const handleSubmitFinalBallot = async () => {
    if (submitting || myFinalBallot || totalAllocated === 0) return;
    const expanded: string[] = [];
    for (const [targetUid, count] of Object.entries(finalAllocations)) {
      for (let i = 0; i < count; i++) expanded.push(targetUid);
    }
    setSubmitting(true);
    setError(null);
    try {
      await submitFinalVotes(activeCode, uid, expanded);
    } catch (err) {
      const diag = await logGameError({
        roomCode: activeCode,
        device: 'phone',
        uid,
        action: 'submitFinalVotes',
        error: err,
        room,
        targetPath: `rooms/${activeCode}/finalVotes/${uid}`,
      });
      setError(diag.diagnosis);
    } finally {
      setSubmitting(false);
    }
  };

  const players = getActivePlayers(room);
  const myRank =
    [...players]
      .sort((a, b) => b.score - a.score)
      .findIndex((p) => p.id === uid) + 1;

  return (
    <div className="phone-shell">
      <header className="phone-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
          <div
            className="player-avatar"
            style={{ width: 34, height: 34, fontSize: '1rem', background: me.avatarColor }}
          >
            {me.name.slice(0, 1).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {me.name}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {isAudience ? 'Audience' : `${me.score.toLocaleString()} pts`}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          {wakeLocked && (
            <span style={{ fontSize: '0.72rem', color: 'var(--accent-green)' }} title="Screen awake">
              ●
            </span>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleLeave}>
            Leave
          </button>
        </div>
      </header>

      <main className="phone-main">
        {!isConnected && (
          <div className="warning-box" role="status" aria-live="polite">
            Reconnecting to the game... your progress is safe.
          </div>
        )}
        {room.state.awaitingCheckIn &&
          ((phase === 'ANSWERING' && !isAudience && Boolean(nextUnansweredId)) ||
            (phase === 'REVEAL' &&
              room.state.revealStep === 'VOTING' &&
              !isMyMatchup &&
              !myMatchupVote)) && (
            <button
              type="button"
              className="btn btn-gold btn-lg"
              onClick={() => {
                void requestGraceExtension(activeCode, uid).catch((err) =>
                  logGameError({
                    roomCode: activeCode,
                    device: 'phone',
                    uid,
                    action: 'requestGraceExtension',
                    error: err,
                    room,
                  })
                );
              }}
            >
              ✋ Still here! Tap for more time
            </button>
          )}
        {error && <div className="error-box">{error}</div>}

        {/* LOBBY */}
        {phase === 'LOBBY' && (
          <div className="card" style={{ padding: '28px 22px', textAlign: 'center' }}>
            <span className="pill pill-green" style={{ marginBottom: '12px' }}>
              {isAudience ? 'Joined as Audience' : "You're in!"}
            </span>
            <h1 style={{ fontSize: '2rem', marginBottom: '10px' }}>
              {isAudience ? 'Grab some popcorn!' : 'Watch the big screen'}
            </h1>
            <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
              {isAudience
                ? 'You can vote on every matchup once the game starts.'
                : 'Waiting for the host to start the game.'}
            </p>
          </div>
        )}

        {/* REGULAR ANSWERING */}
        {phase === 'ANSWERING' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="pill pill-pink">Round {round}</span>
              <span className="pill pill-cyan">
                {room.state.paused ? 'PAUSED' : `${remainingSec}s left`}
              </span>
            </div>

            {isAudience ? (
              <div className="card" style={{ padding: '28px 22px', textAlign: 'center' }}>
                <h2 style={{ fontSize: '1.7rem', marginBottom: '10px' }}>Players are cooking up quips!</h2>
                <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                  Hang tight — you’ll vote on every head-to-head matchup next.
                </p>
              </div>
            ) : nextUnansweredId ? (
              <form
                ref={answerFormRef}
                onSubmit={handleSubmitRegularAnswer}
                className="card"
                style={{ padding: '24px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                <span className="pill pill-gold" style={{ alignSelf: 'flex-start' }}>
                  Prompt {answeredCount + 1} of {myAssignedIds.length}
                </span>

                <label
                  htmlFor={answerFieldId}
                  className="display-font"
                  style={{ fontSize: '1.5rem', lineHeight: 1.25 }}
                >
                  {getPromptById(nextUnansweredId)?.text ?? 'Write your funniest answer:'}
                </label>

                <textarea
                  id={answerFieldId}
                  className="text-area"
                  rows={3}
                  maxLength={140}
                  placeholder="Type your best quip..."
                  value={draftAnswer}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  onKeyDown={handleTextareaKeyDown}
                  autoFocus
                  required
                />

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  <span>Keep it punchy!</span>
                  <span>{draftAnswer.length}/140</span>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-lg"
                  disabled={submitting || !draftAnswer.trim()}
                >
                  {submitting ? 'Sending...' : 'Lock In Quip'}
                </button>
              </form>
            ) : (
              <div className="card" style={{ padding: '28px 22px', textAlign: 'center' }}>
                <span className="pill pill-green" style={{ marginBottom: '12px' }}>
                  All Done!
                </span>
                <h2 style={{ fontSize: '1.8rem', marginBottom: '8px' }}>Both quips locked in!</h2>
                <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                  Waiting for everyone else to finish...
                </p>
              </div>
            )}
          </>
        )}

        {/* REVEAL & VOTING */}
        {phase === 'REVEAL' && currentMatchup && (
          <>
            {room.state.revealStep === 'SHOW_ANSWERS' && (
              <div className="card" style={{ padding: '28px 22px', textAlign: 'center' }}>
                <span className="pill pill-pink" style={{ marginBottom: '12px' }}>
                  Matchup {room.state.revealIndex + 1}
                </span>
                <h2 style={{ fontSize: '1.8rem', marginBottom: '8px' }}>Eyes on the TV!</h2>
                <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                  Voting opens as soon as both quips are revealed.
                </p>
              </div>
            )}

            {room.state.revealStep === 'VOTING' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="pill pill-gold">Vote Now!</span>
                  <span className="pill pill-cyan">
                    {room.state.paused ? 'PAUSED' : `${remainingSec}s`}
                  </span>
                </div>

                <div className="display-font" style={{ fontSize: '1.35rem', lineHeight: 1.25 }}>
                  {currentMatchup.promptText}
                </div>

                {isMyMatchup ? (
                  <div className="card" style={{ padding: '24px', textAlign: 'center' }}>
                    <h2 style={{ fontSize: '1.6rem', marginBottom: '8px' }}>That’s your matchup!</h2>
                    <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                      Sit tight and act innocent while everyone votes.
                    </p>
                  </div>
                ) : myMatchupVote ? (
                  <div className="card" style={{ padding: '24px', textAlign: 'center' }}>
                    <span className="pill pill-green" style={{ marginBottom: '10px' }}>
                      Vote Cast
                    </span>
                    <h2 style={{ fontSize: '1.6rem', margin: 0 }}>
                      You voted for Option {myMatchupVote.choice}!
                    </h2>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    <button
                      type="button"
                      className="vote-choice-btn"
                      disabled={submitting}
                      onClick={() => handleCastMatchupVote('A')}
                    >
                      <div style={{ fontSize: '0.8rem', color: 'var(--accent-pink)', marginBottom: '6px' }}>
                        OPTION A
                      </div>
                      {currentMatchup.answerA}
                    </button>

                    <button
                      type="button"
                      className="vote-choice-btn"
                      disabled={submitting}
                      onClick={() => handleCastMatchupVote('B')}
                    >
                      <div style={{ fontSize: '0.8rem', color: 'var(--accent-cyan)', marginBottom: '6px' }}>
                        OPTION B
                      </div>
                      {currentMatchup.answerB}
                    </button>
                  </div>
                )}
              </div>
            )}

            {room.state.revealStep === 'RESULTS' && (
              <div className="card" style={{ padding: '28px 22px', textAlign: 'center' }}>
                <span className="pill pill-gold" style={{ marginBottom: '12px' }}>
                  Results
                </span>
                <h2 style={{ fontSize: '1.8rem', marginBottom: '8px' }}>Look at the big screen!</h2>
                <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                  Next matchup coming right up.
                </p>
              </div>
            )}
          </>
        )}

        {/* SCOREBOARD */}
        {phase === 'SCOREBOARD' && (
          <div className="card" style={{ padding: '28px 22px', textAlign: 'center' }}>
            <span className="pill pill-gold" style={{ marginBottom: '12px' }}>
              After Round {round}
            </span>
            {!isAudience ? (
              <>
                <h2 style={{ fontSize: '2rem', marginBottom: '6px' }}>Rank #{myRank}</h2>
                <div className="display-font" style={{ fontSize: '2.2rem', color: 'var(--accent-gold)' }}>
                  {me.score.toLocaleString()} pts
                </div>
              </>
            ) : (
              <h2 style={{ fontSize: '1.8rem' }}>Check the leaderboard on TV!</h2>
            )}
          </div>
        )}

        {/* FINAL ROUND */}
        {phase === 'FINAL_ROUND' && room.finalRound && (
          <>
            {room.state.finalStep === 'ANSWERING' && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="pill pill-gold">Final Round</span>
                  <span className="pill pill-cyan">
                    {room.state.paused ? 'PAUSED' : `${remainingSec}s`}
                  </span>
                </div>

                {isAudience ? (
                  <div className="card" style={{ padding: '26px', textAlign: 'center' }}>
                    <h2 style={{ fontSize: '1.6rem' }}>Final quips incoming!</h2>
                    <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                      Get ready to hand out 3 final votes!
                    </p>
                  </div>
                ) : myFinalAnswer ? (
                  <div className="card" style={{ padding: '26px', textAlign: 'center' }}>
                    <span className="pill pill-green" style={{ marginBottom: '10px' }}>
                      Submitted
                    </span>
                    <h2 style={{ fontSize: '1.7rem', margin: 0 }}>Final quip locked in!</h2>
                  </div>
                ) : (
                  <form
                    ref={answerFormRef}
                    onSubmit={handleSubmitFinalAnswer}
                    className="card"
                    style={{ padding: '24px 20px', display: 'flex', flexDirection: 'column', gap: '16px' }}
                  >
                    <label
                      htmlFor={answerFieldId}
                      className="display-font"
                      style={{ fontSize: '1.5rem', lineHeight: 1.25 }}
                    >
                      {room.finalRound.promptText}
                    </label>
                    <textarea
                      id={answerFieldId}
                      className="text-area"
                      rows={3}
                      maxLength={140}
                      placeholder="Bring your A-game..."
                      value={draftAnswer}
                      onChange={(e) => setDraftAnswer(e.target.value)}
                      onKeyDown={handleTextareaKeyDown}
                      autoFocus
                      required
                    />
                    <button
                      type="submit"
                      className="btn btn-gold btn-lg"
                      disabled={submitting || !draftAnswer.trim()}
                    >
                      {submitting ? 'Sending...' : 'Submit Final Quip'}
                    </button>
                  </form>
                )}
              </>
            )}

            {room.state.finalStep === 'SHOW_ANSWERS' && (
              <div className="card" style={{ padding: '28px 22px', textAlign: 'center' }}>
                <span className="pill pill-gold" style={{ marginBottom: '10px' }}>
                  Final Round
                </span>
                <h2 style={{ fontSize: '1.8rem' }}>Read the answers on the TV!</h2>
              </div>
            )}

            {room.state.finalStep === 'VOTING' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="pill pill-gold">
                    Votes left: {FINAL_ROUND_MAX_VOTES_PER_VOTER - totalAllocated}
                  </span>
                  <span className="pill pill-cyan">
                    {room.state.paused ? 'PAUSED' : `${remainingSec}s`}
                  </span>
                </div>

                {myFinalBallot ? (
                  <div className="card" style={{ padding: '26px', textAlign: 'center' }}>
                    <span className="pill pill-green" style={{ marginBottom: '10px' }}>
                      Ballot Cast!
                    </span>
                    <h2 style={{ fontSize: '1.6rem', margin: 0 }}>Eyes on the TV for the finale!</h2>
                  </div>
                ) : (
                  <>
                    <div style={{ fontSize: '0.95rem', color: 'var(--text-secondary)' }}>
                      Tap + to spend up to 3 votes (you can stack votes on your favorite!).
                    </div>

                    {(room.finalRound.authorOrder ?? [])
                      .filter((targetUid) => targetUid !== uid)
                      .map((targetUid) => {
                        const entry = room.finalRound?.answers?.[targetUid];
                        if (!entry) return null;
                        const count = finalAllocations[targetUid] ?? 0;

                        return (
                          <div
                            key={targetUid}
                            className="card"
                            style={{
                              padding: '16px 18px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              borderColor: count > 0 ? 'var(--accent-gold)' : undefined,
                            }}
                          >
                            <div className="display-font" style={{ fontSize: '1.2rem', flex: 1 }}>
                              {entry.text}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                style={{ minWidth: 40, minHeight: 40, padding: 0 }}
                                disabled={count === 0}
                                onClick={() => adjustFinalVote(targetUid, -1)}
                                aria-label="Remove vote"
                              >
                                −
                              </button>
                              <span
                                className="display-font"
                                style={{
                                  minWidth: 24,
                                  textAlign: 'center',
                                  fontSize: '1.3rem',
                                  color: count > 0 ? 'var(--accent-gold)' : 'var(--text-muted)',
                                }}
                              >
                                {count}
                              </span>
                              <button
                                type="button"
                                className="btn btn-gold btn-sm"
                                style={{ minWidth: 40, minHeight: 40, padding: 0 }}
                                disabled={totalAllocated >= FINAL_ROUND_MAX_VOTES_PER_VOTER}
                                onClick={() => adjustFinalVote(targetUid, 1)}
                                aria-label="Add vote"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        );
                      })}

                    <button
                      type="button"
                      className="btn btn-primary btn-lg"
                      disabled={submitting || totalAllocated === 0}
                      onClick={handleSubmitFinalBallot}
                    >
                      {submitting
                        ? 'Submitting...'
                        : `Cast ${totalAllocated} Vote${totalAllocated === 1 ? '' : 's'}`}
                    </button>
                  </>
                )}
              </div>
            )}

            {room.state.finalStep === 'RESULTS' && (
              <div className="card" style={{ padding: '28px 22px', textAlign: 'center' }}>
                <h2 style={{ fontSize: '1.8rem' }}>Final results on the big screen!</h2>
              </div>
            )}
          </>
        )}

        {/* GAME OVER */}
        {phase === 'GAME_OVER' && (
          <div className="card" style={{ padding: '28px 22px', textAlign: 'center', display: 'grid', gap: '14px' }}>
            <span className="pill pill-gold" style={{ justifySelf: 'center' }}>
              Thanks for playing!
            </span>
            {!isAudience && (
              <>
                <h2 style={{ fontSize: '2rem' }}>Finished #{myRank}</h2>
                <div className="display-font" style={{ fontSize: '2.2rem', color: 'var(--accent-gold)' }}>
                  {me.score.toLocaleString()} pts
                </div>
              </>
            )}
            <button type="button" className="btn btn-primary" onClick={handleLeave}>
              Join a New Room
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
