import type { RankAnswer, RankCategory } from '@steamlo/shared';
import { describe, expect, it } from 'vitest';
import {
  insertEntry,
  placeGame,
  RankingTree,
  removeEntry,
  scoreEntries,
  StaleAnswersError,
  type RankEntry,
} from '../src/models/RankingTree';

const entry = (appId: number, category: RankCategory = 'okay', tiedWithAbove = false): RankEntry => ({
  appId,
  tiedWithAbove,
  category,
});
const okay = (...ids: number[]) => ids.map((id) => entry(id));

/**
 * Plays the comparison game as a user whose true preference is `taste` (best first),
 * starting from the category they dragged the game into.
 */
function placeWithTaste(entries: RankEntry[], newGame: number, category: RankCategory, taste: number[]) {
  const answers: RankAnswer[] = [];
  for (;;) {
    const p = placeGame(entries, category, answers);
    if (p.kind === 'placed') return { placement: p, asked: answers.map((a) => a.against) };
    const verdict = taste.indexOf(newGame) < taste.indexOf(p.against) ? 'better' : 'worse';
    answers.push({ against: p.against, verdict });
  }
}

describe('RankingTree', () => {
  it('keeps the stored order when walked in order (worst to best)', () => {
    expect(RankingTree.fromBestFirst(okay(1, 2, 3, 4, 5)).inorder()).toEqual([5, 4, 3, 2, 1]);
  });

  it('is balanced: 100 games make a tree 7 levels deep', () => {
    expect(RankingTree.fromBestFirst(okay(...Array.from({ length: 100 }, (_, i) => i + 1))).height).toBe(7);
  });
});

describe('placeGame', () => {
  it('places the first game without asking anything', () => {
    expect(placeGame([], 'liked', [])).toEqual({ kind: 'placed', index: 0, tiedWithAbove: false, category: 'liked' });
  });

  it('places a game anywhere among 100 in at most 7 questions', () => {
    const ranked = Array.from({ length: 100 }, (_, i) => i + 1);
    for (const slot of [0, 1, 37, 50, 99, 100]) {
      const taste = [...ranked.slice(0, slot), 999, ...ranked.slice(slot)];
      const { placement, asked } = placeWithTaste(okay(...ranked), 999, 'okay', taste);
      expect(placement).toMatchObject({ kind: 'placed', index: slot, category: 'okay' });
      expect(asked.length).toBeLessThanOrEqual(7);
    }
  });

  // Liked: 1, 2, 3. Okay: 4, 5, 6. Disliked: 7, 8, 9.
  const mixed = [
    ...[1, 2, 3].map((id) => entry(id, 'liked')),
    ...[4, 5, 6].map((id) => entry(id, 'okay')),
    ...[7, 8, 9].map((id) => entry(id, 'disliked')),
  ];
  const all = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  it('only compares within the chosen category when the game fits there', () => {
    const { placement, asked } = placeWithTaste(mixed, 99, 'okay', [1, 2, 3, 4, 99, 5, 6, 7, 8, 9]);
    expect(placement).toEqual({ kind: 'placed', index: 4, tiedWithAbove: false, category: 'okay' });
    expect(asked.every((id) => [4, 5, 6].includes(id))).toBe(true);
  });

  it('climbs into "liked" when an "okay" game beats the worst liked game', () => {
    const taste = [1, 99, ...all.slice(1)];
    const { placement, asked } = placeWithTaste(mixed, 99, 'okay', taste);
    expect(placement).toEqual({ kind: 'placed', index: 1, tiedWithAbove: false, category: 'liked' });
    expect(asked).toContain(3); // the boundary check against the worst liked game
  });

  it('stays at the top of "okay" when it loses to the worst liked game', () => {
    const { placement, asked } = placeWithTaste(mixed, 99, 'okay', [1, 2, 3, 99, 4, 5, 6, 7, 8, 9]);
    expect(placement).toMatchObject({ index: 3, category: 'okay' });
    expect(asked.at(-1)).toBe(3);
  });

  it('drops out of "liked" into "disliked" when every comparison says so', () => {
    const { placement } = placeWithTaste(mixed, 99, 'liked', [...all, 99]);
    expect(placement).toEqual({ kind: 'placed', index: 9, tiedWithAbove: false, category: 'disliked' });
  });

  it('checks a neighbor before filling an empty category', () => {
    const noLiked = okay(4, 5);
    const first = placeGame(noLiked, 'liked', []);
    expect(first).toEqual({ kind: 'compare', against: 4, step: 1 });
    expect(placeGame(noLiked, 'liked', [{ against: 4, verdict: 'better' }])).toMatchObject({ index: 0, category: 'liked' });
  });

  it('ties a game called "about the same", taking that game\'s category', () => {
    expect(placeGame(mixed, 'okay', [{ against: 5, verdict: 'same' }])).toEqual({
      kind: 'placed',
      index: 5,
      tiedWithAbove: true,
      category: 'okay',
    });
    const atBoundary = placeGame(okay(4), 'liked', [{ against: 4, verdict: 'same' }]);
    expect(atBoundary).toEqual({ kind: 'placed', index: 1, tiedWithAbove: true, category: 'okay' });
  });

  it('rejects answers that no longer match the ranking', () => {
    expect(() => placeGame(mixed, 'okay', [{ against: 1, verdict: 'better' }])).toThrow(StaleAnswersError);
    const tooMany: RankAnswer[] = [
      { against: 2, verdict: 'better' },
      { against: 1, verdict: 'better' },
      { against: 9, verdict: 'better' },
    ];
    expect(() => placeGame(mixed, 'liked', tooMany)).toThrow(StaleAnswersError);
  });
});

describe('insertEntry and removeEntry', () => {
  it('inserts a tie right below its partner', () => {
    expect(insertEntry(okay(1, 2), entry(9, 'okay', true), 1)).toEqual([entry(1), entry(9, 'okay', true), entry(2)]);
  });

  it('splits a tie when a game lands between the two', () => {
    expect(insertEntry([entry(1), entry(2, 'okay', true)], entry(9), 1)).toEqual(okay(1, 9, 2));
  });

  it('hands the head of a tie to the next game when removing it', () => {
    const tied = [entry(1), entry(2, 'okay', true), entry(3, 'okay', true)];
    expect(removeEntry(tied, 1)).toEqual([entry(2), entry(3, 'okay', true)]);
    expect(removeEntry(tied, 2)).toEqual([entry(1), entry(3, 'okay', true)]);
  });
});

describe('scoreEntries', () => {
  it('spreads percentiles from 100 to 0 as whole numbers', () => {
    expect(scoreEntries(okay(1))).toEqual([100]);
    expect(scoreEntries(okay(1, 2))).toEqual([100, 0]);
    expect(scoreEntries(okay(1, 2, 3, 4))).toEqual([100, 67, 33, 0]);
  });

  it('gives tied games the same score', () => {
    expect(scoreEntries([entry(1), entry(2, 'okay', true), entry(3)])).toEqual([100, 100, 0]);
  });
});
