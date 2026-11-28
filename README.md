# Quip Night

A private, local-multiplayer party game built for the living-room TV and phones — powered by **Vite + React + TypeScript**, **Firebase Realtime Database**, **Firebase Anonymous Auth**, **Firebase Hosting**, **Gemini 2.5 Flash TTS**, and a sideloadable **Chromecast / Android TV APK**.

Throw the stage up on your TV (or Chromecast), have 3 to 8 friends scan the QR code on their phones, and battle head-to-head with your funniest answers — no accounts, no app installs on phones, and no room codes to type.

---

## Screenshots (Live on Chromecast with Google TV)

### TV Lobby — Players Joined, Pinned Start Button & AI Host Controls
![Quip Night TV Lobby with Players](docs/screenshots/tv-lobby-players.png)

### TV Lobby — Zero-Scroll 16:9 Layout & QR Join
![Quip Night TV Lobby Ready](docs/screenshots/tv-lobby-ready.png)

---

## How It Works

### Two-Screen Experience
- **TV / Host Stage (`/host`)**: Designed as a 100% zero-scroll 16:9 living-room TV stage. Displays the join QR code, live player roster (fixed 4×2 grid for up to 8 players), prompt rating/timer controls, dramatic one-at-a-time answer reveals, triggered **Host Quip** comeback speech bubbles, animated vote bars, confetti **SWEEP!** celebrations, and animated rank changes on the scoreboard.
- **Phone Controller (`/play`)**: Dead-simple, one-action-per-screen mobile web app tuned for iPhone Safari and Android Chrome. Players enter their name and jump straight in — no accounts, no installs, no room codes. Extra joiners after the game starts (or beyond 8 players) automatically join as **Audience** and vote on every matchup.

### Game Flow (Hands-Free on TV)
Once you click **▶ Start Quip Night!**, the entire game runs hands-free with auto-advance countdowns (while still letting the host pause, skip, kick, or end the game at any time):

```
LOBBY
  └─▶ ROUND 1: ANSWERING (90s, 2 prompts per player)
        └─▶ REVEAL (one matchup at a time: SHOW_ANSWERS → VOTING 20s → RESULTS → auto-advance)
              └─▶ SCOREBOARD (animated rank changes → auto-advance)
                    └─▶ ROUND 2: DOUBLE POINTS (same flow, 2,000 pts/matchup, avoids Round 1 pairings)
                          └─▶ SCOREBOARD → FINAL ROUND (1 prompt for everyone, 3 votes each @ 300 pts/vote)
                                └─▶ GAME OVER (Champion coronation + confetti!)
```

### Pairing & Scoring Rules
- **Rotation Pairing (`N = 3..8`)**: `N` players receive `N` prompts; every prompt goes to exactly 2 distinct players and every player answers exactly 2 distinct prompts. No two players face each other twice in the same round, and for `N ≥ 5` (including odd counts `5` and `7`), Round 2 deterministically avoids repeating Round 1 pairings.
- **Head-to-Head Scoring**:
  - **Round 1**: `1,000` pts per matchup split by vote share.
  - **Round 2**: `2,000` pts per matchup split by vote share.
  - **SWEEP Bonus**: Getting 100% of votes with at least 2 voters awards **+250 bonus pts** + a full-screen **SWEEP!** confetti burst.
- **Final Round**: One prompt for everyone. Every player and audience member gets **3 votes** to spread or stack across answers (excluding their own), worth **300 pts per vote**.
- **Host Comebacks**: When an answer contains a prompt's trigger word (whole-word, case-insensitive, punctuation-trimmed — so `"Die"` never fires on `"Diet"` and `"1%"` still matches), a **Host Quip** speech bubble pops onto the TV and is delivered aloud.

---

## Key Features

