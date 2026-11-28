import { describe, it, expect } from 'vitest';
import {
  answerHasPhrase,
  filterPromptsByRating,
  matchTrigger,
  matchTriggerComeback,
  normalizeAnswer,
} from './triggers';
import type { PromptItem, PromptTrigger } from '../types/game';

const sampleTriggers: PromptTrigger[] = [
  { words: ['die'], comeback: 'Dark, yet concise.' },
  { words: ['rich'], comeback: 'Check your offshore account.' },
  { words: ['sex', 'intercourse'], comeback: 'Keep it classy, folks.' },
  { words: ['1%'], comeback: 'Top of the food chain!' },
  { words: ['no jar-jar', 'no jarjar'], comeback: 'Meesa hurt.' },
];

describe('trigger matching', () => {
  it('normalizes case, apostrophes, punctuation, and preserves %', () => {
    expect(normalizeAnswer(`"Don't panic, it's the 1%!"`)).toBe('dont panic its the 1%');
    expect(normalizeAnswer('No Jar-Jar!!!')).toBe('no jar jar');
  });

  it('matches whole words case-insensitively with punctuation trimmed', () => {
    expect(matchTriggerComeback('I would DIE!!', sampleTriggers)).toBe('Dark, yet concise.');
    expect(matchTriggerComeback('The top (1%) of society', sampleTriggers)).toBe(
      'Top of the food chain!'
    );
    expect(matchTriggerComeback('Please, NO JAR-JAR?', sampleTriggers)).toBe('Meesa hurt.');
  });

  it('does NOT match partial substrings inside other words', () => {
    expect(answerHasPhrase('Going on a diet', 'die')).toBe(false);
    expect(answerHasPhrase('Uranium enrichment', 'rich')).toBe(false);
    expect(answerHasPhrase('Totally unsexy', 'sex')).toBe(false);
    expect(matchTrigger('A very unsexy diet of enrichment', sampleTriggers)).toBeNull();
  });

  it('returns null on empty answer or missing triggers', () => {
    expect(matchTriggerComeback('', sampleTriggers)).toBeNull();
    expect(matchTriggerComeback('die', [])).toBeNull();
  });

  it('filters prompts by rating ceiling correctly', () => {
    const mockPrompts: PromptItem[] = [
      { id: '1', text: 'A', rating: 'family', needsReference: false, triggers: [] },
      { id: '2', text: 'B', rating: 'spicy', needsReference: false, triggers: [] },
      { id: '3', text: 'C', rating: 'unhinged', needsReference: false, triggers: [] },
    ];
    expect(filterPromptsByRating(mockPrompts, 'family').map((p) => p.id)).toEqual(['1']);
    expect(filterPromptsByRating(mockPrompts, 'spicy').map((p) => p.id)).toEqual(['1', '2']);
    expect(filterPromptsByRating(mockPrompts, 'unhinged').map((p) => p.id)).toEqual([
      '1',
      '2',
      '3',
    ]);
  });
});
