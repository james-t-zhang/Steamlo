// A user's ranking as a binary search tree, keyed by preference instead of by value.
//
// Nobody can say a game "is a 73", but anyone can say which of two games they like more. So a
// new game is placed by walking the tree and asking at each node "better or worse than this?",
// which is binary search with the user as the comparison function: about log2(n) questions to
// place a game among n.
//
// Only the ordered list is stored (Ranking.position). The tree is rebuilt from it, perfectly
// balanced, on every request. A tree grown by inserting games one at a time would be lopsided
// (a user who ranks favorites first builds a linked list and answers n questions instead of
// log n); rebuilding from sorted order keeps every walk at the minimum depth. Requests are
// stateless: the client sends back every answer so far, and the server replays them.
//
// Categories (liked / okay / disliked) only choose where the walk starts: the tree is built over
// that category's games. If the new game beats the best of them, it's compared with the worst
// game of the category above, and if it beats that too, the walk continues in that category.
// Same going down. A first impression narrows the search without trapping a game in it.
//
// Scores come from position, not the tree: percentiles over tiers (runs of tied games), from
// 100 (favorite) down to 0, rounded, so ties share a score.

import type { RankAnswer, RankCategory, RankVerdict } from '@steamlo/shared';
import { GameNode } from './GameNode';

/** Best category first. Stored rankings keep categories contiguous in this order. */
export const CATEGORY_ORDER: readonly RankCategory[] = ['liked', 'okay', 'disliked'];

/** A ranked game, best first, as stored. */
export interface RankEntry {
  appId: number;
  tiedWithAbove: boolean;
  category: RankCategory;
}

export type Placement =
  | { kind: 'compare'; against: number; step: number }
  /** Insert at `index` (0 = new favorite) in the best-first list. */
  | { kind: 'placed'; index: number; tiedWithAbove: boolean; category: RankCategory };

/** The answers don't follow the current ranking: it changed mid-comparison (another tab?). */
export class StaleAnswersError extends Error {
  constructor() {
    super('Answers do not match the current ranking');
    this.name = 'StaleAnswersError';
  }
}

/** Asks the user about one game: their verdict, or null if they haven't answered yet. */
type Ask = (appId: number) => RankVerdict | null;

type SearchResult =
  | { kind: 'pending'; against: number }
  /** Index in the tree's own best-first list where the new game goes. */
  | { kind: 'placed'; index: number }
  /** Called "about the same" as the game at this index. */
  | { kind: 'tie'; index: number };

export class RankingTree {
  private constructor(
    private readonly root: GameNode | null,
    /** Best first, as built. */
    private readonly appIds: number[],
  ) {}

  /** Builds a balanced tree from games ordered best first. */
  static fromBestFirst(entries: Pick<RankEntry, 'appId' | 'tiedWithAbove'>[]): RankingTree {
    const nodes = entries.map((e) => new GameNode(e.appId, e.tiedWithAbove));
    // In-order (left to right) runs worst to best, so the best-first list is read backwards.
    const build = (lo: number, hi: number): GameNode | null => {
      if (lo > hi) return null;
      const mid = Math.ceil((lo + hi) / 2);
      const node = nodes[entries.length - 1 - mid]!;
      node.left = build(lo, mid - 1);
      node.right = build(mid + 1, hi);
      return node;
    };
    return new RankingTree(
      build(0, nodes.length - 1),
      entries.map((e) => e.appId),
    );
  }

  /** Games worst to best, by walking the tree in order. */
  inorder(): number[] {
    const out: number[] = [];
    const visit = (node: GameNode | null) => {
      if (!node) return;
      visit(node.left);
      out.push(node.appId);
      visit(node.right);
    };
    visit(this.root);
    return out;
  }

  get height(): number {
    const h = (node: GameNode | null): number => (node ? 1 + Math.max(h(node.left), h(node.right)) : 0);
    return h(this.root);
  }

  /** Walks from the root, going right (better) or left (worse) on each answer. */
  search(ask: Ask): SearchResult {
    let node = this.root;
    /** The worst game known to be better than the new one: it lands just below this. */
    let betterBound: GameNode | null = null;
    while (node) {
      const verdict = ask(node.appId);
      if (verdict === null) return { kind: 'pending', against: node.appId };
      if (verdict === 'same') return { kind: 'tie', index: this.appIds.indexOf(node.appId) };
      if (verdict === 'better') {
        node = node.right;
      } else {
        betterBound = node;
        node = node.left;
      }
    }
    return { kind: 'placed', index: betterBound ? this.appIds.indexOf(betterBound.appId) + 1 : 0 };
  }
}

