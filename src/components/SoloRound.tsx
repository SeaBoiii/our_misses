import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { quizRound } from '../game/more'
import { MRT_CATS, mrtRound } from '../game/mrt'
import { VS_LENGTH_MS, type Player, type SoloEntry, type SoloStatus } from '../game/rules'
import { describeSolo, nextTier, SOLO_HOW, SOLO_MAX, SOLO_WIN, type SoloGame } from '../game/solo'
import { VS_GAMES } from '../game/vsGames'
import type { Backend } from '../lib/backend'
import type { RoundApi } from '../lib/useDuel'
import { sfx } from '../lib/sound'
import { CATEGORIES } from '../quiz/questions'
import { GolfRound } from './GolfRound'
import { KopiRush } from './KopiRush'
import { PairUp } from './PairUp'
import { PourRace } from './PourRace'
import { QuickDraw } from './QuickDraw'
import { QuizGame } from './QuizGame'
import { ToastTower } from './ToastTower'

type Phase = { kind: 'view' } | { kind: 'countdown'; n: number; seed: number } | { kind: 'playing'; seed: number; at: number } | { kind: 'saving' }
const nobody = { signal: () => { /* nobody on the other end */ } }

const Pips = ({ n }: { n: number }) => (
  <span className="pips" role="img" aria-label={`${n} of ${SOLO_MAX}`}>{'♥'.repeat(n)}<i>{'♥'.repeat(SOLO_MAX - n)}</i></span>
)

