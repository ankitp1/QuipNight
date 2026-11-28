export function LandingPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  return (
    <div className="landing-shell">
      <span className="pill pill-gold">Local-Multiplayer Party Game</span>
      <h1 className="brand-title">Quip Night</h1>
      <p className="brand-subtitle">
        Throw the stage up on a TV or laptop, grab your phones, and battle head-to-head with your
        funniest answers. No accounts, no installs — 3 to 8 players plus unlimited audience!
      </p>

      <div className="landing-actions">
        <button type="button" className="btn btn-primary btn-lg" onClick={() => onNavigate('/host')}>
          Host on TV / Laptop
        </button>
        <button type="button" className="btn btn-cyan btn-lg" onClick={() => onNavigate('/play')}>
          Join on Phone
        </button>
      </div>
    </div>
  );
}
