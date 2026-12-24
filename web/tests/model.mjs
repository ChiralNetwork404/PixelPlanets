import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { changedPixels, checkContextRestore, importRecipe } from './browser-helpers.mjs'

function inspectModel(data, expected) {
  assert.equal(data.toString('ascii', 0, 4), 'glTF')
  assert.equal(data.readUInt32LE(4), 2)
  assert.equal(data.readUInt32LE(8), data.length)
  const end = 20 + data.readUInt32LE(12)
  const gltf = JSON.parse(data.toString('utf8', 20, end))
  const binary = data.subarray(end + 8)
  const surfaces = gltf.nodes.filter(n => n.mesh !== undefined)
  assert.deepEqual(surfaces.map(n => n.name), expected)
  for (const object of surfaces) {
    const primitive = gltf.meshes[object.mesh].primitives[0]
    const texture = gltf.materials[primitive.material].pbrMetallicRoughness.baseColorTexture
    const image = gltf.images[gltf.textures[texture.index].source]
    const offset = gltf.bufferViews[image.bufferView].byteOffset
    assert.equal(binary.toString('ascii', offset + 1, offset + 4), 'PNG')
    if (object.name !== 'TERRAIN') continue
    const positions = gltf.accessors[primitive.attributes.POSITION]
    const view = gltf.bufferViews[positions.bufferView]
    assert.ok(positions.count > 10000)
    const radii = []
    for (let i = 0; i < positions.count; i++) {
      const at = (view.byteOffset ?? 0) + i * (view.byteStride ?? 12)
      radii.push(Math.hypot(...[0, 4, 8].map(k => binary.readFloatLE(at + k))))
    }
    assert.ok(Math.max(...radii) - Math.min(...radii) > 0.05, '实际导出的顶点半径必须随地形变化')
  }
}

async function silhouette(page, data) {
  return page.evaluate(async base64 => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + base64
    await img.decode()
    const c = document.createElement('canvas')
    c.width = c.height = img.width
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const px = ctx.getImageData(0, 0, c.width, c.height).data
    const alpha = px.filter((_, i) => i % 4 === 3)
    let lamps = 0
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 200 && px[i] > px[i + 2] + 85 && px[i + 1] > 110) lamps++
    }
    const last = alpha.length - 1
    return {
      size: c.width,
      corners: [0, img.width - 1, last + 1 - img.width, last].map(i => alpha[i]),
      pixels: alpha.filter(a => a > 0).length,
      lamps,
      mask: alpha.reduce((hash, a) => (hash * 31 + a) >>> 0, 0),
    }
  }, data)
}

