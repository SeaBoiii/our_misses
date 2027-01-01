// The games that don't need both of you, and the way back when you're behind.
import { expect, test, type Page } from '@playwright/test'

async function start(page: Page, query: string, who: 'Aleem' | 'Nurul' = 'Aleem') {
  await page.goto(`/${query}`)
  await page.getByRole('button', { name: who }).click()
  await expect(page.locator('.presence.on')).toBeVisible()
}
const back = (page: Page) => page.getByRole('button', { name: '← back to the rope' }).click()

test('a solo game pays at once, one go a day, with nobody else around', async ({ page }) => {
  await start(page, '?quiet&lineupday=2027-01-02')
  await expect(page.getByTestId('solo-games')).toHaveText(/Toast Tower.*up to \+5.*Kiasu Quiz.*up to \+5/)
  await page.getByTestId('open-solo-tower').click()
  await page.getByTestId('solo-start').click()
  await expect(page.getByTestId('tower')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('race-them')).toHaveCount(0)
  for (let i = 1; i <= 16; i++) {
    await page.evaluate(() => (window as unknown as { __missuTower: { dropPerfect(): void } }).__missuTower.dropPerfect())
    await expect(page.getByTestId('tower-height')).toHaveText(`🍞 ${i} high`)
  }
  await page.evaluate(() => (window as unknown as { __missuTower: { miss(): void } }).__missuTower.miss())
  await expect(page.getByTestId('solo-result')).toContainText('16 slices high', { timeout: 10_000 })
  await expect(page.getByTestId('solo-result')).toContainText('+4 misses')
  await expect(page.getByTestId('solo-result')).toContainText('Nurul hasn’t played this one yet')
  await back(page)
  await expect(page.getByTestId('score-Aleem')).toHaveText('4')
  await expect(page.getByTestId('open-solo-tower')).toContainText('+4 ✓')
  // Still done after a reload: one go a day.
  await page.reload()
  await page.getByTestId('open-solo-tower').click()
  await expect(page.getByTestId('solo-result')).toBeVisible()
  await expect(page.getByTestId('solo-start')).toHaveCount(0)
})

test('beat the score she left behind and take the extra 2', async ({ page }) => {
  await start(page, '?quiet&solofirst&lineupday=2026-12-31')
  await expect(page.getByTestId('open-solo-pairs')).toContainText('Nurul has played. Beat it!')
  await page.getByTestId('open-solo-pairs').click()
  await page.getByTestId('solo-start').click()
  await expect(page.getByTestId('pairs')).toBeVisible({ timeout: 10_000 })
  const icons = await page.locator('.pair-card').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-icon')))
  // A perfect round, but not an impossibly quick one.
  await page.waitForTimeout(6_000)
  for (const icon of new Set(icons)) {
    for (const i of icons.flatMap((x, n) => (x === icon ? [n] : []))) await page.getByTestId(`card-${i}`).click()
  }
  await expect(page.getByTestId('solo-result')).toContainText('+5 misses', { timeout: 15_000 })
  await expect(page.getByTestId('solo-result').locator('.passed')).toContainText('+2 🏅')
  await back(page)
  await expect(page.getByTestId('score-Aleem')).toHaveText('7')
  await expect(page.locator('.feed')).toContainText('You had the better Pair Up +2')
})

test('every solo board opens alone, and stopping early keeps your go', async ({ page }) => {
  test.setTimeout(150_000)
  await start(page, '?quiet&allgames')
  for (const game of ['tower', 'quick', 'pairs', 'kopi', 'quiz', 'golf', 'mrt', 'pour']) {
    await page.getByTestId(`open-solo-${game}`).click()
    await page.getByTestId('solo-start').click()
    await expect(page.getByTestId('solo-board'), game).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('solo-board').locator('button, canvas, svg, [role=button]').first(), game).toBeVisible()
    if (game === 'pour') {
      // Walking off mid-game with the browser's back button counts as stopping too, never as a lost go.
      await page.goBack()
      await expect(page.getByTestId('open-solo-pour')).toContainText('+1 ✓')
      continue
    }
    await page.getByRole('button', { name: 'stop here and keep what I have' }).click()
    await expect(page.getByTestId('solo-result'), game).toContainText('+1 miss')
    await back(page)
  }
  await expect(page.getByTestId('score-Aleem')).toHaveText('8')
})

test('a comeback: hold on, win part of the gap back, and get a second wind', async ({ page }) => {
  test.setTimeout(90_000)
  await start(page, '?quiet&behind')
  await expect(page.getByTestId('score-Nurul')).toHaveText('42')
  await expect(page.getByTestId('open-comeback')).toContainText(/42 behind\. Hold on for 20 seconds and win back up to (13|21)/)
  // Spend a heart first, as the tip says, so the second wind has something to fill.
  await page.locator('.miss-button').click()
  await expect(page.getByTestId('score-Aleem')).toHaveText('1')
  await page.getByTestId('open-comeback').click()
  await page.getByTestId('comeback-start').click()
  await expect(page.getByTestId('holdon')).toBeVisible({ timeout: 10_000 })
  await page.evaluate(() => {
    const pad = document.querySelector('[data-testid=holdon-pad]')!
    let held = false
    const id = setInterval(() => {
      if (!document.contains(pad)) { clearInterval(id); return }
      const want = (window as unknown as { __missuGrip: { want(): boolean } }).__missuGrip.want()
      if (want !== held) { held = want; pad.dispatchEvent(new PointerEvent(want ? 'pointerdown' : 'pointerup', { bubbles: true })) }
    }, 16)
  })
  await expect(page.getByTestId('comeback-result')).toContainText(/You won back \d+!/, { timeout: 45_000 })
  await expect(page.getByTestId('comeback-result')).toContainText('Second wind!')
  await page.getByRole('button', { name: 'Send them' }).click()
  await expect(page.getByTestId('comeback-used')).toContainText('got a second wind')
  await expect(page.getByTestId('open-comeback')).toHaveCount(0)
  await expect(page.locator('.feed')).toContainText(/Your comeback missu \+\d+/)
  expect(Number(await page.getByTestId('score-Aleem').textContent())).toBeGreaterThan(5)
})

test('no comeback when you’re not behind', async ({ page }) => {
  await start(page, '?quiet')
  await expect(page.getByTestId('open-solo-tower').or(page.getByTestId('solo-games'))).toBeVisible()
  await expect(page.getByTestId('open-comeback')).toHaveCount(0)
  await page.goto('/?quiet#comeback')
  await expect(page.getByTestId('comeback-none')).toBeVisible()
})
