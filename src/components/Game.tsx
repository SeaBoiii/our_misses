import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Backend, Change, Signal } from '../lib/backend'
import { hthOfDay } from '../game/batch1'
import { COMEBACK_MIN_GAP, comebackUpTo } from '../game/comeback'
import { doodleOfDay } from '../game/batch2'
import { PROVE_LEVELS } from '../game/catch'
import { dailyOn, playOn, previousDay, type Lineup, type Lineups } from '../game/lineup'
import { HANDS_DAILY_CAP, reasonOf, REASONS, TAG_WINDOW_MS, totOfDay } from '../game/more'
import { SOLO_TIERS, type SoloGame } from '../game/solo'
import { VS_GAMES } from '../game/vsGames'
import {
  dayKey, history as buildHistory, liveHearts, NoHeartsError, partnerOf, rallyState, seasons, totals, WEEK_MS, weekKey,
  weekStartMs, weekTotalsFrom, emptyWeek,
  type AgakStatus, type ComebackStatus, type DoodleStatus, type SoloStatus, type HthStatus, type StoryRecord, type TtlStatus, type MissEvent, type Player, type ProveStatus, type ReasonCount, type Status, type TotStatus,
  type WeekTotal,
} from '../game/rules'
import type { DailyGame } from '../game/lineup'
import { ago, countdown, weekLabel } from '../lib/format'
import { isMuted, setMuted, sfx } from '../lib/sound'
import { useDuel } from '../lib/useDuel'
import { useHands } from '../lib/useHands'
import { AgakAgak } from './AgakAgak'
import { Comeback } from './Comeback'
import { DoodleDay } from './DoodleDay'
import { TwoTruths } from './TwoTruths'
import { DuelOverlay } from './Duel'
import { HeartToHeart } from './HeartToHeart'
import { History } from './History'
import { HoldHands } from './HoldHands'
import { InstallCard } from './Install'
import { MissButton } from './MissButton'
import { ProveIt } from './ProveIt'
import { Rope } from './Rope'
import { SoloRound } from './SoloRound'
import { ThisOrThat } from './ThisOrThat'

type View = 'rope' | 'history' | 'prove' | 'tot' | 'hth' | 'agak' | 'doodle' | 'ttl' | 'comeback' | `solo-${SoloGame}`
const VIEWS: readonly string[] = ['history', 'prove', 'tot', 'hth', 'agak', 'doodle', 'ttl', 'comeback', ...Object.keys(SOLO_TIERS).map((g) => `solo-${g}`)]
const DAILY_NAME: Record<DailyGame, string> = {
  prove: '🔍 Prove It', tot: '🤔 This or That', hth: '💬 Heart to Heart', agak: '🎯 Agak Agak', doodle: '✏️ Doodle Day', ttl: '🤥 Two Truths & a Lie',
}
const AGAK_VERDICT: Record<number, string> = { 4: 'bullseye! +4 each', 3: 'so close! +3 each', 2: 'agak agak, +2 each', 0: 'way off this time' }
const viewFromHash = (): View => VIEWS.includes(location.hash.slice(1)) ? (location.hash.slice(1) as View) : 'rope'
/** What a 'daily' point was for, in the feed. */
const DID: Record<string, string> = { tot: 'answered This or That', hth: 'answered Heart to Heart', agak: 'gave the Agak Agak clue', doodle: 'drew today’s doodle', ttl: 'wrote three things' }
const gameName = (note?: string | null) => (note && note in VS_GAMES ? VS_GAMES[note as keyof typeof VS_GAMES].name : 'a solo game')

interface Toast { id: number; text: string; tone?: 'love' | 'warn' }
interface Flight { id: number; from: DOMRect; to: DOMRect; size: number; tone: 'out' | 'in' }

const byId = (a: MissEvent, b: MissEvent) => a.id - b.id
const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong')
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function leadLine(a: number, n: number, me: Player) {
  if (a + n === 0) return 'Fresh season. Who blinks first?'
  if (a === n) return 'Dead even. Suspicious.'
  const leader: Player = a > n ? 'Aleem' : 'Nurul'
  const who = leader === me ? 'You are' : `${leader} is`
  const gap = Math.abs(a - n)
  if (gap <= 3) return `${who} barely ahead`
  if (gap <= 12) return `${who} pulling ahead`
  return `${who} down bad 😩`
}

