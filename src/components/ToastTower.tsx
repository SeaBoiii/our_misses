import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { towerDrop, towerSpeed, TOWER_START, TOWER_W } from '../game/batch3'
import type { RoundApi } from '../lib/useDuel'
import { sfx } from '../lib/sound'

interface Slice { left: number; width: number; perfect?: boolean }
const SHOW = 9

/** Toast Tower: tap to drop the sliding slice. Whatever hangs over gets trimmed off. Miss and the tower's done. */
export function ToastTower({ duel, demo = false }: { duel: RoundApi; demo?: boolean }) {
  const [stack, setStack] = useState<Slice[]>([{ left: (TOWER_W - TOWER_START) / 2, width: TOWER_START }])
  const [x, setX] = useState(0)
  const [fell, setFell] = useState(false)
  const [flash, setFlash] = useState<{ text: string; n: number } | null>(null)
  const st = useRef({ stack, x: 0, dir: 1, fell: false })
  const api = useRef(duel)
  api.current = duel

  const height = stack.length - 1
  const top = stack[stack.length - 1]

  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      const s = st.current
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (!s.fell) {
        const w = s.stack[s.stack.length - 1].width
        s.x += s.dir * towerSpeed(s.stack.length - 1) * dt
        if (s.x <= 0) { s.x = 0; s.dir = 1 }
        if (s.x >= TOWER_W - w) { s.x = TOWER_W - w; s.dir = -1 }
        setX(s.x)
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [])

  const drop = (at?: number) => {
    const s = st.current
    if (s.fell) return
    const below = s.stack[s.stack.length - 1]
    const landed = towerDrop(below, at ?? s.x)
    if (!landed) {
      s.fell = true
      setFell(true)
      sfx.lose()
      setTimeout(() => api.current.giveUp(), 1_400)
      return
    }
    s.stack = [...s.stack, landed]
    setStack(s.stack)
    // The next slice comes in from alternating sides.
    s.dir = s.stack.length % 2 ? 1 : -1
    s.x = s.dir === 1 ? 0 : TOWER_W - landed.width
    api.current.setScore(s.stack.length - 1)
    setFlash({ text: landed.perfect ? 'Perfect! ✨' : '', n: s.stack.length })
    sfx.pop(landed.perfect ? 3 : 1)
  }
  useEffect(() => {
    if (demo) (window as unknown as { __missuTower?: unknown }).__missuTower = { dropPerfect: () => drop(st.current.stack[st.current.stack.length - 1].left), miss: () => drop(-999) }
  })

  const tap = (e: PointerEvent<HTMLDivElement>) => { e.preventDefault(); drop() }
  const shown = stack.slice(-SHOW)
  const pct = (v: number) => `${(v / TOWER_W) * 100}%`
  return (
    <div className="tower" data-testid="tower">
      <div className="race-head">
        <span data-testid="tower-height">🍞 {height} high</span>
        {!duel.solo && <span className="race-them" data-testid="race-them">{duel.partner}: {duel.theirs} high</span>}
      </div>
      <div className={`tower-stage ${fell ? 'fell' : ''}`} onPointerDown={tap} role="button" aria-label="Drop the slice" data-testid="tower-tap">
        {!fell && <div className="bread moving" style={{ left: pct(x), width: pct(top.width), bottom: `${shown.length * 26 + 14}px` }} />}
        {shown.map((sl, i) => (
          <div key={stack.length - shown.length + i} className={`bread ${i === 0 && stack.length <= SHOW ? 'plate' : ''} ${sl.perfect ? 'perfect' : ''}`}
            style={{ left: pct(sl.left), width: pct(sl.width), bottom: `${i * 26 + 14}px` }} />
        ))}
        {flash?.text && <span key={flash.n} className="tower-flash">{flash.text}</span>}
        {fell && <span className="tower-flash bad">It fell! {height} high.</span>}
      </div>
      <p className="muted small">Tap anywhere on the counter to drop it.</p>
    </div>
  )
}
