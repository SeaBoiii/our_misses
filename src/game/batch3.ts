// Rules for Two Truths & a Lie, Pair Up, Quick Draw, Toast Tower and Our Story. The database
// (supabase/migrations/202611290001_batch3_games.sql) is the referee in live play; these mirror
// it for the demo and the screens. Change both together.
import { STORY_OPENERS } from '../content/story'
import { createRng, hashSeed, shuffle } from '../pour/rng'
import type { Player } from './rules'

// ---- Two Truths & a Lie ------------------------------------------------------------------
export const TTL_MAX = 100
/** Spotting their lie is +2; fooling them (they guessed wrong about yours) is +1. */
export const ttlPoints = (myGuess: number, theirLie: number, theirGuess: number, myLie: number) =>
  (myGuess === theirLie ? 2 : 0) + (theirGuess !== myLie ? 1 : 0)

// ---- Pair Up -----------------------------------------------------------------------------
export const PAIR_ICONS: { icon: string; name: string }[] = [
  { icon: '🦁', name: 'Merlion' }, { icon: '🍜', name: 'Laksa' }, { icon: '🌶️', name: 'Chilli padi' },
  { icon: '🥥', name: 'Coconut' }, { icon: '🚇', name: 'MRT' }, { icon: '🌺', name: 'Orchid' },
  { icon: '🦀', name: 'Chilli crab' }, { icon: '🍍', name: 'Pineapple tart' }, { icon: '🧋', name: 'Bubble tea' },
  { icon: '🌳', name: 'Rain tree' }, { icon: '🏙️', name: 'Skyline' }, { icon: '☂️', name: 'Umbrella' },
  { icon: '🐱', name: 'Void deck cat' }, { icon: '🍌', name: 'Goreng pisang' }, { icon: '🧧', name: 'Red packet' },
  { icon: '🥟', name: 'Dumpling' },
]
export const PAIRS = 8
/** 16 cards (8 pairs, a different 8 each game), the same order on both phones. */
export function pairsDeal(seed: number): number[] {
  const rand = createRng(hashSeed(`missu:pairs:${seed}`))
  const icons = shuffle(PAIR_ICONS.map((_, i) => i), rand).slice(0, PAIRS)
  return shuffle([...icons, ...icons], rand)
}
/** Every pair found: 200 plus a bonus for few turns and a quick finish. Otherwise 10 a pair. */
export function pairsScore(found: number, turns: number, seconds: number) {
  if (found < PAIRS) return found * 10
  return Math.min(600, 200 + Math.max(0, 400 - turns * 10 - Math.floor(seconds)))
}

// ---- Quick Draw --------------------------------------------------------------------------
export const QUICK_ROUNDS = 5
export const QUICK_ROUND_MS = 6_000
export const QUICK_FALSE_START_MS = 1_000
export const QUICK_SLOW_MS = 1_500
/** When the signal shows in each round (ms after the round starts): 1.5 to 4 seconds. */
export function quickDelays(seed: number): number[] {
  const rand = createRng(hashSeed(`missu:quick:${seed}`))
  return Array.from({ length: QUICK_ROUNDS }, () => Math.round(1_500 + rand() * 2_500))
}
/** 2500 minus your five times added up (a false start counts 1000 ms, no tap 1500), so more is better. */
export const quickScore = (times: readonly number[]) =>
  Math.min(2_000, Math.max(0, 2_500 - times.reduce((a, b) => a + b, 0)))
export const quickTotal = (score: number) => 2_500 - score

// ---- Toast Tower -------------------------------------------------------------------------
export const TOWER_W = 300
export const TOWER_START = 170
export const TOWER_PERFECT = 5
/** The slice slides faster the higher you go. */
export const towerSpeed = (level: number) => Math.min(520, 170 + level * 15)
/** Drop the sliding slice at `left` onto the one below. null when it misses completely. */
export function towerDrop(below: { left: number; width: number }, left: number) {
  if (Math.abs(left - below.left) <= TOWER_PERFECT) return { left: below.left, width: below.width, perfect: true }
  const l = Math.max(left, below.left)
  const r = Math.min(left + below.width, below.left + below.width)
  return r - l <= 0 ? null : { left: l, width: r - l, perfect: false }
}

// ---- Our Story ---------------------------------------------------------------------------
export const STORY_LINE_MAX = 120
export const STORY_TURN_MS = 25_000
export interface StoryLine { n: number; player: Player; line: string | null }
export const storyOpener = (seed: number) => STORY_OPENERS[hashSeed(`missu:story:${seed}`) % STORY_OPENERS.length]
/** Whoever sent the challenge writes first (the other one started the game by accepting). */
export const storyWriter = (n: number, startedBy: Player): Player =>
  ((n % 2 === 1) === (startedBy === 'Nurul') ? 'Aleem' : 'Nurul')
/** Every 2 lines written is a miss each, up to 6 a story. */
export const storyMisses = (lines: number) => Math.min(6, Math.floor(lines / 2))
