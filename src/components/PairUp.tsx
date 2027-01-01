import { useEffect, useMemo, useRef, useState } from 'react'
import { PAIRS, pairsDeal, pairsScore, PAIR_ICONS } from '../game/batch3'
import type { Duel } from '../game/rules'
import type { RoundApi } from '../lib/useDuel'
import { sfx } from '../lib/sound'

/** Pair Up: the same 16 cards on both phones. Flip two at a time; find all 8 pairs in the fewest turns. */
export function PairUp({ duel, game, demo = false }: { duel: RoundApi; game: Pick<Duel, 'seed'>; demo?: boolean }) {
  const deck = useMemo(() => pairsDeal(game.seed), [game.seed])
  const [open, setOpen] = useState<number[]>([])
  const [found, setFound] = useState<Set<number>>(() => new Set())
  const [turns, setTurns] = useState(0)
  const [miss, setMiss] = useState(false)
  const started = useRef(performance.now())
  const api = useRef(duel)
  api.current = duel
  const done = found.size === PAIRS

  useEffect(() => {
    const secs = (performance.now() - started.current) / 1000
    api.current.setScore(pairsScore(found.size, turns, secs))
    if (found.size === PAIRS) {
      const id = setTimeout(() => api.current.giveUp(), 900)
      return () => clearTimeout(id)
    }
  }, [found, turns])

  const flip = (i: number) => {
    if (done || miss || open.includes(i) || found.has(deck[i]) || open.length === 2) return
    sfx.tap()
    const next = [...open, i]
    setOpen(next)
    if (next.length < 2) return
    setTurns((t) => t + 1)
    if (deck[next[0]] === deck[next[1]]) {
      sfx.pop(2)
      setFound((f) => new Set(f).add(deck[i]))
      setOpen([])
    } else {
      setMiss(true)
      setTimeout(() => { setOpen([]); setMiss(false) }, 700)
    }
  }

  const theirs = duel.theirs
  return (
    <div className="pairs" data-testid="pairs">
      <div className="race-head">
        <span>{found.size}/{PAIRS} pairs · {turns} turn{turns === 1 ? '' : 's'}</span>
        {!duel.solo && (
          <span className="race-them" data-testid="race-them">
            {duel.partner}: {theirs >= 200 ? 'all found! 🏁' : `${Math.floor(theirs / 10)}/${PAIRS}`}
          </span>
        )}
      </div>
      <div className="pairs-grid">
        {deck.map((icon, i) => {
          const up = open.includes(i) || found.has(icon)
          return (
            <button
              key={i}
              className={`pair-card ${up ? 'up' : ''} ${found.has(icon) ? 'found' : ''} ${miss && open.includes(i) ? 'miss' : ''}`}
              onClick={() => flip(i)}
              aria-label={up ? PAIR_ICONS[icon].name : 'Face-down card'}
              data-testid={`card-${i}`}
              data-icon={demo ? icon : undefined}
            >
              <span aria-hidden="true">{up ? PAIR_ICONS[icon].icon : '💗'}</span>
            </button>
          )
        })}
      </div>
      {done && <p className="kopi-flash good">All {PAIRS} pairs in {turns} turns!</p>}
    </div>
  )
}
