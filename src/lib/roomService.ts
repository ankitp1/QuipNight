import {
  ref,
  get,
  set,
  update,
  onValue,
  onDisconnect,
  goOnline,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/database';
import { db, getEstimatedServerNow } from './firebase';
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  ROOM_TTL_MS,
  type MatchupRecord,
  type PlayerRecord,
  type RoomData,
  type RoomSettings,
} from '../types/game';
import {
  DEFAULT_ROOM_CODE,
  normalizeRoomCode,
  pickAvatarColor,
} from './roomCode';
import { extractPairKeys, generateRoundPairings } from './pairing';
import {
  addHostLocalUsedPromptIds,
  clearHostLocalUsedPromptIds,
  getHostLocalUsedPromptIds,
  getPromptById,
  getTimeoutFallbackAnswer,
  selectPrompts,
} from './prompts';
import { matchTriggerComeback } from './triggers';
import { scoreFinalRound, scoreMatchup } from './scoring';

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  allowedRatings: {
    family: true,
    spicy: true,
    unhinged: false,
  },
  answerTimeSec: 90,
  voteTimeSec: 20,
  finalAnswerTimeSec: 90,
  finalVoteTimeSec: 30,
  useSafetyQuips: true,
  theme: 'neon',
};

export function isRoomExpired(room: RoomData | null | undefined, nowMs = getEstimatedServerNow()): boolean {
  if (!room || typeof room.createdAt !== 'number') return true;
  return nowMs - room.createdAt > ROOM_TTL_MS;
}

