// The daily lineup: each Singapore day has one daily game, three versus games and one
// together game, plus two solo games anyone can play alone. Each slot walks its own short cycle, so every game in a slot comes up equally
// often and never two days running (the versus cycle was made once by a script; two days in a
// row share at most one versus game).
// Mirrors our_misses_private.lineup in the newest migration that has the lineup markers
// (lineup.test.ts compares them).
import type { SoloGame } from './solo'
import type { VsGame } from './rules'

export type DailyGame = 'prove' | 'tot' | 'hth' | 'agak' | 'doodle' | 'ttl'
export interface Lineup {
  day: string
  daily: DailyGame
  play: VsGame[]
  /** Games you can play alone, any time. (Missing until the database has them.) */
  solo?: SoloGame[]
  /** Demo/testing only: every game is on. */
  all?: boolean
}
export interface Lineups { today: Lineup; tomorrow: Lineup }

/** One a day, in this order. */
export const DAILY_CYCLE: DailyGame[] = ['hth', 'agak', 'doodle', 'ttl', 'tot', 'prove']
/** Three a day, on their own cycle: every game equally often, consecutive days sharing at most one. */
export const VERSUS_CYCLE: VsGame[][] = [
  ['tug', 'kopi', 'quick'],
  ['chope', 'pairs', 'mrt'],
  ['pour', 'golf', 'quiz'],
  ['sps', 'tower', 'kopi'],
  ['chope', 'mrt', 'tug'],
  ['golf', 'quick', 'sps'],
  ['quiz', 'tower', 'pairs'],
  ['pour', 'kopi', 'quick'],
  ['pour', 'mrt', 'chope'],
  ['sps', 'quiz', 'tower'],
  ['golf', 'tug', 'pairs'],
]
/** One a day, in this order. */
export const TOGETHER_CYCLE: VsGame[] = ['sync', 'draw', 'story', 'chapteh', 'cannot']

/** Two a day: a quick one and a longer one, each back every 4 days. */
export const SOLO_CYCLE: [SoloGame[], SoloGame[]] = [['tower', 'quick', 'pairs', 'kopi'], ['quiz', 'golf', 'mrt', 'pour']]

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000)
export const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
export const previousDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)

/** The lineup for a Singapore date (YYYY-MM-DD). */
export function lineupFor(day: string): Lineup {
  const n = dayNumber(day)
  const at = <T,>(list: readonly T[]) => list[((n % list.length) + list.length) % list.length]
  return { day, daily: at(DAILY_CYCLE), play: [...at(VERSUS_CYCLE), at(TOGETHER_CYCLE)], solo: SOLO_CYCLE.map(at) }
}

/** With no lineup yet (or a failed fetch), show everything and let the database decide. */
export const dailyOn = (l: Lineup | null | undefined, g: DailyGame) => !l || Boolean(l.all) || l.daily === g
export const playOn = (l: Lineup | null | undefined, g: VsGame) => !l || Boolean(l.all) || l.play.includes(g)
