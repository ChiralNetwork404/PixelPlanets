import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileScene } from '../build/godot.ts'
import { parsePalette, toRGBFloats } from '../src/palette.ts'
import { composeFragmentShader } from '../src/presets/glsl/compose.ts'
import { createNoAtmosphereSchema } from '../src/presets/no-atmosphere.ts'
import { createTwilightOceanPreset, randomTwilightPalette, twilightOceanSchema } from '../src/presets/twilight-ocean.ts'
import {
  defaultsFromSchema,
  formatHexGuide,
  previewModeFor,
  validateMultiPass,
} from '../src/presets/types.ts'
import { decodePresetRecipe, encodeRecipe } from '../src/recipe.ts'
import { createSessionManager, paletteOf, setPalette } from '../src/state.ts'

const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const noAtmosphereScene = compileScene(read('Planets/NoAtmosphere/NoAtmosphere.tscn'), read)
const noAtmosphereSchema = createNoAtmosphereSchema(noAtmosphereScene)
const celestialLib = read('web/src/presets/glsl/celestial.glsl')
const twilightFieldLib = read('web/src/presets/glsl/twilight-field.glsl')
const twilightCloudsLib = read('web/src/presets/glsl/twilight-clouds.glsl')
const twilightCompositeLib = read('web/src/presets/glsl/twilight-composite.glsl')
const twilightLifeLib = read('web/src/presets/glsl/twilight-life.glsl')
const twilight = createTwilightOceanPreset(twilightFieldLib, twilightCloudsLib, twilightCompositeLib, celestialLib, twilightLifeLib)

