import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { changedPixels, checkContextRestore, comparePixelReference, importRecipe } from './browser-helpers.mjs'

async function inspect(page, png) {
  return page.evaluate(async data => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const c = document.createElement('canvas')
    const n = c.width = c.height = img.width
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const pixels = ctx.getImageData(0, 0, n, n).data
    const colors = new Set()
    let outside = 0, edge = 0, total = 0
    for (let i = 0; i < n * n; i++) {
      if (!pixels[i * 4 + 3]) continue
      total++
      const x = i % n, y = Math.floor(i / n)
      if (!x || !y || x === n - 1 || y === n - 1) edge++
      if (Math.hypot(x + .5 - n / 2, y + .5 - n / 2) > .413 * n) outside++
      colors.add((pixels[i * 4] << 16) | (pixels[i * 4 + 1] << 8) | pixels[i * 4 + 2])
    }
    return { n, edge, outside, total, colors: colors.size }
  }, png)
}

export async function testWhalefall(page, savePNG, moon) {
  const field = id => page.locator('#' + id)
  const click = id => field(id).click()
  const select = id => page.locator('[data-preset="' + id + '"]').click()
  const moment = label => field('moments').getByRole('button', { name: label }).click()
  const stats = () => page.evaluate(() => window.pixelPlanets.stats())
  const draws = () => page.evaluate(() => window.draws)
  const old = await stats()
  await select('Whalefall')
  const initial = await savePNG()
  await comparePixelReference(page, initial, 'whalefall.png', 208)
  const result = await inspect(page, initial)
  assert.ok(result.colors <= 256 && !result.edge)
  assert.equal(await field('seek').inputValue(), '23')
  assert.ok(await field('mode-model').isHidden() && await field('save-model').isHidden())
  const before = await stats()
  const count = await draws()
  await moment('喷息')
  assert.equal(await draws() - count, 1, '时间跳转应复用冰盖缓存')
  const plume = await savePNG()
  const spray = await inspect(page, plume)
  assert.ok(!spray.edge && spray.outside > 30 && spray.colors <= 256)
  await moment('鲸游')
  assert.equal(await savePNG(), initial)
  assert.ok(await field('undo').isDisabled())
  await click('tab-motion')
  await page.mouse.move(0, 0)
  await page.screenshot({ path: 'test-results/whalefall-desktop.png', fullPage: true })
  for (const id of ['glints', 'floes', 'glow', 'mist', 'swim', 'spout']) {
    const current = id === 'spout' ? plume : initial
    if (id === 'spout') await moment('喷息')
    await field('enable-' + id).uncheck()
    const off = await savePNG()
    assert.ok(await changedPixels(page, current, off) > 0, id + ' 应改变画面')
    if (id === 'swim') assert.ok(await field('enable-glow').isDisabled() && await field('moments').isHidden())
    if (id === 'spout') assert.ok((await inspect(page, off)).outside < spray.outside)
    await field('enable-' + id).check()
    assert.equal(await savePNG(), current)
  }
  await checkContextRestore(page, savePNG, plume)
  await click('tab-layers')
  await field('whale').uncheck()
  assert.equal((await inspect(page, await savePNG())).outside, 0)
  await field('ocean').uncheck()
  assert.ok(await field('save').isDisabled() && await field('whale').isDisabled())
  await click('reset-settings')
  assert.equal(await savePNG(), initial)
  await click('tab-basic')
  await field('rotation').fill('180')
  const far = await savePNG()
  await click('tab-layers')
  await field('whale').uncheck()
  assert.ok(await savePNG() === far, '地平线后的鲸、荧光不可穿透球体')

  const text = await readFile(new URL('../docs/whalefall.json', import.meta.url), 'utf8')
  const frame = async (seconds, pixels = 208) => {
    const recipe = JSON.parse(text)
    recipe.seconds = seconds
    recipe.settings.pixels = pixels
    await importRecipe(page, JSON.stringify(recipe))
    return savePNG()
  }
  const zero = await frame(0)
  assert.equal(await frame(60), zero)
  const start = await changedPixels(page, zero, await frame(1 / 30))
  const end = await changedPixels(page, zero, await frame(60 - 1 / 30))
  assert.ok(start && end && Math.max(start, end) < 2 * Math.min(start, end))
  for (const n of [12, 32, 64, 100, 160, 256]) {
    const snap = await inspect(page, await frame(32.5, n))
    assert.ok(snap.n === n && snap.edge === 0 && snap.total > n * n * .49)
  }
  await select('NoAtmosphere')
  await importRecipe(page, text)
  assert.equal(await savePNG(), initial)
  const downloaded = page.waitForEvent('download')
  await click('save-recipe')
  assert.deepEqual(JSON.parse(await readFile(await (await downloaded).path(), 'utf8')), JSON.parse(text))
  await click('tab-motion')
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.querySelector('#moments').getBoundingClientRect().right <= document.querySelector('.history').getBoundingClientRect().left))
    if (width === 390) await page.screenshot({ path: 'test-results/whalefall-mobile.png', fullPage: true })
  }
  await page.setViewportSize({ width: 1366, height: 820 })
  for (let i = 0; i < 3; i++) {
    await select('NoAtmosphere')
    assert.deepEqual(await stats(), old)
    await select('Whalefall')
    assert.deepEqual(await stats(), before)
  }
  await select('NoAtmosphere')
  await click('tab-basic')
  assert.equal(await savePNG(), moon)
  console.log('鲸眠星鲸游、喷息、遮挡、首尾、配方和资源检查通过', { result, spray, start, end, before })
}