- **Enthusiastic AI Host Voice (Gemini 2.5 Flash TTS)**:
  - Uses `gemini-2.5-flash-preview-tts` with tone-directed comedy game-show host prompts (`hype`, `quip`, `dramatic`, `normal`) decoded directly to Web Audio PCM for crisp TV playback.
  - Choose between 4 host personas right in the TV top bar: **✨ Puck (Upbeat Host)**, **✨ Fenrir (Hype Announcer)**, **✨ Kore (Sassy Host)**, and **✨ Charon (Smooth MC)**.
  - Paired with zero-dependency Web Audio API game-show SFX (join pops, round fanfares, reveal slams, comeback zings, countdown ticks, sweep arpeggios, and champion fanfare).
  - Automatically falls back to native Chromecast `AndroidTTS` or browser Web Speech API if no Gemini API key is configured or if offline.
- **Live Theme Toggle (Neon UI ⇄ Claude UI)**:
  - Toggle between **🎨 Neon UI** (midnight plum, rounded `Fredoka` display, glowing gradients) and **🎬 Claude UI** (late-night comedy-club marquee with condensed uppercase `Archivo`, `JetBrains Mono` labels, and warm cream paper answer cards).
  - Synced via Firebase so switching on the TV updates every connected phone in real time.
- **Phone-Lock & iOS Safari Resilience**:
  - Persists player session and in-progress answer drafts in `localStorage` so locking an iPhone or reloading Safari mid-answer restores your seat, score, answers, and typed draft.
  - Uses Firebase `onDisconnect` + `visibilitychange` / `pageshow` / `online` wake hooks to reconnect cleanly, shows a live *"Reconnecting..."* banner while offline, and keeps phone screens awake via the Screen Wake Lock API.
  - IME-safe Enter-to-submit (`isComposing || keyCode === 229`), `touch-action: manipulation` on vote buttons, and safe-area padding for notched iPhones.

---

## Architecture & Security

### Server-Authoritative RTDB Schema (`/rooms/{code}`)
- `hostUid`, `createdAt`, `settings`, `state`, `assignments`, `matchups`, `finalRound`, `usedPromptIds`: **Host-only writes** enforced by [database.rules.json](database.rules.json).
- `players/{uid}`: Players can only create/update their own presence and cannot tamper with `score`, `prevScore`, `role`, or `kicked`.
- `answers/{round}/{promptId}/{uid}`: Players can only read/write their own assigned prompts during the active answering window.
- `votes/{round}/{matchupIndex}/{uid}` & `finalVotes/{uid}`: Strictly enforces **one vote per voter** (`!data.exists()`), blocks authors from voting on their own matchup, and caps Final Round ballots at 3 non-self votes.
- **Auto-Expiration**: Rooms older than 6 hours are ignored by clients and can be reclaimed by a new host.

### Project Layout
```
src/
  components/host/   # HostLobby, HostAnswering, HostReveal, HostScoreboard, HostFinalRound, HostGameOver
  data/prompts.json  # 427 curated prompts (family / spicy / unhinged) with comeback triggers
  hooks/             # useSpeech (Gemini + AndroidTTS + Web Speech), useServerCountdown, useAutoAdvance, useWakeLock
  lib/               # firebase, roomService, pairing, scoring, triggers, geminiTts, soundEffects, hostLines, storage
  pages/             # LandingPage (/), HostPage (/host), PlayPage (/play)
  styles/theme.css   # Zero-scroll 16:9 TV layout + Neon UI & Claude UI themes
android-tv/          # Chromecast / Android TV WebView wrapper with Leanback banner & AndroidTTS bridge
tests/rules/         # Firebase RTDB Security Rules emulator test suite
```

---

## Chromecast / Android TV App (`android-tv/`)

The `android-tv/` folder wraps the live Firebase Hosting stage (`https://quip-night-aura.web.app/host?tv=1`) in a fullscreen, hardware-accelerated Android TV app with:
- Custom Leanback TV launcher banner & icon (`tv_banner.xml`, `ic_launcher.xml`)
- `FLAG_KEEP_SCREEN_ON` + locked `textZoom(100)` for crisp 16:9 TV scaling
- Native `com.google.android.tts` JavaScript bridge (`window.AndroidTTS`)
- Full Chromecast remote D-pad + Select + Back button support

