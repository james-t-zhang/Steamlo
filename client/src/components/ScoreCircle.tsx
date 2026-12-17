import type { RankCategory } from '@steamlo/shared'

const FEELING: Record<RankCategory, string> = { liked: 'liked', okay: 'okay', disliked: 'disliked' }

/** A score in a solid circle: green for liked, yellow for okay, red for disliked games. */
export function ScoreCircle({ score, category, size = 'medium' }: { score: number; category: RankCategory; size?: 'medium' | 'large' }) {
  return (
    <span
      className={`score-circle score-${category} score-${size}`}
      role="img"
      aria-label={`Score ${score} out of 100, ${FEELING[category]}`}
    >
      {score}
    </span>
  )
}
