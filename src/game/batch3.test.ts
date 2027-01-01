import { describe, expect, it } from 'vitest'
import { STORY_OPENERS } from '../content/story'
import {
  pairsDeal, pairsScore, PAIR_ICONS, quickDelays, quickScore, quickTotal, storyMisses, storyOpener, storyWriter,
  towerDrop, TOWER_PERFECT, ttlPoints,
} from './batch3'

describe('Two Truths & a Lie', () => {
  it('pays 2 for spotting their lie and 1 for fooling them', () => {
    expect(ttlPoints(1, 1, 0, 2)).toBe(3) // spotted theirs, they missed mine
    expect(ttlPoints(1, 1, 2, 2)).toBe(2) // both spotted
    expect(ttlPoints(0, 1, 0, 2)).toBe(1) // missed theirs, fooled them
    expect(ttlPoints(0, 1, 2, 2)).toBe(0)
  })
})

describe('Pair Up', () => {
  it('deals the same 8 pairs on both phones, a different 8 each game', () => {
    const deck = pairsDeal(5)
    expect(deck).toEqual(pairsDeal(5))
    expect(deck).toHaveLength(16)
    const counts = new Map<number, number>()
    for (const c of deck) counts.set(c, (counts.get(c) ?? 0) + 1)
    expect([...counts.values()]).toEqual(Array(8).fill(2))
    expect(Math.max(...deck)).toBeLessThan(PAIR_ICONS.length)
    expect(new Set(Array.from({ length: 20 }, (_, i) => [...new Set(pairsDeal(i))].sort().join())).size).toBeGreaterThan(10)
  })
  it('always ranks finishing above any unfinished board', () => {
    expect(pairsScore(7, 30, 89)).toBe(70)
    expect(pairsScore(8, 60, 90)).toBe(200)
    expect(pairsScore(8, 8, 20)).toBe(200 + 400 - 80 - 20)
    expect(pairsScore(8, 8, 0)).toBe(520)
  })
})

describe('Quick Draw', () => {
  it('shows the signal at the same moments on both phones', () => {
    const d = quickDelays(9)
    expect(d).toEqual(quickDelays(9))
    expect(d).toHaveLength(5)
    expect(d.every((ms) => ms >= 1_500 && ms <= 4_000)).toBe(true)
  })
  it('scores 2500 minus your total, so faster is more', () => {
    expect(quickScore([250, 250, 250, 250, 250])).toBe(1_250)
    expect(quickTotal(quickScore([250, 250, 250, 250, 250]))).toBe(1_250)
    expect(quickScore([1_500, 1_500, 1_500, 1_500, 1_500])).toBe(0)
    expect(quickScore([50, 50, 50, 50, 50])).toBe(2_000) // capped like the database
  })
})

describe('Toast Tower', () => {
  it('keeps a perfect drop whole, trims an overhang, and drops a miss', () => {
    const below = { left: 60, width: 170 }
    expect(towerDrop(below, 60 + TOWER_PERFECT)).toEqual({ left: 60, width: 170, perfect: true })
    expect(towerDrop(below, 100)).toEqual({ left: 100, width: 130, perfect: false })
    expect(towerDrop(below, 20)).toEqual({ left: 60, width: 130, perfect: false })
    expect(towerDrop(below, 230)).toBe(null)
  })
})

describe('Our Story', () => {
  it('lets whoever sent the challenge write first, like the database', () => {
    expect([1, 2, 3].map((n) => storyWriter(n, 'Aleem'))).toEqual(['Nurul', 'Aleem', 'Nurul'])
    expect([1, 2].map((n) => storyWriter(n, 'Nurul'))).toEqual(['Aleem', 'Nurul'])
  })
  it('opens with the same line on both phones and pays a miss for every 2 lines', () => {
    expect(STORY_OPENERS).toContain(storyOpener(3))
    expect(storyOpener(3)).toBe(storyOpener(3))
    expect([1, 4, 5, 20].map(storyMisses)).toEqual([0, 2, 2, 6])
  })
})
