import { useCallback, useEffect, useRef, useState } from 'react';
import { ensureAnonymousAuth, startServerOffsetListener } from '../lib/firebase';
import {
  advanceAfterMatchupResults,
  advanceFromScoreboard,
  beginFinalReveal,
  beginRevealPhase,
  createRoom,
  DEFAULT_ROOM_SETTINGS,
  finishFinalVoting,
  finishGame,
  finishMatchupVoting,
  getActivePlayers,
  getAudienceMembers,
  kickPlayer,
  setAnswerRevealCount,
  startFinalVoting,
  startGame,
  startMatchupVoting,
  subscribeRoom,
  togglePauseTimer,
  updateRoomSettings,
} from '../lib/roomService';
import { clearHostSession, loadHostSession, saveHostSession } from '../lib/storage';
import type { RoomData } from '../types/game';
import { useSpeech } from '../hooks/useSpeech';
import { GEMINI_VOICES } from '../lib/geminiTts';
import { unlockAudio } from '../lib/soundEffects';
import { HostLobby } from '../components/host/HostLobby';
import { HostAnswering } from '../components/host/HostAnswering';
import { HostReveal } from '../components/host/HostReveal';
import { HostScoreboard } from '../components/host/HostScoreboard';
import { HostFinalRound } from '../components/host/HostFinalRound';
import { HostGameOver } from '../components/host/HostGameOver';

