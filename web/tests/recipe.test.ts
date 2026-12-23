import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeRecipe, encodeRecipe } from '../src/recipe.ts'
import { layerControls, limits, type Settings } from '../src/state.ts'

const defaults: Settings = {
  seed: 731, pixels: 100, speed: 1, rotation: 0, light: [0.25, 0.25], dither: true,
  layers: {
    Ground: { visible: true, colors: ['#a3a7c2', '#4c6885', '#3a3f5e'], params: { size: 8, light_border_1: 0.615 } },
    Craters: { visible: true, colors: ['#4c6885', '#3a3f5e'], params: { size: 5 } },
  },
}
const recipe = { version: 1, preset: 'NoAtmosphere', seconds: 12.375, settings: defaults }
const decode = (input: unknown) => decodeRecipe(JSON.stringify(input), defaults)

test('配方往返保留动画时间、光照、颜色与图层设置，结果独立于默认状态', () => {
  const settings = structuredClone(defaults)
  settings.light = [0, 1]
  settings.dither = false
  settings.speed = 0.3
  settings.layers.Craters.visible = false
  settings.layers.Ground.colors[0] = '#Aa01ff'
  settings.layers.Ground.params.size = layerControls.size.min
  const text = encodeRecipe(settings, recipe.seconds)
  assert.deepEqual(JSON.parse(text), { ...recipe, settings })
  const saved = decodeRecipe(text, defaults)
  assert.deepEqual(saved, { settings, seconds: recipe.seconds })
  assert.notEqual(saved.settings.layers.Craters.colors, defaults.layers.Craters.colors)
  assert.equal(decode({ ...recipe, seconds: 259200 }).seconds, 259200)
})

test('即使文件中图层顺序颠倒，导入后的配色顺序也以场景为准', () => {
  const { Ground, Craters } = defaults.layers
  const input = { ...defaults, layers: { Craters, Ground } }
  const saved = decode({ ...recipe, settings: input })
  assert.deepEqual(Object.keys(saved.settings.layers), ['Ground', 'Craters'])
})

test('拒绝无效 JSON、非对象、缺失字段、不兼容版本与其他天体', () => {
  assert.throws(() => decodeRecipe('{', defaults), /JSON/)
  for (const invalid of [[], null, 1, { ...recipe, settings: null }, { ...recipe, seconds: undefined }]) {
    assert.throws(() => decode(invalid), /对象|字段/)
  }
  assert.throws(() => decode({ ...recipe, version: '1' }), /版本/)
  assert.throws(() => decode({ ...recipe, preset: 'Star' }), /无大气层/)
  for (const seconds of [-1, 1e10, '1']) assert.throws(() => decode({ ...recipe, seconds }), /动画时间/)
  assert.throws(() => decodeRecipe(JSON.stringify(recipe).replace('12.375', '1e400'), defaults), /动画时间/)
  assert.throws(() => encodeRecipe(defaults, NaN), /动画时间/)
})

test('全局及图层数值都遵守编辑器范围与步长', () => {
  for (const [key, { min, max, step }] of Object.entries(limits)) {
    for (const value of [String(min), min - step, max + step, min + step / 2]) {
      assert.throws(() => decode({ ...recipe, settings: { ...defaults, [key]: value } }), /数字|步长/)
    }
  }
  for (const light of [[0], [0, 1, 2], [null, 0.5], [1, 1.1], [-0.1, 0]]) {
    assert.throws(() => decode({ ...recipe, settings: { ...defaults, light } }), /光照/)
  }
  const { min, max, step } = layerControls.size
  for (const size of [min + step / 2, min - step, max + step]) {
    const input = structuredClone(recipe)
    input.settings.layers.Ground.params.size = size
    assert.throws(() => decode(input), /数字|步长/)
  }
})

test('拒绝错误的布尔值、配色、层名与不可信字段，失败时保留原始设置', () => {
  const before = structuredClone(defaults)
  const { Ground, Craters } = defaults.layers
  const checkLayers = (layers: unknown) => decode({ ...recipe, settings: { ...defaults, layers } })
  assert.throws(() => decode({ ...recipe, settings: { ...defaults, dither: 'false' } }), /布尔值/)
  assert.throws(() => checkLayers({ Ground, Water: Craters }), /图层/)
  for (const colors of [['#000000'], ['#ffffff', 'aaaaaa'], ['#ffffff', '#ff00zz'], [0, '#000000']]) {
    assert.throws(() => checkLayers({ Ground, Craters: { ...Craters, colors } }), /颜色/)
  }
  assert.throws(() => checkLayers({ Ground, Craters: { ...Craters, visible: 1 } }), /布尔值/)
  for (const params of [{}, { size: 5, unknown: 1 }, { ['__proto__']: 5 }, { constructor: 5 }]) {
    assert.throws(() => checkLayers({ Ground, Craters: { ...Craters, params } }), /参数/)
  }
  assert.throws(() => decode({ ...recipe, ['__proto__']: {} }), /字段/)
  assert.deepEqual(defaults, before)
})