export async function testModels(page, savePNG, original) {
  const field = selector => page.locator(selector)
  const click = selector => field(selector).click()
  const stats = () => page.evaluate(() => window.pixelPlanets.stats())
  const calls = () => page.evaluate(() => window.draws)
  const model = () => field('#mode-model').getAttribute('aria-pressed')
  async function download(selector) {
    const dl = page.waitForEvent('download')
    await click(selector)
    return readFile(await (await dl).path())
  }
  const recipe = async () => JSON.parse((await download('#save-recipe')).toString('utf8'))
  await page.setViewportSize({ width: 1366, height: 820 })
  await click('#tab-basic')
  await click('#reset-settings')
  const pixelStats = await stats()

  // 注入真实顶点编译错误，不能提交半成品或污染撤销栈。
  const source = await page.evaluateHandle(() => {
    const gl = document.querySelector('#planet').getContext('webgl2')
    const prev = gl.shaderSource
    gl.shaderSource = function (shader, text) {
      if (text.includes('out vec3 v_body;')) text += '\ninvalid test shader;'
      return prev.call(this, shader, text)
    }
    return prev
  })
  try {
    await click('#mode-model')
    assert.match(await field('#notice').textContent(), /着色器编译失败/)
    assert.equal(await model(), 'false')
    assert.deepEqual(await stats(), pixelStats)
    assert.equal(await savePNG(), original)
  } finally {
    await page.evaluate(prev => { document.querySelector('#planet').getContext('webgl2').shaderSource = prev }, source)
    await source.dispose()
  }

  await click('#mode-model')
  assert.equal(await model(), 'true')
  const moon = await savePNG()
  const moonStats = await stats()
  assert.ok(moonStats.geometries >= 2 && moonStats.textures === 1)
  const mask = await silhouette(page, moon)
  assert.deepEqual(mask.corners, [0, 0, 0, 0])
  assert.ok(mask.pixels > 4000 && mask.pixels < 7500)
  await click('#undo')
  assert.equal(await savePNG(), original)
  await click('#redo')
  assert.equal(await savePNG(), moon)
  const rect = await field('#planet').boundingBox()
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width * 0.80, rect.y + rect.height * 0.30, { steps: 4 })
  await page.mouse.up()
  assert.equal(await field('#light-x').inputValue(), '25')
  const rotated = await savePNG()
  assert.ok(await changedPixels(page, moon, rotated) > 2000)
  await click('#undo')
  assert.equal(await savePNG(), moon, '一次撤销应还原整段环绕手势')
  await field('#planet').press('ArrowLeft')
  assert.equal(await field('#view-yaw').inputValue(), '355')
  await click('#zoom-in')
  await click('#home-view')
  assert.equal(await savePNG(), moon)
  await click('#illuminate')
  await field('#planet').press('ArrowLeft')
  assert.equal(await field('#light-x').inputValue(), '24')
  await click('#undo')
  await click('#orbit')
  await click('#tab-view')
  await field('#view-relief').fill('0')
  assert.notEqual((await silhouette(page, await savePNG())).mask, mask.mask, '几何起伏必须改变轮廓')
  await click('#undo')
  await click('#tab-layers')
  await field('#craters').uncheck()
  assert.notEqual(await savePNG(), moon)
  await click('#undo')
  inspectModel(await download('#save-model'), ['TERRAIN'])
  assert.deepEqual(await stats(), moonStats)
  assert.equal(await savePNG(), moon, '模型烘焙不能污染暂停帧')
  await click('#tab-basic')
  await click('[data-preset="TwilightOcean"]')
  await click('#reset-settings')
  await click('#mode-model')
  const ocean = await savePNG()
  const base = await recipe()
  assert.equal(base.version, 2)
  assert.equal(base.preset, 'TwilightOcean')
  assert.equal(base.settings.view.zoom, 100)
  await page.screenshot({ path: 'test-results/model-desktop.png', fullPage: true })
  const count = await calls()
  await field('#planet').press('ArrowUp')
  assert.equal(await calls() - count, 4, '移动相机无需重绘高度图')
  await click('#home-view')
  assert.equal(await savePNG(), ocean)
  await importRecipe(page, JSON.stringify({ ...base, seconds: 15 }))
  assert.notEqual(await savePNG(), ocean)
  await importRecipe(page, JSON.stringify({ ...base, seconds: 60 }))
  assert.equal(await savePNG(), ocean)
  await click('#tab-layers')
  await field('#clouds').uncheck()
  assert.ok(await field('#play').isDisabled())
  await field('#Surface-sea_level').fill('0.42')
  const low = await savePNG()
  await field('#Surface-sea_level').fill('0.62')
  const high = await savePNG()
  const lowMask = await silhouette(page, low)
  const highMask = await silhouette(page, high)
  assert.ok(lowMask.lamps > 12 && highMask.lamps < lowMask.lamps / 2)
  assert.ok(highMask.pixels > lowMask.pixels, '水壳半径应随潮位升高')
  await field('#Surface-sea_level').fill('0.42')
  assert.equal(await savePNG(), low)
  await click('#reset-settings')
  await click('#tab-basic')
  await field('#pixels').fill('512')
  assert.equal((await silhouette(page, await savePNG())).size, 512)
  await click('#mode-pixel')
  assert.equal(await field('#pixels').inputValue(), '256')
  await click('#mode-model')
  assert.equal(await field('#pixels').inputValue(), '512')
  await field('#pixels').fill('256')
  await click('#tab-view')
  await field('#view-rings').check()
  await page.mouse.move(0, 0)
  await page.screenshot({ path: 'test-results/model-rings.png', fullPage: true })
  const ringed = await savePNG()
  const ringStats = await stats()
  assert.deepEqual((await silhouette(page, ringed)).corners, [0, 0, 0, 0])
  await field('#view-ringTilt').fill('-38')
  assert.ok(await changedPixels(page, ringed, await savePNG()) > 3000)
  await click('#undo')
  await checkContextRestore(page, savePNG, ringed)
  const saved = await recipe()
  const example = await readFile(new URL('../docs/twilight-model.json', import.meta.url), 'utf8')
  assert.deepEqual(saved, JSON.parse(example), '文档中的三维配方应与实际导出内容一致')
  const glb = await download('#save-model')
  inspectModel(glb, ['TERRAIN', 'OCEAN', 'CLOUDS', 'RINGS'])
  await writeFile('test-results/twilight-model.glb', glb)
  assert.deepEqual(await stats(), ringStats)
  assert.equal(await savePNG(), ringed)
  await click('#mode-pixel')
  assert.ok(await field('#tab-view').isHidden() && await field('#tab-basic').getAttribute('aria-selected') === 'true')
  await click('[data-preset="NoAtmosphere"]')
  assert.equal(await savePNG(), moon)
  const bad = structuredClone(saved)
  bad.settings.view.pitch = 200
  await importRecipe(page, JSON.stringify(bad), /俯仰角/)
  assert.equal(await savePNG(), moon)
  await importRecipe(page, example)
  assert.equal(await savePNG(), ringed)
  assert.deepEqual(await recipe(), saved)
  const pixel = await readFile(new URL('../docs/twilight-ocean.json', import.meta.url), 'utf8')
  await importRecipe(page, pixel)
  assert.equal(await model(), 'false')
  await click('#undo')
  assert.equal(await savePNG(), ringed)
  for (let i = 0; i < 3; i++) {
    await click('#mode-pixel')
    await click('#mode-model')
    await click('[data-preset="NoAtmosphere"]')
    assert.deepEqual(await stats(), moonStats)
    await click('[data-preset="TwilightOcean"]')
    assert.deepEqual(await stats(), ringStats)
  }
  assert.equal(await savePNG(), ringed)
  await click('#tab-view')
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (width === 390) await page.screenshot({ path: 'test-results/model-mobile.png', fullPage: true })
  }
  console.log('双星三维地形、相机、潮位、星环、配方、GLB 和切换回退检查通过', { moonStats, ringStats })
}