export function Game({ backend, onLeave }: { backend: Backend; onLeave(): void }) {
  const me = backend.me
  const partner = partnerOf(me)
  const [status, setStatus] = useState<Status | null>(null)
  const [events, setEvents] = useState<MissEvent[]>([])
  const [weeks, setWeeks] = useState<WeekTotal[]>([])
  const [here, setHere] = useState<Player[]>([])
  const [offset, setOffset] = useState(0)
  const [clock, setClock] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [flights, setFlights] = useState<Flight[]>([])
  const [sameBrain, setSameBrain] = useState(0)
  const [pull, setPull] = useState<{ by: Player; n: number } | null>(null)
  const [muted, setMutedState] = useState(isMuted)
  const [menu, setMenu] = useState(false)
  const [prove, setProve] = useState<ProveStatus | null>(null)
  const [proveRefresh, setProveRefresh] = useState(0)
  const [tot, setTot] = useState<TotStatus | null>(null)
  const [totRefresh, setTotRefresh] = useState(0)
  const [hth, setHth] = useState<HthStatus | null>(null)
  const [hthRefresh, setHthRefresh] = useState(0)
  const [agak, setAgak] = useState<AgakStatus | null>(null)
  const [agakRefresh, setAgakRefresh] = useState(0)
  const [doodle, setDoodle] = useState<DoodleStatus | null>(null)
  const [doodleRefresh, setDoodleRefresh] = useState(0)
  const [ttl, setTtl] = useState<TtlStatus | null>(null)
  const [ttlRefresh, setTtlRefresh] = useState(0)
  const [stories, setStories] = useState<StoryRecord[]>([])
  const [solo, setSolo] = useState<SoloStatus | null>(null)
  const [soloRefresh, setSoloRefresh] = useState(0)
  const [comeback, setComeback] = useState<ComebackStatus | null>(null)
  const [reasons, setReasons] = useState<ReasonCount[]>([])
  /** Today's rotation (null until loaded, or if it can't be: then everything shows and the database decides). */
  const [lineups, setLineups] = useState<Lineups | null>(null)
  const lineupDay = useRef('')
  /** Why I miss you: the miss you just sent, while it can still be tagged. */
  const [tagFor, setTagFor] = useState<{ id: number; until: number } | null>(null)
  const lastResultsToast = useRef(0)

  const known = useRef(new Set<number>())
  const week = useRef('')
  const eventsRef = useRef(events)
  const seenAtHold = useRef(0)
  const lastBurst = useRef(0)
  const serial = useRef(0)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => { eventsRef.current = events }, [events])

  const now = clock + offset

  const toast = useCallback((text: string, tone?: Toast['tone']) => {
    const id = ++serial.current
    setToasts((t) => [...t.slice(-2), { id, text, tone }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800)
  }, [])

  const fly = useCallback((from: Element | null, to: Element | null, size: number, tone: Flight['tone']) => {
    if (!from || !to || reducedMotion()) return
    const id = ++serial.current
    setFlights((f) => [...f, { id, from: from.getBoundingClientRect(), to: to.getBoundingClientRect(), size, tone }])
  }, [])

  const avatarEl = (p: Player) => document.querySelector(`[data-avatar="${p}"]`)

  const celebrate = useCallback(() => {
    if (Date.now() - lastBurst.current < 4000) return
    lastBurst.current = Date.now()
    setSameBrain(Date.now())
    sfx.sameBrain()
  }, [])

  const load = useCallback(async () => {
    try {
      const s = await backend.status()
      const serverNow = Date.parse(s.now)
      const [ev, wk, pv, tt, lu, ht, ag, dd, tl, so, cb] = await Promise.all([
        backend.weekEvents(new Date(weekStartMs(serverNow)).toISOString()),
        backend.weeks(),
        backend.proveToday().catch(() => null),
        backend.totToday().catch(() => null),
        backend.lineup().catch(() => null),
        backend.hthToday().catch(() => null),
        backend.agakToday().catch(() => null),
        backend.doodleToday().catch(() => null),
        backend.ttlToday().catch(() => null),
        backend.soloToday().catch(() => null),
        backend.comebackToday().catch(() => null),
      ])
      if (tt) setTot(tt)
      if (ht) setHth(ht)
      if (ag) setAgak(ag)
      if (dd) setDoodle(dd)
      if (tl) setTtl(tl)
      if (so) setSolo(so)
      if (cb) setComeback(cb)
      setLineups(lu ?? null)
      lineupDay.current = dayKey(serverNow)
      known.current = new Set(ev.map((e) => e.id))
      week.current = weekKey(serverNow)
      setOffset(serverNow - Date.now())
      setStatus(s)
      setEvents([...ev].sort(byId))
      setWeeks(wk)
      if (pv) setProve(pv)
      setLoadError(null)
    } catch (e) {
      setLoadError(errorText(e))
    }
  }, [backend])

  const refreshStatus = useCallback(() => {
    backend.status().then(setStatus).catch(() => { /* next tick will retry */ })
  }, [backend])

  const receive = useCallback((e: MissEvent, change: Change = 'insert') => {
    if (change === 'update') {
      // Why I miss you: a reason added to a miss already on screen.
      setEvents((prev) => prev.map((x) => (x.id === e.id ? { ...x, ...e } : x)))
      const why = reasonOf(e.reason)
      if (why && e.player !== me) toast(`💭 ${partner}: ${why.icon} ${why.label}`, 'love')
      return
    }
    if (known.current.has(e.id)) return
    known.current.add(e.id)
    if (weekKey(Date.parse(e.created_at)) !== week.current) { void load(); return }
    setEvents((prev) => [...prev, e].sort(byId))
    if (e.kind === 'same_brain') { celebrate(); return }
    if (e.kind === 'prove_it') {
      // Both players' points land together at the reveal: one toast for the pair.
      if (Date.now() - lastResultsToast.current > 5000) { lastResultsToast.current = Date.now(); toast('🔍 Prove It results are in!', 'love') }
      setProveRefresh((n) => n + 1)
      return
    }
    if (e.kind === 'tot') { setTotRefresh((n) => n + 1); return }
    if (e.kind === 'hth') { setHthRefresh((n) => n + 1); return }
    if (e.kind === 'agak') { setAgakRefresh((n) => n + 1); return }
    if (e.kind === 'doodle') { setDoodleRefresh((n) => n + 1); return }
    if (e.kind === 'ttl') { setTtlRefresh((n) => n + 1); return }
    if (e.kind === 'solo') {
      setSoloRefresh((n) => n + 1)
      if (e.player === partner) toast(`🕹️ ${partner} just played ${gameName(e.note)}`, 'love')
      return
    }
    if (e.kind === 'solo_win') {
      setSoloRefresh((n) => n + 1)
      toast(e.player === me ? `🏅 You beat ${partner} at ${gameName(e.note)}! +${e.points}` : `🏅 ${partner} beat you at ${gameName(e.note)}`, 'love')
      return
    }
    if (e.kind === 'comeback') {
      setPull((p) => ({ by: e.player, n: (p?.n ?? 0) + 1 }))
      if (e.player === partner) { sfx.receive(); toast(`🔥 ${partner} is making a comeback! +${e.points}`, 'warn'); refreshStatus() }
      return
    }
    if (e.kind !== 'miss') return
    if (e.player === me) return
    fly(avatarEl(partner), avatarEl(me), e.charge ?? 1, 'in')
    sfx.receive()
    const rally = e.rally_bonus > 0 ? ` · rally ×${e.rally_length}` : ''
    toast(`${partner} misses you ${'♥'.repeat(e.charge ?? 1)}${rally}`, 'love')
    setPull((p) => ({ by: partner, n: (p?.n ?? 0) + 1 }))
    refreshStatus()
  }, [celebrate, fly, load, me, partner, refreshStatus, toast])

  const receiveRef = useRef(receive)
  useEffect(() => { receiveRef.current = receive }, [receive])

  const duel = useDuel({ backend, offset, toast })
  const hands = useHands({ backend, toast })
  const signal = useCallback((s: Signal) => {
    if (s.type === 'prove_played') {
      toast(`🔍 ${partner} just played Prove It`, 'love')
      setProveRefresh((n) => n + 1)
      return
    }
    if (s.type === 'tot_answered') {
      toast(`🤔 ${partner} answered This or That`, 'love')
      setTotRefresh((n) => n + 1)
      return
    }
    if (s.type === 'hth_answered') {
      toast(`💬 ${partner} answered Heart to Heart`, 'love')
      setHthRefresh((n) => n + 1)
      return
    }
    if (s.type === 'ttl_moved') {
      toast(`🤥 ${partner} made a move in Two Truths & a Lie`, 'love')
      setTtlRefresh((n) => n + 1)
      return
    }
    if (s.type === 'doodle_drawn') {
      toast(`✏️ ${partner} drew today’s doodle`, 'love')
      setDoodleRefresh((n) => n + 1)
      return
    }
    if (s.type === 'agak_moved') {
      toast(`🎯 ${partner} made a move in Agak Agak`, 'love')
      setAgakRefresh((n) => n + 1)
      return
    }
    if (s.type === 'hands') { hands.onSignal(s); return }
    duel.onSignal(s)
  }, [duel, hands, partner, toast])
  const signalRef = useRef(signal)
  useEffect(() => { signalRef.current = signal }, [signal])

  useEffect(() => { void load() }, [load])
  useEffect(() => backend.subscribe((e, change) => receiveRef.current(e, change), setHere, (s) => signalRef.current(s)), [backend])
  useEffect(() => {
    if (proveRefresh === 0) return
    backend.proveToday().then(setProve).catch(() => { /* keep the last one */ })
  }, [backend, proveRefresh])
  useEffect(() => {
    if (totRefresh === 0) return
    backend.totToday().then(setTot).catch(() => { /* keep the last one */ })
  }, [backend, totRefresh])
  useEffect(() => {
    if (hthRefresh === 0) return
    backend.hthToday().then(setHth).catch(() => { /* keep the last one */ })
  }, [backend, hthRefresh])
  useEffect(() => {
    if (soloRefresh === 0) return
    backend.soloToday().then(setSolo).catch(() => { /* keep the last one */ })
  }, [backend, soloRefresh])
  useEffect(() => {
    if (ttlRefresh === 0) return
    backend.ttlToday().then(setTtl).catch(() => { /* keep the last one */ })
  }, [backend, ttlRefresh])
  useEffect(() => {
    if (doodleRefresh === 0) return
    backend.doodleToday().then(setDoodle).catch(() => { /* keep the last one */ })
  }, [backend, doodleRefresh])
  useEffect(() => {
    if (agakRefresh === 0) return
    backend.agakToday().then(setAgak).catch(() => { /* keep the last one */ })
  }, [backend, agakRefresh])
  useEffect(() => {
    if (!tagFor) return
    const id = setTimeout(() => setTagFor(null), Math.max(0, tagFor.until - Date.now()))
    return () => clearTimeout(id)
  }, [tagFor])
  useEffect(() => {
    const id = setInterval(() => setClock(Date.now()), 1000)
    const wake = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', wake)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', wake) }
  }, [load])
  useEffect(() => {
    if (week.current && weekKey(now) !== week.current) void load()
    // A new day brings a new lineup (and settles yesterday's Prove It / This or That).
    else if (lineupDay.current && dayKey(now) !== lineupDay.current) void load()
  }, [now, load])
  useEffect(() => {
    if (!sameBrain) return
    const id = setTimeout(() => setSameBrain(0), 3600)
    return () => clearTimeout(id)
  }, [sameBrain])

  // History and Prove It live at #history and #prove so a phone's back gesture returns to the rope.
  const [view, setView] = useState<View>(viewFromHash)
  const pushedView = useRef(false)
  useEffect(() => {
    const sync = () => setView(viewFromHash())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const open = (v: Exclude<View, 'rope'>) => {
    pushedView.current = true
    location.hash = v
  }
  const openHistory = () => {
    open('history')
    backend.weeks().then(setWeeks).catch(() => { /* keep what we have */ })
    backend.reasons().then((r) => setReasons(r ?? [])).catch(() => { /* optional */ })
  }
  useEffect(() => {
    if (view !== 'history') return
    backend.reasons().then((r) => setReasons(r ?? [])).catch(() => { /* optional */ })
    backend.storyAlbum().then((s) => setStories(s ?? [])).catch(() => { /* optional */ })
  }, [view, backend])

  const tagMiss = async (reason: number) => {
    if (!tagFor) return
    const id = tagFor.id
    setTagFor(null)
    try {
      const tagged = await backend.tag(id, reason)
      setEvents((prev) => prev.map((x) => (x.id === id ? { ...x, reason: tagged.reason } : x)))
      const why = reasonOf(reason)
      toast(`${why?.icon} ${partner} will see: ${why?.label}`, 'love')
    } catch (e) {
      toast(errorText(e), 'warn')
    }
  }
  const closeView = () => {
    if (pushedView.current) { pushedView.current = false; window.history.back() }
    else { window.history.replaceState(null, '', location.pathname + location.search); setView('rope') }
  }
  useEffect(() => { window.scrollTo(0, 0) }, [view])

  const weekStart = weekStartMs(now)
  const thisWeek = weekKey(now)
  const score = useMemo(() => totals(events, weekStart, weekStart + WEEK_MS), [events, weekStart])
  const season = useMemo(() => seasons(weeks, thisWeek), [weeks, thisWeek])
  const board = useMemo(() => {
    const live = weekTotalsFrom(events).find((w) => w.week_start === thisWeek)
      ?? emptyWeek(thisWeek)
    return buildHistory(weeks, thisWeek, live)
  }, [events, weeks, thisWeek])
  const rally = rallyState(events, me, now)
  const mine = status ? liveHearts(status.hearts[me], now) : { hearts: 0, nextAt: null }
  const theirs = status ? liveHearts(status.hearts[partner], now) : { hearts: 0, nextAt: null }
  const sameBrains = events.filter((e) => e.kind === 'same_brain' && e.player === me).length

  const onComeback = useCallback((s: ComebackStatus) => { setComeback(s); refreshStatus() }, [refreshStatus])
  const onHoldStart = () => {
    seenAtHold.current = Math.max(0, ...eventsRef.current.filter((e) => e.player === partner && e.kind === 'miss').map((e) => e.id))
    backend.noteHoldStart?.()
  }

  const onSend = async (charge: 1 | 2 | 3, burst: boolean) => {
    setBusy(true)
    fly(button.current, avatarEl(partner), charge, 'out')
    if (burst) sfx.burst()
    else sfx.send(charge)
    try {
      const r = await backend.send(charge, seenAtHold.current)
      setOffset(Date.parse(r.now) - Date.now())
      setStatus((s) => (s ? { ...s, hearts: { ...s.hearts, [me]: r.hearts } } : s))
      const fresh = r.events.filter((e) => !known.current.has(e.id))
      fresh.forEach((e) => known.current.add(e.id))
      setEvents((prev) => [...prev, ...fresh].sort(byId))
      setPull((p) => ({ by: me, n: (p?.n ?? 0) + 1 }))
      const miss = r.events.find((e) => e.kind === 'miss')
      if (miss) setTagFor({ id: miss.id, until: Date.now() + 20_000 })
      if (burst) toast('Missed them too much 💥 +1', 'warn')
      else if (miss && miss.rally_bonus > 0) toast(`Rally ×${miss.rally_length}! +${miss.rally_bonus} bonus`, 'love')
      if (r.events.some((e) => e.kind === 'same_brain')) celebrate()
    } catch (e) {
      sfx.denied()
      if (e instanceof NoHeartsError) toast('Out of hearts. One comes back every 30 minutes.', 'warn')
      else toast(errorText(e), 'warn')
      refreshStatus()
    } finally {
      setBusy(false)
    }
  }

  if (!status) {
    return (
      <main className="screen center">
        {loadError ? (
          <div className="card stack">
            <p>Couldn't reach the rope: {loadError}</p>
            <button className="pill" onClick={() => void load()}>Try again</button>
            <button className="link" onClick={onLeave}>Sign out</button>
          </div>
        ) : <p className="loading">pulling the rope taut…</p>}
      </main>
    )
  }

  const seasonEnds = weekStart + WEEK_MS
  const feed = [...events].reverse().filter((e) => e.kind !== 'same_brain' || e.player === me).slice(0, 6)
  const partnerHere = here.includes(partner)
  const myProve = prove?.today[me] ?? null
  const theirProve = prove?.today[partner] ?? null
  const proveLine = !prove ? '…'
    : !myProve ? `How much did you miss ${partner}?`
      : !myProve.finished ? 'round in progress'
        : prove.today.revealed ? `you ${myProve.passed ? '✓' : '🤥'} · ${partner} ${theirProve?.passed ? '✓' : '🤥'}`
          : `${myProve.passed ? 'proven ✓' : 'bluff 🤥'} · waiting for ${partner}`
  const todaysDuel = events.find((e) => e.kind === 'duel' && dayKey(Date.parse(e.created_at)) === dayKey(now))
  const today: Lineup | null = lineups?.today ?? null
  const playToday = (Object.keys(VS_GAMES) as (keyof typeof VS_GAMES)[]).filter((g) => playOn(today, g))
  const duelLine = !partnerHere ? `${partner} needs to be here`
    : todaysDuel ? `today’s +5 went to ${todaysDuel.player === me ? 'you' : partner}`
      : 'first versus win today +5'
  const tomorrow = lineups?.tomorrow
  const teaser = tomorrow && !tomorrow.all
    ? `Tomorrow: ${DAILY_NAME[tomorrow.daily]} · ${tomorrow.play.map((g) => VS_GAMES[g].icon).join(' ')}`
    : null
  // On a This or That day, yesterday's Prove It results are revealed: keep a way to see them.
  const yesterdayProve = !dailyOn(today, 'prove') && prove?.last?.revealed && prove.last.day === previousDay(dayKey(now))
  const myTot = tot?.today[me] ?? null
  const totLine = !tot ? '…'
    : !myTot ? `${totOfDay(tot.day).a} or ${totOfDay(tot.day).b}?`
      : tot.today.revealed ? 'results are in' : `waiting for ${partner}`
  const myHth = hth?.today[me] ?? null
  const hthLine = !hth ? '…'
    : !myHth ? hthOfDay(hth.day).prompt
      : hth.today.revealed ? 'answers are in 💞' : `waiting for ${partner}`
  const myDoodle = doodle?.today[me] ?? null
  const doodleLine = !doodle ? '…'
    : !myDoodle ? doodleOfDay(doodle.day).prompt
      : doodle.today.revealed ? 'doodles are in 💞' : `waiting for ${partner}`
  const myTtl = ttl?.today[me] ?? null
  const theirTtl = ttl?.today[partner] ?? null
  const ttlLine = !ttl ? '…'
    : !myTtl ? 'write three things, one a lie'
      : ttl.today.revealed ? 'lies revealed 🤥'
        : !theirTtl || theirTtl.written ? `waiting for ${partner}`
          : myTtl.guess === null || myTtl.guess === undefined ? `spot ${partner}’s lie` : `waiting for ${partner}’s guess`
  // How today's daily treats you when only one of you turns up.
  const dailyPays = dailyOn(today, 'prove') ? `Prove It pays out even if ${partner} skips it`
    : dailyOn(today, 'agak') ? 'one gives a clue, the other guesses whenever'
      : '+1 for your part, more once you’ve both done it'
  // Solo games and the comeback, from the live score (so the gap is always the one on the rope).
  const soloLeft = solo?.games.filter((g) => !g[me]?.finished).length ?? 0
  const gap = score[partner] - score[me]
  const comebackUsed = comeback?.day === dayKey(now) && comeback.mine?.finished ? comeback.mine : null
  const lastDay = new Date(now + 8 * 3_600_000).getUTCDay() === 0
  const canComeBack = Boolean(comeback) && !comebackUsed && gap >= COMEBACK_MIN_GAP
  const round = agak?.today ?? null
  const agakLine = !agak ? '…' : !round ? 'resting today'
    : round.needle !== null ? AGAK_VERDICT[round.score ?? 0]
      : round.psychic === me ? (round.clue ? `waiting for ${partner}’s needle` : 'you’re the Psychic 🔮')
        : round.clue ? 'your turn: set the needle' : `waiting for ${partner}’s clue`
  const handsToday = events.filter((e) => e.kind === 'hands' && e.player === me && dayKey(Date.parse(e.created_at)) === dayKey(now))
    .reduce((sum, e) => sum + e.points, 0)
  const handsLine = partnerHere ? `${partner} is here · ${handsToday}/${HANDS_DAILY_CAP} today` : `best when ${partner} is on too`
  const canTag = tagFor && now - (events.find((e) => e.id === tagFor.id) ? Date.parse(events.find((e) => e.id === tagFor.id)!.created_at) : now) < TAG_WINDOW_MS
  const winnerLine = season.lastWeek && (season.lastWeek.winner === 'tie'
    ? `Last week was a tie, ${season.lastWeek.aleem}–${season.lastWeek.nurul}. Same brain.`
    : `Last week 🏆 ${season.lastWeek.winner === me ? 'you' : season.lastWeek.winner} missed more, ${Math.max(season.lastWeek.aleem, season.lastWeek.nurul)}–${Math.min(season.lastWeek.aleem, season.lastWeek.nurul)}`)

  return (
    <main className="screen">
      <header className="top">
        <h1 className="wordmark">miss<span>u</span></h1>
        <div className="top-actions">
          {backend.kind === 'demo' && <span className="demo-tag">demo</span>}
          {view === 'rope' && <button className="icon" aria-label="History" onClick={openHistory}>🏆</button>}
          <button className="icon" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(true)}>⋯</button>
        </div>
      </header>

      {menu && (
        <div className="sheet-backdrop" onClick={() => setMenu(false)}>
          <div className="sheet card" role="dialog" aria-label="Menu" onClick={(e) => e.stopPropagation()}>
            <p className="sheet-who">You’re signed in as <b>{me}</b>{backend.kind === 'demo' && ' (demo)'}.</p>
            <button className="sheet-row" onClick={() => { setMuted(!muted); setMutedState(!muted) }}>{muted ? '🔇 Sound is off' : '🔊 Sound is on'}</button>
            <InstallCard context="menu" dismissible={false} />
            <button className="sheet-row danger" onClick={() => { setMenu(false); onLeave() }}>{backend.kind === 'demo' ? '🔁 Switch player' : '🚪 Sign out of this phone'}</button>
            <button className="link" onClick={() => setMenu(false)}>close</button>
          </div>
        </div>
      )}

      {view === 'history' ? <History data={board} me={me} reasons={reasons} stories={stories} onBack={closeView} />
        : view === 'prove' ? <ProveIt backend={backend} me={me} partner={partner} refresh={proveRefresh} onBack={closeView} onChange={setProve} toast={toast} onToday={dailyOn(today, 'prove')} />
          : view === 'tot' ? <ThisOrThat backend={backend} me={me} partner={partner} refresh={totRefresh} onBack={closeView} onChange={setTot} toast={toast} onToday={dailyOn(today, 'tot')} />
            : view === 'hth' ? <HeartToHeart backend={backend} me={me} partner={partner} refresh={hthRefresh} onBack={closeView} onChange={setHth} toast={toast} onToday={dailyOn(today, 'hth')} />
              : view === 'agak' ? <AgakAgak backend={backend} me={me} partner={partner} refresh={agakRefresh} onBack={closeView} onChange={setAgak} toast={toast} onToday={dailyOn(today, 'agak')} />
                : view === 'doodle' ? <DoodleDay backend={backend} me={me} partner={partner} refresh={doodleRefresh} onBack={closeView} onChange={setDoodle} toast={toast} onToday={dailyOn(today, 'doodle')} />
                  : view === 'ttl' ? <TwoTruths backend={backend} me={me} partner={partner} refresh={ttlRefresh} onBack={closeView} onChange={setTtl} toast={toast} onToday={dailyOn(today, 'ttl')} />
                    : view === 'comeback' ? <Comeback backend={backend} me={me} partner={partner} score={score} hearts={mine.hearts} onBack={closeView} onDone={onComeback} toast={toast} />
                      : view.startsWith('solo-') ? <SoloRound key={view} backend={backend} game={view.slice(5) as SoloGame} me={me} partner={partner} refresh={soloRefresh} onBack={closeView} onChange={setSolo} toast={toast} />
                        : <>
      {winnerLine && <button className="banner" onClick={openHistory}>{winnerLine} <span aria-hidden="true">›</span></button>}

      <section className="card board" aria-label="This week's tug of war">
        <div className="board-head">
          <span>misses this week · {weekLabel(weekKey(now))}</span>
          <span>ends in {countdown(seasonEnds - now)}</span>
        </div>
        <div className="scores">
          {(['Aleem', 'Nurul'] as const).map((p) => (
            <div key={p} className={`score score-${p.toLowerCase()}`}>
              <span className="score-name">{p}{season.trophies[p] > 0 && <small> 🏆{season.trophies[p]}</small>}</span>
              <span className="score-points" data-testid={`score-${p}`}>{score[p]}</span>
            </div>
          ))}
        </div>
        <Rope aleem={score.Aleem} nurul={score.Nurul} me={me} here={here} pull={pull} />
        <p className="lead">{leadLine(score.Aleem, score.Nurul, me)}</p>
        <p className="counter" data-testid="counter">
          <span className="counter-total">💞 <b>{(board.allTime.Aleem + board.allTime.Nurul).toLocaleString('en-SG')}</b> misses between you, all time</span>
          <span className="counter-split">Aleem {board.allTime.Aleem.toLocaleString('en-SG')} · Nurul {board.allTime.Nurul.toLocaleString('en-SG')}</span>
        </p>
      </section>

      {canComeBack && (
        <button className="comeback" onClick={() => open('comeback')} data-testid="open-comeback">
          <span className="comeback-icon" aria-hidden="true">🔥</span>
          <span className="comeback-text">
            <b>Comeback missu</b>
            <small>{gap} behind. Hold on for 20 seconds and win back up to {comebackUpTo(gap, lastDay)}{lastDay ? '. Last day, so it’s worth more' : ''}.</small>
          </span>
          <span aria-hidden="true">›</span>
        </button>
      )}
      {comebackUsed && gap > 0 && (
        <p className="comeback-used" data-testid="comeback-used">🔥 You won back {comebackUsed.points} today{comebackUsed.second_wind ? ' and got a second wind' : ''}. Another go tomorrow.</p>
      )}

      <div className="status-row">
        <span className={`presence ${here.includes(partner) ? 'on' : ''}`}>
          {here.includes(partner) ? `${partner} is here right now` : `${partner} is away`}
        </span>
        <span className="their-hearts" aria-label={`${partner} has ${theirs.hearts} hearts`}>
          {partner}: {'♥'.repeat(theirs.hearts)}{'♡'.repeat(3 - theirs.hearts)}
        </span>
      </div>

      {rally && (
        <p className={`rally rally-${rally.kind}`} data-testid="rally">
          {rally.kind === 'answer'
            ? <>🏓 Miss {partner} back within <b>{countdown(rally.endsAt - now)}</b> for <b>+{rally.bonus}</b></>
            : rally.length > 1
              ? <>🏓 Rally ×{rally.length} · waiting for {partner} ({countdown(rally.endsAt - now)})</>
              : <>🏓 Ball's in {partner}'s court · {countdown(rally.endsAt - now)}</>}
        </p>
      )}

      <MissButton
        ref={button}
        hearts={mine.hearts}
        busy={busy}
        partner={partner}
        onHoldStart={onHoldStart}
        onSend={(c, b) => void onSend(c, b)}
        onDenied={() => { sfx.denied(); toast('Out of hearts. One comes back every 30 minutes.', 'warn') }}
      />

      <div className="hearts" aria-label={`You have ${mine.hearts} of 3 hearts`} data-testid="hearts">
        {[0, 1, 2].map((i) => <span key={i} className={i < mine.hearts ? 'heart full' : 'heart'}>{i < mine.hearts ? '♥' : '♡'}</span>)}
        {mine.nextAt && <small>next in {countdown(mine.nextAt - now)}</small>}
      </div>

      {canTag && (
        <div className="why" role="group" aria-label="Why do you miss them?" data-testid="why">
          <p className="why-title">Why? <small>{partner} will see it</small></p>
          <div className="why-chips">
            {REASONS.map((r) => (
              <button key={r.id} className="why-chip" onClick={() => void tagMiss(r.id)} aria-label={r.label} title={r.label} data-testid={`why-${r.id}`}>
                <span aria-hidden="true">{r.icon}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <section className="card today" aria-label="Today">
        <h2>Today <small>new games every day</small></h2>
        {solo && solo.games.length > 0 && (
          <>
            <p className="today-sub">Just you <small>{soloLeft > 0 ? `any time, no need for ${partner}` : 'all done for today ✓'}</small></p>
            <div className="today-grid" data-testid="solo-games">
              {solo.games.map((g) => (
                <button key={g.game} className={`today-btn ${g[me]?.finished ? 'done' : ''}`} onClick={() => open(`solo-${g.game}`)} data-testid={`open-solo-${g.game}`}>
                  <span className="today-icon" aria-hidden="true">{VS_GAMES[g.game].icon}</span>
                  <span className="today-name">{VS_GAMES[g.game].name}</span>
                  <small>{g[me]?.finished
                    ? `+${g[me]!.points} ✓${g[partner]?.finished ? (g[me]!.score! > g[partner]!.score! ? ' · you beat them 🏅' : g[me]!.score! < g[partner]!.score! ? ` · ${partner} won` : ' · a tie') : ''}`
                    : g[partner] ? `${partner} has played. Beat it!` : 'up to +5'}</small>
                </button>
              ))}
            </div>
            <p className="today-sub">You two <small>{dailyPays}</small></p>
          </>
        )}
        <div className="today-grid">
          {dailyOn(today, 'prove') && (
            <button className="today-btn" onClick={() => open('prove')} data-testid="open-prove">
              <span className="today-icon" aria-hidden="true">🔍</span>
              <span className="today-name">Prove It</span>
              <small>{proveLine}</small>
            </button>
          )}
          {dailyOn(today, 'tot') && (
            <button className="today-btn" onClick={() => open('tot')} data-testid="open-tot">
              <span className="today-icon" aria-hidden="true">🤔</span>
              <span className="today-name">This or That</span>
              <small>{totLine}</small>
            </button>
          )}
          {dailyOn(today, 'hth') && (
            <button className="today-btn" onClick={() => open('hth')} data-testid="open-hth">
              <span className="today-icon" aria-hidden="true">💬</span>
              <span className="today-name">Heart to Heart</span>
              <small className="clamp">{hthLine}</small>
            </button>
          )}
          {dailyOn(today, 'agak') && (
            <button className="today-btn" onClick={() => open('agak')} data-testid="open-agak">
              <span className="today-icon" aria-hidden="true">🎯</span>
              <span className="today-name">Agak Agak</span>
              <small>{agakLine}</small>
            </button>
          )}
          {dailyOn(today, 'doodle') && (
            <button className="today-btn" onClick={() => open('doodle')} data-testid="open-doodle">
              <span className="today-icon" aria-hidden="true">✏️</span>
              <span className="today-name">Doodle Day</span>
              <small className="clamp">{doodleLine}</small>
            </button>
          )}
          {dailyOn(today, 'ttl') && (
            <button className="today-btn" onClick={() => open('ttl')} data-testid="open-ttl">
              <span className="today-icon" aria-hidden="true">🤥</span>
              <span className="today-name">Two Truths &amp; a Lie</span>
              <small>{ttlLine}</small>
            </button>
          )}
          <button className="today-btn" onClick={hands.openScreen} data-testid="open-hands">
            <span className="today-icon" aria-hidden="true">🤝</span>
            <span className="today-name">Hold hands</span>
            <small>{handsLine}</small>
          </button>
          <button className="today-btn wide" onClick={duel.pick} disabled={!partnerHere || duel.phase.kind !== 'idle'} data-testid="open-duel">
            <span className="today-name">🎮 Play</span>
            <span className="today-games" data-testid="today-games">
              {playToday.map((g) => <span key={g} className="game-chip">{VS_GAMES[g].icon} {VS_GAMES[g].name}</span>)}
            </span>
            <small>{duelLine}</small>
          </button>
        </div>
        {yesterdayProve && <button className="link" onClick={() => open('prove')} data-testid="yesterday-prove">🔍 Yesterday’s Prove It results →</button>}
        {teaser && <p className="teaser" data-testid="teaser">{teaser}</p>}
      </section>

      <InstallCard context="game" />

      <section className="card feed" aria-label="This week">
        <h2>This week {sameBrains > 0 && <small>🧠 {sameBrains} Same Brain{sameBrains > 1 ? 's' : ''}</small>}</h2>
        {feed.length === 0 ? <p className="muted">No misses yet this week. Go on, you know you do.</p> : (
          <ul>
            {feed.map((e) => (
              <li key={e.id} className={e.kind === 'miss' ? (e.player === me ? 'mine' : 'theirs') : 'same'}>
                {e.kind === 'same_brain' ? <span>🧠 Same Brain · +3 each</span>
                  : e.kind === 'prove_it' ? <span>🔍 {e.player === me ? 'You' : e.player} proved {PROVE_LEVELS[e.points - 1]?.name} <em>+{e.points}</em></span>
                    : e.kind === 'duel' ? <span>⚔️ {e.player === me ? 'You' : e.player} won VS <em>+{e.points}</em></span>
                      : e.kind === 'hands' ? <span>🤝 {e.player === me ? 'You' : e.player} held hands <em>+{e.points}</em></span>
                        : e.kind === 'tot' ? <span>🤔 {e.player === me ? 'You' : e.player} This or That <em>+{e.points}</em></span>
                          : e.kind === 'rally' ? <span>🪶 {e.player === me ? 'You' : e.player} chapteh rally <em>+{e.points}</em></span>
                          : e.kind === 'hth' ? <span>💬 {e.player === me ? 'You' : e.player} Heart to Heart <em>+{e.points}</em></span>
                          : e.kind === 'agak' ? <span>🎯 {e.player === me ? 'You' : e.player} Agak Agak <em>+{e.points}</em></span>
                          : e.kind === 'cannot' ? <span>🙊 {e.player === me ? 'You' : e.player} Cannot Say! <em>+{e.points}</em></span>
                          : e.kind === 'doodle' ? <span>✏️ {e.player === me ? 'You' : e.player} Doodle Day <em>+{e.points}</em></span>
                          : e.kind === 'draw' ? <span>🎨 {e.player === me ? 'You' : e.player} Draw &amp; Guess <em>+{e.points}</em></span>
                          : e.kind === 'sync' ? <span>🥁 {e.player === me ? 'You' : e.player} In Sync <em>+{e.points}</em></span>
                          : e.kind === 'ttl' ? <span>🤥 {e.player === me ? 'You' : e.player} Two Truths &amp; a Lie <em>+{e.points}</em></span>
                          : e.kind === 'story' ? <span>📖 {e.player === me ? 'You' : e.player} Our Story <em>+{e.points}</em></span>
                          : e.kind === 'daily' ? <span>📅 {e.player === me ? 'You' : e.player} {DID[e.note ?? ''] ?? 'did today’s daily'} <em>+{e.points}</em></span>
                          : e.kind === 'solo' ? <span>{e.note && e.note in VS_GAMES ? VS_GAMES[e.note as keyof typeof VS_GAMES].icon : '🕹️'} {e.player === me ? 'You' : e.player} played {gameName(e.note)} <em>+{e.points}</em></span>
                          : e.kind === 'solo_win' ? <span>🏅 {e.player === me ? 'You' : e.player} had the better {gameName(e.note)} <em>+{e.points}</em></span>
                          : e.kind === 'comeback' ? <span>🔥 {e.player === me ? 'Your' : `${e.player}’s`} comeback missu <em>+{e.points}</em></span>
                            : <span>{e.player === me ? 'You' : e.player} {'♥'.repeat(e.charge ?? 1)}{e.rally_bonus > 0 && <em> +{e.rally_bonus} rally</em>}{reasonOf(e.reason) && <em className="feed-why"> · {reasonOf(e.reason)!.icon} {reasonOf(e.reason)!.label}</em>}</span>}
                <time>{ago(now - Date.parse(e.created_at))}</time>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="foot">
        <p>Hold to charge (up to 3), then tap why. Answer a miss within 5 min for a rally bonus. Send at the same moment for a Same Brain. Hearts refill every 30 min. Two solo games a day, up to +5 each, whoever’s around. The daily game pays +1 for your part and more once you’ve both done it. The first versus win each day is +5; hold hands for up to 5 a day. 5 or more behind? Comeback missu, once a day. Seasons end Sunday midnight.</p>
        {backend.refillHearts && <button className="link" onClick={() => { backend.refillHearts!(); refreshStatus() }}>refill my hearts (demo)</button>}
      </footer>
      </>}

      <DuelOverlay duel={duel} demo={backend.kind === 'demo'} lineup={today} />
      <HoldHands hands={hands} partner={partner} />

      {hands.asked && !hands.open && duel.phase.kind === 'idle' && (
        <div className="nudge card" role="alert" data-testid="hands-nudge">
          <p>🤝 <b>{partner}</b> wants to hold hands</p>
          <div className="pick">
            <button className="pill" onClick={hands.openScreen}>Hold hands</button>
            <button className="pill ghost" onClick={hands.dismiss}>Not now</button>
          </div>
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.tone ?? ''}`}>{t.text}</div>)}
      </div>

      <div className="flights" aria-hidden="true">
        {flights.map((f) => <FlyingHeart key={f.id} flight={f} done={() => setFlights((all) => all.filter((x) => x.id !== f.id))} />)}
      </div>

      {sameBrain > 0 && (
        <div className="same-brain" role="alert" onClick={() => setSameBrain(0)}>
          <div className="same-card">
            <p className="same-title">SAME BRAIN 🧠</p>
            <p>You were missing each other at the very same moment.</p>
            <p className="same-points">+3 each</p>
          </div>
          {Array.from({ length: 14 }, (_, i) => <span key={i} className="confetti" style={{ '--i': i } as CSSProperties}>♥</span>)}
        </div>
      )}
    </main>
  )
}

function FlyingHeart({ flight, done }: { flight: Flight; done(): void }) {
  const el = useRef<HTMLSpanElement>(null)
  const doneRef = useRef(done)
  useEffect(() => {
    const node = el.current
    if (!node) return
    const cx = (r: DOMRect) => r.left + r.width / 2
    const cy = (r: DOMRect) => r.top + r.height / 2
    const x0 = cx(flight.from), y0 = cy(flight.from), x1 = cx(flight.to), y1 = cy(flight.to)
    const lift = Math.min(140, Math.abs(y1 - y0) * 0.4 + 60)
    const s = 0.7 + flight.size * 0.35
    const anim = node.animate([
      { transform: `translate(${x0}px, ${y0}px) translate(-50%, -50%) scale(${s * 0.6})`, opacity: 0.2 },
      { transform: `translate(${(x0 + x1) / 2}px, ${Math.min(y0, y1) - lift}px) translate(-50%, -50%) scale(${s * 1.3})`, opacity: 1, offset: 0.5 },
      { transform: `translate(${x1}px, ${y1}px) translate(-50%, -50%) scale(${s * 0.5})`, opacity: 0 },
    ], { duration: 950, easing: 'cubic-bezier(.3,.7,.4,1)' })
    anim.onfinish = () => doneRef.current()
    return () => anim.cancel()
  }, [flight])
  return <span ref={el} className={`flying ${flight.tone}`}>♥</span>
}
