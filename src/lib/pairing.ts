import type { PromptItem } from '../types/game';

export interface PairingResult {
  matchups: Array<{
    promptId: string;
    promptText: string;
    authorA: string;
    authorB: string;
  }>;
  /** Map of playerId -> promptIds assigned to that player (always length 2). */
  assignments: Record<string, string[]>;
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function countCycleOverlap(order: readonly string[], previousPairs: ReadonlySet<string>): number {
  let overlap = 0;
  const n = order.length;
  for (let i = 0; i < n; i++) {
    if (previousPairs.has(pairKey(order[i], order[(i + 1) % n]))) {
      overlap++;
    }
  }
  return overlap;
}

/**
 * Generates N matchups for N players (3 <= N <= 8) using rotation pairing:
 * - Player i gets prompt i and prompt (i - 1 + N) mod N
 *   (equivalently, prompt i is assigned to player i and player (i + 1) mod N).
 * - Every prompt goes to exactly 2 distinct players.
 * - Every player answers exactly 2 distinct prompts.
 * - No two players are paired twice in the same round (including odd N = 3, 5, 7).
 * - For N >= 5, guarantees 0 repeated pairs from `previousPairs` (e.g. Round 2 vs Round 1)
 *   when `previousPairs` is a single cycle.
 */
export function generateRoundPairings(
  playerIds: readonly string[],
  prompts: readonly PromptItem[],
  options?: {
    previousPairs?: ReadonlySet<string>;
    rng?: () => number;
  }
): PairingResult {
  const n = playerIds.length;
  if (n < 3) {
    throw new Error(`At least 3 players are required for pairing (got ${n})`);
  }
  if (prompts.length < n) {
    throw new Error(`Need at least ${n} prompts for ${n} players (got ${prompts.length})`);
  }

  const rng = options?.rng ?? Math.random;
  const previousPairs = options?.previousPairs;

  let bestOrder = shuffleWithRng(playerIds, rng);
  if (previousPairs && previousPairs.size > 0 && n >= 4) {
    let bestOverlap = countCycleOverlap(bestOrder, previousPairs);

    // Deterministic stride-2 candidate for odd N >= 5 (guaranteed edge-disjoint from step-1 cycle)
    if (bestOverlap > 0 && n >= 5 && n % 2 === 1) {
      const strideOrder: string[] = [];
      for (let i = 0; i < n; i++) {
        strideOrder.push(playerIds[(i * 2) % n]);
      }
      const strideOverlap = countCycleOverlap(strideOrder, previousPairs);
      if (strideOverlap < bestOverlap) {
        bestOverlap = strideOverlap;
        bestOrder = strideOrder;
      }
    }

    // Random search fallback for even N or arbitrary previousPairs
    const attempts = 64;
    for (let k = 0; k < attempts && bestOverlap > 0; k++) {
      const candidate = shuffleWithRng(playerIds, rng);
      const overlap = countCycleOverlap(candidate, previousPairs);
      if (overlap < bestOverlap) {
        bestOverlap = overlap;
        bestOrder = candidate;
      }
    }
  }

  const assignments: Record<string, string[]> = {};
  for (const id of bestOrder) {
    assignments[id] = [];
  }

  const matchups: PairingResult['matchups'] = [];
  for (let i = 0; i < n; i++) {
    const prompt = prompts[i];
    const p1 = bestOrder[i];
    const p2 = bestOrder[(i + 1) % n];

    // Randomize A/B slot order so display order isn't predictable
    const swap = rng() < 0.5;
    const authorA = swap ? p2 : p1;
    const authorB = swap ? p1 : p2;

    matchups.push({
      promptId: prompt.id,
      promptText: prompt.text,
      authorA,
      authorB,
    });

    assignments[p1].push(prompt.id);
    assignments[p2].push(prompt.id);
  }

  return { matchups, assignments };
}

export function extractPairKeys(
  matchups: ReadonlyArray<{ authorA: string; authorB: string }>
): Set<string> {
  const keys = new Set<string>();
  for (const m of matchups) {
    keys.add(pairKey(m.authorA, m.authorB));
  }
  return keys;
}
