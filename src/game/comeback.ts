// Comeback missu: once a day, whoever is behind can hold on for 20 seconds and win part of the
// gap back. Mirrors our_misses_comeback_* in supabase/migrations/202701010001_solo_and_comeback.sql.
import { createRng, hashSeed } from '../pour/rng'

export const COMEBACK_MIN_GAP = 5
export const COMEBACK_MAX = 60
/** A grip this good also fills your hearts back up. */
export const SECOND_WIND = 60
/** The most a perfect grip wins back: 30% of the gap, or half of it on the season's last day. */
export function comebackUpTo(gap: number, lastDay: boolean) {
  if (gap < COMEBACK_MIN_GAP) return 0
  return Math.min(COMEBACK_MAX, Math.ceil((gap * (lastDay ? 5 : 3)) / 10))
}
/** `gap` is the smaller of the gap when you started and when you finished, so it never overshoots. */
export const comebackPoints = (gap: number, lastDay: boolean, grip: number) =>
  gap < 1 ? 0 : Math.max(1, Math.round((comebackUpTo(gap, lastDay) * grip) / 100))

// ---- The grip game: hold to rise, let go to fall, stay with the drifting zone -------------
export const GRIP_MS = 20_000
const UP = 1.9
const DOWN = 1.5
const DRAG = 1.6
const STEP = 1 / 60
export interface Grip { t: number; p: number; v: number; inside: number; acc: number; phase: [number, number] }
export function gripStart(seed: number): Grip {
  const rand = createRng(hashSeed(`missu:grip:${seed}`))
  return { t: 0, p: 0.5, v: 0, inside: 0, acc: 0, phase: [rand() * Math.PI * 2, rand() * Math.PI * 2] }
}
/** Where the zone is (0 bottom, 1 top) and how far it reaches either side. It wanders faster and shrinks. */
export function gripZone(g: Pick<Grip, 't' | 'phase'>) {
  const k = 0.55 + 0.45 * (g.t / 20)
  const c = 0.5 + 0.2 * Math.sin(g.t * 0.9 * k + g.phase[0]) + 0.13 * Math.sin(g.t * 1.9 * k + g.phase[1])
  return { c: Math.min(0.84, Math.max(0.16, c)), half: 0.17 - 0.06 * Math.min(1, g.t / 20) }
}
/** Advance by `dt` seconds in fixed steps (the same on every phone), stopping at 20 seconds. */
export function gripStep(g: Grip, holding: boolean, dt: number) {
  g.acc += Math.min(dt, 0.1)
  while (g.acc >= STEP && g.t * 1000 < GRIP_MS) {
    g.acc -= STEP
    g.t += STEP
    g.v += ((holding ? UP : -DOWN) - g.v * DRAG) * STEP
    g.p += g.v * STEP
    if (g.p < 0) { g.p = 0; g.v = Math.max(0, g.v) }
    if (g.p > 1) { g.p = 1; g.v = Math.min(0, g.v) }
    const z = gripZone(g)
    if (Math.abs(g.p - z.c) <= z.half) g.inside += STEP
  }
}
export const gripDone = (g: Grip) => g.t * 1000 >= GRIP_MS
/** 0-100: the share of the 20 seconds you held on. */
export const gripScore = (g: Grip) => Math.min(100, Math.round((g.inside * 100_000) / GRIP_MS))
