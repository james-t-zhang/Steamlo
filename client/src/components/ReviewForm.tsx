import type { RankedGame, UpdateRankingRequest } from '@steamlo/shared'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api } from '../lib/api'
import { describedBy } from '../lib/aria'
import { invalidateAsync } from '../lib/hooks'
import { FormAction } from './Form'

export const REVIEW_MAX_LENGTH = 2000

interface ReviewFormProps {
  ranking: RankedGame
  onSaved: (ranking: RankedGame) => void
  submitLabel: string
  /** Cancel or Skip, shown after the primary button. */
  secondary: ReactNode
}

/** The user's review of a ranked game, plus hours played when Steam doesn't supply them. */
export function ReviewForm({ ranking, onSaved, submitLabel, secondary }: ReviewFormProps) {
  const [review, setReview] = useState(ranking.review ?? '')
  const [hours, setHours] = useState(ranking.hoursSource === 'user' ? String(ranking.hours) : '')
  const [error, setError] = useState<{ field: 'review' | 'hours' | null; message: string } | null>(null)
  const [pending, setPending] = useState(false)
  const reviewRef = useRef<HTMLTextAreaElement>(null)
  const hoursRef = useRef<HTMLInputElement>(null)
  const hoursEditable = ranking.hoursSource !== 'steam'
  const id = `review-${ranking.appId}`

  function fail(field: 'review' | 'hours' | null, message: string) {
    setError({ field, message })
    if (field === 'review') reviewRef.current?.focus()
    if (field === 'hours') hoursRef.current?.focus()
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const text = review.trim()
    if (text.length > REVIEW_MAX_LENGTH) {
      return fail('review', `Keep your review under ${REVIEW_MAX_LENGTH} characters. It's ${text.length} now.`)
    }
    const changes: UpdateRankingRequest = { review: text || null }
    if (hoursEditable) {
      const typed = hours.trim()
      if (typed && !/^\d{1,6}$/.test(typed)) return fail('hours', 'Enter hours played as a whole number, like 12.')
      changes.hours = typed ? Number(typed) : null
    }

    const unchanged = changes.review === ranking.review && (!hoursEditable || changes.hours === (ranking.hoursSource === 'user' ? ranking.hours : null))
    if (unchanged) return onSaved(ranking)

    setPending(true)
    try {
      const saved = await api.updateRanking(ranking.appId, changes)
      invalidateAsync('rankings')
      onSaved(saved)
    } catch (err) {
      fail(null, err instanceof Error ? err.message : 'Your review could not be saved. Try again.')
      setPending(false)
    }
  }

  const reviewInvalid = error?.field === 'review'
  const hoursInvalid = error?.field === 'hours'

  return (
    <form className="form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor={`${id}-text`}>Your review</label>
        <textarea
          ref={reviewRef}
          id={`${id}-text`}
          className="text-input review-input"
          rows={5}
          value={review}
          placeholder="e.g. The combat never gets old, and the story kept me coming back."
          aria-invalid={reviewInvalid || undefined}
          aria-describedby={describedBy(`${id}-hint`, reviewInvalid && `${id}-error`)}
          onChange={(e) => {
            setReview(e.target.value)
            setError(null)
          }}
        />
        <small id={`${id}-hint`} className="field-hint">
          Optional. What made it land where it did? {review.trim().length} / {REVIEW_MAX_LENGTH} characters.
        </small>
      </div>

      {hoursEditable && (
        <div className="field">
          <label htmlFor={`${id}-hours`}>Hours played</label>
          <input
            ref={hoursRef}
            id={`${id}-hours`}
            className="text-input hours-input"
            inputMode="numeric"
            placeholder="e.g. 40"
            value={hours}
            aria-invalid={hoursInvalid || undefined}
            aria-describedby={describedBy(`${id}-hours-hint`, hoursInvalid && `${id}-error`)}
            onChange={(e) => {
              setHours(e.target.value)
              setError(null)
            }}
          />
          <small id={`${id}-hours-hint`} className="field-hint">
            Optional. Link Steam on the Account page to fill this in automatically.
          </small>
        </div>
      )}

      <FormAction errorId={`${id}-error`} error={error?.message ?? null} pending={pending} secondary={secondary}>
        {pending ? 'Saving…' : submitLabel}
      </FormAction>
    </form>
  )
}
