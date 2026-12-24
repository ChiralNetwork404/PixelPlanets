import { testMotion } from './motion.mjs'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { changedPixels, checkContextRestore, importRecipe } from './browser-helpers.mjs'

/**
 * 暮潮星 (TwilightOcean) 全链路浏览器与 WebGL 2 视觉验收测试：
 * - 阶段 1：海陆、晨昏线与潮位联动夜灯（涨潮淹没港湾时暖灯熄灭，退潮原位恢复；关灯不影响日侧海岸）；
 * - 阶段 2：气旋云墙、偏移云影、显隐联动、60 秒循环边界零跳帧、静态地形零漂移及 12/100/160/256 px 透明轮廓；
 * - 阶段 3：10 色语义调色板、HEX 往返、跨星配方自动切换（sunset.json <-> twilight-ocean.json）、独立撤销栈及 10 次往返切星 GPU 资源计数稳定。
 */
export async function testTwilightOcean(page, savePNG, originalNoAtmospherePNG, errors) {
  const click = selector => page.locator(selector).click()
  const field = selector => page.locator(selector)

  async function inspectPNG(base64) {
    return page.evaluate(async data => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + data
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const ctx = c.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const { data: px } = ctx.getImageData(0, 0, c.width, c.height)
      const cornersTransparent = [
        0,
        (c.width - 1) * 4,
        (c.height - 1) * c.width * 4,
        (c.width * c.height - 1) * 4,
      ].every(offset => px[offset + 3] === 0)

      let visiblePixels = 0
      const colors = new Set()
      let warmLampPixels = 0
      let sunlitOceanOrLandHash = 0
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4
          const r = px[i], g = px[i + 1], b = px[i + 2], a = px[i + 3]
          colors.add((r << 16) | (g << 8) | b)
          if (a > 0) visiblePixels++
          // 夜侧深处港口暖灯（严格取右下深夜新月区 x+y > 1.35*W，此处无任何受光沙岸，只有点亮的港口才具高暖色亮度）
          if (a === 255 && x + y > c.width * 1.35 && r > 180 && g > 110 && r > b + 65) {
            warmLampPixels++
          }
          // 左上日侧采样区摘要（用于验证开关夜灯不改变日侧海岸像素）
          if (x >= c.width * 0.18 && x <= c.width * 0.55 && y >= c.height * 0.18 && y <= c.height * 0.55) {
            sunlitOceanOrLandHash = ((sunlitOceanOrLandHash * 31) + r * 7 + g * 13 + b * 17 + a) >>> 0
          }
        }
      }
      return {
        width: c.width,
        height: c.height,
        cornersTransparent,
        visiblePixels,
        colorCount: colors.size,
        warmLampPixels,
        sunlitOceanOrLandHash,
      }
    }, base64)
  }

  async function compareReference(actualBase64, referenceFile) {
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
    console.log('暮潮星网页参考图对比', referenceFile, diff)
    assert.equal(diff.width, 160)
    assert.equal(diff.height, 160)
    assert.equal(diff.mask, 0, '暮潮星透明轮廓应与网页参考帧一致')
    assert.ok(diff.colors <= 256, '暮潮星颜色差异不应超过全图的 1%')
  }

  // 双预设已注册：顶部胶囊切换栏可见，当前默认停在无大气层行星
  await click('#reset-settings')
  assert.ok(await field('#preset-switcher').isVisible())
  assert.equal(await field('#preset-switcher button').count(), 2)
  assert.equal(
    await field('#preset-switcher button[data-preset="NoAtmosphere"]').getAttribute('aria-pressed'),
    'true',
  )

  const exampleTwilightText = await readFile(new URL('../docs/twilight-ocean.json', import.meta.url), 'utf8')
  // 模拟真实的 GLSL 编译失败，覆盖按钮切换和跨星导入两条入口。
  const oldStats = await page.evaluate(() => window.pixelPlanets.stats())
  await field('#seed').fill('984')
  await field('#seed').blur()
  const beforeFailure = await savePNG()
  const original = await page.evaluateHandle(() => {
    const gl = document.querySelector('#planet').getContext('webgl2')
    const source = gl.shaderSource
    gl.shaderSource = function (shader, text) {
      if (text.includes('uniform float u_atmo_strength;')) text += '\ninvalid test shader;'
      return source.call(this, shader, text)
    }
    return source
  })
  try {
    await click('[data-preset="TwilightOcean"]')
    assert.match(await field('#notice').textContent(), /着色器编译失败/)
    await importRecipe(page, exampleTwilightText, /着色器编译失败/)
    assert.equal(await field('#planet-name').textContent(), '无大气层行星')
    assert.equal(await field('#seed').inputValue(), '984')
    assert.equal(await page.evaluate(() => window.pixelPlanets.activePresetId), 'NoAtmosphere')
    assert.deepEqual(await page.evaluate(() => window.pixelPlanets.stats()), oldStats)
    assert.ok(await savePNG() === beforeFailure, '失败后应保留旧画面和尺寸')
    await click('#undo')
    assert.ok(await savePNG() === originalNoAtmospherePNG, '失败不应占用旧星历史')
  } finally {
    await page.evaluate(source => { document.querySelector('#planet').getContext('webgl2').shaderSource = source }, original)
    await original.dispose()
  }

  // 切换到暮潮星
  await click('#preset-switcher button[data-preset="TwilightOcean"]')
  assert.equal(await field('#planet-name').textContent(), '暮潮星')
  assert.equal(await page.title(), 'PixelPlanets · 暮潮星')
  assert.equal(await field('#planet').evaluate(el => el.width), 160)
  assert.ok(await field('#undo').isDisabled(), '失败的跨星配方不能写入目标星的历史')
  assert.deepEqual(errors, [])

  await testMotion(page, savePNG, inspectPNG, compareReference)

  // 新建暮潮星启用动态生态。经典开关仍需逐像素通过历史参考帧及以下所有回归。
  const classic = async () => {
    const selected = await field('[role=tab][aria-selected=true]').getAttribute('id')
    await click('#reset-settings')
    await click('#tab-motion')
    await field('#motion-enabled').uncheck()
    await click('#' + selected)
  }
  await classic()
  const twilightDefault = await savePNG()
  await compareReference(twilightDefault, 'twilight-ocean.png')
  await checkContextRestore(page, savePNG, twilightDefault)
  await page.screenshot({ path: 'test-results/twilight-desktop.png', fullPage: true })

  // 一次帧推进只应更新气象和合成两个 Pass，静态地形沿用缓存。
  const frameDraws = await page.evaluate(async () => {
    const start = window.draws
    const play = document.querySelector('#play')
    play.click()
    for (let i = 0; i < 30 && window.draws === start; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
    return window.draws - start
  })
  assert.equal(frameDraws, 2)
  await click('#tab-layers')
  await field('#clouds').uncheck()
  const stopped = await page.evaluate(() => window.draws)
  await page.waitForTimeout(160)
  assert.equal(await page.evaluate(() => window.draws), stopped, '关闭云层必须停止持续绘制')
  assert.equal(await field('#status').textContent(), '静态预览')
  assert.ok(await field('#play').isDisabled())
  await field('#clouds').check()
  await page.waitForFunction(n => window.draws > n + 2, stopped)
  await click('#play')
  await classic()

  // --- 阶段 1：海岸与潮位联动夜灯 ---
  await field('#clouds').uncheck()
  const cloudlessDefault = await savePNG()
  assert.notEqual(cloudlessDefault, twilightDefault, '关闭云层应移除云墙与云影')

  await field('#Surface-sea_level').fill('0.42')
  const lowTidePNG = await savePNG()
  const lowTideStats = await inspectPNG(lowTidePNG)

  await field('#Surface-sea_level').fill('0.58')
  const highTidePNG = await savePNG()
  const highTideStats = await inspectPNG(highTidePNG)
  console.log('暮潮星潮位灭灯检查', {
    lowTideLamps: lowTideStats.warmLampPixels,
    highTideLamps: highTideStats.warmLampPixels,
  })
  assert.ok(lowTideStats.warmLampPixels >= 40, '低潮时夜侧港湾应有充足的港口灯群')
  assert.ok(
    highTideStats.warmLampPixels < lowTideStats.warmLampPixels * 0.45,
    '升高海平面淹没低地后，被淹港口的暖灯应显著熄灭',
  )

  // 退潮回到 0.42，所有原本被淹没的灯必须在原像素位精确恢复
  await field('#Surface-sea_level').fill('0.42')
  assert.equal(await savePNG(), lowTidePNG, '退潮后海岸与港口灯应在原位精确恢复')

  // 关闭聚落只熄灭夜侧灯光，不改变日侧海岸像素
  await field('#settlements').uncheck()
  const lightsOffStats = await inspectPNG(await savePNG())
  assert.equal(lightsOffStats.warmLampPixels, 0, '关闭聚落图层后夜侧不应残留暖灯')
  assert.equal(
    lightsOffStats.sunlitOceanOrLandHash,
    lowTideStats.sunlitOceanOrLandHash,
    '开关聚落不应影响日侧海岸与地形',
  )

  // --- 阶段 2：地形零漂移、60 秒循环零跳帧、图层显隐耦合与多尺寸轮廓 ---
  await classic()
  assert.equal(await savePNG(), twilightDefault)

  async function downloadRecipe() {
    const dl = page.waitForEvent('download')
    await click('#save-recipe')
    return readFile(await (await dl).path(), 'utf8')
  }

  const baseRecipe = JSON.parse(await downloadRecipe())
  assert.equal(baseRecipe.preset, 'TwilightOcean')

  const modified = async change => {
    const recipe = structuredClone(baseRecipe)
    change(recipe.settings, recipe.settings.layers)
    await importRecipe(page, JSON.stringify(recipe))
  }
  for (const key of ['wind_speed', 'cloud_cover']) {
    await modified((_, { Clouds }) => { Clouds.params[key] = 0 })
    assert.ok(await field('#play').isDisabled())
    assert.ok(await field('#save').isEnabled())
  }
  for (const [name, param] of [['Clouds', 'cloud_cover'], ['Atmosphere', 'atmo_strength']]) {
    await modified((_, layers) => {
      for (const [id, layer] of Object.entries(layers)) layer.visible = id === name
      layers[name].params[param] = 0
    })
    assert.ok(await field('#empty').isVisible())
    assert.ok(await field('#save').isDisabled())
  }
  // 大气开着但强度不足以达到薄雾的最低可见阈值，保存时必须再检查像素。
  await modified((_, { Surface, Clouds, Atmosphere }) => {
    Surface.visible = Clouds.visible = false
    Atmosphere.params.atmo_strength = 0.01
  })
  await click('#save')
  assert.match(await field('#notice').textContent(), /完全透明/)
  await modified((_, { Atmosphere }) => { Atmosphere.visible = false })
  const atmosphereOff = await savePNG()
  await modified((_, { Atmosphere }) => {
    Atmosphere.params.atmo_strength = 0
    Atmosphere.colors[1] = '#ff00ff'
  })
  assert.ok(await savePNG() === atmosphereOff, '大气强度为零时应和关闭大气一致')
  await modified(settings => { settings.light = [0.4999, 0.5] })
  const left = await savePNG()
  await modified(settings => { settings.light = [0.5001, 0.5] })
  const centerDiff = await changedPixels(page, left, await savePNG())
  assert.ok(centerDiff < 256, '光照穿过球心时云影和球缘不得突然换边')
  console.log('切星失败回退、地形缓存、静态停绘、零强度与中心光照通过，中心差异像素', centerDiff)

  // 有云时：t=15s 云带移动画面改变；t=60s (完整一周期) 与 t=0s 逐字节完全一致（零跳变）
  await importRecipe(page, JSON.stringify({ ...baseRecipe, seconds: 15 }))
  const at15sWithClouds = await savePNG()
  assert.notEqual(at15sWithClouds, twilightDefault, '时间推进应驱动云层与云影移动')

  await importRecipe(page, JSON.stringify({ ...baseRecipe, seconds: 60 }))
  assert.equal(await savePNG(), twilightDefault, '跨越 60 秒循环周期边界应零跳帧还原同一画面')
  await importRecipe(page, JSON.stringify({ ...baseRecipe, seconds: 60 - 1 / 30 }))
  const lastFrame = await savePNG()
  await importRecipe(page, JSON.stringify({ ...baseRecipe, seconds: 1 / 30 }))
  const normalStep = await changedPixels(page, twilightDefault, await savePNG())
  const boundaryStep = await changedPixels(page, lastFrame, twilightDefault)
  assert.ok(normalStep > 0 && boundaryStep <= normalStep * 3, '循环交界处的变化应与相邻帧同量级')

  // 无云时：t=0s 与 t=15s 地形与晨昏线完全静止不漂移
  const noCloudRecipe = structuredClone(baseRecipe)
  noCloudRecipe.settings.layers.Clouds.visible = false
  await importRecipe(page, JSON.stringify({ ...noCloudRecipe, seconds: 0 }))
  const staticAt0 = await savePNG()
  await importRecipe(page, JSON.stringify({ ...noCloudRecipe, seconds: 15 }))
  assert.equal(await savePNG(), staticAt0, '固定视角下地形与港湾夜灯不随时间漂移')

  // 全部图层关闭时触发空画面保护；仅开启大气时仍可绘制球缘
  await classic()
  await click('#tab-layers')
  await field('#surface').uncheck()
  await field('#clouds').uncheck()
  // 隐藏地表与云层（即使聚落开关仍开，无地表承载也不亮灯），仅剩薄大气环
  const onlyAtmoStats = await inspectPNG(await savePNG())
  assert.equal(onlyAtmoStats.warmLampPixels, 0, '隐藏地表时聚落夜灯也应一并隐藏')
  assert.ok(onlyAtmoStats.visiblePixels > 100, '仅开启大气时应保留球缘薄大气')
  assert.ok(await field('#settlements').isDisabled(), '没有地表时聚落开关应不可用')
  await field('#atmosphere').uncheck()
  assert.ok(await field('#empty').isVisible())
  assert.ok(await field('#save').isDisabled())
  assert.ok(await field('#play').isDisabled())
  await field('#surface').check()
  assert.ok(await field('#settlements').isChecked(), '重开地表应恢复聚落偏好')
  assert.ok(await field('#save').isEnabled())
  await field('#settlements').uncheck()
  await field('#surface').uncheck()
  assert.ok(await field('#empty').isVisible())

  // 检查 12、100、160、256 px 下的轮廓完整性与四角严格透明
  await classic()
  await click('#tab-basic')
  for (const res of [12, 100, 160, 256]) {
    await field('#pixels').fill(String(res))
    const stats = await inspectPNG(await savePNG())
    assert.equal(stats.width, res)
    assert.equal(stats.height, res)
    assert.equal(stats.cornersTransparent, true, `${res}px 导出透明 PNG 四角必须为空`)
    const fillRatio = stats.visiblePixels / (res * res)
    assert.ok(fillRatio > 0.55 && fillRatio < 0.84, `${res}px 主体轮廓占空比异常: ${fillRatio}`)
  }

  // --- 阶段 3：10 色语义调色板、跨星配方往返、历史隔离与 10 次切星资源计数检查 ---
  await classic()
  await click('#tab-palette')
  assert.equal(await field('.swatch-label').count(), 10)
  await click('#random-colors')
  const randomColoredPNG = await savePNG()
  assert.notEqual(randomColoredPNG, twilightDefault, '暮潮星随机 10 色应改变画面')
  await click('#undo')
  assert.equal(await savePNG(), twilightDefault, '撤销随机配色应还原默认画面')

  // 加载示例配方 docs/twilight-ocean.json，先切回无大气层行星测试跨星自动切换
  await click('#preset-switcher button[data-preset="NoAtmosphere"]')
  assert.equal(await field('#planet-name').textContent(), '无大气层行星')
  await importRecipe(page, exampleTwilightText)
  await page.waitForFunction(() => document.querySelector('#planet-name').textContent === '暮潮星')
  assert.equal(await field('output[for="Clouds-wind_speed"]').textContent(), '0.85')
  const exampleTwilightPNG = await savePNG()
  await writeFile('test-results/twilight-example.png', Buffer.from(exampleTwilightPNG, 'base64'))
  const reExported = await downloadRecipe()
  assert.deepEqual(JSON.parse(reExported), JSON.parse(exampleTwilightText), '暮潮星示例配方导入后再导出应无损往返')

  // 导入错误色位数的损坏暮潮星配方应被拒绝，不破坏当前画面
  const broken = JSON.parse(exampleTwilightText)
  broken.settings.layers.Surface.colors = ['#000000']
  await importRecipe(page, JSON.stringify(broken), /需要 4 个/)
  await page.waitForSelector('#notice.failure')
  assert.equal(await savePNG(), exampleTwilightPNG, '损坏配方不得清空当前暮潮星作品')

  // 导入旧版 docs/sunset.json，应自动切回无大气层行星
  const sunsetText = await readFile(new URL('../docs/sunset.json', import.meta.url), 'utf8')
  await importRecipe(page, sunsetText)
  await page.waitForFunction(() => document.querySelector('#planet-name').textContent === '无大气层行星')

  // 连续往返切换两颗星 10 次，验证 GPU 几何体与纹理零累积
  await click('#preset-switcher button[data-preset="TwilightOcean"]')
  const statsBefore = await page.evaluate(() => window.pixelPlanets.stats())
  for (let i = 0; i < 10; i++) {
    await click('#preset-switcher button[data-preset="NoAtmosphere"]')
    await click('#preset-switcher button[data-preset="TwilightOcean"]')
  }
  const statsAfter = await page.evaluate(() => window.pixelPlanets.stats())
  assert.equal(statsAfter.geometries, statsBefore.geometries, '往返切星不得累积几何体')
  assert.equal(statsAfter.textures, statsBefore.textures, '往返切星不得泄漏离屏 FBO 纹理')
  assert.equal(statsAfter.programs, statsBefore.programs, '往返切星不应累积着色器程序')

  // 切回无大气层行星并重置，确保后续旧星测试面对干净的默认状态
  await click('#preset-switcher button[data-preset="NoAtmosphere"]')
  await click('#reset-settings')
  await click('#tab-basic')
  assert.equal(await savePNG(), originalNoAtmospherePNG, '切回无大气层行星重置后应逐字节还原初始帧')
  assert.deepEqual(errors, [])
  console.log('暮潮星三阶段视觉、潮位灭灯、无缝循环、跨星配方与 GPU 资源计数检查通过', statsAfter)
}
