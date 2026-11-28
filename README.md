# Quip Night

A private, local-multiplayer party game built with **Vite + React + TypeScript**, **Firebase Realtime Database**, **Firebase Anonymous Auth**, and **Firebase Hosting**.

- **Host screen (`/host`)**: TV / laptop stage with a QR code (single active room for MVP — no room code to type!), prompts read aloud (Web Speech API), staggered answer reveals, host comeback speech bubbles, live vote bars, animated scoreboard rank changes, and confetti sweeps.
- **Phone controller (`/play`)**: Enter your name and jump straight in — no accounts, no installs, no room code required. Big tap targets, server-synced countdown timer, automatic rejoin + draft recovery via `localStorage`, audience mode for late joiners, and Wake Lock support to keep the screen on.

---

## Prerequisites

- **Node.js 20+**
- **Firebase CLI** (`npm install -g firebase-tools`)
- **Java 17+** (required by the Firebase Realtime Database Emulator for local dev and Security Rules tests)

---

## Local Development (Firebase Emulators)

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create `.env.local` from the example:
   ```bash
   cp .env.example .env.local
   ```
   Ensure `VITE_USE_EMULATORS=true` is set in `.env.local`.

3. Start the Firebase Emulators (Auth on `:9099`, Realtime Database on `:9000`, Emulator UI on `:4000`):
   ```bash
   firebase emulators:start --only auth,database
   ```

4. In a second terminal, start the Vite dev server (use `--host` to test from phones on the same Wi-Fi):
   ```bash
   npm run dev -- --host
   ```

5. Open `http://localhost:5173/host` on your laptop/TV and open `http://<your-local-ip>:5173/play` (or scan the QR code) on phones!

---

## Running Tests

### Unit Tests (Vitest)
Tests rotation pairing (`N = 3..8`, no duplicate pairs in a round, cross-round pair avoidance), scoring (Round 1 / Round 2 vote splits, +250 SWEEP bonus with ≥2 voters, Final Round 300 pts/vote), and whole-word trigger matching:
```bash
npm test
```

### Firebase Security Rules Emulator Tests
Tests that non-hosts cannot modify `/rooms/{code}/state`, players cannot edit others' answers or unassigned prompts, players cannot vote twice or vote on their own matchup, and Final Round ballots cannot self-vote or exceed 3 votes:
```bash
firebase emulators:exec --only database "npm run test:rules"
```
*(Or with the database emulator already running on port `9000`, run `npm run test:rules` directly.)*

---

## Deploying to Firebase Hosting

1. Log in to Firebase and select your project:
   ```bash
   firebase login
   firebase use --add
   ```

2. Enable **Anonymous Authentication** (Authentication → Sign-in method) and **Realtime Database** in the Firebase Console.

3. Configure your production `.env.local` (or `.env.production`) with your Firebase web app config and set:
   ```env
   VITE_USE_EMULATORS=false
   ```

4. Build and deploy Hosting + Realtime Database Security Rules:
   ```bash
   npm run build
   firebase deploy --only database,hosting
   ```

---

## Adding or Editing Prompts

Prompts live in `src/data/prompts.json`. Each entry follows this schema:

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

- **`id`**: Unique stable string ID (used to prevent repeats per room and in host `localStorage`).
- **`text`**: Prompt shown on the host TV and player phones. Use `____` for fill-in-the-blank prompts.
- **`rating`**: `"family"`, `"spicy"`, or `"unhinged"`. Hosts toggle allowed ratings in the lobby (defaults to `family` + `spicy`).
- **`needsReference`**: `true` if the prompt relies on a pop-culture or historical reference.
- **`triggers`**: Optional list of `{ words, comeback }` objects. Matching is whole-word, case-insensitive, strips apostrophes/punctuation, and preserves `%` (so `"1%"` matches, while `"Die"` does not match `"Diet"`). When triggered on reveal, the comeback pops up on the host screen as a **Host Quip** speech bubble and is read aloud if voice is enabled.

---

## Architecture Notes

- **Server-authoritative state machine** at `/rooms/{code}/state`:
  `LOBBY → ANSWERING → REVEAL (SHOW_ANSWERS → VOTING → RESULTS) → SCOREBOARD → Round 2 → FINAL_ROUND → GAME_OVER`.
- **Presence & Rejoin**: Firebase `onDisconnect` marks disconnected players offline (greyed out on the host screen without blocking the game). `localStorage` + persistent Anonymous Auth lets phones reopen the link and resume with their answers and score intact.
- **Room Auto-Expiration**: Rooms record `createdAt: serverTimestamp()`. Rooms older than 6 hours are ignored by clients and can be reclaimed by new hosts in `database.rules.json`.

---

## Pre-Party QA Checklist

Before game night, verify these three real-world scenarios:

1. **Reconnecting after a phone locks**:
   - Join `/play` on a phone, start Round 1, type half an answer, then lock the phone for 15–30 seconds.
   - Verify the Host screen greys the player out (`Offline`) without stalling the game.
   - Unlock the phone: verify the **Reconnecting...** banner clears automatically, the player returns to `Ready`/online on the Host screen, their half-typed draft is still in the box, and submitting/voting works normally.
2. **Odd-player pairing (`3`, `5`, or `7` players)**:
   - Run `npm test` to verify automated odd-player invariants (`N = 3, 5, 7`: 2 prompts per player, 0 duplicate pairs in a round, 0 repeated pairs between Round 1 and Round 2 for `N = 5, 7`, and `N - 2` eligible voters per matchup).
   - Play a quick 3-player or 5-player dry run to confirm every player gets 2 prompts and never sees their own matchup on the voting screen.
3. **iPhone Safari live check**:
   - Scan the Host QR code from an iPhone camera (opens `/play` in Safari).
   - Confirm typing in the name & answer inputs does not auto-zoom the viewport, the submit button stays reachable above the iOS home bar, tapping vote buttons does not trigger double-tap zoom, and locking/unlocking Safari reconnects cleanly.

