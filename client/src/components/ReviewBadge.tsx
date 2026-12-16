import type { ReviewSummary } from '@steamlo/shared'

// Steam's own thresholds: 70%+ reads as positive, 40-69% as mixed, below 40% as negative.
function tone(percent: number): string {
  if (percent >= 70) return 'review-positive'
  if (percent >= 40) return 'review-mixed'
  return 'review-negative'
}

export function ReviewBadge({ reviews, detailed = false }: { reviews: ReviewSummary; detailed?: boolean }) {
  const count = new Intl.NumberFormat('en-US', { notation: detailed ? 'standard' : 'compact' }).format(reviews.count)
  return (
    <span className={`review ${tone(reviews.percentPositive)}`} title={`${reviews.percentPositive}% of ${count} reviews are positive`}>
      {reviews.label}
      {detailed && <span className="muted"> ({reviews.percentPositive}% of {count})</span>}
    </span>
  )
}
