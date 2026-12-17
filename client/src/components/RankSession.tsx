import type { RankAnswer, RankCategory, RankedGame, RankGameRef, RankResponse, RankVerdict } from '@steamlo/shared'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { api, ApiRequestError } from '../lib/api'
import { useAuth } from '../lib/authContext'
import { invalidateAsync } from '../lib/hooks'
import { Dialog } from './Dialog'
import { ReviewForm } from './ReviewForm'
import { ScoreCircle } from './ScoreCircle'
import { Spinner } from './Status'

/** A game waiting to be ranked. */
export interface RankCandidate {
  appId: number
  name: string
  imageUrl: string
  hours: number | null
  price: string | null
  /** Already ranked: place it again (its review and hours are kept). */
  rerank?: boolean
}

type Question = Extract<RankResponse, { status: 'compare' }>

type Phase =
  | { kind: 'sort' }
  | { kind: 'compare'; category: RankCategory; answers: RankAnswer[]; question: Question | null; error: Error | null }
  | { kind: 'result'; ranking: RankedGame }
  | { kind: 'done' }

const STEP_NAMES = { sort: 'Sort', compare: 'Compare', result: 'Score' } as const
const STEP_NUMBER = { sort: 1, compare: 2, result: 3 } as const

/** How far the card must travel before a drop counts. */
const DROP_DISTANCE = 90

interface RankSessionProps {
  games: RankCandidate[]
  /** 'library' ranks a queue from Rankings Setup; 'single' ranks one game from its page. */
  mode: 'library' | 'single'
  onRanked?: (ranking: RankedGame) => void
  /** `finished` is false when the user stopped with the close button. */
  onExit: (finished: boolean) => void
}

/**
 * Full-screen ranking: drag each game to liked, okay or disliked (which picks where comparisons
 * start), answer head-to-head comparisons until it's placed, then see its score.
 */
export function RankSession({ games, mode, onRanked, onExit }: RankSessionProps) {
  const { state, updateUser } = useAuth()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [index, setIndex] = useState(0)
  const [phase, setPhase] = useState<Phase>({ kind: 'sort' })
  const [ranked, setRanked] = useState<RankedGame[]>([])
  const [skip, setSkip] = useState(state.status === 'signedIn' && state.user.skipRankConfirmation)
  const request = useRef(0)
  const game = games[index]

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    const pending = request
    return () => {
      pending.current++ // Ignore answers still on their way.
    }
  }, [])

  async function ask(category: RankCategory, answers: RankAnswer[]) {
    if (!game) return
    const id = ++request.current
    setPhase({ kind: 'compare', category, answers, question: null, error: null })
    try {
      const res = await api.rank(game.appId, category, answers, game.rerank)
      if (id !== request.current) return
      if (res.status === 'compare') return setPhase({ kind: 'compare', category, answers, question: res, error: null })
      placed(res.ranking)
    } catch (err) {
      if (id !== request.current) return
      // The ranking changed under us (another tab): start this game's comparisons over.
      if (err instanceof ApiRequestError && err.code === 'ranking_changed') return void ask(category, [])
      setPhase({ kind: 'compare', category, answers, question: null, error: err instanceof Error ? err : new Error(String(err)) })
    }
  }

  function placed(ranking: RankedGame) {
    invalidateAsync('rankings')
    invalidateAsync('recommendations')
    onRanked?.(ranking)
    setRanked((list) => [...list, ranking])
    if (skip) next()
    else setPhase({ kind: 'result', ranking })
  }

  function next() {
    if (index + 1 < games.length) {
      setIndex(index + 1)
      setPhase({ kind: 'sort' })
    } else if (mode === 'single') {
      onExit(true)
    } else {
      setPhase({ kind: 'done' })
    }
  }

  function answer(verdict: RankVerdict) {
    if (phase.kind !== 'compare' || !phase.question) return
    void ask(phase.category, [...phase.answers, { against: phase.question.against.appId, verdict }])
  }

  function undo() {
    if (phase.kind !== 'compare') return
    if (phase.answers.length === 0) setPhase({ kind: 'sort' })
    else void ask(phase.category, phase.answers.slice(0, -1))
  }

  function toggleSkip(value: boolean) {
    setSkip(value)
    api.auth.updatePreferences({ skipRankConfirmation: value }).then(updateUser, () => {
      // Not saved to the account; it still applies for this session.
    })
  }

  const last = ranked.at(-1)
  return (
    <dialog
      ref={dialogRef}
      className="rank-session"
      aria-label={game ? `Ranking ${game.name}` : 'Ranking finished'}
      onCancel={(e) => {
        e.preventDefault()
        onExit(phase.kind === 'done')
      }}
    >
      <header className="session-bar">
        <div className="session-progress">
          {mode === 'library' && (
            <>
              <span className="session-count">
                {phase.kind === 'done' ? `${games.length} of ${games.length} games` : `Game ${index + 1} of ${games.length}`}
              </span>
              <span className="session-track" aria-hidden="true">
                <span style={{ width: `${((index + (phase.kind === 'done' ? 1 : 0)) / games.length) * 100}%` }} />
              </span>
            </>
          )}
          {phase.kind !== 'done' && (
            <span className="session-step">
              Step {STEP_NUMBER[phase.kind]} of 3 · {STEP_NAMES[phase.kind]}
            </span>
          )}
        </div>
        {skip && last && phase.kind === 'sort' && (
          <span className="session-last" role="status">
            {last.name}: {last.score}
          </span>
        )}
        <button
          type="button"
          className="session-close"
          aria-label={phase.kind === 'done' ? 'Close' : 'Stop ranking'}
          onClick={() => onExit(phase.kind === 'done')}
        >
          ×
        </button>
      </header>

      {game && phase.kind === 'sort' && <SortStage key={game.appId} game={game} onChoose={(c) => void ask(c, [])} />}
      {game && phase.kind === 'compare' && (
        <CompareStage phase={phase} game={game} onAnswer={answer} onUndo={undo} onRetry={() => void ask(phase.category, phase.answers)} />
      )}
      {phase.kind === 'result' && (
        <ResultStage
          ranking={phase.ranking}
          last={index + 1 >= games.length}
          skip={skip}
          onSkipChange={toggleSkip}
          onNext={next}
        />
      )}
      {phase.kind === 'done' && (
        <div className="session-stage done-stage">
          <h2>All done</h2>
          <p>
            You ranked {ranked.length} {ranked.length === 1 ? 'game' : 'games'}. Your scores are on the Rankings page, where
            you can add reviews any time.
          </p>
          <button type="button" className="button" autoFocus onClick={() => onExit(true)}>
            See your rankings
          </button>
        </div>
      )}
    </dialog>
  )
}

