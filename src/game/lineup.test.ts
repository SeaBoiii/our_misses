import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { dailyOn, DAILY_CYCLE, lineupFor, nextDay, playOn, SOLO_CYCLE, TOGETHER_CYCLE, VERSUS_CYCLE } from './lineup'

// The lineup the database runs is the one in the newest migration that defines it.
const dir = new URL('../../supabase/migrations/', import.meta.url)
const migration = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort().reverse()
  .map((f) => readFileSync(new URL(f, dir), 'utf8')).find((sql) => sql.includes('-- lineup:start'))!
const block = migration.slice(migration.indexOf('-- lineup:start'), migration.indexOf('-- lineup:end'))
const words = (list: string) => list.split(',').map((s) => s.trim().replace(/'/g, ''))
const TOGETHER = ['chapteh', 'cannot', 'draw', 'sync', 'story']

describe('the daily lineup', () => {
  it('matches the database’s cycles exactly', () => {
    expect(words(/'daily', \(array\[([^\]]*)\]/.exec(block)![1])).toEqual(DAILY_CYCLE)
    expect([...block.matchAll(/'(\[[^']*\])'::jsonb/g)].map((m) => JSON.parse(m[1]))).toEqual(VERSUS_CYCLE)
    expect([...block.matchAll(/to_jsonb\(\(array\[([^\]]*)\]/g)].map((m) => words(m[1]))).toEqual([TOGETHER_CYCLE, ...SOLO_CYCLE])
    for (const [list, n] of [[DAILY_CYCLE, 'daily'], [VERSUS_CYCLE, 'versus'], [TOGETHER_CYCLE, 'together'], [SOLO_CYCLE[0], 'solo']] as const) {
      expect(block, n).toContain(`% ${list.length}) + 1]`)
    }
  })

  it('agrees with the SQL suite about real dates', () => {
    expect(lineupFor('2026-11-22')).toEqual({ day: '2026-11-22', daily: 'doodle', play: ['tug', 'kopi', 'quick', 'cannot'], solo: ['kopi', 'pour'] })
    expect(lineupFor('2026-11-23')).toEqual({ day: '2026-11-23', daily: 'ttl', play: ['chope', 'pairs', 'mrt', 'sync'], solo: ['tower', 'quiz'] })
    // The switch from the old rotation: 1 Jan was Heart to Heart, and 2 and 3 Jan were already announced.
    expect(['2027-01-02', '2027-01-03'].map((d) => lineupFor(d).daily)).toEqual(['agak', 'doodle'])
  })

  it('changes every day and gives every game a fair share', () => {
    let day = '2026-12-01'
    const seen: Record<string, number> = {}
    // 330 days is every cycle (6, 11 and 5 days) lining up again.
    for (let i = 0; i < 330; i++) {
      const today = lineupFor(day)
      const tomorrow = lineupFor(nextDay(day))
      expect(tomorrow.daily).not.toBe(today.daily)
      expect(tomorrow.play[3]).not.toBe(today.play[3])
      expect(tomorrow.play.slice(0, 3).filter((g) => today.play.includes(g)).length).toBeLessThanOrEqual(1)
      expect(new Set(today.play).size).toBe(4)
      expect(today.play.filter((g) => TOGETHER.includes(g))).toEqual([today.play[3]])
      expect(new Set([...today.solo!, ...tomorrow.solo!]).size).toBe(4) // never yesterday's solo games
      for (const g of [today.daily, ...today.play]) seen[g] = (seen[g] ?? 0) + 1
      day = nextDay(day)
    }
    expect(seen).toEqual({
      prove: 55, tot: 55, hth: 55, agak: 55, doodle: 55, ttl: 55,
      tug: 90, pour: 90, quiz: 90, mrt: 90, kopi: 90, sps: 90, golf: 90, chope: 90, pairs: 90, quick: 90, tower: 90,
      chapteh: 66, cannot: 66, draw: 66, sync: 66, story: 66,
    })
  })

  it('shows everything while the lineup is unknown', () => {
    expect(dailyOn(null, 'prove') && dailyOn(null, 'ttl')).toBe(true)
    expect(playOn(lineupFor('2026-11-22'), 'mrt')).toBe(false)
    expect(playOn({ ...lineupFor('2026-11-22'), all: true }, 'mrt')).toBe(true)
  })
})
