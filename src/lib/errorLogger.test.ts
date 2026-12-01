import { describe, it, expect } from 'vitest';
import { diagnoseError } from './errorLogger';
import type { RoomData } from '../types/game';

function makeRoom(overrides?: Partial<RoomData>): RoomData {
  return {
    hostUid: 'host-1',
    createdAt: Date.now(),
    settings: {
      allowedRatings: { family: true, spicy: true, unhinged: false },
      answerTimeSec: 90,
      voteTimeSec: 20,
      finalAnswerTimeSec: 90,
      finalVoteTimeSec: 30,
      useSafetyQuips: true,
    },
    state: {
      phase: 'REVEAL',
      round: 1,
      revealIndex: 0,
      revealStep: 'VOTING',
      finalStep: 'ANSWERING',
      deadlineAt: Date.now() + 15000,
      paused: false,
      pausedRemainingMs: null,
      answerRevealCount: 2,
    },
    players: {
      p1: {
        id: 'p1',
        name: 'Alice',
        avatarColor: '#ff3d8b',
        role: 'player',
        connected: true,
        joinedAt: 1,
        score: 0,
        prevScore: 0,
      },
      p2: {
        id: 'p2',
        name: 'Bob',
        avatarColor: '#00e0ff',
        role: 'player',
        connected: true,
        joinedAt: 2,
        score: 0,
        prevScore: 0,
      },
      p3: {
        id: 'p3',
        name: 'Cara',
        avatarColor: '#ffc42e',
        role: 'player',
        connected: true,
        joinedAt: 3,
        score: 0,
        prevScore: 0,
      },
    },
    matchups: {
      '1': [
        {
          promptId: 'p001',
          promptText: 'Test prompt',
          authorA: 'p1',
          authorB: 'p2',
          answerA: 'A',
          answerB: 'B',
          comebackA: null,
          comebackB: null,
          votesA: 0,
          votesB: 0,
          pointsA: 0,
          pointsB: 0,
          sweepWinner: null,
        },
      ],
    },
    ...overrides,
  };
}

describe('diagnoseError', () => {
  it('identifies author self-vote PERMISSION_DENIED', () => {
    const res = diagnoseError({
      action: 'submitMatchupVote',
      error: new Error('PERMISSION_DENIED: Permission denied'),
      uid: 'p1',
      room: makeRoom(),
    });
    expect(res.errorCode).toBe('PERMISSION_DENIED');
    expect(res.diagnosis).toMatch(/Author attempted to vote on their own matchup/);
  });

  it('identifies duplicate vote PERMISSION_DENIED', () => {
    const room = makeRoom({
      votes: {
        '1': {
          '0': {
            p3: { choice: 'A', votedAt: 10 },
          },
        },
      },
    });
    const res = diagnoseError({
      action: 'submitMatchupVote',
      error: new Error('PERMISSION_DENIED'),
      uid: 'p3',
      room,
    });
    expect(res.errorCode).toBe('PERMISSION_DENIED');
    expect(res.diagnosis).toMatch(/Duplicate vote attempt/);
  });

  it('identifies answering window closed PERMISSION_DENIED', () => {
    const res = diagnoseError({
      action: 'submitAnswer',
      error: new Error('PERMISSION_DENIED'),
      uid: 'p1',
      room: makeRoom(),
    });
    expect(res.errorCode).toBe('PERMISSION_DENIED');
    expect(res.diagnosis).toMatch(/Answering window closed/);
  });

  it('identifies non-host state write PERMISSION_DENIED', () => {
    const res = diagnoseError({
      action: 'host:startGame',
      error: new Error('PERMISSION_DENIED'),
      uid: 'p1',
      room: makeRoom(),
    });
    expect(res.errorCode).toBe('PERMISSION_DENIED');
    expect(res.diagnosis).toMatch(/Non-host uid/);
  });
});