/** Art, title, hours (and price, while sorting): the same card everywhere in the session. */
function GameCard({ game, price }: { game: RankGameRef; price?: string | null }) {
  const details = [game.hours !== null && `${game.hours.toLocaleString('en-US')} h played`, price].filter(Boolean)
  return (
    <span className="session-card">
      {game.imageUrl ? <img src={game.imageUrl} alt="" draggable={false} width={460} height={215} /> : <span className="session-noimage" />}
      <span className="session-card-body">
        <span className="session-card-title">{game.name}</span>
        {details.length > 0 && <span className="session-card-meta">{details.join(' · ')}</span>}
      </span>
    </span>
  )
}

const ZONES: { category: RankCategory; label: string; key: string }[] = [
  { category: 'disliked', label: 'I disliked it.', key: 'ArrowLeft' },
  { category: 'liked', label: 'I liked it.', key: 'ArrowRight' },
  { category: 'okay', label: 'It was okay.', key: 'ArrowDown' },
]

function zoneFor(dx: number, dy: number): RankCategory | null {
  if (dy > DROP_DISTANCE && dy > Math.abs(dx)) return 'okay'
  if (dx < -DROP_DISTANCE) return 'disliked'
  if (dx > DROP_DISTANCE) return 'liked'
  return null
}

/** Step 1: drag the game toward how it felt. Arrow keys and tapping a choice work too. */
function SortStage({ game, onChoose }: { game: RankCandidate; onChoose: (category: RankCategory) => void }) {
  const [offset, setOffset] = useState<{ x: number; y: number } | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  const zone = offset ? zoneFor(offset.x, offset.y) : null
  const cardRef = useRef<HTMLDivElement>(null)
  // Focus lands on the card so the arrow keys work straight away.
  useEffect(() => cardRef.current?.focus({ preventScroll: true }), [])

  function down(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { x: e.clientX, y: e.clientY }
    setOffset({ x: 0, y: 0 })
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (start.current) setOffset({ x: e.clientX - start.current.x, y: e.clientY - start.current.y })
  }
  function up() {
    start.current = null
    if (zone) onChoose(zone)
    setOffset(null)
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const choice = ZONES.find((z) => z.key === e.key)
    if (!choice) return
    e.preventDefault()
    onChoose(choice.category)
  }

  return (
    <div className="session-stage sort-stage" data-zone={zone ?? undefined}>
      {ZONES.map((z) => (
        <button key={z.category} type="button" className={`sort-zone sort-${z.category}`} onClick={() => onChoose(z.category)}>
          <span>{z.label}</span>
        </button>
      ))}
      <p className="sort-hint" id="sort-hint">
        Drag the game to a choice, or tap one. Keyboard: ← disliked, ↓ okay, → liked.
      </p>
      <div
        className={`sort-card ${offset ? 'dragging' : ''}`}
        style={offset ? { transform: `translate(${offset.x}px, ${offset.y}px) rotate(${offset.x / 25}deg)` } : undefined}
        tabIndex={0}
        role="group"
        aria-label={`${game.name}. How did you feel about it?`}
        aria-describedby="sort-hint"
        ref={cardRef}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          start.current = null
          setOffset(null)
        }}
        onKeyDown={key}
      >
        <GameCard game={game} price={game.price} />
      </div>
    </div>
  )
}

