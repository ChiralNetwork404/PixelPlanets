import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { decodePresetRecipe, encodeRecipe } from '../src/recipe.ts'
import { createSessionManager, paletteOf } from '../src/state.ts'
import { defaultsFromSchema, previewModeFor } from '../src/presets/types.ts'
import { createWhalefallPreset, whalefallSchema as preset } from '../src/presets/whalefall.ts'
import { drawWhale, type Swim } from '../src/presets/whale.ts'

test('鲸眠星以鲸游帧开始，时间定位不增加历史，重置和配方都还原同一帧', () => {
  const { editor } = createSessionManager([preset])
  const example = readFileSync(new URL('../docs/whalefall.json', import.meta.url), 'utf8')
  const recipe = decodePresetRecipe(example, [preset])
  assert.equal(recipe.presetId, preset.id)
  assert.equal(editor.seconds, 23)
  assert.equal(encodeRecipe(editor.settings, editor.seconds, preset.id), example.trim())
  assert.equal(paletteOf(editor.settings).length, 12)
  const colors = preset.randomPalette(() => .2)
  assert.equal(colors.length, 12)
  assert.ok(colors.every(color => /^#[0-9a-f]{6}$/.test(color)))
  editor.seek(32.5)
  assert.equal(editor.canUndo, false)
  editor.reset()
  assert.equal(editor.seconds, 23)
  editor.undo()
  assert.equal(editor.seconds, 32.5)
  assert.throws(() => decodePresetRecipe(example.replace('"version": 3', '"version": 2'), [preset]), /三维/)
  assert.throws(() => decodePresetRecipe(example.replace('"size": 100', '"size": 115.1'), [preset]), /鲸身尺度/)
})

test('鲸眠星按图层和分辨率停绘，冰原缓存只跟随几何参数变化', () => {
  const s = defaultsFromSchema(preset)
  const { pipeline } = createWhalefallPreset('', '', '')
  assert.ok(pipeline.kind === 'multipass')
  const key = pipeline.passes[0].cacheKey!
  const first = key(s)
  s.light = [.3, .4]
  s.layers.Ice.params.extent++
  s.layers.Whale.params.size++
  assert.equal(key(s), first)
  for (const update of [() => s.pixels++, () => s.rotation++, () => s.seed++, () => s.layers.Ice.params.breakup += .1]) {
    const before = key(s)
    update()
    assert.notEqual(key(s), before)
  }
  for (const effect of Object.values(s.motion!.effects)) effect.enabled = false
  assert.equal(previewModeFor(preset, s), 'static')
  s.motion!.effects.spout.enabled = true
  assert.equal(previewModeFor(preset, s), 'static')
  s.motion!.effects.swim.enabled = true
  assert.equal(previewModeFor(preset, s), 'animated')
  s.pixels = 24
  assert.equal(previewModeFor(preset, s), 'static')
  s.pixels = 208
  s.layers.Ocean.visible = false
  assert.equal(previewModeFor(preset, s), 'empty')
})

const motion: Swim = { seed: 731, seconds: 32.5, pixels: 208, rotation: 0, size: 1, swim: 1, spout: 1, glow: 1 }
function field(overrides: Partial<Swim>) {
  const config = { ...motion, ...overrides }
  const data = new Uint8Array(config.pixels ** 2 * 4)
  drawWhale(data, config)
  return data.filter((_, i) => i % 4 === 3)
}

test('鲸尾唤醒的荧光独立于喷息，巨鲸离开后荧光消退，关闭巨鲸不留残影', () => {
  const spray = field({})
  assert.ok(spray.some(id => id >= 200))
  assert.deepEqual(spray.map(id => id >= 200 ? id : 0), field({ glow: 0 }).map(id => id >= 200 ? id : 0))
  assert.ok(field({ seconds: 23 }).some(id => id >= 100 && id < 200))
  assert.ok(field({ seconds: 42 }).some(id => id > 0 && id < 100))
  assert.ok(!field({ seconds: 52 }).some(Boolean))
  assert.ok(!field({ size: 0 }).some(Boolean))
  assert.deepEqual(field({}), spray)
})

test('最强喷息在小尺寸、正面及两侧球缘均保留透明外边距', () => {
  for (const pixels of [32, 64, 100, 208, 256]) {
    const data = new Uint8Array(pixels ** 2 * 4)
    const edge = Array.from({ length: pixels }, (_, i) =>
      [i, pixels * (pixels - 1) + i, pixels * i, pixels * (i + 1) - 1]).flat()
    for (const rotation of [0, 75, 160, 175, 185, 346]) {
      for (let i = 0; i < 65; i++) {
        drawWhale(data, { ...motion, pixels, rotation, size: 1.15, seconds: 30 + i / 10 })
        assert.ok(edge.every(p => data[p * 4 + 3] === 0), [pixels, rotation, i].join('/'))
      }
    }
  }
})
