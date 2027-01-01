// Batch 3 in the demo: Two Truths & a Lie, Pair Up, Quick Draw, Toast Tower and Our Story.
import { expect, test, type Page } from '@playwright/test'

async function start(page: Page, query = '?quiet', who: 'Aleem' | 'Nurul' = 'Aleem') {
  await page.goto(`/${query}&allgames`)
  await page.getByRole('button', { name: who }).click()
  await expect(page.locator('.presence.on')).toBeVisible()
}
async function acceptInvite(page: Page, testId: string) {
  await page.getByRole('button', { name: 'I’m in' }).click({ timeout: 10_000 })
  await expect(page.getByTestId(testId)).toBeVisible({ timeout: 12_000 })
}

test('Two Truths & a Lie: write three, spot theirs, see who fooled who', async ({ page }) => {
  await start(page)
  await page.getByTestId('open-ttl').click()
  await expect(page.getByTestId('ttl-send')).toBeDisabled()
  await page.getByTestId('ttl-line-0').fill('I had laksa for breakfast')
  await page.getByTestId('ttl-line-1').fill('I ran into my old teacher')
  await page.getByTestId('ttl-line-2').fill('I fed a monitor lizard')
  await page.getByTestId('ttl-lie-2').click()
  await page.getByTestId('ttl-send').click()
  await expect(page.getByTestId('ttl-waiting')).toContainText('Waiting for Nurul')
  // Once hers are in, pick her lie.
  await page.getByTestId('ttl-guess-0').click({ timeout: 10_000 })
  await expect(page.getByTestId('ttl-reveal')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('ttl-reveal')).toContainText('I fed a monitor lizard 🤥')
  await expect(page.getByTestId('ttl-reveal')).toContainText(/You \+\d · Nurul \+\d misses/)
  await page.getByRole('button', { name: '← back to the rope' }).click()
  await expect(page.getByTestId('open-ttl')).toContainText('lies revealed')
})

test('Pair Up: find all 8 pairs and win', async ({ page }) => {
  test.setTimeout(150_000)
  await start(page, '?quiet&pairsme')
  await acceptInvite(page, 'pairs')
  const icons = await page.locator('.pair-card').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-icon')))
  const done = new Set<string>()
  // One wrong guess first: it costs a turn and flips back.
  const a = icons.indexOf(icons[0])
  const b = icons.findIndex((x) => x !== icons[0])
  await page.getByTestId(`card-${a}`).click()
  await page.getByTestId(`card-${b}`).click()
  await expect(page.locator('.pair-card.miss')).toHaveCount(2)
  await expect(page.locator('.pair-card.up')).toHaveCount(0)
  for (const icon of icons) {
    if (!icon || done.has(icon)) continue
    done.add(icon)
    const [first, second] = icons.flatMap((x, i) => (x === icon ? [i] : []))
    await page.getByTestId(`card-${first}`).click()
    await page.getByTestId(`card-${second}`).click()
  }
  await expect(page.getByTestId('pairs')).toContainText('All 8 pairs in 9 turns!')
  await expect(page.getByTestId('duel-result')).toHaveText('You win! +5 misses', { timeout: 100_000 })
  await expect(page.locator('.race-scores')).toContainText(/You all 8 pairs, \d+ pts/)
})

test('Quick Draw: tap on DRAW five times, faster than her', async ({ page }) => {
  test.setTimeout(90_000)
  await start(page, '?quiet&quickme')
  await acceptInvite(page, 'quick')
  await expect(page.getByTestId('quick-label')).toHaveText('Wait for it…')
  const taps = await page.evaluate(async () => {
    const w = window as unknown as { __missuQuick?: { signalAt(r: number): number; at(): number } }
    while (!w.__missuQuick) await new Promise((r) => setTimeout(r, 20))
    const pad = document.querySelector('[data-testid=quick-tap]')!
    for (let r = 0; r < 5; r++) {
      while (w.__missuQuick.at() < w.__missuQuick.signalAt(r) + 40) await new Promise((res) => setTimeout(res, 5))
      pad.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    }
    return 5
  })
  expect(taps).toBe(5)
  await expect(page.getByTestId('duel-result')).toHaveText('You win! +5 misses', { timeout: 30_000 })
  await expect(page.locator('.race-scores')).toContainText(/You \d+ ms in all/)
})

test('Toast Tower: stack ten perfect slices, then drop one', async ({ page }) => {
  test.setTimeout(90_000)
  await start(page, '?quiet&towerme')
  await acceptInvite(page, 'tower')
  for (let i = 1; i <= 10; i++) {
    await page.evaluate(() => (window as unknown as { __missuTower: { dropPerfect(): void } }).__missuTower.dropPerfect())
    await expect(page.getByTestId('tower-height')).toHaveText(`🍞 ${i} high`)
  }
  // A real tap drops the sliding slice wherever it is.
  await page.getByTestId('tower-tap').click()
  await page.evaluate(() => (window as unknown as { __missuTower: { miss(): void } }).__missuTower.miss())
  await expect(page.getByTestId('tower')).toContainText('It fell!')
  await expect(page.getByTestId('duel-result')).toHaveText('You win! +5 misses', { timeout: 30_000 })
  await expect(page.locator('.race-scores')).toContainText(/You 1[01] slices high/)
})

test('Our Story: take turns writing, then find it in the album', async ({ page }) => {
  test.setTimeout(200_000)
  await start(page, '?quiet&storyme')
  await acceptInvite(page, 'story')
  // She sent the challenge, so she writes first.
  await expect(page.getByTestId('story-input')).toBeDisabled()
  await expect(page.locator('.story-lines li.n')).toHaveCount(1, { timeout: 15_000 })
  await page.getByTestId('story-input').fill('And then we danced in the void deck.')
  await page.getByTestId('story-send').click()
  await expect(page.locator('.story-lines li.a')).toHaveText(['And then we danced in the void deck.'])
  await expect(page.locator('.story-lines li.n')).toHaveCount(2, { timeout: 15_000 })
  await page.getByTestId('story-input').fill('Nobody clapped, but we didn’t mind.')
  await page.getByTestId('story-send').click()
  await expect(page.getByTestId('duel-result')).toContainText(/You wrote \d+ lines together! \+\d misses each/, { timeout: 150_000 })
  await page.getByRole('dialog').getByRole('button', { name: 'Back to the rope' }).click()
  await page.getByRole('button', { name: 'History' }).click()
  await expect(page.getByTestId('stories')).toContainText('And then we danced in the void deck.')
})
