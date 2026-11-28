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
      width: 200,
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
    if (!next.family && !next.spicy && !next.unhinged) return;
    onUpdateSettings({ ...room.settings, allowedRatings: next });
  };

  const eligiblePromptCount = ALL_PROMPTS.filter(
    (p) => room.settings.allowedRatings[p.rating]
  ).length;

  const canStart = players.length >= MIN_PLAYERS && !busy;

  return (
    <div className="lobby-grid">
      {/* Left Column: QR Code + Pinned Start Game Button (never pushed off-screen) */}
      <div className="card qr-panel" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
          <span className="pill pill-gold">Scan to Join</span>
          <h2 style={{ fontSize: '1.45rem', color: 'var(--accent-gold)' }}>No Code Needed!</h2>
          {qrUrl && (
            <div className="qr-frame">
              <img src={qrUrl} alt="QR code to join Quip Night" width={148} height={148} />
            </div>
          )}
          <div style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', wordBreak: 'break-all' }}>
            <strong>{window.location.host}/play</strong>
          </div>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-lg"
          disabled={!canStart}
          onClick={onStartGame}
          style={{ width: '100%', minHeight: '52px', fontSize: '1.1rem', padding: '12px 16px' }}
        >
          {players.length < MIN_PLAYERS
            ? `Need ${MIN_PLAYERS - players.length} more player${
                MIN_PLAYERS - players.length === 1 ? '' : 's'
              }`
            : busy
            ? 'Starting...'
            : '▶ Start Quip Night!'}
        </button>
      </div>

      {/* Right Column: Pinned Settings Bar on top + Fixed 4x2 Player Grid below */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minHeight: 0 }}>
        <div
          className="card"
          style={{
            padding: '14px 18px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            flexShrink: 0,
          }}
        >
          <div>
            <div className="field-label" style={{ marginBottom: '6px', fontSize: '0.78rem' }}>
              Ratings ({eligiblePromptCount} prompts)
            </div>
            <div className="rating-toggle-group" style={{ gap: '6px' }}>
              {RATINGS.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  className={`rating-chip ${room.settings.allowedRatings[r.key] ? 'active' : ''}`}
                  style={{ minHeight: '34px', padding: '4px 12px', fontSize: '0.82rem' }}
                  onClick={() => toggleRating(r.key)}
                >
                  {room.settings.allowedRatings[r.key] ? '✓ ' : ''}
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="field-label" style={{ marginBottom: '6px', fontSize: '0.78rem' }}>
              Timer
            </div>
            <div className="rating-toggle-group" style={{ gap: '6px' }}>
              {TIMER_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={`rating-chip ${room.settings.answerTimeSec === sec ? 'active' : ''}`}
                  style={{ minHeight: '34px', padding: '4px 11px', fontSize: '0.82rem' }}
                  onClick={() => onUpdateSettings({ ...room.settings, answerTimeSec: sec })}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="field-label" style={{ marginBottom: '6px', fontSize: '0.78rem' }}>
              Timeout
            </div>
            <button
              type="button"
              className={`rating-chip ${room.settings.useSafetyQuips ? 'active' : ''}`}
              style={{ minHeight: '34px', padding: '4px 12px', fontSize: '0.82rem' }}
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

        <div
          className="card"
          style={{
            padding: '14px 18px',
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '8px',
            }}
          >
            <h2 style={{ fontSize: '1.35rem' }}>
              Players ({players.length}/{MAX_PLAYERS})
            </h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {players.length >= MIN_PLAYERS && players.length < RECOMMENDED_MIN_PLAYERS && (
                <span className="pill pill-gold" style={{ fontSize: '0.72rem', padding: '4px 10px' }}>
                  Playable with 3 • 4–8 recommended
                </span>
              )}
              {audience.length > 0 && (
                <span className="pill pill-cyan" style={{ fontSize: '0.72rem', padding: '4px 10px' }}>
                  +{audience.length} Audience
                </span>
              )}
            </div>
          </div>

          {players.length === 0 ? (
            <div
              style={{
                flex: 1,
                display: 'grid',
                placeItems: 'center',
                color: 'var(--text-secondary)',
                fontSize: '1.05rem',
                textAlign: 'center',
              }}
            >
              Scan the QR code or open <strong style={{ display: 'inline' }}>{window.location.host}/play</strong> on your phone to join!
            </div>
          ) : (
            <div className="lobby-player-grid">
              {players.map((p) => (
                <motion.div
                  key={p.id}
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className={`player-chip ${p.connected ? '' : 'disconnected'}`}
                  style={{ padding: '8px 10px', gap: '8px' }}
                >
                  <div
                    className="player-avatar"
                    style={{ width: 30, height: 30, fontSize: '0.95rem', background: p.avatarColor }}
                  >
                    {p.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: '0.92rem',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {p.name}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {p.connected ? 'Ready' : 'Offline'}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    style={{ minHeight: 26, minWidth: 26, padding: '0 6px', fontSize: '0.75rem' }}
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
        </div>
      </div>
    </div>
  );
}
