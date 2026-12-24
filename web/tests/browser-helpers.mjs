import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// 每次导入都等到新通知，连续加载时不能误用上一次的成功提示。
export async function importRecipe(page, text, expected = /已恢复配方/) {
  const notice = page.locator('#notice')
  const previous = await notice.evaluateHandle(el => el.firstChild)
  try {
    await page.locator('#recipe-file').setInputFiles({
      name: 'recipe.json', mimeType: 'application/json', buffer: Buffer.from(text),
    })
    await page.waitForFunction(old => document.querySelector('#notice').firstChild !== old, previous)
    assert.match(await notice.textContent(), expected)
  } finally {
    await previous.dispose()
  }
}

export async function checkContextRestore(page, savePNG, still) {
  const context = await page.evaluateHandle(() => {
    const gl = document.querySelector('#planet').getContext('webgl2')
    return gl.getExtension('WEBGL_lose_context')
  })
  try {
    if (!await context.evaluate(ext => !!ext)) return
    const before = await page.evaluate(() => window.pixelPlanets.stats())
    await context.evaluate(ext => ext.loseContext())
    await page.waitForFunction(() => document.querySelector('#status').textContent === '正在恢复画面')
    await context.evaluate(ext => ext.restoreContext())
    await page.waitForFunction(() => document.querySelector('#status').textContent === '已暂停')
    assert.ok(await savePNG() === still, 'WebGL 恢复后应保留暂停的画面')
    assert.deepEqual(await page.evaluate(() => window.pixelPlanets.stats()), before)
    console.log(await page.title(), 'WebGL 上下文恢复检查通过')
  } finally {
    await context.dispose()
  }
}

export async function changedPixels(page, first, second) {
  return page.evaluate(async images => {
    const [a, b] = await Promise.all(images.map(async data => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + data
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      return new Uint32Array(ctx.getImageData(0, 0, image.width, image.height).data.buffer)
    }))
    if (a.length !== b.length) throw new Error('尺寸不一致')
    let count = 0
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) count++
    return count
  }, [first, second])
}

export async function comparePixelReference(page, actualBase64, referenceFile, size) {
  const reference = await readFile(new URL(referenceFile, import.meta.url), 'base64')
  const diff = await page.evaluate(async ([actual, ref]) => {
    async function decode(b64) {
      const image = new Image()
      image.src = 'data:image/png;base64,' + b64
      await image.decode()
      const c = document.createElement('canvas')
      c.width = image.width
      c.height = image.height
      const ctx = c.getContext('2d')
      ctx.drawImage(image, 0, 0)
      return ctx.getImageData(0, 0, c.width, c.height)
    }
    const a = await decode(actual)
    const b = await decode(ref)
    let mask = 0
    let colors = 0
    let exact = 0
    for (let i = 0; i < b.data.length; i += 4) {
      const aAlpha = a.data[i + 3]
      const bAlpha = b.data[i + 3]
      // 严格保证透明/可见边界 100% 一致，同时允许球外半透明薄大气在不同显卡/浏览器上有 <=1/255 的 8 位量化舍入
      if ((aAlpha === 0) !== (bAlpha === 0) || Math.abs(aAlpha - bAlpha) > 1) mask++
      const delta = Math.max(
        Math.abs(a.data[i] - b.data[i]),
        Math.abs(a.data[i + 1] - b.data[i + 1]),
        Math.abs(a.data[i + 2] - b.data[i + 2]),
      )
      if (bAlpha && delta > 1) colors++
      if (delta === 0 && aAlpha === bAlpha) exact++
    }
    return { width: a.width, height: a.height, mask, colors, exact }
  }, [actualBase64, reference])
  console.log('网页参考图对比', referenceFile, diff)
  assert.equal(diff.width, size)
  assert.equal(diff.height, size)
  assert.equal(diff.mask, 0, '透明轮廓应与网页参考帧一致')
  assert.ok(diff.colors <= size * size * 0.01, '颜色差异不应超过全图的 1%')
}
