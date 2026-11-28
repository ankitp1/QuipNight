import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearDraftAnswer,
  clearPlayerSession,
  loadDraftAnswer,
  loadPlayerSession,
  saveDraftAnswer,
  savePlayerSession,
} from './storage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('player session & draft persistence (phone lock recovery)', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
  });

  it('persists and restores player session across tab reload after phone lock', () => {
    savePlayerSession({ roomCode: 'LIVE', playerId: 'uid-123', name: 'Alex' });
    expect(loadPlayerSession()).toEqual({ roomCode: 'LIVE', playerId: 'uid-123', name: 'Alex' });

    clearPlayerSession();
    expect(loadPlayerSession()).toBeNull();
  });

  it('persists and restores in-progress draft answer across phone lock/reload', () => {
    saveDraftAnswer('LIVE', 1, 'p001', 'Halfway through typing a funny');
    expect(loadDraftAnswer('LIVE', 1, 'p001')).toBe('Halfway through typing a funny');
    expect(loadDraftAnswer('LIVE', 1, 'p002')).toBe('');

    clearDraftAnswer('LIVE', 1, 'p001');
    expect(loadDraftAnswer('LIVE', 1, 'p001')).toBe('');
  });
});
