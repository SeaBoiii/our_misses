import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { comebackPoints, comebackUpTo, GRIP_MS, gripDone, gripScore, gripStart, gripStep, gripZone, SECOND_WIND } from './comeback'
import { weekTotalsFrom, type MissEvent } from './rules'
import { describeSolo, nextTier, SOLO_HOW, SOLO_TIERS, soloPoints, soloScore, type SoloGame } from './solo'

const sql = readFileSync(new URL('../../supabase/migrations/202701010001_solo_and_comeback.sql', import.meta.url), 'utf8')

describe('solo games', () => {
  it('pays by the same tiers as the database', () => {
    const block = sql.slice(sql.indexOf('-- solo-tiers:start'), sql.indexOf('-- solo-tiers:end'))
    const tiers = Object.fromEntries([...block.matchAll(/when '(\w+)' then array\[([\d, ]+)\]/g)].map((m) => [m[1], m[2].split(',').map(Number)]))
    expect(tiers).toEqual(SOLO_TIERS)
    expect(Object.keys(SOLO_HOW).sort()).toEqual(Object.keys(SOLO_TIERS).sort())
  })

  it('gives 1 for turning up and 5 at the top', () => {
    for (const game of Object.keys(SOLO_TIERS) as SoloGame[]) {
      expect(soloPoints(game, 0)).toBe(1)
      expect(SOLO_TIERS[game].map((at) => soloPoints(game, at))).toEqual([2, 3, 4, 5])
      expect(soloPoints(game, SOLO_TIERS[game][0] - 1)).toBe(1)
    }
  })

  it('scores a go as the database does', () => {
    expect(soloScore('tower', 18, false, 40)).toBe(18)
    expect(soloScore('kopi', 99, false, 62)).toBe(40)
    expect(soloScore('pour', 3, false, 180)).toBe(30)
    expect(soloScore('pour', 6, true, 45.9)).toBe(235)
    expect(soloScore('pour', 6, true, 5)).toBe(0) // nobody's that quick
    expect(soloScore('quick', 1_400, false, 12)).toBe(0)
  })

  it('says it in words, and what the next point needed', () => {
    expect([describeSolo('pour', 235), describeSolo('pour', 30), describeSolo('golf', 31), describeSolo('tower', 0)])
      .toEqual(['solved in 45s', '3 bottles', '9 strokes', 'barely started'])
    expect(nextTier('tower', 17)).toBe('21 slices high')
    expect(nextTier('tower', 21)).toBeNull()
  })
})

describe('Comeback missu', () => {
  it('offers part of the gap, more on the last day, and never the whole of it', () => {
    expect([4, 5, 41, 125, 400].map((g) => comebackUpTo(g, false))).toEqual([0, 2, 13, 38, 60])
    expect([5, 41, 125].map((g) => comebackUpTo(g, true))).toEqual([3, 21, 60])
    for (let gap = 1; gap < 300; gap++) for (const last of [true, false]) expect(comebackPoints(gap, last, 100)).toBeLessThanOrEqual(gap)
    expect([comebackPoints(24, false, 75), comebackPoints(24, false, 0), comebackPoints(0, false, 100)]).toEqual([6, 1, 0])
  })

  const play = (seed: number, hold: (g: ReturnType<typeof gripStart>) => boolean, frame = 1 / 60) => {
    const g = gripStart(seed)
    while (!gripDone(g)) {
      gripStep(g, hold(g), frame)
      const z = gripZone(g)
      expect(z.c - z.half).toBeGreaterThan(0)
      expect(z.c + z.half).toBeLessThan(1)
    }
    expect(g.t * 1000).toBeGreaterThanOrEqual(GRIP_MS)
    return gripScore(g)
  }
  it('rewards following the zone, not just holding on or mashing', () => {
    for (const seed of [1, 7, 42, 1_234_567]) {
      expect(play(seed, (g) => g.p + g.v * 0.16 < gripZone(g).c)).toBeGreaterThan(90)
      expect(play(seed, () => true)).toBeLessThan(35)
      expect(play(seed, () => false)).toBeLessThan(35)
    }
  })
  it('plays the same on a slow phone and a fast one', () => {
    const follow = (g: ReturnType<typeof gripStart>) => g.p + g.v * 0.16 < gripZone(g).c
    expect(play(9, follow, 1 / 30)).toBeGreaterThanOrEqual(SECOND_WIND)
    expect(play(9, follow, 1 / 120)).toBeGreaterThanOrEqual(SECOND_WIND)
  })
})

describe('the history board', () => {
  it('adds up solo and comeback points', () => {
    const e = (player: 'Aleem' | 'Nurul', kind: MissEvent['kind'], points: number): MissEvent =>
      ({ id: 1, player, kind, charge: null, rally_length: null, rally_bonus: 0, points, ref_id: null, created_at: '2027-01-02T04:00:00Z' })
    const [w] = weekTotalsFrom([e('Aleem', 'solo', 4), e('Aleem', 'solo_win', 2), e('Nurul', 'solo', 3), e('Aleem', 'comeback', 21), e('Nurul', 'daily', 1)])
    expect([w.aleem, w.nurul, w.aleem_solo, w.nurul_solo, w.aleem_comeback, w.nurul_comeback]).toEqual([27, 4, 6, 3, 21, 0])
  })
})
