import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { changedPixels, checkContextRestore, importRecipe } from './browser-helpers.mjs'

export async function testMotion(page, savePNG, inspectPNG, compareReference) {
  const field = id => page.locator('#' + id)
  const click = id => field(id).click()
  const seek = time => field('seek').fill(String(time))
  const draws = () => page.evaluate(() => window.draws)
  async function download() {
    const file = page.waitForEvent('download')
    await click('save-recipe')
    return JSON.parse(await readFile(await (await file).path(), 'utf8'))
  }
  const initial = await savePNG()
  await compareReference(initial, 'twilight-motion.png')
  assert.ok((await inspectPNG(initial)).colorCount <= 256, '动态默认帧应保留有限的材质色阶')
  const recipe = await download()
  assert.equal(recipe.version, 3)
  assert.equal(recipe.settings.motion.enabled, true)
  assert.deepEqual(recipe, JSON.parse(await readFile(new URL('../docs/twilight-motion.json', import.meta.url), 'utf8')))
  await click('tab-motion')
  await page.mouse.move(0, 0)
  await page.locator('#notice').waitFor({ state: 'hidden' })
  await page.screenshot({ path: 'test-results/twilight-motion.png', fullPage: true })
  for (const mode of ['grid', 'dark', 'nebula']) {
    await page.locator('#backgrounds [data-sky=' + mode + ']').click()
    assert.equal(await page.locator('.preview').getAttribute('data-sky'), mode)
    if (mode === 'grid') {
      const scale = await field('planet').evaluate(canvas => canvas.clientWidth / canvas.width)
      assert.ok(Number.isInteger(scale) && scale >= 1, '桌面棋盘按整数倍显示像素')
    }
    assert.equal(await savePNG(), initial, '预览背景不能污染透明 PNG')
  }
  const before = await draws()
  await seek(7.5)
  assert.equal(await draws() - before, 2, '自转只更新投影、天气与合成，整球经纬图沿用缓存')
  assert.equal(await field('status').textContent(), '已暂停')
  assert.ok(await field('undo').isDisabled(), '拖动时间轴不写入编辑栈')
  const changed = {}
  // 单独关掉一项，验证每个开关确实影响对应时刻的像素，恢复后没有随机漂移。
  for (const [time, names] of [
    [7.5, ['spin', 'tide', 'waves', 'cyclone', 'aurora']],
    [0, ['cities', 'ships']],
    [9, ['lightning']],
  ]) {
    await seek(time)
    const on = await savePNG()
    for (const id of names) {
      await field('enable-' + id).uncheck()
      assert.ok(await field('effect-' + id).isDisabled())
      changed[id] = await changedPixels(page, on, await savePNG())
      assert.ok(changed[id] > 0, id + ' 应改变画面')
      await field('enable-' + id).check()
    }
    assert.equal(await savePNG(), on)
  }
  assert.ok(changed.spin > 3000 && changed.tide > 1000 && changed.lightning < 1400)
  console.log('动态效果各自影响的像素数', changed)
  await field('effect-aurora').fill('25')
  const edited = await savePNG()
  await click('undo')
  assert.equal(await field('effect-aurora').inputValue(), '80')
  await click('redo')
  assert.equal(await savePNG(), edited)
  const saved = await download()
  assert.equal(saved.seconds, 9)
  assert.equal(saved.settings.motion.effects.aurora.value, 25)
  await click('reset-settings')
  await importRecipe(page, JSON.stringify(saved))
  assert.equal(await savePNG(), edited)
  const broken = structuredClone(saved)
  broken.settings.motion.effects.spin.value = 1.5
  await importRecipe(page, JSON.stringify(broken), /步长/)
  assert.equal(await savePNG(), edited)
  await checkContextRestore(page, savePNG, edited)

  const frame = async (seconds, change = () => {}) => {
    const next = structuredClone(recipe)
    change(next.settings)
    next.seconds = seconds
    await importRecipe(page, JSON.stringify(next))
    return savePNG()
  }
  assert.equal(await frame(60), initial)
  const end = await changedPixels(page, initial, await frame(60 - 1 / 30))
  const start = await changedPixels(page, initial, await frame(1 / 30))
  assert.ok(start > 0 && end > 0 && end < start * 2 && start < end * 2)
  // 对照手动经度与海平面，排除只转动云层、海岸和聚落错位的情况。
  const quarter = await frame(15)
  assert.equal(quarter, await frame(15, s => {
    s.motion.effects.spin.enabled = false
    s.rotation = 90
  }))
  const flood = await frame(7.5, s => { s.motion.effects.tide.value = 100 })
  assert.equal(flood, await frame(7.5, s => {
    s.motion.effects.tide.enabled = false
    s.layers.Surface.params.sea_level = 0.55
  }))
  await frame(0, s => {
    for (const effect of Object.values(s.motion.effects)) effect.enabled = false
    s.layers.Clouds.visible = false
  })
  assert.ok(await field('play').isDisabled() && await field('seek').isDisabled())
  assert.ok(await field('enable-lightning').isDisabled() && await field('enable-cyclone').isDisabled())
  await field('enable-ships').check()
  assert.ok(await field('play').isEnabled())
  const boats = await savePNG()
  await seek(6)
  const sailing = await changedPixels(page, boats, await savePNG())
  assert.ok(sailing > 0 && sailing < 150, '只有船灯在移动')
  for (const size of [12, 32, 100, 256]) {
    const pixels = await inspectPNG(await frame(2.5, s => { s.pixels = size }))
    assert.ok(pixels.cornersTransparent && pixels.width === size && pixels.visiblePixels > size * size * 0.55)
  }
  await click('reset-settings')
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
      document.getElementById('seek').clientWidth > 40))
    if (width === 390) await page.screenshot({ path: 'test-results/twilight-motion-mobile.png', fullPage: true })
  }
  await page.setViewportSize({ width: 1366, height: 820 })
  await click('tab-basic')
  console.log('动态帧、循环、独立船灯、背景及窄屏检查通过', { start, end, sailing })
}
