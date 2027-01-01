import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { STORY_LINE_MAX, STORY_TURN_MS, storyMisses, storyOpener, storyWriter, type StoryLine } from '../game/batch3'
import type { Duel } from '../game/rules'
import type { DuelApi } from '../lib/useDuel'
import { sfx } from '../lib/sound'

/** Our Story, together: take turns adding a line. Every line goes through the database, in order. */
export function OurStory({ duel, game }: { duel: DuelApi; game: Duel }) {
  const { me, partner, backend } = duel
  const [lines, setLines] = useState<StoryLine[]>([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [turnAt, setTurnAt] = useState(() => Date.now())
  const [now, setNow] = useState(() => Date.now())
  const api = useRef(duel)
  api.current = duel
  const list = useRef<HTMLOListElement>(null)

  const n = lines.length + 1
  const myTurn = storyWriter(n, game.started_by) === me && n <= 40
  const written = lines.filter((l) => l.line).length
  const turnLeft = Math.max(0, turnAt + STORY_TURN_MS - now)

  const show = useCallback((next: StoryLine[]) => setLines((prev) => (next.length > prev.length ? next : prev)), [])
  const refresh = useCallback(() => {
    backend.storyGet(game.id).then(show).catch(() => { /* the next nudge or poll retries */ })
  }, [backend, game.id, show])
  useEffect(() => { refresh() }, [refresh])
  useEffect(() => { setTurnAt(Date.now()); list.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }) }, [lines.length])
  useEffect(() => { api.current.setScore(written) }, [written])
  const { listen } = duel
  useEffect(() => listen((s) => { if (s.type === 'story_moved') { sfx.tick(); refresh() } }), [listen, refresh])
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (myTurn) return
    const id = setInterval(refresh, 2_000)
    return () => clearInterval(id)
  }, [myTurn, refresh])

  const add = useCallback(async (line: string) => {
    if (busy) return
    setBusy(true)
    try {
      const next = await backend.storyAdd(game.id, n, line)
      backend.signal({ type: 'story_moved', n })
      if (line.trim()) sfx.pop(2)
      setText('')
      show(next)
    } catch {
      refresh() // out of step with the database: catch up
    } finally {
      setBusy(false)
    }
  }, [backend, busy, game.id, n, refresh, show])
  // Out of time on your turn: it passes to them.
  useEffect(() => { if (myTurn && !busy && turnLeft === 0) void add('') }, [myTurn, busy, turnLeft, add])

  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim()) void add(text) }
  return (
    <div className="story" data-testid="story">
      <div className="race-head">
        <span>{written} line{written === 1 ? '' : 's'} · +{storyMisses(written)} so far</span>
        <span className={`race-them ${myTurn && turnLeft < 6_000 ? 'hurry' : ''}`}>{myTurn ? `your turn · ${Math.ceil(turnLeft / 1000)}s` : `${partner} is writing…`}</span>
      </div>
      <ol className="story-lines" ref={list}>
        <li className="opener">{storyOpener(game.seed)}</li>
        {lines.map((l) => l.line && <li key={l.n} className={l.player === 'Aleem' ? 'a' : 'n'}>{l.line}</li>)}
      </ol>
      <form className="cannot-form" onSubmit={submit}>
        <input
          className="field"
          value={text}
          maxLength={STORY_LINE_MAX}
          disabled={!myTurn}
          onChange={(e) => setText(e.target.value)}
          placeholder={myTurn ? 'What happens next?' : `Waiting for ${partner}…`}
          aria-label="Your line"
          autoComplete="off"
          enterKeyHint="send"
          data-testid="story-input"
        />
        <button className="pill small-pill" type="submit" disabled={!myTurn || busy || !text.trim()} data-testid="story-send">Add</button>
      </form>
      {myTurn && <button className="link" onClick={() => void add('')} disabled={busy}>pass</button>}
    </div>
  )
}
