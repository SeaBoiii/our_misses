import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { GRIP_MS, gripDone, gripScore, gripStart, gripStep, gripZone, SECOND_WIND, type Grip } from '../game/comeback'
import type { ComebackStatus, Player } from '../game/rules'
import type { Backend } from '../lib/backend'
import { sfx } from '../lib/sound'
import { Rope } from './Rope'
import { SleepyButton } from './SleepyButton'

type Phase = { kind: 'view' } | { kind: 'countdown'; n: number; seed: number; upTo: number } | { kind: 'holding'; seed: number; upTo: number } | { kind: 'saving'; grip: number }

/** Comeback missu: when you're behind, hold on for 20 seconds and drag part of the gap back. */
export function Comeback({ backend, me, partner, score, hearts, onBack, onDone, toast }: {
  backend: Backend
  me: Player
  partner: Player
  /** This season so far. */
  score: Record<Player, number>
  /** How many hearts you're holding: worth sending before a second wind refills them. */
  hearts: number
  onBack(): void
  onDone(s: ComebackStatus): void
  toast(text: string, tone?: 'love' | 'warn'): void
}) {
  const [status, setStatus] = useState<ComebackStatus | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'view' })
  const load = useCallback(() => {
    backend.comebackToday().then((s) => { if (s) setStatus(s) }).catch(() => { /* the button retries */ })
  }, [backend])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (phase.kind !== 'countdown') return
    const id = setTimeout(() => {
      if (phase.n > 1) { sfx.tick(); setPhase({ ...phase, n: phase.n - 1 }) }
      else { sfx.go(); setPhase({ kind: 'holding', seed: phase.seed, upTo: phase.upTo }) }
    }, 700)
    return () => clearTimeout(id)
  }, [phase])

  const start = async () => {
    sfx.unlock()
    try {
      const s = await backend.comebackStart()
      sfx.tick()
      setPhase({ kind: 'countdown', n: 3, seed: s.seed, upTo: s.up_to })
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not start', 'warn')
      load()
    }
  }
  const finish = useCallback(async (grip: number) => {
    setPhase({ kind: 'saving', grip })
    for (let i = 0; ; i++) {
      try {
        const s = await backend.comebackFinish(grip)
        setStatus(s)
        onDone(s)
        if (s.mine?.second_wind) sfx.sameBrain()
        else sfx.win()
        break
      } catch (e) {
        if (i < 5) { await new Promise((r) => setTimeout(r, 1_000)); continue }
        toast(e instanceof Error ? e.message : 'Could not save your comeback', 'warn')
        load()
        break
      }
    }
    setPhase({ kind: 'view' })
  }, [backend, load, onDone, toast])

  if (phase.kind !== 'view') {
    return (
      <section className="prove" aria-label="Comeback missu">
        <div className="prove-top"><h2>🔥 Comeback missu</h2></div>
        {phase.kind === 'countdown' && <div className="countdown" aria-live="assertive" data-testid="countdown">{phase.n}</div>}
        {phase.kind === 'holding' && <HoldOn seed={phase.seed} upTo={phase.upTo} me={me} score={score} demo={backend.kind === 'demo'} onDone={(g) => void finish(g)} />}
        {phase.kind === 'saving' && <p className="loading center-text">hauling it in… {phase.grip}% grip</p>}
      </section>
    )
  }

  const mine = status?.mine ?? null
  return (
    <section className="prove" aria-labelledby="comeback-title">
      <div className="history-top">
        <button className="link back" onClick={onBack}>← back to the rope</button>
        <h2 id="comeback-title">Comeback missu 🔥</h2>
      </div>
      {!status ? <p className="loading">measuring the rope…</p> : mine?.finished ? (
        <div className="card stack" data-testid="comeback-result">
          <p className="prove-headline">{mine.points ? `You won back ${mine.points}!` : 'You were already level!'}</p>
          <p className="center-text">{mine.grip}% grip · {mine.gap} behind, now {status.behind > 0 ? status.behind : 'level or better'}.</p>
          <p className="center-text">{mine.second_wind
            ? <><b>Second wind! ♥♥♥</b><br />Your hearts are full again. Go and send them.</>
            : <>A {SECOND_WIND}% grip would have filled your hearts back up too.</>}</p>
          <p className="muted small center-text">One comeback a day. If you’re still behind tomorrow, there’s another.</p>
          <SleepyButton onClick={onBack}>{mine.second_wind ? 'Send them' : 'Back to the rope'}</SleepyButton>
        </div>
      ) : status.up_to === 0 ? (
        <div className="card stack" data-testid="comeback-none">
          <p className="prove-headline">No comeback needed</p>
          <p className="muted small center-text">It opens when you’re 5 or more behind. It works the same for both of you.</p>
        </div>
      ) : (
        <div className="card stack">
          <p className="prove-ask">You’re {status.behind} behind. Hold on tight.</p>
          <p>Hold to climb, let go to slip, and stay inside the glow for 20 seconds. The better your grip, the more of the gap you drag back: <b>up to {status.up_to}</b>{status.last_day ? ', because it’s the last day and everything’s bigger' : ''}.</p>
          <p>Hold on for {SECOND_WIND}% of it and you get a <b>second wind</b>: all 3 hearts back, ready to send.</p>
          {hearts > 0 && <p className="comeback-tip">💡 You still have {'♥'.repeat(hearts)}. Send {hearts === 1 ? 'it' : 'them'} first, so a second wind isn’t wasted.</p>}
          {mine && mine.tries >= 2
            ? <p className="muted small center-text">Both tries got cut off today. There’s another tomorrow.</p>
            : <button className="pill" onClick={() => void start()} data-testid="comeback-start">{mine ? 'It got cut off. Try once more' : 'Start my comeback'}</button>}
          <p className="muted small">Once a day, for whoever’s behind. It can’t put you in front of {partner} by itself. Your hearts have to do that.</p>
        </div>
      )}
    </section>
  )
}

