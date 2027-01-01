// Solo games: two a day, one go each, points straight away, nobody else needed. Mirrors
// our_misses_private.solo_points and our_misses_solo_finish in
// supabase/migrations/202701010001_solo_and_comeback.sql (solo.test.ts compares the tiers).
import { describeVsScore } from './rules'

export type SoloGame = 'tower' | 'quick' | 'pairs' | 'kopi' | 'quiz' | 'golf' | 'mrt' | 'pour'

/** Finishing is worth 1; each of these scores you reach adds 1, up to 5. */
export const SOLO_TIERS: Record<SoloGame, [number, number, number, number]> = {
  tower: [6, 11, 16, 21],
  quick: [300, 700, 1000, 1200],
  pairs: [200, 350, 400, 430],
  kopi: [3, 6, 9, 12],
  quiz: [400, 750, 1050, 1300],
  mrt: [400, 750, 1050, 1300],
  golf: [26, 29, 31, 33],
  pour: [30, 100, 190, 230],
}
export const SOLO_MAX = 5
/** The better score of the two takes this on top, once you've both played. */
export const SOLO_WIN = 2
export const soloPoints = (game: SoloGame, score: number) => 1 + SOLO_TIERS[game].filter((at) => score >= at).length

const CAP: Record<SoloGame, number> = { tower: 200, quick: 2_000, pairs: 600, kopi: 40, quiz: 1_540, mrt: 1_540, golf: 37, pour: 280 }
const LEAST_SECS: Record<SoloGame, number> = { tower: 3, golf: 6, quick: 20, kopi: 20, pairs: 8, quiz: 8, mrt: 8, pour: 8 }
/** What the database makes of a go: capped, timed for Pour-off, and nothing for the impossibly quick. */
export function soloScore(game: SoloGame, value: number, solved: boolean, secs: number) {
  if (secs < LEAST_SECS[game]) return 0
  if (game === 'pour') return solved ? 100 + Math.max(0, 180 - Math.floor(secs)) : Math.min(6, value) * 10
  return Math.min(CAP[game], Math.max(0, value))
}

/** "18 slices high", "solved in 52s", "9 strokes". */
export function describeSolo(game: SoloGame, score: number) {
  if (score === 0) return 'barely started'
  if (game !== 'pour') return describeVsScore(game, score)
  if (score < 100) return `${score / 10} bottle${score === 10 ? '' : 's'}`
  return score > 100 ? `solved in ${280 - score}s` : 'solved'
}
/** The score that would have earned one more point, or null at the top. */
export function nextTier(game: SoloGame, score: number) {
  const at = SOLO_TIERS[game].find((t) => score < t)
  return at === undefined ? null : describeSolo(game, at)
}

export const SOLO_HOW: Record<SoloGame, string> = {
  tower: 'Tap to drop each slice of kaya toast. Whatever hangs over gets trimmed. A minute to go as high as you can.',
  quick: 'Five rounds. Wait for DRAW, then tap. Jump early and it costs you a second.',
  pairs: '16 cards, 8 pairs. Fewest turns and a quick finish score best.',
  kopi: 'One minute behind the counter. Tap in what each customer asks for, then serve.',
  quiz: '7 Singapore questions. Right and fast scores most.',
  mrt: '7 questions about the MRT. Right and fast scores most.',
  golf: '3 holes. Drag back from anywhere and let go to putt. Fewest strokes wins.',
  pour: 'Sort every colour into its own bottle. The faster, the better.',
}
