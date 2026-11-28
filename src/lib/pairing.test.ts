import { describe, it, expect } from 'vitest';
import { generateRoundPairings, extractPairKeys } from './pairing';
import type { PromptItem } from '../types/game';

function makePrompts(count: number): PromptItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p-${i + 1}`,
    text: `Prompt number ${i + 1}: ____`,
    rating: 'family' as const,
    needsReference: false,
    triggers: [],
  }));
}

function makeSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('generateRoundPairings', () => {
  it('throws when fewer than 3 players', () => {
    expect(() => generateRoundPairings(['p1', 'p2'], makePrompts(2))).toThrow(
      /At least 3 players/
    );
  });

  it('throws when fewer prompts than players', () => {
    expect(() => generateRoundPairings(['p1', 'p2', 'p3'], makePrompts(2))).toThrow(
      /Need at least 3 prompts/
    );
  });

  for (let n = 3; n <= 8; n++) {
    it(`creates valid rotation pairings for N = ${n} players`, () => {
      const players = Array.from({ length: n }, (_, i) => `player-${i + 1}`);
      const prompts = makePrompts(n);
      const result = generateRoundPairings(players, prompts, { rng: makeSeededRng(n * 17) });

      // N matchups for N players
      expect(result.matchups).toHaveLength(n);

      // Track prompt usage, player counts, and unique pairs
      const seenPrompts = new Set<string>();
      const seenPairs = new Set<string>();
      const playerMatchupCounts: Record<string, number> = {};

      for (const m of result.matchups) {
        expect(seenPrompts.has(m.promptId)).toBe(false);
        seenPrompts.add(m.promptId);

        // Distinct authors
        expect(m.authorA).not.toBe(m.authorB);

        // No duplicate player pair in the same round
        const key = m.authorA < m.authorB ? `${m.authorA}|${m.authorB}` : `${m.authorB}|${m.authorA}`;
        expect(seenPairs.has(key)).toBe(false);
        seenPairs.add(key);

        playerMatchupCounts[m.authorA] = (playerMatchupCounts[m.authorA] ?? 0) + 1;
        playerMatchupCounts[m.authorB] = (playerMatchupCounts[m.authorB] ?? 0) + 1;
      }

      // Every player appears in exactly 2 matchups and has exactly 2 distinct assigned prompts
      for (const pid of players) {
        expect(playerMatchupCounts[pid]).toBe(2);
        expect(result.assignments[pid]).toHaveLength(2);
        expect(new Set(result.assignments[pid]).size).toBe(2);
      }
    });
  }

  it('avoids repeating Round 1 pairings in Round 2 when N >= 5', () => {
    const players = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    const r1 = generateRoundPairings(players, makePrompts(6), { rng: makeSeededRng(101) });
    const r1Pairs = extractPairKeys(r1.matchups);

    const r2 = generateRoundPairings(players, makePrompts(6), {
      previousPairs: r1Pairs,
      rng: makeSeededRng(202),
    });
    const r2Pairs = extractPairKeys(r2.matchups);

    let overlap = 0;
    for (const pair of r2Pairs) {
      if (r1Pairs.has(pair)) overlap++;
    }
    expect(overlap).toBe(0);
  });

  for (const oddN of [3, 5, 7]) {
    it(`handles odd-player pairing cleanly for N = ${oddN} across Round 1 and Round 2`, () => {
      const players = Array.from({ length: oddN }, (_, i) => `odd-p${i + 1}`);
      const r1 = generateRoundPairings(players, makePrompts(oddN), {
        rng: makeSeededRng(oddN * 31),
      });
      const r1Pairs = extractPairKeys(r1.matchups);

      // Every matchup has exactly N - 2 eligible non-author player voters
      for (const m of r1.matchups) {
        const eligibleVoters = players.filter((p) => p !== m.authorA && p !== m.authorB);
        expect(eligibleVoters).toHaveLength(oddN - 2);
      }

      const r2 = generateRoundPairings(players, makePrompts(oddN), {
        previousPairs: r1Pairs,
        rng: makeSeededRng(oddN * 97),
      });
      const r2Pairs = extractPairKeys(r2.matchups);

      // For odd N = 5 and 7, Round 2 must have ZERO repeated pairs from Round 1
      if (oddN >= 5) {
        let overlap = 0;
        for (const pair of r2Pairs) {
          if (r1Pairs.has(pair)) overlap++;
        }
        expect(overlap).toBe(0);
      }
    });
  }
});