/** The grip game itself. Drawn straight onto the page each frame; React only hears about whole points. */
function HoldOn({ seed, upTo, me, score, demo, onDone }: { seed: number; upTo: number; me: Player; score: Record<Player, number>; demo: boolean; onDone(grip: number): void }) {
  const [won, setWon] = useState(0)
  const [pull, setPull] = useState({ by: me, n: 0 })
  const [down, setDown] = useState(false)
  const g = useRef<Grip>(gripStart(seed))
  const holding = useRef(false)
  const zone = useRef<HTMLDivElement>(null)
  const heart = useRef<HTMLDivElement>(null)
  const bar = useRef<HTMLSpanElement>(null)
  const pad = useRef<HTMLDivElement>(null)
  const done = useRef(onDone)
  useEffect(() => { done.current = onDone }, [onDone])
  const hold = useCallback((on: boolean) => { holding.current = on; setDown(on) }, [])

  useEffect(() => {
    const s = (g.current = gripStart(seed))
    let last = performance.now()
    let raf = 0
    let shown = 0
    const frame = (now: number) => {
      gripStep(s, holding.current, (now - last) / 1000)
      last = now
      const z = gripZone(s)
      const inside = Math.abs(s.p - z.c) <= z.half
      if (zone.current) {
        zone.current.style.bottom = `${(z.c - z.half) * 100}%`
        zone.current.style.height = `${z.half * 200}%`
      }
      if (heart.current) heart.current.style.bottom = `${s.p * 100}%`
      if (bar.current) bar.current.style.width = `${Math.max(0, 100 - s.t * 5)}%`
      pad.current?.classList.toggle('inside', inside)
      const points = Math.round((upTo * gripScore(s)) / 100)
      if (points > shown) { shown = points; setWon(points); setPull((p) => ({ ...p, n: p.n + 1 })); sfx.heartbeat() }
      if (gripDone(s)) { done.current(gripScore(s)); return }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    // The demo (and its tests) can see where to hold.
    if (demo) (window as unknown as { __missuGrip?: unknown }).__missuGrip = { want: () => s.p + s.v * 0.16 < gripZone(s).c, ms: GRIP_MS }
    return () => cancelAnimationFrame(raf)
  }, [demo, seed, upTo])
  // Space works too.
  useEffect(() => {
    const key = (on: boolean) => (e: KeyboardEvent) => { if (e.code === 'Space') { e.preventDefault(); hold(on) } }
    const [kd, ku] = [key(true), key(false)]
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku) }
  }, [hold])

  const press = (e: PointerEvent<HTMLDivElement>) => { e.preventDefault(); if (e.isTrusted) e.currentTarget.setPointerCapture(e.pointerId); hold(true) }
  const now = { ...score, [me]: score[me] + won }
  return (
    <div className="holdon" data-testid="holdon">
      <div className="holdon-head"><span>won back</span><b data-testid="holdon-won">+{won}</b><span>of {upTo}</span></div>
      <Rope aleem={now.Aleem} nurul={now.Nurul} me={me} here={[]} pull={pull} />
      <div className="catch-bar"><span ref={bar} /></div>
      <div
        ref={pad}
        className={`holdon-pad ${down ? 'down' : ''}`}
        onPointerDown={press}
        onPointerUp={() => hold(false)}
        onPointerCancel={() => hold(false)}
        onContextMenu={(e) => e.preventDefault()}
        role="button"
        aria-label="Hold on"
        data-testid="holdon-pad"
      >
        <div className="holdon-track">
          <div ref={zone} className="holdon-zone" />
          <div ref={heart} className="holdon-heart" aria-hidden="true">♥</div>
        </div>
        <p className="holdon-hint">{down ? 'climbing…' : 'hold anywhere here'}</p>
      </div>
    </div>
  )
}