interface CompareStageProps {
  phase: Extract<Phase, { kind: 'compare' }>
  game: RankCandidate
  onAnswer: (verdict: RankVerdict) => void
  onUndo: () => void
  onRetry: () => void
}

/** Step 2: the game being ranked on the right, the one it's measured against on the left. */
function CompareStage({ phase, game, onAnswer, onUndo, onRetry }: CompareStageProps) {
  const q = phase.question
  return (
    <div className="session-stage compare-stage">
      <h2 className="compare-title">
        {q ? `Comparison ${q.step}` : 'Finding a game to compare with'}
        <span className="muted"> · you said {phase.category === 'okay' ? 'it was okay' : `you ${phase.category} it`}</span>
      </h2>
      {phase.error ? (
        <div className="status status-error" role="alert">
          <p>{phase.error.message}</p>
          <div className="row">
            <button type="button" className="button" onClick={onRetry}>
              Try again
            </button>
          </div>
        </div>
      ) : !q ? (
        <Spinner label="Finding the next comparison" />
      ) : (
        <div className="compare-sides">
          <button type="button" className="compare-side compare-worse" onClick={() => onAnswer('worse')}>
            <GameCard game={q.against} />
            <span className="compare-caption">
              I liked <strong>{q.against.name}</strong> more than <strong>{q.game.name}</strong>
            </span>
          </button>
          <button type="button" className="compare-side compare-better" onClick={() => onAnswer('better')}>
            <GameCard game={{ ...q.game, hours: q.game.hours ?? game.hours }} />
            <span className="compare-caption">
              I liked <strong>{q.game.name}</strong> more than <strong>{q.against.name}</strong>
            </span>
          </button>
        </div>
      )}
      <div className="compare-footer">
        <button type="button" className="button button-secondary" onClick={onUndo}>
          ← {phase.answers.length === 0 ? 'Change liked / okay / disliked' : 'Undo last answer'}
        </button>
        {q && (
          <button type="button" className="button button-secondary" onClick={() => onAnswer('same')}>
            They’re about the same
          </button>
        )}
      </div>
    </div>
  )
}

interface ResultStageProps {
  ranking: RankedGame
  last: boolean
  skip: boolean
  onSkipChange: (skip: boolean) => void
  onNext: () => void
}

/** Step 3: where the game landed, with an optional review before moving on. */
function ResultStage({ ranking, last, skip, onSkipChange, onNext }: ResultStageProps) {
  const [current, setCurrent] = useState(ranking)
  const [reviewing, setReviewing] = useState(false)
  const reviewButton = useRef<HTMLButtonElement>(null)
  return (
    <div className="session-stage result-stage">
      <h2>Ranked #{current.position}</h2>
      <div className="result-card">
        <GameCard game={current} />
        <ScoreCircle score={current.score} category={current.category} size="large" />
      </div>
      <button ref={reviewButton} type="button" className="link-button" onClick={() => setReviewing(true)}>
        {current.review ? 'Edit your review' : 'Add a review (optional)'}
      </button>
      <div className="result-actions">
        <label className="check">
          <input type="checkbox" checked={skip} onChange={(e) => onSkipChange(e.target.checked)} />
          Skip this confirmation and go straight to the next game
        </label>
        <button type="button" className="button" autoFocus onClick={onNext}>
          {last ? 'Done' : 'Next game →'}
        </button>
      </div>
      <Dialog open={reviewing} onClose={() => setReviewing(false)} labelledBy="session-review-title" originRef={reviewButton}>
        <h2 id="session-review-title">Your review of {current.name}</h2>
        <ReviewForm
          ranking={current}
          submitLabel="Save review"
          onSaved={(saved) => {
            setCurrent(saved)
            setReviewing(false)
          }}
          secondary={
            <button type="button" className="button button-secondary" onClick={() => setReviewing(false)}>
              Cancel
            </button>
          }
        />
      </Dialog>
    </div>
  )
}
