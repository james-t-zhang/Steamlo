/** One ranked game in a RankingTree. Left holds worse games, right holds better ones. */
export class GameNode {
  left: GameNode | null = null;
  right: GameNode | null = null;

  constructor(
    readonly appId: number,
    /** Same tier as the next better game (the user called them "about the same"). */
    readonly tiedWithAbove: boolean,
  ) {}
}