/** A game on your own: one go a day, points straight away, the same board as the other one gets. */
export function SoloRound({ backend, game, me, partner, refresh, onBack, onChange, toast }: {
  backend: Backend
  game: SoloGame
  me: Player
  partner: Player
  /** Bumped when the partner finishes a solo game. */
  refresh: number
  onBack(): void
  onChange(s: SoloStatus): void
  toast(text: string, tone?: 'love' | 'warn'): void
}) {
  const [status, setStatus] = useState<SoloStatus | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'view' })
  const [now, setNow] = useState(() => Date.now())
  /** The go in hand: reported once, however it ends (finished, out of time, or walking away). */
  const go = useRef({ live: false, score: 0 })
  const { icon, name } = VS_GAMES[game]
  const demo = backend.kind === 'demo'

  const show = useCallback((s: SoloStatus) => { setStatus(s); onChange(s) }, [onChange])
  const load = useCallback(() => {
    backend.soloToday().then((s) => { if (s) show(s) }).catch(() => { /* try again on next refresh */ })
  }, [backend, show])
  useEffect(() => { load() }, [load, refresh])

  const finish = useCallback(async (solved = false) => {
    if (!go.current.live) return
    go.current.live = false
    setPhase({ kind: 'saving' })
    for (let i = 0; ; i++) {
      try {
        const s = await backend.soloFinish(game, go.current.score, solved)
        show(s)
        if ((s.games.find((g) => g.game === game)?.[me]?.points ?? 0) >= 4) sfx.win()
        else sfx.pop(2)
        break
      } catch (e) {
        // A dropped connection shouldn't cost you the go: try a few times.
        if (i < 3) { await new Promise((r) => setTimeout(r, 1_200)); continue }
        toast(e instanceof Error ? e.message : 'Could not save your go', 'warn')
        load()
        break
      }
    }
    setPhase({ kind: 'view' })
  }, [backend, game, load, me, show, toast])
  // Walking away mid-game keeps whatever you had.
  useEffect(() => () => {
    if (!go.current.live) return
    go.current.live = false
    backend.soloFinish(game, go.current.score, false).then(onChange).catch(() => { /* it can be started once more */ })
  }, [backend, game, onChange])

  useEffect(() => {
    if (phase.kind !== 'countdown') return
    const id = setTimeout(() => {
      if (phase.n > 1) { sfx.tick(); setPhase({ ...phase, n: phase.n - 1 }); return }
      sfx.go()
      setNow(Date.now())
      setPhase({ kind: 'playing', seed: phase.seed, at: Date.now() })
    }, 700)
    return () => clearTimeout(id)
  }, [phase])
  useEffect(() => {
    if (phase.kind !== 'playing') return
    const id = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= phase.at + VS_LENGTH_MS[game]) void finish()
    }, 200)
    return () => clearInterval(id)
  }, [phase, game, finish])

  const start = async () => {
    sfx.unlock()
    try {
      const s = await backend.soloStart(game)
      go.current = { live: true, score: 0 }
      sfx.tick()
      setPhase({ kind: 'countdown', n: 3, seed: s.seed })
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not start', 'warn')
      load()
    }
  }

  const setScore = useCallback((n: number) => { if (go.current.live) go.current.score = n }, [])
  const giveUp = useCallback(() => { void finish() }, [finish])
  const listen = useCallback(() => () => { /* nobody to hear */ }, [])
  const serverNow = useCallback(() => Date.now(), [])
  const api: RoundApi = useMemo(() => ({ me, partner, theirs: 0, solo: true, backend: nobody, setScore, giveUp, listen, serverNow }), [giveUp, listen, me, partner, serverNow, setScore])
  const seed = phase.kind === 'playing' ? phase.seed : 0
  const startsAt = phase.kind === 'playing' ? phase.at : 0
  const round = useMemo(() => ({ seed, starts_at: new Date(startsAt).toISOString() }), [seed, startsAt])
  const questions = useMemo(() => (game === 'mrt' ? mrtRound(seed) : game === 'quiz' ? quizRound(seed) : []), [game, seed])

  if (phase.kind !== 'view') {
    const left = phase.kind === 'playing' ? Math.max(0, Math.ceil((phase.at + VS_LENGTH_MS[game] - now) / 1000)) : null
    return (
      <section className="prove" aria-label={name}>
        <div className="solo-top">
          <h2>{icon} {name}</h2>
          {left !== null && <span className={`duel-time ${left <= 5 ? 'hurry' : ''}`} data-testid="solo-clock">⏱ {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>}
        </div>
        {phase.kind === 'countdown' && <div className="countdown" aria-live="assertive" data-testid="countdown">{phase.n}</div>}
        {phase.kind === 'saving' && <p className="loading center-text">adding it up…</p>}
        {phase.kind === 'playing' && (
          <div className="card stack solo-board" data-testid="solo-board">
            {game === 'tower' ? <ToastTower duel={api} demo={demo} />
              : game === 'quick' ? <QuickDraw duel={api} game={round} demo={demo} />
                : game === 'pairs' ? <PairUp duel={api} game={round} demo={demo} />
                  : game === 'kopi' ? <KopiRush seed={seed} onServe={setScore} exposeAnswers={demo} />
                    : game === 'golf' ? <GolfRound duel={api} game={round} demo={demo} />
                      : game === 'pour' ? <PourRace seed={seed} exposeSolution={demo} onProgress={(bottles, solved) => { setScore(bottles); if (solved) void finish(true) }} />
                        : <QuizGame round={questions} cats={game === 'mrt' ? MRT_CATS : CATEGORIES} exposeAnswers={demo} onProgress={(score, done) => { setScore(score); if (done) void finish() }} />}
          </div>
        )}
        {phase.kind === 'playing' && <button className="link" onClick={() => void finish()}>stop here and keep what I have</button>}
      </section>
    )
  }

  const row = status?.games.find((g) => g.game === game)
  const mine = row?.[me] ?? null
  const theirs = row?.[partner] ?? null
  return (
    <section className="prove" aria-labelledby="solo-title">
      <div className="history-top">
        <button className="link back" onClick={onBack}>← back to the rope</button>
        <h2 id="solo-title">{name} {icon}</h2>
      </div>
      {!status ? <p className="loading">setting up…</p> : !row ? (
        <div className="card stack" data-testid="not-today">
          <p className="prove-headline">{name} is resting today</p>
          <p className="muted small center-text">Solo games come back every 4 days.</p>
        </div>
      ) : mine?.finished ? <Result game={game} mine={mine} theirs={theirs} partner={partner} /> : (
        <div className="card stack">
          <p className="prove-ask">Just you. {partner} doesn’t need to be around.</p>
          <p>{SOLO_HOW[game]}</p>
          <p className="muted small">One go a day, worth 1 to {SOLO_MAX} misses as soon as you finish. {partner} gets the same board, and the better score takes {SOLO_WIN} more.</p>
          {theirs?.played && <p className="center-text"><b>{partner} has had a go.</b> Beat it.</p>}
          {mine && !mine.finished && (mine.tries ?? 1) >= 2
            ? <p className="muted small center-text">Both tries got cut off today. It’ll be back in 4 days.</p>
            : <button className="pill" onClick={() => void start()} data-testid="solo-start">{mine ? 'It got cut off. Try once more' : 'Start'}</button>}
        </div>
      )}
    </section>
  )
}

function Result({ game, mine, theirs, partner }: { game: SoloGame; mine: SoloEntry; theirs: SoloEntry | null; partner: Player }) {
  const [a, b] = [mine.score ?? 0, theirs?.score ?? 0]
  const next = nextTier(game, a)
  return (
    <div className="card stack" data-testid="solo-result">
      <p className="prove-headline">{describeSolo(game, a)}</p>
      <p className="center-text"><Pips n={mine.points ?? 1} /> <b>+{mine.points} miss{mine.points === 1 ? '' : 'es'}</b></p>
      {theirs?.finished ? (
        <div className="prove-pair">
          <div className={`prove-card ${a > b ? 'passed' : ''}`}>
            <span className="prove-who">You</span><span className="prove-claim">{describeSolo(game, a)}</span>
            {a > b && <span className="stamp">+{SOLO_WIN} 🏅</span>}
          </div>
          <div className={`prove-card ${b > a ? 'passed' : ''}`}>
            <span className="prove-who">{partner}</span><span className="prove-claim">{describeSolo(game, b)}</span>
            {b > a && <span className="stamp">+{SOLO_WIN} 🏅</span>}
          </div>
        </div>
      ) : <p className="muted small center-text">{partner} hasn’t played this one yet. If your score holds up, that’s {SOLO_WIN} more for you.</p>}
      {next && <p className="muted small center-text">One more point was at: {next}.</p>}
    </div>
  )
}