export function HostPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [hostUid, setHostUid] = useState<string | null>(null);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomData | null>(null);
  const [takenOverByOtherHost, setTakenOverByOtherHost] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showManagePlayers, setShowManagePlayers] = useState(false);
  const creatingRef = useRef(false);

  const speech = useSpeech();

  // Sync active theme (Neon vs Claude's Marquee design) to document root
  const activeTheme = room?.settings.theme ?? 'neon';
  useEffect(() => {
    document.documentElement.dataset.theme = activeTheme;
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [activeTheme]);

  const initNewRoom = useCallback(async (uid: string) => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setLoading(true);
    setError(null);
    setTakenOverByOtherHost(false);
    try {
      const code = await createRoom(uid, DEFAULT_ROOM_SETTINGS);
      saveHostSession({ roomCode: code });
      setRoomCode(code);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create room.');
    } finally {
      creatingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    startServerOffsetListener();
    let cancelled = false;
    ensureAnonymousAuth()
      .then(async (user) => {
        if (cancelled) return;
        setHostUid(user.uid);
        const saved = loadHostSession();
        if (saved?.roomCode) {
          setRoomCode(saved.roomCode);
          setLoading(false);
        } else {
          await initNewRoom(user.uid);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error
            ? `${err.message} — check your Firebase config or local emulators.`
            : 'Failed to authenticate with Firebase.'
        );
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [initNewRoom]);

  useEffect(() => {
    if (!roomCode || !hostUid) return;
    const unsub = subscribeRoom(roomCode, (data) => {
      if (!data) {
        // Room was deleted or expired (>6h old) — automatically start a fresh lobby once
        setRoom(null);
        setTakenOverByOtherHost(false);
        void initNewRoom(hostUid);
        return;
      }
      if (data.hostUid !== hostUid) {
        // Another TV/browser tab claimed the host stage — do NOT auto-overwrite in a loop!
        setRoom(null);
        setTakenOverByOtherHost(true);
        setLoading(false);
        return;
      }
      setTakenOverByOtherHost(false);
      setRoom(data);
      setLoading(false);
    });
    return () => unsub();
  }, [roomCode, hostUid, initNewRoom]);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="landing-shell">
        <h1 className="brand-title">Quip Night</h1>
        <p className="brand-subtitle">Setting up your stage...</p>
      </div>
    );
  }

  if (takenOverByOtherHost) {
    return (
      <div className="landing-shell">
        <h1 className="brand-title">Quip Night</h1>
        <p className="brand-subtitle">
          Another screen (such as your TV) is currently hosting the game.
        </p>
        <div className="landing-actions">
          {hostUid && (
            <button type="button" className="btn btn-primary btn-lg" onClick={() => initNewRoom(hostUid)}>
              Host Here Instead
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-lg" onClick={() => onNavigate('/')}>
            Back Home
          </button>
        </div>
      </div>
    );
  }

  if (error && !room) {
    return (
      <div className="landing-shell">
        <h1 className="brand-title">Quip Night</h1>
        <div className="error-box" style={{ maxWidth: 520 }}>
          {error}
        </div>
        <div className="landing-actions">
          {hostUid && (
            <button type="button" className="btn btn-primary" onClick={() => initNewRoom(hostUid)}>
              Retry Creating Room
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => onNavigate('/')}>
            Back Home
          </button>
        </div>
      </div>
    );
  }

  if (!room || !roomCode) {
    return (
      <div className="landing-shell">
        <h1 className="brand-title">Quip Night</h1>
        <p className="brand-subtitle">Starting a fresh lobby...</p>
        {hostUid && (
          <button type="button" className="btn btn-primary" onClick={() => initNewRoom(hostUid)}>
            Create Lobby Now
          </button>
        )}
      </div>
    );
  }

  const players = getActivePlayers(room);
  const audience = getAudienceMembers(room);
  const phase = room.state.phase;

  const hasActiveTimer =
    phase === 'ANSWERING' ||
    (phase === 'REVEAL' && room.state.revealStep === 'VOTING') ||
    (phase === 'FINAL_ROUND' &&
      (room.state.finalStep === 'ANSWERING' || room.state.finalStep === 'VOTING'));

  const handleSkipOrAdvance = () => {
    if (phase === 'ANSWERING') {
      runAction(() => beginRevealPhase(roomCode, room));
    } else if (phase === 'REVEAL') {
      if (room.state.revealStep === 'SHOW_ANSWERS') {
        if ((room.state.answerRevealCount ?? 0) < 2) {
          runAction(() => setAnswerRevealCount(roomCode, 2));
        } else {
          runAction(() => startMatchupVoting(roomCode, room));
        }
      } else if (room.state.revealStep === 'VOTING') {
        runAction(() => finishMatchupVoting(roomCode, room));
      } else {
        runAction(() => advanceAfterMatchupResults(roomCode, room));
      }
    } else if (phase === 'SCOREBOARD') {
      runAction(() => advanceFromScoreboard(roomCode, room));
    } else if (phase === 'FINAL_ROUND') {
      if (room.state.finalStep === 'ANSWERING') {
        runAction(() => beginFinalReveal(roomCode, room));
      } else if (room.state.finalStep === 'SHOW_ANSWERS') {
        runAction(() => startFinalVoting(roomCode, room));
      } else if (room.state.finalStep === 'VOTING') {
        runAction(() => finishFinalVoting(roomCode, room));
      } else {
        runAction(() => finishGame(roomCode));
      }
    }
  };

  return (
    <div className="host-shell">
      <header className="host-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <button
            type="button"
            className="display-font"
            style={{ fontSize: '1.6rem', color: '#fff' }}
            onClick={() => onNavigate('/')}
          >
            Quip Night
          </button>
          <div className="host-code-badge">
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 700 }}>
              JOIN AT
            </span>
            <span style={{ fontWeight: 800, color: 'var(--accent-gold)', fontSize: '1.15rem' }}>
              {window.location.host}/play
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span className="pill">
            {players.length} Player{players.length === 1 ? '' : 's'}
          </span>
          {audience.length > 0 && <span className="pill pill-cyan">{audience.length} Audience</span>}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              const nextTheme = activeTheme === 'claude' ? 'neon' : 'claude';
              runAction(() =>
                updateRoomSettings(roomCode, { ...room.settings, theme: nextTheme })
              );
            }}
            title="Switch visual theme for TV and all phones"
          >
            {activeTheme === 'claude' ? '🎬 Claude UI' : '🎨 Neon UI'}
          </button>
          {speech.geminiEnabled && speech.enabled ? (
            <select
              aria-label="AI Host voice"
              value={speech.geminiVoice}
              onChange={(e) => {
                unlockAudio();
                speech.setGeminiVoice(e.target.value);
              }}
              style={{
                background: 'rgba(255, 255, 255, 0.1)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-sm)',
                padding: '6px 10px',
                fontSize: '0.85rem',
                maxWidth: '185px',
                color: '#fff',
              }}
            >
              {GEMINI_VOICES.map((v) => (
                <option key={v.id} value={v.id} style={{ color: '#111' }}>
                  ✨ {v.label}
                </option>
              ))}
            </select>
          ) : (
            speech.supported &&
            speech.voices.length > 0 &&
            speech.enabled && (
              <select
                aria-label="Host voice"
                value={speech.selectedVoiceURI}
                onChange={(e) => {
                  unlockAudio();
                  speech.setSelectedVoiceURI(e.target.value);
                }}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '6px 10px',
                  fontSize: '0.85rem',
                  maxWidth: '185px',
                  color: '#fff',
                }}
              >
                {speech.voices.slice(0, 20).map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI} style={{ color: '#111' }}>
                    {v.name}
                  </option>
                ))}
              </select>
            )
          )}
          {speech.supported && speech.enabled && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                unlockAudio();
                speech.speak("Welcome to Quip Night! Let's get this party started!", {
                  tone: 'hype',
                });
              }}
            >
              🎤 Test
            </button>
          )}
          {speech.supported && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                unlockAudio();
                speech.setEnabled(!speech.enabled);
              }}
            >
              {speech.enabled ? '🔊 Audio On' : '🔇 Audio Off'}
            </button>
          )}
        </div>
      </header>

      <main style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
        {error && (
          <div className="error-box" style={{ position: 'fixed', top: 80, zIndex: 40 }}>
            {error}
          </div>
        )}

        {phase === 'LOBBY' && (
          <HostLobby
            room={room}
            players={players}
            audience={audience}
            soundEnabled={speech.enabled}
            onUpdateSettings={(s) => runAction(() => updateRoomSettings(roomCode, s))}
            onKickPlayer={(pid) => runAction(() => kickPlayer(roomCode, pid))}
            onStartGame={() => {
              unlockAudio();
              runAction(() => startGame(roomCode, room));
            }}
            busy={busy}
          />
        )}

        {phase === 'ANSWERING' && (
          <HostAnswering
            room={room}
            players={players}
            speak={speech.speak}
            soundEnabled={speech.enabled}
            onAllDoneOrTimeout={() => runAction(() => beginRevealPhase(roomCode, room))}
          />
        )}

        {phase === 'REVEAL' && (
          <HostReveal
            room={room}
            players={players}
            audience={audience}
            speak={speech.speak}
            soundEnabled={speech.enabled}
            onSetRevealCount={(c) => setAnswerRevealCount(roomCode, c)}
            onStartVoting={() => runAction(() => startMatchupVoting(roomCode, room))}
            onFinishVoting={() => runAction(() => finishMatchupVoting(roomCode, room))}
            onNextMatchup={() => runAction(() => advanceAfterMatchupResults(roomCode, room))}
          />
        )}

        {phase === 'SCOREBOARD' && (
          <HostScoreboard
            round={room.state.round}
            players={players}
            paused={Boolean(room.state.paused)}
            speak={speech.speak}
            onContinue={() => {
              unlockAudio();
              runAction(() => advanceFromScoreboard(roomCode, room));
            }}
            busy={busy}
          />
        )}

        {phase === 'FINAL_ROUND' && (
          <HostFinalRound
            room={room}
            players={players}
            audience={audience}
            speak={speech.speak}
            soundEnabled={speech.enabled}
            onBeginFinalReveal={() => runAction(() => beginFinalReveal(roomCode, room))}
            onStartFinalVoting={() => runAction(() => startFinalVoting(roomCode, room))}
            onFinishFinalVoting={() => runAction(() => finishFinalVoting(roomCode, room))}
            onFinishGame={() => runAction(() => finishGame(roomCode))}
          />
        )}

        {phase === 'GAME_OVER' && (
          <HostGameOver
            players={players}
            speak={speech.speak}
            soundEnabled={speech.enabled}
            onNewRoom={() => {
              clearHostSession();
              if (hostUid) initNewRoom(hostUid);
            }}
          />
        )}
      </main>

      <footer className="host-controls-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 700 }}>
            HOST CONTROLS
          </span>

          {hasActiveTimer && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={() => runAction(() => togglePauseTimer(roomCode, room))}
            >
              {room.state.paused ? '▶ Resume Timer' : '⏸ Pause Timer'}
            </button>
          )}

          {phase !== 'LOBBY' && phase !== 'GAME_OVER' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              onClick={handleSkipOrAdvance}
            >
              ⏭ Skip / Advance
            </button>
          )}

          {phase !== 'LOBBY' && players.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowManagePlayers((v) => !v)}
            >
              👥 {showManagePlayers ? 'Hide Players' : 'Kick Player'}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          {phase !== 'LOBBY' && phase !== 'GAME_OVER' && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={busy}
              onClick={() => runAction(() => finishGame(roomCode))}
            >
              End Game
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={() => {
              clearHostSession();
              if (hostUid) initNewRoom(hostUid);
            }}
          >
            New Room
          </button>
        </div>

        {showManagePlayers && (
          <div
            style={{
              width: '100%',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '8px',
              paddingTop: '10px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            {players.map((p) => (
              <button
                key={p.id}
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => runAction(() => kickPlayer(roomCode, p.id))}
              >
                Kick {p.name} ✕
              </button>
            ))}
          </div>
        )}
      </footer>
    </div>
  );
}