### Updating the Chromecast App
Because the APK loads the live Firebase Hosting URL with `no-cache` SPA headers, **normal web, UI, audio, and prompt updates apply to your TV automatically** — no APK rebuild or reinstall needed:
```bash
npm run build
npx firebase-tools deploy --only hosting
```

### Rebuilding & Sideloading the APK (only if `android-tv/` native code changes)
```bash
npm run build
mkdir -p android-tv/app/src/main/assets && cp -R dist/* android-tv/app/src/main/assets/
cd android-tv && ./gradlew assembleRelease
adb connect <chromecast-ip>:<port>
adb install -r app/build/outputs/apk/release/app-release.apk
```
*(Or trigger `.github/workflows/build-apk.yml` in GitHub Actions to build `quip-night-tv.apk` in the cloud.)*

---

## Local Development (Firebase Emulators)

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create `.env.local` from the template:
   ```bash
   cp .env.example .env.local
   ```
   - Set `VITE_USE_EMULATORS=true` for local emulators, or fill in your Firebase web config and set `VITE_USE_EMULATORS=false` for live Firebase.
   - *(Optional)* Add `VITE_GEMINI_API_KEY=...` (free key from [Google AI Studio](https://aistudio.google.com/apikey)) to enable the Gemini 2.5 Flash AI host voice.

3. Start Firebase Emulators (Auth `:9099`, Realtime Database `:9000`, Emulator UI `:4000`):
   ```bash
   npx firebase-tools emulators:start --only auth,database
   ```

4. Start Vite (use `--host` to test from phones on the same Wi-Fi):
   ```bash
   npm run dev -- --host
   ```

---

## Running Tests

### Unit Tests (Vitest)
Covers rotation pairing (`N = 3..8`, odd-player guarantees, zero Round 1/Round 2 overlap for `N ≥ 5`), scoring (Round 1/2 splits, +250 SWEEP bonus with ≥2 voters, Final Round 300 pts/vote), whole-word trigger matching, and phone-lock session/draft recovery:
```bash
npm test
```

### Firebase Security Rules Emulator Tests
Requires Java 17+ and the Firebase RTDB emulator:
```bash
npx firebase-tools emulators:exec --only database "npm run test:rules"
```

---

## Deploying to Firebase Hosting

1. Enable **Anonymous Authentication** and **Realtime Database** in the Firebase Console.
2. Configure `.env.local` with your Firebase web config and `VITE_USE_EMULATORS=false`.
3. Build and deploy:
   ```bash
   npm run build
   npx firebase-tools deploy --only database,hosting
   ```

---

## Adding or Editing Prompts

Prompts live in `src/data/prompts.json`:

```json
{
  "id": "p428",
  "text": "The worst thing to whisper during a moment of silence: \"____\"",
  "rating": "family",
  "needsReference": false,
  "triggers": [
    {
      "words": ["fart", "toot"],
      "comeback": "Classic bathroom humor. Bold strategy in a quiet room."
    }
  ]
}
```

- **`id`**: Unique stable ID (tracked per room and in host `localStorage` so prompts don't repeat across games until the pool is exhausted).
- **`text`**: Prompt text shown on TV and phones (`____` marks blanks; spoken aloud as `"blank"`).
- **`rating`**: `"family"`, `"spicy"`, or `"unhinged"` (host toggles allowed ratings in the lobby; defaults to `family` + `spicy`).
- **`needsReference`**: `true` if the prompt depends on a pop-culture or historical reference.
- **`triggers`**: Optional `{ words, comeback }` array for whole-word, case-insensitive Host Quip comebacks.

---

## Pre-Party QA Checklist

1. **Phone-lock reconnect**: Join `/play`, start Round 1, type half an answer, lock the phone for 20s, then unlock — confirm the player reconnects automatically with their draft intact.
2. **Odd-player pairing (`3`, `5`, `7`)**: Run `npm test` and do a 3-player or 5-player dry run to confirm every player gets 2 prompts and never sees their own matchup during voting.
3. **iPhone Safari check**: Scan the TV QR code from an iPhone camera — confirm no viewport auto-zoom on inputs, comfortable tap targets above the home bar, and clean lock/unlock recovery.
