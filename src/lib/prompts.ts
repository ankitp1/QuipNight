import promptsData from '../data/prompts.json';
import type { PromptItem, PromptRating } from '../types/game';

const HOST_USED_PROMPTS_KEY = 'quipnight_host_used_prompts_v1';

export const ALL_PROMPTS: PromptItem[] = promptsData as PromptItem[];

export const SAFETY_QUIPS: readonly string[] = [
  'My lawyer advised me not to answer this.',
  'Three raccoons in a trench coat.',
  'Suspiciously lukewarm soup.',
  'A very confident goose.',
  'An expired coupon to Applebee’s.',
  'Whatever you do, don’t check the basement.',
  'Aggressive jazz hands.',
  'A slightly haunted Roomba.',
  'Unlicensed forklift certification.',
  'Screaming internally at 60 mph.',
];

export function getTimeoutFallbackAnswer(useSafetyQuips: boolean, rng = Math.random): string {
  if (!useSafetyQuips) return '[no answer]';
  const idx = Math.floor(rng() * SAFETY_QUIPS.length);
  return SAFETY_QUIPS[idx];
}

export function getHostLocalUsedPromptIds(): string[] {
  try {
    const raw = localStorage.getItem(HOST_USED_PROMPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function addHostLocalUsedPromptIds(ids: readonly string[]): void {
  try {
    const existing = new Set(getHostLocalUsedPromptIds());
    for (const id of ids) existing.add(id);
    localStorage.setItem(HOST_USED_PROMPTS_KEY, JSON.stringify([...existing]));
  } catch {
    // Ignore storage errors (private browsing, quota)
  }
}

export function clearHostLocalUsedPromptIds(): void {
  try {
    localStorage.removeItem(HOST_USED_PROMPTS_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Selects `count` prompts matching allowedRatings, avoiding usedIds (both room-level and host localStorage).
 * If the unused pool is exhausted, recycles from the allowed pool (resetting local history if needed).
 */
export function selectPrompts(
  count: number,
  allowedRatings: Record<PromptRating, boolean>,
  roomUsedIds: ReadonlySet<string>,
  hostLocalUsedIds: ReadonlySet<string> = new Set(),
  rng = Math.random
): { selected: PromptItem[]; poolReset: boolean } {
  const allowedPool = ALL_PROMPTS.filter((p) => allowedRatings[p.rating]);
  const effectivePool = allowedPool.length > 0 ? allowedPool : ALL_PROMPTS;

  const shuffle = <T,>(arr: T[]): T[] => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const fresh = shuffle(
    effectivePool.filter((p) => !roomUsedIds.has(p.id) && !hostLocalUsedIds.has(p.id))
  );

  if (fresh.length >= count) {
    return { selected: fresh.slice(0, count), poolReset: false };
  }

  // Fallback 1: unused in this room (ignoring host localStorage)
  const roomFresh = shuffle(
    effectivePool.filter((p) => !roomUsedIds.has(p.id) && !fresh.some((f) => f.id === p.id))
  );
  const combined = [...fresh, ...roomFresh];
  if (combined.length >= count) {
    return { selected: combined.slice(0, count), poolReset: true };
  }

  // Fallback 2: recycle any allowed prompts not yet picked in this batch
  const rest = shuffle(
    effectivePool.filter((p) => !combined.some((c) => c.id === p.id))
  );
  return { selected: [...combined, ...rest].slice(0, count), poolReset: true };
}

export function getPromptById(promptId: string): PromptItem | undefined {
  return ALL_PROMPTS.find((p) => p.id === promptId);
}
