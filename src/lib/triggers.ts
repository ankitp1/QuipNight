import type { PromptItem, PromptRating, PromptTrigger } from '../types/game';

/** Host content filter: family is family-only; spicy includes family; unhinged is everything. */
export function ratingsIncludedIn(hostChoice: PromptRating): PromptRating[] {
  if (hostChoice === 'family') return ['family'];
  if (hostChoice === 'spicy') return ['family', 'spicy'];
  return ['family', 'spicy', 'unhinged'];
}

export function filterPromptsByRating(
  prompts: readonly PromptItem[],
  hostChoice: PromptRating
): PromptItem[] {
  const allowed = new Set(ratingsIncludedIn(hostChoice));
  return prompts.filter((p) => allowed.has(p.rating));
}

/**
 * Normalizes an answer or trigger phrase for whole-word matching:
 * - Case is ignored.
 * - Apostrophes are stripped, and other punctuation becomes spaces.
 * - Digits and "%" are kept so "1%" still matches as its own token.
 */
export function normalizeAnswer(answer: string): string {
  return answer
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9%]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True if `phrase` appears in `answer` as whole words, case-insensitive. */
export function answerHasPhrase(answer: string, phrase: string): boolean {
  const haystack = ` ${normalizeAnswer(answer)} `;
  const needle = normalizeAnswer(phrase);
  if (!needle) return false;
  const pattern = needle.split(' ').map(escapeRegex).join(' ');
  return new RegExp(` ${pattern} `).test(haystack);
}

/**
 * Return the first trigger whose words appear in the answer, or null.
 */
export function matchTrigger(
  answer: string,
  triggers: readonly PromptTrigger[] | null | undefined
): PromptTrigger | null {
  if (!answer || !triggers || triggers.length === 0) return null;
  for (const trigger of triggers) {
    for (const word of trigger.words) {
      if (answerHasPhrase(answer, word)) return trigger;
    }
  }
  return null;
}

/** Convenience wrapper returning just the comeback string or null. */
export function matchTriggerComeback(
  answer: string,
  triggers: readonly PromptTrigger[] | null | undefined
): string | null {
  return matchTrigger(answer, triggers)?.comeback ?? null;
}

/** Match against several answers (e.g. both quips in a matchup). */
export function matchTriggerInAnswers(
  answers: readonly string[],
  triggers: readonly PromptTrigger[]
): PromptTrigger | null {
  for (const answer of answers) {
    const hit = matchTrigger(answer, triggers);
    if (hit) return hit;
  }
  return null;
}
