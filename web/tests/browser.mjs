import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'
import { testEditor } from './editor.mjs'
import { testTwilightOcean } from './twilight-ocean.mjs'

// 渲染生产包，在系统 Chrome 和 Playwright Chromium 上都可以运行。
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined })
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1366, height: 820 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype
    const draw = gl.drawElements
    window.draws = 0
    gl.drawElements = function (...args) {
      window.draws++
      return draw.apply(this, args)
    }
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.evaluate(() => document.fonts.ready)
  await mkdir('test-results', { recursive: true })
  await page.screenshot({ path: 'test-results/desktop.png', fullPage: true })
  assert.deepEqual(errors, [])
  assert.equal(await page.locator('#status').textContent(), '已暂停')

  async function savePNG() {
    const download = page.waitForEvent('download')
    await page.locator('#save').click()
    return readFile(await (await download).path(), 'base64')
  }
  const actual = await savePNG()
  async function compare(actual, file) {
    const reference = await readFile(new URL(file, import.meta.url), 'base64')
    const diff = await page.evaluate(async ([actual, reference]) => {
      async function decode(data) {
        const image = new Image()
        image.src = 'data:image/png;base64,' + data
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0)
        return ctx.getImageData(0, 0, canvas.width, canvas.height)
      }
      const a = await decode(actual)
      const b = await decode(reference)
      let mask = 0
      let colors = 0
      let exact = 0
      for (let i = 0; i < b.data.length; i += 4) {
        if (a.data[i + 3] !== b.data[i + 3]) mask++
        const delta = Math.max(...[0, 1, 2].map(k => Math.abs(a.data[i + k] - b.data[i + k])))
        if (b.data[i + 3] && delta > 1) colors++
        if (delta === 0 && a.data[i + 3] === b.data[i + 3]) exact++
      }
      return { width: a.width, height: a.height, mask, colors, exact }
    }, [actual, reference])
    console.log('Godot 参考图对比', file, diff)
    assert.equal(diff.width, 100)
    assert.equal(diff.height, 100)
    assert.equal(diff.mask, 0, '透明轮廓应与 Godot 一致')
    assert.ok(diff.colors <= 100, '颜色差异超过全图的 1%')
  }
  await compare(actual, 'no-atmosphere.png')
  await testEditor(page, savePNG, actual, compare)
  await testTwilightOcean(page, savePNG, actual, errors)
  await page.locator('#seed').fill('172')
  assert.ok(await savePNG() !== actual, '种子应改变画面')
  await page.locator('#pixels').fill('64')
  assert.equal(await page.locator('#planet').evaluate(el => el.width), 64)
  await page.locator('#reset-settings').click()
  assert.equal(await page.locator('#planet').evaluate(el => el.width), 100)
  assert.ok(await savePNG() === actual, '重置应精确还原原始画面')
  await page.locator('#planet').press('ArrowRight')
  assert.ok(await savePNG() !== actual, '键盘调整光照应改变画面')
  const calls = () => page.evaluate(() => window.draws)
  const start = await calls()
  await page.locator('#play').click()
  await page.waitForFunction(n => window.draws > n + 4, start, { timeout: 5000 })
  await page.locator('#play').click()
  const paused = await calls()
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  assert.equal(await calls(), paused, '暂停后不应继续向 GPU 提交绘制')
  const still = await savePNG()
  const context = await page.evaluateHandle(() => {
    const gl = document.querySelector('#planet').getContext('webgl2')
    return gl.getExtension('WEBGL_lose_context')
  })
  if (await context.evaluate(ext => !!ext)) {
    await context.evaluate(ext => ext.loseContext())
    await page.waitForFunction(() => document.querySelector('#status').textContent === '正在恢复画面')
    await context.evaluate(ext => ext.restoreContext())
    await page.waitForFunction(() => document.querySelector('#status').textContent === '已暂停')
    assert.ok(await savePNG() === still, 'WebGL 恢复后应保留暂停的画面')
    console.log('WebGL 上下文恢复检查通过')
  }
  await context.dispose()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#reset-settings').click()
  await page.screenshot({ path: 'test-results/mobile.png', fullPage: true })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  for (const tab of ['layers', 'palette']) {
    await page.locator('#tab-' + tab).click()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  assert.deepEqual(errors, [])
  console.log('PNG、交互、暂停渲染和窄屏布局检查通过')
} finally {
  await browser?.close()
  await server.close()
}