export function getActivePlayers(room: RoomData | null | undefined): PlayerRecord[] {
  if (!room?.players) return [];
  return Object.values(room.players)
    .filter((p) => p.role === 'player' && !p.kicked)
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

export function getAudienceMembers(room: RoomData | null | undefined): PlayerRecord[] {
  if (!room?.players) return [];
  return Object.values(room.players)
    .filter((p) => p.role === 'audience' && !p.kicked)
    .sort((a, b) => a.joinedAt - b.joinedAt);
}

export async function createRoom(
  hostUid: string,
  settings: RoomSettings = DEFAULT_ROOM_SETTINGS,
  fixedCode: string = DEFAULT_ROOM_CODE
): Promise<string> {
  const code = normalizeRoomCode(fixedCode) || DEFAULT_ROOM_CODE;
  const roomRef = ref(db, `rooms/${code}`);
  const initialRoom = {
    hostUid,
    createdAt: serverTimestamp(),
    settings,
    state: {
      phase: 'LOBBY',
      round: 0,
      revealIndex: 0,
      revealStep: 'SHOW_ANSWERS',
      finalStep: 'ANSWERING',
      deadlineAt: null,
      paused: false,
      pausedRemainingMs: null,
      answerRevealCount: 0,
    },
  };
  await set(roomRef, initialRoom);
  return code;
}

export function subscribeRoom(
  code: string,
  callback: (room: RoomData | null) => void
): Unsubscribe {
  const normalized = normalizeRoomCode(code) || DEFAULT_ROOM_CODE;
  const roomRef = ref(db, `rooms/${normalized}`);
  return onValue(roomRef, (snap) => {
    const val = snap.val() as RoomData | null;
    if (!val || isRoomExpired(val)) {
      callback(null);
      return;
    }
    callback(val);
  });
}

export async function joinRoomAsPlayer(
  rawCode: string,
  uid: string,
  rawName: string
): Promise<{ code: string; role: 'player' | 'audience'; rejoined: boolean }> {
  const code = normalizeRoomCode(rawCode || DEFAULT_ROOM_CODE) || DEFAULT_ROOM_CODE;
  const name = rawName.trim().slice(0, 24);
  if (!name) {
    throw new Error('Enter your name to join.');
  }

  const roomRef = ref(db, `rooms/${code}`);
  const snap = await get(roomRef);
  const room = snap.val() as RoomData | null;

  if (!room || isRoomExpired(room)) {
    throw new Error('No active game found yet. Ask the host to open the Host screen first!');
  }

  const existingPlayer = room.players?.[uid];
  if (existingPlayer) {
    if (existingPlayer.kicked) {
      throw new Error('You were removed from this game by the host.');
    }
    // Rejoin existing player seamlessly with score & answers intact
    await update(ref(db, `rooms/${code}/players/${uid}`), {
      connected: true,
      name: existingPlayer.name || name,
    });
    return { code, role: existingPlayer.role, rejoined: true };
  }

  const activePlayers = getActivePlayers(room);
  const isLobby = room.state.phase === 'LOBBY';
  const role: 'player' | 'audience' =
    isLobby && activePlayers.length < MAX_PLAYERS ? 'player' : 'audience';

  const playerRecord: PlayerRecord = {
    id: uid,
    name,
    avatarColor: pickAvatarColor(Object.keys(room.players ?? {}).length),
    role,
    connected: true,
    joinedAt: Date.now(),
    score: 0,
    prevScore: 0,
  };

  await set(ref(db, `rooms/${code}/players/${uid}`), playerRecord);
  return { code, role, rejoined: false };
}

/**
 * Keeps /rooms/{code}/players/{uid}/connected synced with Firebase presence,
 * registers onDisconnect().set(false) on every reconnect, and nudges Firebase
 * back online when an iOS/Android phone unlocks (visibilitychange / pageshow / online).
 */
export function attachPlayerPresence(
  code: string,
  uid: string,
  onConnectionChange?: (connected: boolean) => void
): Unsubscribe {
  const connectedInfoRef = ref(db, '.info/connected');
  const playerConnectedRef = ref(db, `rooms/${code}/players/${uid}/connected`);

  const markOnline = () => {
    onDisconnect(playerConnectedRef)
      .set(false)
      .then(() => set(playerConnectedRef, true))
      .catch(() => {
        // Ignore if player was kicked or room removed
      });
  };

  const unsubConnected = onValue(connectedInfoRef, (snap) => {
    const isOnline = snap.val() === true;
    onConnectionChange?.(isOnline);
    if (isOnline) {
      markOnline();
    }
  });

  const handleWake = () => {
    if (document.visibilityState === 'visible') {
      goOnline(db);
      markOnline();
    }
  };

  const handleOnline = () => {
    goOnline(db);
    markOnline();
  };

  document.addEventListener('visibilitychange', handleWake);
  window.addEventListener('pageshow', handleWake);
  window.addEventListener('online', handleOnline);

  return () => {
    unsubConnected();
    document.removeEventListener('visibilitychange', handleWake);
    window.removeEventListener('pageshow', handleWake);
    window.removeEventListener('online', handleOnline);
  };
}

export async function updateRoomSettings(code: string, settings: RoomSettings): Promise<void> {
  await set(ref(db, `rooms/${code}/settings`), settings);
}

export async function kickPlayer(code: string, playerId: string): Promise<void> {
  await update(ref(db, `rooms/${code}/players/${playerId}`), {
    kicked: true,
    connected: false,
  });
}

async function startRegularRound(code: string, room: RoomData, round: 1 | 2): Promise<void> {
  const players = getActivePlayers(room);
  if (players.length < MIN_PLAYERS) {
    throw new Error(`Need at least ${MIN_PLAYERS} players to start.`);
  }

  const roomUsed = new Set(Object.keys(room.usedPromptIds ?? {}));
  const localUsed = new Set(getHostLocalUsedPromptIds());
  const { selected, poolReset } = selectPrompts(
    players.length,
    room.settings.allowedRatings,
    roomUsed,
    localUsed
  );

  if (poolReset) {
    clearHostLocalUsedPromptIds();
  }
  addHostLocalUsedPromptIds(selected.map((p) => p.id));

  const previousPairs =
    round === 2 && room.matchups?.['1']
      ? extractPairKeys(room.matchups['1'])
      : undefined;

  const { matchups, assignments } = generateRoundPairings(
    players.map((p) => p.id),
    selected,
    { previousPairs }
  );

  const assignmentMap: Record<string, Record<string, boolean>> = {};
  for (const [pid, promptIds] of Object.entries(assignments)) {
    assignmentMap[pid] = {};
    for (const promptId of promptIds) {
      assignmentMap[pid][promptId] = true;
    }
  }

  const matchupRecords: MatchupRecord[] = matchups.map((m) => ({
    ...m,
    answerA: null,
    answerB: null,
    comebackA: null,
    comebackB: null,
    votesA: 0,
    votesB: 0,
    pointsA: 0,
    pointsB: 0,
    sweepWinner: null,
  }));

  const usedUpdates: Record<string, unknown> = {};
  for (const p of selected) {
    usedUpdates[`usedPromptIds/${p.id}`] = true;
  }

  const deadlineAt = getEstimatedServerNow() + room.settings.answerTimeSec * 1000;

  await update(ref(db, `rooms/${code}`), {
    ...usedUpdates,
    [`assignments/${round}`]: assignmentMap,
    [`matchups/${round}`]: matchupRecords,
    extensionRequests: null,
    state: {
      phase: 'ANSWERING',
      round,
      revealIndex: 0,
      revealStep: 'SHOW_ANSWERS',
      finalStep: 'ANSWERING',
      deadlineAt,
      paused: false,
      pausedRemainingMs: null,
      answerRevealCount: 0,
      awaitingCheckIn: false,
      graceUsed: false,
    },
  });
}

export async function startGame(code: string, room: RoomData): Promise<void> {
  await startRegularRound(code, room, 1);
}

export async function beginRevealPhase(code: string, fallbackRoom: RoomData): Promise<void> {
  // Always read the freshest room snapshot from RTDB so no recently submitted answers are ever missed
  const freshSnap = await get(ref(db, `rooms/${code}`));
  const room = (freshSnap.val() as RoomData | null) ?? fallbackRoom;

  const round = room.state.round;
  const rawMatchups = room.matchups?.[String(round)] ?? [];
  const roundAnswers = room.answers?.[String(round)] ?? {};

  const populatedMatchups: MatchupRecord[] = rawMatchups.map((m) => {
    const prompt = getPromptById(m.promptId);
    const subA = roundAnswers[m.promptId]?.[m.authorA]?.text?.trim();
    const subB = roundAnswers[m.promptId]?.[m.authorB]?.text?.trim();

    const answerA = subA || getTimeoutFallbackAnswer(room.settings.useSafetyQuips);
    const answerB = subB || getTimeoutFallbackAnswer(room.settings.useSafetyQuips);

    const comebackA = subA ? matchTriggerComeback(answerA, prompt?.triggers) : null;
    const comebackB = subB ? matchTriggerComeback(answerB, prompt?.triggers) : null;

    return {
      ...m,
      answerA,
      answerB,
      comebackA,
      comebackB,
    };
  });

  await update(ref(db, `rooms/${code}`), {
    [`matchups/${round}`]: populatedMatchups,
    state: {
      ...room.state,
      phase: 'REVEAL',
      revealIndex: 0,
      revealStep: 'SHOW_ANSWERS',
      deadlineAt: null,
      paused: false,
      pausedRemainingMs: null,
      answerRevealCount: 0,
    },
  });
}

export async function setAnswerRevealCount(code: string, count: number): Promise<void> {
  await update(ref(db, `rooms/${code}/state`), {
    answerRevealCount: count,
  });
}

export async function startMatchupVoting(code: string, room: RoomData): Promise<void> {
  const deadlineAt = getEstimatedServerNow() + room.settings.voteTimeSec * 1000;
  await update(ref(db, `rooms/${code}`), {
    extensionRequests: null,
    'state/revealStep': 'VOTING',
    'state/answerRevealCount': 2,
    'state/deadlineAt': deadlineAt,
    'state/paused': false,
    'state/pausedRemainingMs': null,
    'state/awaitingCheckIn': false,
    'state/graceUsed': false,
  });
}

export async function finishMatchupVoting(code: string, fallbackRoom: RoomData): Promise<void> {
  const freshSnap = await get(ref(db, `rooms/${code}`));
  const room = (freshSnap.val() as RoomData | null) ?? fallbackRoom;

  const round = room.state.round;
  const idx = room.state.revealIndex;
  const matchup = room.matchups?.[String(round)]?.[idx];
  if (!matchup) return;

  const votes = room.votes?.[String(round)]?.[String(idx)];
  const scored = scoreMatchup(round, votes, matchup.authorA, matchup.authorB);

  const updates: Record<string, unknown> = {
    [`matchups/${round}/${idx}/votesA`]: scored.votesA,
    [`matchups/${round}/${idx}/votesB`]: scored.votesB,
    [`matchups/${round}/${idx}/pointsA`]: scored.pointsA,
    [`matchups/${round}/${idx}/pointsB`]: scored.pointsB,
    [`matchups/${round}/${idx}/sweepWinner`]: scored.sweepWinner,
    'state/revealStep': 'RESULTS',
    'state/deadlineAt': null,
    'state/paused': false,
    'state/pausedRemainingMs': null,
  };

  const playerA = room.players?.[matchup.authorA];
  const playerB = room.players?.[matchup.authorB];
  if (playerA) {
    updates[`players/${matchup.authorA}/prevScore`] = playerA.score;
    updates[`players/${matchup.authorA}/score`] = playerA.score + scored.pointsA;
  }
  if (playerB) {
    updates[`players/${matchup.authorB}/prevScore`] = playerB.score;
    updates[`players/${matchup.authorB}/score`] = playerB.score + scored.pointsB;
  }

  await update(ref(db, `rooms/${code}`), updates);
}

export async function advanceAfterMatchupResults(code: string, room: RoomData): Promise<void> {
  const round = room.state.round;
  const matchups = room.matchups?.[String(round)] ?? [];
  const nextIndex = room.state.revealIndex + 1;

  if (nextIndex < matchups.length) {
    await update(ref(db, `rooms/${code}/state`), {
      revealIndex: nextIndex,
      revealStep: 'SHOW_ANSWERS',
      answerRevealCount: 0,
      deadlineAt: null,
      paused: false,
      pausedRemainingMs: null,
    });
  } else {
    await update(ref(db, `rooms/${code}/state`), {
      phase: 'SCOREBOARD',
      deadlineAt: null,
      paused: false,
      pausedRemainingMs: null,
    });
  }
}

export async function advanceFromScoreboard(code: string, room: RoomData): Promise<void> {
  if (room.state.round === 1) {
    await startRegularRound(code, room, 2);
    return;
  }
  await startFinalRound(code, room);
}

async function startFinalRound(code: string, room: RoomData): Promise<void> {
  const roomUsed = new Set(Object.keys(room.usedPromptIds ?? {}));
  const localUsed = new Set(getHostLocalUsedPromptIds());
  const { selected, poolReset } = selectPrompts(
    1,
    room.settings.allowedRatings,
    roomUsed,
    localUsed
  );
  if (poolReset) clearHostLocalUsedPromptIds();
  const prompt = selected[0];
  addHostLocalUsedPromptIds([prompt.id]);

  const deadlineAt = getEstimatedServerNow() + room.settings.finalAnswerTimeSec * 1000;

  await update(ref(db, `rooms/${code}`), {
    [`usedPromptIds/${prompt.id}`]: true,
    finalRound: {
      promptId: prompt.id,
      promptText: prompt.text,
      authorOrder: [],
      answers: {},
    },
    finalVotes: null,
    state: {
      phase: 'FINAL_ROUND',
      round: 3,
      revealIndex: 0,
      revealStep: 'SHOW_ANSWERS',
      finalStep: 'ANSWERING',
      deadlineAt,
      paused: false,
      pausedRemainingMs: null,
      answerRevealCount: 0,
    },
  });
}

export async function beginFinalReveal(code: string, fallbackRoom: RoomData): Promise<void> {
  const freshSnap = await get(ref(db, `rooms/${code}`));
  const room = (freshSnap.val() as RoomData | null) ?? fallbackRoom;
  if (!room.finalRound) return;
  const players = getActivePlayers(room);
  const prompt = getPromptById(room.finalRound.promptId);
  const finalSubmissions = room.answers?.['3']?.[room.finalRound.promptId] ?? {};

  const answersMap: Record<string, { text: string; comeback: string | null }> = {};
  const authorIds = players.map((p) => p.id);

  // Shuffle anonymous display order
  for (let i = authorIds.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [authorIds[i], authorIds[j]] = [authorIds[j], authorIds[i]];
  }

  for (const pid of authorIds) {
    const sub = finalSubmissions[pid]?.text?.trim();
    const text = sub || getTimeoutFallbackAnswer(room.settings.useSafetyQuips);
    const comeback = sub ? matchTriggerComeback(text, prompt?.triggers) : null;
    answersMap[pid] = { text, comeback };
  }

  await update(ref(db, `rooms/${code}`), {
    'finalRound/authorOrder': authorIds,
    'finalRound/answers': answersMap,
    'state/finalStep': 'SHOW_ANSWERS',
    'state/deadlineAt': null,
    'state/paused': false,
    'state/pausedRemainingMs': null,
  });
}

export async function startFinalVoting(code: string, room: RoomData): Promise<void> {
  const deadlineAt = getEstimatedServerNow() + room.settings.finalVoteTimeSec * 1000;
  await update(ref(db, `rooms/${code}/state`), {
    finalStep: 'VOTING',
    deadlineAt,
    paused: false,
    pausedRemainingMs: null,
  });
}

export async function finishFinalVoting(code: string, fallbackRoom: RoomData): Promise<void> {
  const freshSnap = await get(ref(db, `rooms/${code}`));
  const room = (freshSnap.val() as RoomData | null) ?? fallbackRoom;
  if (!room.finalRound) return;
  const players = getActivePlayers(room);
  const scored = scoreFinalRound(
    players.map((p) => p.id),
    room.finalVotes
  );

  const updates: Record<string, unknown> = {
    'finalRound/results': scored,
    'state/finalStep': 'RESULTS',
    'state/deadlineAt': null,
    'state/paused': false,
    'state/pausedRemainingMs': null,
  };

  for (const p of players) {
    const entry = scored[p.id];
    if (entry) {
      updates[`players/${p.id}/prevScore`] = p.score;
      updates[`players/${p.id}/score`] = p.score + entry.points;
    }
  }

  await update(ref(db, `rooms/${code}`), updates);
}

export async function finishGame(code: string): Promise<void> {
  await update(ref(db, `rooms/${code}/state`), {
    phase: 'GAME_OVER',
    deadlineAt: null,
    paused: false,
    pausedRemainingMs: null,
  });
}

export async function togglePauseTimer(code: string, room: RoomData): Promise<void> {
  const { paused, deadlineAt, pausedRemainingMs } = room.state;
  if (!paused && deadlineAt) {
    const remaining = Math.max(1000, deadlineAt - getEstimatedServerNow());
    await update(ref(db, `rooms/${code}/state`), {
      paused: true,
      pausedRemainingMs: remaining,
      deadlineAt: null,
    });
  } else if (paused && pausedRemainingMs) {
    await update(ref(db, `rooms/${code}/state`), {
      paused: false,
      pausedRemainingMs: null,
      deadlineAt: getEstimatedServerNow() + pausedRemainingMs,
    });
  }
}

export async function submitAnswer(
  code: string,
  round: number,
  promptId: string,
  uid: string,
  text: string
): Promise<void> {
  const trimmed = text.trim().slice(0, 160);
  if (!trimmed) return;
  await set(ref(db, `rooms/${code}/answers/${round}/${promptId}/${uid}`), {
    text: trimmed,
    submittedAt: serverTimestamp(),
  });
}

export async function submitMatchupVote(
  code: string,
  round: number,
  matchupIndex: number,
  uid: string,
  choice: 'A' | 'B'
): Promise<void> {
  await set(ref(db, `rooms/${code}/votes/${round}/${matchupIndex}/${uid}`), {
    choice,
    votedAt: serverTimestamp(),
  });
}

export async function submitFinalVotes(
  code: string,
  uid: string,
  targetUids: string[]
): Promise<void> {
  const votes: Record<string, string> = {};
  targetUids.slice(0, 3).forEach((target, idx) => {
    votes[String(idx)] = target;
  });
  await set(ref(db, `rooms/${code}/finalVotes/${uid}`), {
    votes,
    votedAt: serverTimestamp(),
  });
}

/**
 * Enters a brief "Are you still there?" check-in window before timing out a phase,
 * so slow or distracted players can tap "Still here!" instead of losing their turn.
 */
export async function enterTimeoutCheckIn(code: string, checkInSec = 15): Promise<void> {
  const deadlineAt = getEstimatedServerNow() + checkInSec * 1000;
  await update(ref(db, `rooms/${code}`), {
    extensionRequests: null,
    'state/awaitingCheckIn': true,
    'state/deadlineAt': deadlineAt,
    'state/paused': false,
    'state/pausedRemainingMs': null,
  });
}

/**
 * Grants a one-time +extraSec grace extension after a player confirms they are still there.
 */
export async function grantGraceExtension(code: string, extraSec = 30): Promise<void> {
  const deadlineAt = getEstimatedServerNow() + extraSec * 1000;
  await update(ref(db, `rooms/${code}`), {
    extensionRequests: null,
    'state/awaitingCheckIn': false,
    'state/graceUsed': true,
    'state/deadlineAt': deadlineAt,
    'state/paused': false,
    'state/pausedRemainingMs': null,
  });
}

/**
 * Player phone taps "I'm still here / still typing!" during a timeout check-in.
 */
export async function requestGraceExtension(code: string, uid: string): Promise<void> {
  await set(ref(db, `rooms/${code}/extensionRequests/${uid}`), serverTimestamp());
}
