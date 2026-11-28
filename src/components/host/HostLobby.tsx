import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { motion } from 'framer-motion';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  RECOMMENDED_MIN_PLAYERS,
  type PlayerRecord,
  type PromptRating,
  type RoomData,
} from '../../types/game';
import { ALL_PROMPTS } from '../../lib/prompts';
import { playJoinPop } from '../../lib/soundEffects';

interface HostLobbyProps {
  room: RoomData;
  players: PlayerRecord[];
  audience: PlayerRecord[];
  soundEnabled: boolean;
  onUpdateSettings: (settings: RoomData['settings']) => void;
  onKickPlayer: (playerId: string) => void;
  onStartGame: () => void;
  busy: boolean;
}

const RATINGS: { key: PromptRating; label: string }[] = [
  { key: 'family', label: 'Family' },
  { key: 'spicy', label: 'Spicy' },
  { key: 'unhinged', label: 'Unhinged' },
];

const TIMER_OPTIONS = [60, 90, 120];

export function HostLobby({
  room,
  players,
  audience,
  soundEnabled,
  onUpdateSettings,
  onKickPlayer,
  onStartGame,
  busy,
}: HostLobbyProps) {
  const [qrUrl, setQrUrl] = useState<string>('');
  const joinUrl = `${window.location.origin}/play`;
  const prevCountRef = useRef(players.length);

  useEffect(() => {
    if (players.length > prevCountRef.current) {
      playJoinPop(soundEnabled);
    }
    prevCountRef.current = players.length;
  }, [players.length, soundEnabled]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(joinUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#120b24', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [joinUrl]);

  const toggleRating = (rating: PromptRating) => {
    const next = {
      ...room.settings.allowedRatings,
      [rating]: !room.settings.allowedRatings[rating],
    };
    // Ensure at least one rating stays enabled
    if (!next.family && !next.spicy && !next.unhinged) return;
    onUpdateSettings({ ...room.settings, allowedRatings: next });
  };

  const eligiblePromptCount = ALL_PROMPTS.filter(
    (p) => room.settings.allowedRatings[p.rating]
  ).length;

  const canStart = players.length >= MIN_PLAYERS && !busy;

  return (
    <div className="lobby-grid">
      <div className="card qr-panel">
        <span className="pill pill-gold">Scan to Join</span>
        <h2 style={{ fontSize: '2rem', color: 'var(--accent-gold)' }}>No Code Needed!</h2>
        {qrUrl && (
          <div className="qr-frame">
            <img src={qrUrl} alt="QR code to join Quip Night" width={210} height={210} />
          </div>
        )}
        <div style={{ color: 'var(--text-secondary)', fontSize: '1.05rem', wordBreak: 'break-all' }}>
          Or visit <strong>{window.location.host}/play</strong>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div className="card" style={{ padding: '24px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '16px',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <h2 style={{ fontSize: '1.7rem' }}>
              Players ({players.length}/{MAX_PLAYERS})
            </h2>
            {audience.length > 0 && (
              <span className="pill pill-cyan">+{audience.length} Audience</span>
            )}
          </div>

          {players.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: '1.1rem', margin: '12px 0' }}>
              Scan the QR code or open <strong>{window.location.host}/play</strong> on your phone to join!
            </p>
          ) : (
            <div className="player-grid">
              {players.map((p) => (
                <motion.div
                  key={p.id}
                  layout
                  initial={{ opacity: 0, scale: 0.85 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className={`player-chip ${p.connected ? '' : 'disconnected'}`}
                >
                  <div className="player-avatar" style={{ background: p.avatarColor }}>
                    {p.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {p.name}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {p.connected ? 'Ready' : 'Disconnected'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ minHeight: 30, padding: '2px 10px' }}
                    onClick={() => onKickPlayer(p.id)}
                    title={`Kick ${p.name}`}
                    aria-label={`Kick ${p.name}`}
                  >
                    ✕
                  </button>
                </motion.div>
              ))}
            </div>
          )}

          {players.length >= MIN_PLAYERS && players.length < RECOMMENDED_MIN_PLAYERS && (
            <div className="warning-box" style={{ marginTop: '16px' }}>
              3 players is the minimum — playable now, though 4–8 players makes voting even funnier!
            </div>
          )}
        </div>

        <div className="card" style={{ padding: '22px 24px', display: 'grid', gap: '16px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div className="field-label" style={{ marginBottom: '8px' }}>
                Prompt Ratings ({eligiblePromptCount} prompts in pool)
              </div>
              <div className="rating-toggle-group">
                {RATINGS.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    className={`rating-chip ${room.settings.allowedRatings[r.key] ? 'active' : ''}`}
                    onClick={() => toggleRating(r.key)}
                  >
                    {room.settings.allowedRatings[r.key] ? '✓ ' : ''}
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="field-label" style={{ marginBottom: '8px' }}>
                Answer Timer
              </div>
              <div className="rating-toggle-group">
                {TIMER_OPTIONS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`rating-chip ${room.settings.answerTimeSec === sec ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ ...room.settings, answerTimeSec: sec })}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="field-label" style={{ marginBottom: '8px' }}>
                Empty Answers
              </div>
              <button
                type="button"
                className={`rating-chip ${room.settings.useSafetyQuips ? 'active' : ''}`}
                onClick={() =>
                  onUpdateSettings({
                    ...room.settings,
                    useSafetyQuips: !room.settings.useSafetyQuips,
                  })
                }
              >
                {room.settings.useSafetyQuips ? 'Safety Quip' : '[no answer]'}
              </button>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-lg"
            disabled={!canStart}
            onClick={onStartGame}
            style={{ width: '100%', marginTop: '4px' }}
          >
            {players.length < MIN_PLAYERS
              ? `Need ${MIN_PLAYERS - players.length} more player${
                  MIN_PLAYERS - players.length === 1 ? '' : 's'
                } to start`
              : busy
              ? 'Starting Round 1...'
              : 'Start Quip Night!'}
          </button>
        </div>
      </div>
    </div>
  );
}
