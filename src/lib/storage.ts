const PLAYER_SESSION_KEY = 'quipnight_player_session_v1';
const HOST_SESSION_KEY = 'quipnight_host_session_v1';

export interface SavedPlayerSession {
  roomCode: string;
  playerId: string;
  name: string;
}

export interface SavedHostSession {
  roomCode: string;
}

export function savePlayerSession(session: SavedPlayerSession): void {
  try {
    localStorage.setItem(PLAYER_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage errors
  }
}

export function loadPlayerSession(): SavedPlayerSession | null {
  try {
    const raw = localStorage.getItem(PLAYER_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.roomCode === 'string' &&
      typeof parsed.playerId === 'string' &&
      typeof parsed.name === 'string'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPlayerSession(): void {
  try {
    localStorage.removeItem(PLAYER_SESSION_KEY);
  } catch {
    // Ignore
  }
}

export function saveHostSession(session: SavedHostSession): void {
  try {
    localStorage.setItem(HOST_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore
  }
}

export function loadHostSession(): SavedHostSession | null {
  try {
    const raw = localStorage.getItem(HOST_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.roomCode === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearHostSession(): void {
  try {
    localStorage.removeItem(HOST_SESSION_KEY);
  } catch {
    // Ignore
  }
}

const DRAFT_KEY_PREFIX = 'quipnight_draft_v1_';

export function saveDraftAnswer(roomCode: string, round: number, promptId: string, text: string): void {
  try {
    localStorage.setItem(`${DRAFT_KEY_PREFIX}${roomCode}_${round}_${promptId}`, text);
  } catch {
    // Ignore storage errors
  }
}

export function loadDraftAnswer(roomCode: string, round: number, promptId: string): string {
  try {
    return localStorage.getItem(`${DRAFT_KEY_PREFIX}${roomCode}_${round}_${promptId}`) ?? '';
  } catch {
    return '';
  }
}

export function clearDraftAnswer(roomCode: string, round: number, promptId: string): void {
  try {
    localStorage.removeItem(`${DRAFT_KEY_PREFIX}${roomCode}_${round}_${promptId}`);
  } catch {
    // Ignore
  }
}