/** The [lo, hi) slice of a best-first list holding one category (lo === hi when it's empty). */
function categoryRange(entries: RankEntry[], category: RankCategory): [number, number] {
  const rank = CATEGORY_ORDER.indexOf(category);
  const lo = entries.findIndex((e) => CATEGORY_ORDER.indexOf(e.category) >= rank);
  const hi = entries.findIndex((e) => CATEGORY_ORDER.indexOf(e.category) > rank);
  const end = entries.length;
  return [lo === -1 ? end : lo, hi === -1 ? end : hi];
}

/**
 * Replays the answers to find where a new game goes, or the next game to compare it with.
 * Throws StaleAnswersError if an answer is about a different game than the walk reaches.
 */
export function placeGame(entries: RankEntry[], category: RankCategory, answers: RankAnswer[]): Placement {
  let cursor = 0;
  const ask: Ask = (appId) => {
    const answer = answers[cursor];
    if (!answer) return null;
    if (answer.against !== appId) throw new StaleAnswersError();
    cursor++;
    return answer.verdict;
  };
  const compare = (against: number): Placement => ({ kind: 'compare', against, step: cursor + 1 });
  const tie = (index: number): Placement => ({
    kind: 'placed',
    index: index + 1,
    tiedWithAbove: true,
    category: entries[index]!.category,
  });

  let current = category;
  let [lo, hi] = categoryRange(entries, current);

  for (;;) {
    const result = RankingTree.fromBestFirst(entries.slice(lo, hi)).search(ask);
    if (result.kind === 'pending') return compare(result.against);
    if (result.kind === 'tie') return tie(lo + result.index);
    const index = lo + result.index;

    // Beat every game in the window: maybe it belongs with the category above.
    const above = entries[index - 1];
    if (index === lo && above && above.category !== current) {
      const verdict = ask(above.appId);
      if (verdict === null) return compare(above.appId);
      if (verdict === 'same') return tie(index - 1);
      if (verdict === 'better') {
        current = above.category;
        // Search that category, minus the game just beaten (its worst).
        lo = categoryRange(entries, current)[0];
        hi = index - 1;
        continue;
      }
    }

    // Lost to every game in the window: maybe it belongs with the category below.
    const below = entries[index];
    if (index === hi && below && below.category !== current) {
      const verdict = ask(below.appId);
      if (verdict === null) return compare(below.appId);
      if (verdict === 'same') return tie(index);
      if (verdict === 'worse') {
        current = below.category;
        lo = index + 1;
        hi = categoryRange(entries, current)[1];
        continue;
      }
    }

    if (cursor < answers.length) throw new StaleAnswersError();
    return { kind: 'placed', index, tiedWithAbove: false, category: current };
  }
}

/**
 * Inserts into a best-first list. Placing a game between two tied games splits the tie: the
 * user said one is better than it and the other worse, so they're no longer equal.
 */
export function insertEntry(entries: RankEntry[], entry: RankEntry, index: number): RankEntry[] {
  const next = [...entries];
  next.splice(index, 0, { ...entry, tiedWithAbove: index > 0 && entry.tiedWithAbove });
  const below = next[index + 1];
  if (below && !entry.tiedWithAbove) next[index + 1] = { ...below, tiedWithAbove: false };
  return next;
}

/** Takes a game out of a best-first list. If it headed a tie, the next game heads it now. */
export function removeEntry(entries: RankEntry[], appId: number): RankEntry[] {
  const index = entries.findIndex((e) => e.appId === appId);
  if (index === -1) return entries;
  const next = [...entries];
  const [removed] = next.splice(index, 1);
  const below = next[index];
  if (below && !removed!.tiedWithAbove && below.tiedWithAbove) next[index] = { ...below, tiedWithAbove: false };
  return next;
}

/** Scores 0 to 100, best first: percentiles over tiers, rounded, so tied games share a score. */
export function scoreEntries(entries: Pick<RankEntry, 'tiedWithAbove'>[]): number[] {
  const tiers: number[] = [];
  let tier = -1;
  entries.forEach((e, i) => {
    if (i === 0 || !e.tiedWithAbove) tier++;
    tiers.push(tier);
  });
  const lastTier = tier;
  return tiers.map((t) => (lastTier <= 0 ? 100 : Math.round((100 * (lastTier - t)) / lastTier)));
}
