import type { FinalVoteBallot, MatchupVote } from '../types/game';

export const ROUND_BASE_POINTS: Record<number, number> = {
  1: 1000,
  2: 2000,
};

export const SWEEP_BONUS_POINTS = 250;
export const SWEEP_MIN_VOTERS = 2;
export const FINAL_ROUND_POINTS_PER_VOTE = 300;
export const FINAL_ROUND_MAX_VOTES_PER_VOTER = 3;

export interface MatchupScoreResult {
  votesA: number;
  votesB: number;
  totalVotes: number;
  pointsA: number;
  pointsB: number;
  sweepWinner: 'A' | 'B' | null;
}

/**
 * Computes score for a head-to-head matchup:
 * - Base pool: 1000 pts in Round 1, 2000 pts in Round 2.
 * - Split by vote share (rounded to nearest integer).
 * - If one answer gets 100% of votes with at least 2 voters: +250 sweep bonus.
 */
export function scoreMatchup(
  round: number,
  votes: Record<string, MatchupVote> | null | undefined,
  authorA: string,
  authorB: string
): MatchupScoreResult {
  let votesA = 0;
  let votesB = 0;

  if (votes) {
    for (const [voterId, vote] of Object.entries(votes)) {
      if (voterId === authorA || voterId === authorB) continue;
      if (vote.choice === 'A') votesA++;
      else if (vote.choice === 'B') votesB++;
    }
  }

  const totalVotes = votesA + votesB;
  if (totalVotes === 0) {
    return {
      votesA: 0,
      votesB: 0,
      totalVotes: 0,
      pointsA: 0,
      pointsB: 0,
      sweepWinner: null,
    };
  }

  const basePool = ROUND_BASE_POINTS[round] ?? 1000;
  let pointsA = Math.round((basePool * votesA) / totalVotes);
  let pointsB = Math.round((basePool * votesB) / totalVotes);
  let sweepWinner: 'A' | 'B' | null = null;

  if (totalVotes >= SWEEP_MIN_VOTERS) {
    if (votesA === totalVotes) {
      sweepWinner = 'A';
      pointsA += SWEEP_BONUS_POINTS;
    } else if (votesB === totalVotes) {
      sweepWinner = 'B';
      pointsB += SWEEP_BONUS_POINTS;
    }
  }

  return {
    votesA,
    votesB,
    totalVotes,
    pointsA,
    pointsB,
    sweepWinner,
  };
}

export interface FinalScoreEntry {
  votes: number;
  points: number;
}

/**
 * Computes Final Round scores:
 * - Each voter gets up to 3 votes to spread across answers (not their own).
 * - 300 points per vote received.
 */
export function scoreFinalRound(
  playerIds: readonly string[],
  finalVotes: Record<string, FinalVoteBallot> | null | undefined
): Record<string, FinalScoreEntry> {
  const validTargets = new Set(playerIds);
  const results: Record<string, FinalScoreEntry> = {};
  for (const id of playerIds) {
    results[id] = { votes: 0, points: 0 };
  }

  if (!finalVotes) return results;

  for (const [voterId, ballot] of Object.entries(finalVotes)) {
    if (!ballot?.votes) continue;
    const slots = ['0', '1', '2'];
    let cast = 0;
    for (const slot of slots) {
      if (cast >= FINAL_ROUND_MAX_VOTES_PER_VOTER) break;
      const targetId = ballot.votes[slot];
      if (!targetId || targetId === voterId || !validTargets.has(targetId)) continue;
      results[targetId].votes += 1;
      results[targetId].points += FINAL_ROUND_POINTS_PER_VOTE;
      cast++;
    }
  }

  return results;
}
