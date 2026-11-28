import { describe, it, expect } from 'vitest';
import {
  scoreMatchup,
  scoreFinalRound,
  SWEEP_BONUS_POINTS,
  FINAL_ROUND_POINTS_PER_VOTE,
} from './scoring';

describe('scoreMatchup', () => {
  it('returns 0 points when no votes are cast', () => {
    const res = scoreMatchup(1, {}, 'a1', 'a2');
    expect(res).toEqual({
      votesA: 0,
      votesB: 0,
      totalVotes: 0,
      pointsA: 0,
      pointsB: 0,
      sweepWinner: null,
    });
  });

  it('splits 1000 points in Round 1 by vote share', () => {
    const res = scoreMatchup(
      1,
      {
        v1: { choice: 'A', votedAt: 1 },
        v2: { choice: 'A', votedAt: 2 },
        v3: { choice: 'A', votedAt: 3 },
        v4: { choice: 'B', votedAt: 4 },
      },
      'a1',
      'a2'
    );
    expect(res.votesA).toBe(3);
    expect(res.votesB).toBe(1);
    expect(res.pointsA).toBe(750);
    expect(res.pointsB).toBe(250);
    expect(res.sweepWinner).toBeNull();
  });

  it('splits 2000 points in Round 2 by vote share', () => {
    const res = scoreMatchup(
      2,
      {
        v1: { choice: 'A', votedAt: 1 },
        v2: { choice: 'B', votedAt: 2 },
      },
      'a1',
      'a2'
    );
    expect(res.pointsA).toBe(1000);
    expect(res.pointsB).toBe(1000);
    expect(res.sweepWinner).toBeNull();
  });

  it('awards +250 sweep bonus on 100% vote share with at least 2 voters', () => {
    const res = scoreMatchup(
      1,
      {
        v1: { choice: 'B', votedAt: 1 },
        v2: { choice: 'B', votedAt: 2 },
      },
      'a1',
      'a2'
    );
    expect(res.sweepWinner).toBe('B');
    expect(res.pointsA).toBe(0);
    expect(res.pointsB).toBe(1000 + SWEEP_BONUS_POINTS);
  });

  it('does NOT award sweep bonus with only 1 voter', () => {
    const res = scoreMatchup(
      1,
      {
        v1: { choice: 'A', votedAt: 1 },
      },
      'a1',
      'a2'
    );
    expect(res.sweepWinner).toBeNull();
    expect(res.pointsA).toBe(1000);
    expect(res.pointsB).toBe(0);
  });

  it('ignores votes from the matchup authors themselves', () => {
    const res = scoreMatchup(
      1,
      {
        a1: { choice: 'A', votedAt: 1 },
        a2: { choice: 'B', votedAt: 2 },
        v1: { choice: 'B', votedAt: 3 },
        v2: { choice: 'B', votedAt: 4 },
      },
      'a1',
      'a2'
    );
    expect(res.votesA).toBe(0);
    expect(res.votesB).toBe(2);
    expect(res.sweepWinner).toBe('B');
    expect(res.pointsB).toBe(1250);
  });
});

describe('scoreFinalRound', () => {
  it('awards 300 points per vote and ignores self-votes', () => {
    const players = ['p1', 'p2', 'p3'];
    const res = scoreFinalRound(players, {
      p1: { votes: { '0': 'p2', '1': 'p2', '2': 'p3' }, votedAt: 1 },
      p2: { votes: { '0': 'p1', '1': 'p2', '2': 'p3' }, votedAt: 2 }, // p2 self-vote ignored
      aud1: { votes: { '0': 'p3', '1': 'p3', '2': 'p3' }, votedAt: 3 },
    });

    expect(res.p1).toEqual({ votes: 1, points: 1 * FINAL_ROUND_POINTS_PER_VOTE });
    expect(res.p2).toEqual({ votes: 2, points: 2 * FINAL_ROUND_POINTS_PER_VOTE });
    expect(res.p3).toEqual({ votes: 5, points: 5 * FINAL_ROUND_POINTS_PER_VOTE });
  });
});
