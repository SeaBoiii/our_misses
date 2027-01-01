import { useCallback, useEffect, useState } from 'react'
import { TTL_MAX, ttlPoints } from '../game/batch3'
import type { Backend } from '../lib/backend'
import type { Player, TtlEntry, TtlStatus } from '../game/rules'
import { sfx } from '../lib/sound'

const BLANK = ['', '', '']

/** Two Truths & a Lie: three things about your day, one of them made up. Spot theirs. */
export function TwoTruths({ backend, me, partner, refresh, onBack, onChange, toast, onToday = true }: {
  backend: Backend
  me: Player
  partner: Player
  refresh: number
  onBack(): void
  onChange(s: TtlStatus): void
  toast(text: string, tone?: 'love' | 'warn'): void
  onToday?: boolean
}) {
  const [status, setStatus] = useState<TtlStatus | null>(null)
  const [lines, setLines] = useState(BLANK)
  const [lie, setLie] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)

  const show = useCallback((s: TtlStatus) => { setStatus(s); onChange(s) }, [onChange])
  const load = useCallback(() => {
    backend.ttlToday().then((s) => { if (s) show(s) }).catch(() => { /* try again on next refresh */ })
  }, [backend, show])
  useEffect(() => { load() }, [load, refresh])

  const act = async (fn: () => Promise<TtlStatus>) => {
    setBusy(true)
    sfx.unlock()
    try {
      show(await fn())
      backend.signal({ type: 'ttl_moved' })
      sfx.pop(2)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save that', 'warn')
      load()
    } finally {
      setBusy(false)
    }
  }

  const today = status?.today
  const mine = today?.[me] ?? null
  const theirs = today?.[partner] ?? null
  const ready = lines.every((l) => l.trim().length > 0) && lie !== null

  let body
  if (!status) body = <p className="loading">thinking of a good lie…</p>
  else if (!mine && !onToday) {
    body = (
      <div className="card stack" data-testid="not-today">
        <p className="prove-headline">Two Truths &amp; a Lie is resting today</p>
        <p className="muted small center-text">The games rotate every day.</p>
      </div>
    )
  } else if (!mine) {
    body = (
      <div className="card stack ttl-card">
        <p className="tot-step">Three things about your day. Make one of them up.</p>
        {lines.map((line, i) => (
          <div key={i} className={`ttl-row ${lie === i ? 'lie' : ''}`}>
            <input
              className="field"
              value={line}
              maxLength={TTL_MAX}
              onChange={(e) => setLines(lines.map((l, j) => (j === i ? e.target.value : l)))}
              placeholder={['I had…', 'I saw…', 'I said…'][i]}
              aria-label={`Thing ${i + 1}`}
              data-testid={`ttl-line-${i}`}
            />
            <button className={`ttl-lie ${lie === i ? 'on' : ''}`} onClick={() => setLie(i)} aria-pressed={lie === i} data-testid={`ttl-lie-${i}`}>
              {lie === i ? '🤥 the lie' : 'lie?'}
            </button>
          </div>
        ))}
        <button className="pill" disabled={busy || !ready} onClick={() => void act(() => backend.ttlWrite(lines.map((l) => l.trim()), lie!))} data-testid="ttl-send">
          Lock in my three
        </button>
        <p className="muted small">
          {theirs ? `${partner} has written theirs. ` : ''}You’ll see {partner}’s once yours are in. Spot their lie for +2, fool them for +1, and +1 for writing yours either way.
        </p>
      </div>
    )
  } else if (!theirs || theirs.written) {
    body = (
      <div className="card stack" data-testid="ttl-waiting">
        <Mine entry={mine} />
        <p className="muted small">Yours are in. Waiting for {partner} to write theirs…</p>
      </div>
    )
  } else if (mine.guess === null || mine.guess === undefined) {
    body = (
      <div className="card stack ttl-card">
        <p className="tot-step">Which one of {partner}’s is the lie?</p>
        <div className="ttl-guesses">
          {theirs.statements!.map((s, i) => (
            <button key={i} className="tot-option ttl-guess" disabled={busy} onClick={() => void act(() => backend.ttlGuess(i))} data-testid={`ttl-guess-${i}`}>{s}</button>
          ))}
        </div>
      </div>
    )
  } else if (!today!.revealed) {
    body = (
      <div className="card stack" data-testid="ttl-waiting-guess">
        <p>You think {partner}’s lie is <b>“{theirs.statements![mine.guess]}”</b>.</p>
        <p className="muted small">Waiting for {partner} to guess yours…</p>
      </div>
    )
  } else {
    const myPts = ttlPoints(mine.guess, theirs.lie!, theirs.guess!, mine.lie!)
    const theirPts = ttlPoints(theirs.guess!, mine.lie!, mine.guess, theirs.lie!)
    body = (
      <div className="card stack" data-testid="ttl-reveal">
        <Reveal who="You" entry={mine} guessed={theirs.guess!} by={partner} />
        <Reveal who={partner} entry={theirs} guessed={mine.guess} by="you" />
        <p className="center-text">You +{myPts} · {partner} +{theirPts} misses</p>
      </div>
    )
  }

  return (
    <section className="prove" aria-labelledby="ttl-title">
      <div className="history-top">
        <button className="link back" onClick={onBack}>← back to the rope</button>
        <h2 id="ttl-title">Two Truths &amp; a Lie 🤥</h2>
      </div>
      {body}
    </section>
  )
}

function Mine({ entry }: { entry: TtlEntry }) {
  return (
    <ol className="ttl-list">
      {entry.statements!.map((s, i) => <li key={i} className={i === entry.lie ? 'lie' : ''}>{s}{i === entry.lie ? ' 🤥' : ''}</li>)}
    </ol>
  )
}

function Reveal({ who, entry, guessed, by }: { who: string; entry: TtlEntry; guessed: number; by: string }) {
  return (
    <div className="ttl-reveal">
      <p className="prove-who">{who}{who === 'You' ? 'r three' : '’s three'}</p>
      <ol className="ttl-list">
        {entry.statements!.map((s, i) => (
          <li key={i} className={`${i === entry.lie ? 'lie' : ''} ${i === guessed ? 'picked' : ''}`}>
            {s}{i === entry.lie ? ' 🤥' : ''}{i === guessed ? <em> ← {by} picked</em> : null}
          </li>
        ))}
      </ol>
      <p className="muted small">{guessed === entry.lie ? `Spotted! ${by === 'you' ? 'You' : by} saw through it.` : `Fooled ${by === 'you' ? 'you' : by}!`}</p>
    </div>
  )
}
