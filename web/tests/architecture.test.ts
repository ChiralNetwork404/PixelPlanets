import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileScene } from '../build/godot.ts'
import { parsePalette, toRGBFloats } from '../src/palette.ts'
import { composeFragmentShader } from '../src/presets/glsl/compose.ts'
import { createNoAtmosphereSchema } from '../src/presets/no-atmosphere.ts'
import { randomTwilightPalette, twilightOceanSchema } from '../src/presets/twilight-ocean.ts'
import {
  defaultsFromSchema,
  formatHexGuide,
  validateMultiPass,
} from '../src/presets/types.ts'
import { decodePresetRecipe, encodeRecipe } from '../src/recipe.ts'
import { createSessionManager, paletteOf, setPalette } from '../src/state.ts'

const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const noAtmosphereScene = compileScene(read('Planets/NoAtmosphere/NoAtmosphere.tscn'), read)
const noAtmosphereSchema = createNoAtmosphereSchema(noAtmosphereScene)
const celestialLib = read('web/src/presets/glsl/celestial.glsl')
const twilightFieldLib = read('web/src/presets/glsl/twilight-field.glsl')
const twilightCompositeLib = read('web/src/presets/glsl/twilight-composite.glsl')

test('GLSL 3 天体公共库与暮潮星双阶段着色器可干净展开，无旧版 Godot 语法或 sin 浮点哈希', () => {
  for (const raw of [twilightFieldLib, twilightCompositeLib]) {
    const composed = composeFragmentShader(raw, celestialLib)
    assert.match(composed, /^in vec2 vUv;\nout vec4 fragColor;\n/)
    assert.doesNotMatch(composed, /#include <celestial>/)
    assert.doesNotMatch(composed, /\b(shader_type|render_mode|hint_range|source_color)\b/)
    assert.doesNotMatch(composed, /12\.9898|78\.233/)
    assert.equal(composeFragmentShader(composed, celestialLib), composed)
  }
  const full = composeFragmentShader(twilightCompositeLib, celestialLib)
  for (const symbol of [
    'uvec3 pcg3d(',
    'vec3 seedOffset3(',
    'float warpedFbm3d(',
    'vec3 loopOffset3(',
    'float adaptiveBodyRadius(',
    'bool intersectPlanetSphere(',
    'vec3 rotatePlanetBody(',
    'vec3 starDirection3d(',
    'float bayer4x4(',
    'int quantizeBand(',
    'vec3 mixOklab(',
    'vec4 fetchField(',
  ]) {
    assert.ok(full.includes(symbol), '应包含核心函数 ' + symbol)
  }
})

test('多通道离屏管线在挂载前严格校验拓扑与采样器名称', () => {
  assert.doesNotThrow(() => validateMultiPass([
    { name: 'field', target: 'u_field', precision: 'rgba16f', fragmentShader: 'void main(){}' },
    { name: 'weather', target: 'u_weather', precision: 'rgba8', fragmentShader: 'void main(){}' },
    { name: 'composite', fragmentShader: 'void main(){}' },
  ]))
  assert.throws(() => validateMultiPass([]), /至少需要一个 Pass/)
  assert.throws(() => validateMultiPass([
    { name: 'only', target: 'u_field', fragmentShader: 'void main(){}' },
  ]), /末尾 Pass/)
  assert.throws(() => validateMultiPass([
    { name: 'screenEarly', fragmentShader: 'void main(){}' },
    { name: 'composite', fragmentShader: 'void main(){}' },
  ]), /需要合法的 GLSL/)
  assert.throws(() => validateMultiPass([
    { name: 'badName', target: '123-invalid', fragmentShader: 'void main(){}' },
    { name: 'composite', fragmentShader: 'void main(){}' },
  ]), /合法的 GLSL/)
  assert.throws(() => validateMultiPass([
    { name: 'a', target: 'u_dup', fragmentShader: 'void main(){}' },
    { name: 'b', target: 'u_dup', fragmentShader: 'void main(){}' },
    { name: 'c', fragmentShader: 'void main(){}' },
  ]), /重复定义/)
})

test('toRGBFloats 与暮潮星 10 色随机调色板满足格式及图层分配契约', () => {
  const reuse = new Float32Array(6)
  const out = toRGBFloats(['#0080ff', 'Ff0000'], reuse)
  assert.equal(out, reuse)
  assert.deepEqual(out, new Float32Array([0, 128 / 255, 1, 1, 0, 0]))
  assert.throws(() => toRGBFloats(['#12345z']), /格式有误/)

  const state = defaultsFromSchema(twilightOceanSchema)
  assert.equal(paletteOf(state).length, 10)
  for (let s = 0; s < 10; s++) {
    let k = s + 1
    const generated = randomTwilightPalette(() => {
      k = (k * 16807) % 2147483647
      return (k - 1) / 2147483646
    })
    assert.equal(generated.length, 10)
    assert.deepEqual(parsePalette(generated.join('\n'), 10), generated)
    setPalette(state, generated)
    assert.equal(state.layers.Surface.colors.length, 4)
    assert.equal(state.layers.Settlements.colors.length, 2)
    assert.equal(state.layers.Clouds.colors.length, 2)
    assert.equal(state.layers.Atmosphere.colors.length, 2)
  }
})

test('双星会话管理器隔离无大气层行星与暮潮星的周期、编辑状态与 60 步撤销历史', () => {
  const sessions = createSessionManager([noAtmosphereSchema, twilightOceanSchema])
  assert.equal(sessions.active.id, 'NoAtmosphere')
  assert.match(formatHexGuide(twilightOceanSchema), /10 个色值/)

  sessions.editor.edit(draft => { draft.seed = 999 })
  sessions.editor.advance(55) // 50 秒循环 -> 5 秒
  assert.equal(sessions.editor.seconds, 5)
  assert.equal(sessions.editor.canUndo, true)

  assert.equal(sessions.select('TwilightOcean'), true)
  assert.equal(sessions.select('TwilightOcean'), false)
  assert.equal(sessions.editor.settings.pixels, 160)
  assert.equal(sessions.editor.canUndo, false)
  assert.equal(paletteOf(sessions.defaults).length, 10)

  sessions.editor.edit(draft => { draft.layers.Surface.params.sea_level = 0.62 })
  sessions.editor.advance(65) // 60 秒循环 -> 5 秒
  assert.equal(sessions.editor.seconds, 5)
  assert.equal(sessions.editor.settings.layers.Surface.params.sea_level, 0.62)

  assert.equal(sessions.select('NoAtmosphere'), true)
  assert.equal(sessions.editor.settings.seed, 999)
  assert.equal(sessions.editor.seconds, 5)
  sessions.editor.undo()
  assert.equal(sessions.editor.settings.seed, 731)

  assert.equal(sessions.select('TwilightOcean'), true)
  assert.equal(sessions.editor.settings.layers.Surface.params.sea_level, 0.62)
})

test('跨预设配方校验覆盖 sunset.json 与 twilight-ocean.json，损坏输入不污染当前会话', () => {
  const presets = [noAtmosphereSchema, twilightOceanSchema] as const
  const sessions = createSessionManager(presets)
  sessions.editor.edit(draft => { draft.rotation = 42 })

  const sunsetJson = read('web/docs/sunset.json')
  const twilightJson = read('web/docs/twilight-ocean.json')

  const decodedSunset = decodePresetRecipe(sunsetJson, presets)
  assert.equal(decodedSunset.presetId, 'NoAtmosphere')

  const decodedTwilight = decodePresetRecipe(twilightJson, presets)
  assert.equal(decodedTwilight.presetId, 'TwilightOcean')
  assert.equal(decodedTwilight.seconds, 14.5)
  assert.equal(encodeRecipe(decodedTwilight.settings, decodedTwilight.seconds, 'TwilightOcean') + '\n', twilightJson)

  // 步长越界或未知天体应在校验期直接拒绝，保留原会话
  const badStep = structuredClone(decodedTwilight.settings)
  badStep.layers.Surface.params.sea_level = 0.504
  assert.throws(() => decodePresetRecipe(encodeRecipe(badStep, 1, 'TwilightOcean'), presets), /步长/)
  assert.throws(() => decodePresetRecipe(twilightJson.replace('"TwilightOcean"', '"UnknownStar"'), presets), /不支持的天体预设/)
  assert.equal(sessions.active.id, 'NoAtmosphere')
  assert.equal(sessions.editor.settings.rotation, 42)

  assert.equal(sessions.applyRecipe(decodedTwilight), true)
  assert.equal(sessions.active.id, 'TwilightOcean')
  assert.equal(sessions.editor.seconds, 14.5)
})