test('GLSL 3 天体公共库与暮潮星三阶段着色器干净展开，smoothstep 常量边界严格递增', () => {
  assert.ok(twilight.pipeline.kind === 'multipass')
  for (const { fragmentShader: composed } of twilight.pipeline.passes) {
    assert.match(composed, /^in vec2 vUv;\nout vec4 fragColor;\n/)
    assert.doesNotMatch(composed, /#include <celestial>/)
    assert.doesNotMatch(composed, /\b(shader_type|render_mode|hint_range|source_color)\b/)
    assert.doesNotMatch(composed, /12\.9898|78\.233/)
    for (const [, lower, upper] of composed.matchAll(/smoothstep\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,/g)) {
      assert.ok(Number(lower) < Number(upper), 'smoothstep 的边界顺序错误')
    }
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

test('经典画面中聚落依赖地表，云量、风速和大气强度决定预览是否为空或需要播放', () => {
  const state = defaultsFromSchema(twilight)
  delete state.motion
  const mode = () => previewModeFor(twilight, state)
  const { Surface, Settlements, Clouds, Atmosphere } = state.layers
  assert.equal(mode(), 'animated')
  Clouds.params.wind_speed = 0
  assert.equal(mode(), 'static')
  Clouds.params.wind_speed = 0.85
  Clouds.params.cloud_cover = 0
  assert.equal(mode(), 'static')
  Surface.visible = false
  assert.equal(mode(), 'static')
  Atmosphere.params.atmo_strength = 0
  assert.equal(mode(), 'empty')
  assert.ok(Settlements.visible)
  Clouds.params.cloud_cover = 0.4
  assert.equal(mode(), 'animated')
  Clouds.visible = false
  assert.equal(mode(), 'empty')
  Surface.visible = true
  assert.equal(mode(), 'static')
  const legacy = defaultsFromSchema(noAtmosphereSchema)
  assert.equal(previewModeFor(noAtmosphereSchema, legacy), 'animated')
  for (const layer of Object.values(legacy.layers)) layer.visible = false
  assert.equal(previewModeFor(noAtmosphereSchema, legacy), 'empty')
})

test('经典画面地形缓存只随种子、分辨率、角度与陆块尺度失效，天气独立更新', () => {
  assert.ok(twilight.pipeline.kind === 'multipass')
  const [terrain, weather, composite] = twilight.pipeline.passes
  const base = defaultsFromSchema(twilight)
  delete base.motion
  const key = terrain.cacheKey!
  assert.equal(weather.cacheKey, undefined)
  assert.equal(composite.cacheKey, undefined)
  for (const name of ['pixels', 'seed', 'rotation'] as const) {
    assert.notEqual(key({ ...base, [name]: base[name] + 1 }), key(base))
  }
  const updated = structuredClone(base)
  updated.light = [0.5, 0.5]
  updated.layers.Surface.params.sea_level = 0.62
  updated.layers.Clouds.params.wind_speed = 0.85
  updated.layers.Surface.colors[0] = '#ffffff'
  assert.equal(key(updated), key(base))
  updated.layers.Surface.params.land_scale = 3.4
  assert.notEqual(key(updated), key(base))
  assert.doesNotMatch(terrain.fragmentShader, /\bu_phase\b|\bu_wind_speed\b/)
  assert.doesNotMatch(weather.fragmentShader, /\bu_land_scale\b/)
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
  assert.equal(sessions.getSession('TwilightOcean').editor.settings.pixels, 160)
  assert.equal(sessions.active.id, 'NoAtmosphere', '预览候选会话不能提前切星')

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

test('动态暮潮星缓存整球经纬图，自转和潮汐只更新投影或合成', () => {
  assert.ok(twilight.pipeline.kind === 'multipass')
  const [terrain, projection, composite] = twilight.pipeline.passes
  const base = defaultsFromSchema(twilight)
  const edited = structuredClone(base)
  assert.ok(edited.motion?.enabled)
  assert.deepEqual(terrain.size!(base), [512, 257])
  edited.rotation = 90
  edited.motion.effects.spin.value = 3
  edited.motion.effects.tide.value = 100
  edited.layers.Clouds.visible = false
  assert.ok(projection.enabled!(edited))
  assert.equal(terrain.cacheKey!(base), terrain.cacheKey!(edited))
  const frame = { seconds: 7.5, cycleSeconds: 60, progress: 1 / 8, phase: Math.PI / 4 }
  const uniforms = { u_rotation: { value: 0 }, u_sea_level: { value: 0 } }
  projection.updateTime!(uniforms, frame, edited)
  assert.equal(uniforms.u_rotation.value, Math.PI * 1.25)
  composite.updateTime!(uniforms, frame, edited)
  assert.equal(uniforms.u_rotation.value, Math.PI * 1.25)
  assert.equal(uniforms.u_sea_level.value, 0.55)
  edited.motion.enabled = false
  assert.notEqual(terrain.cacheKey!(base), terrain.cacheKey!(edited))
  assert.deepEqual(terrain.size!(edited), [160, 160])
  assert.equal(projection.enabled!(edited), false)
  composite.updateTime!(uniforms, frame, edited)
  assert.equal(uniforms.u_sea_level.value, 0.5)
})

test('动态效果遵守图层依赖，禁用动态源时停止播放，时间轴不挤占编辑历史', () => {
  const { editor } = createSessionManager([twilight])
  const state = editor.settings
  const mode = () => previewModeFor(twilight, state)
  const { Surface, Clouds, Settlements, Atmosphere } = state.layers
  const effects = state.motion!.effects
  Clouds.params.wind_speed = 0
  for (const effect of Object.values(effects)) effect.enabled = false
  assert.equal(mode(), 'static')
  for (const name of ['spin', 'waves', 'tide', 'ships', 'aurora', 'lightning']) {
    effects[name].enabled = true
    assert.equal(mode(), 'animated', name)
    effects[name].enabled = false
  }
  effects.ships.enabled = effects.aurora.enabled = effects.lightning.enabled = true
  Settlements.visible = false
  Atmosphere.params.atmo_strength = 0
  Clouds.params.cloud_cover = 0
  assert.equal(mode(), 'static')
  Settlements.visible = true
  assert.equal(mode(), 'animated')
  state.pixels = 32
  assert.equal(mode(), 'static')
  Surface.visible = false
  assert.equal(mode(), 'empty')
  editor.seek(75.5)
  assert.equal(editor.seconds, 15.5)
  assert.equal(editor.canUndo, false)
  editor.edit(s => { s.motion!.effects.spin.enabled = true })
  editor.seek(30)
  editor.undo()
  assert.equal(editor.seconds, 15.5)
  assert.equal(editor.settings.motion!.effects.spin.enabled, false)
})

test('第 3 版配方校验动态开关、参数范围和步长，保留第 1、2 版格式', () => {
  const base = defaultsFromSchema(twilight)
  base.motion!.effects.waves.enabled = false
  base.motion!.effects.waves.value = 43
  const encode = () => encodeRecipe(base, 12.25, twilight.id)
  const decode = (data: unknown) => decodePresetRecipe(JSON.stringify(data), [twilight, noAtmosphereSchema])
  const recipe = JSON.parse(encode())
  assert.equal(recipe.version, 3)
  assert.deepEqual(decode(recipe), { presetId: twilight.id, settings: base, seconds: 12.25 })
  assert.throws(() => decode({ ...recipe, preset: noAtmosphereSchema.id }), /不支持像素动态/)
  assert.throws(() => decode({ ...recipe, version: 1 }), /字段/)
  for (const value of [0, 4, 1.5, '1', null]) {
    const bad = structuredClone(recipe)
    bad.settings.motion.effects.spin.value = value
    assert.throws(() => decode(bad), /自转/)
  }
  const bad = structuredClone(recipe)
  bad.settings.motion.enabled = 1
  assert.throws(() => decode(bad), /开关/)
  bad.settings.motion.enabled = false
  bad.settings.motion.effects.ships.enabled = 'no'
  assert.throws(() => decode(bad), /船灯/)
  delete bad.settings.motion.effects.ships
  assert.throws(() => decode(bad), /字段/)
  const camera = JSON.parse(read('web/docs/twilight-model.json')).settings.view
  const model = JSON.parse(encodeRecipe({ ...base, view: camera }, 0, twilight.id))
  assert.equal(model.version, 2)
  assert.equal(model.settings.motion, undefined)
  assert.equal(base.motion!.effects.waves.value, 43)
  delete base.motion
  assert.equal(JSON.parse(encode()).version, 1)
})
