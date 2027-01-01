import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { QUICK_FALSE_START_MS, QUICK_ROUNDS, QUICK_ROUND_MS, QUICK_SLOW_MS, quickDelays, quickScore } from '../game/batch3'
import type { Duel } from '../game/rules'
import type { RoundApi } from '../lib/useDuel'
import { sfx } from '../lib/sound'

/** Quick Draw: five rounds. Wait for DRAW, then tap. Jump early and it costs you a second. */
export function QuickDraw({ duel, game, demo = false }: { duel: RoundApi; game: Pick<Duel, 'seed' | 'starts_at'>; demo?: boolean }) {
  const delays = useMemo(() => quickDelays(game.seed), [game.seed])
  const start = Date.parse(game.starts_at)
  const [times, setTimes] = useState<number[]>([])
  const [theirs, setTheirs] = useState<number[]>([])
  const [now, setNow] = useState(() => duel.serverNow())
  const timesRef = useRef(times)
  timesRef.current = times
  const api = useRef(duel)
  api.current = duel

  // The round we're in, and when its signal shows (server time).
  const round = Math.min(QUICK_ROUNDS - 1, Math.max(0, Math.floor((now - start) / QUICK_ROUND_MS)))
  const signalAt = (r: number) => start + r * QUICK_ROUND_MS + delays[r]
  const answered = times.length > round
  const showing = !answered && now >= signalAt(round)
  const finished = times.length === QUICK_ROUNDS

  const record = (ms: number) => {
    const next = [...timesRef.current, ms]
    timesRef.current = next
    setTimes(next)
    api.current.backend.signal({ type: 'quick', round: next.length - 1, ms })
    // Score as if every round still to come is a slow one, so a timeout stays fair.
    api.current.setScore(quickScore([...next, ...Array(QUICK_ROUNDS - next.length).fill(QUICK_SLOW_MS)]))
    if (next.length === QUICK_ROUNDS) setTimeout(() => api.current.giveUp(), 1_200)
  }

  useEffect(() => {
    api.current.setScore(quickScore(Array(QUICK_ROUNDS).fill(QUICK_SLOW_MS)))
    const id = setInterval(() => {
      const t = api.current.serverNow()
      setNow(t)
      // Too slow: the round goes by.
      const done = timesRef.current.length
      if (done < QUICK_ROUNDS && t > start + done * QUICK_ROUND_MS + delays[done] + QUICK_SLOW_MS) record(QUICK_SLOW_MS)
    }, 16)
    return () => clearInterval(id)
     
  }, [delays, start])
  const { listen } = duel
  useEffect(() => listen((s) => { if (s.type === 'quick') setTheirs((t) => (t.length > s.round ? t : [...t, s.ms])) }), [listen])
  useEffect(() => {
    if (demo) (window as unknown as { __missuQuick?: unknown }).__missuQuick = { signalAt, at: () => api.current.serverNow() }
  })

  const tap = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault()
    if (finished || answered) return
    const t = api.current.serverNow()
    if (t < start + round * QUICK_ROUND_MS) return // between rounds
    if (t < signalAt(round)) { sfx.denied(); record(QUICK_FALSE_START_MS); return }
    sfx.pop(2)
    record(Math.max(0, Math.round(t - signalAt(round))))
  }

  const last = times[times.length - 1]
  const label = finished ? 'Done!' : showing ? 'DRAW!' : answered ? (last === QUICK_FALSE_START_MS ? 'Too soon! +1s' : last >= QUICK_SLOW_MS ? 'Too slow…' : `${last} ms`) : 'Wait for it…'
  return (
    <div className="quick" data-testid="quick">
      <div className="race-head">
        <span>Round {Math.min(round + 1, QUICK_ROUNDS)}/{QUICK_ROUNDS}</span>
        {!duel.solo && <span className="race-them" data-testid="race-them">{duel.partner}: {theirs.length ? `${theirs[theirs.length - 1]} ms` : '…'}</span>}
      </div>
      <button className={`quick-pad ${showing ? 'go' : answered || finished ? 'rest' : 'wait'}`} onPointerDown={tap} onContextMenu={(e) => e.preventDefault()} data-testid="quick-tap">
        <span className="quick-icon" aria-hidden="true">{showing ? '🔥' : answered || finished ? '⏱' : '🤠'}</span>
        <b data-testid="quick-label">{label}</b>
      </button>
      <ol className="quick-times">
        {Array.from({ length: QUICK_ROUNDS }, (_, i) => (
          <li key={i}><span>{times[i] === undefined ? '–' : `${times[i]}`}</span>{!duel.solo && <span className="muted">{theirs[i] === undefined ? '–' : `${theirs[i]}`}</span>}</li>
        ))}
      </ol>
      <p className="muted small">{duel.solo ? 'In milliseconds. The lower the total, the better.' : `You · ${duel.partner}, in milliseconds. Fastest total wins.`}</p>
    </div>
  )
}
