import { modelPixels, viewLimits, type ModelView } from './model/view.ts'
import type { MotionControls, ParamControl, PresetSchema } from './presets/types.ts'
import { layerControls, limits, type Motion, type Settings } from './state.ts'

const defaultPreset = 'NoAtmosphere'
const timeRange = { min: 0, max: 1e9 }
const lightRange = { min: 0, max: 1 }

function fields(value: unknown, keys: string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}必须是对象。`)
  }
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    throw new Error(`${label}的字段不匹配，需要 ${keys.join('、')}。`)
  }
  return value as Record<string, unknown>
}

function numeric(value: unknown, label: string, range: { min: number; max: number; step?: number }) {
  const { min, max, step } = range
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label}必须是 ${min} 至 ${max} 之间的数字。`)
  }
  if (step !== undefined) {
    // 接受十进制步长的浮点误差，但不让小数种子或像素值通过。
    const nearest = min + Math.round((value - min) / step) * step
    const tolerance = Number.isInteger(step) ? 0 : Number.EPSILON * Math.max(1, Math.abs(value), Math.abs(min)) * 4
    if (Math.abs(value - nearest) > tolerance) throw new Error(`${label}的步长必须是 ${step}。`)
  }
  return value
}

export function encodeRecipe(settings: Settings, seconds: number, preset: string = defaultPreset): string {
  numeric(seconds, '动画时间（秒）', timeRange)
  // 切到模型时会话保留像素参数，模型文件仍严格遵循第 2 版格式。
  const version = settings.view ? 2 : settings.motion ? 3 : 1
  const payload = settings.view ? { ...settings, motion: undefined } : settings
  return JSON.stringify({ version, preset, seconds, settings: payload }, null, 2)
}

function parseJsonEnvelope(text: string) {
  let data: unknown
  try {
    data = JSON.parse(text.trim())
  } catch {
    throw new Error('无法解析配方，请选择有效的 JSON 文件。')
  }
  const recipe = fields(data, ['version', 'preset', 'seconds', 'settings'], '配方')
  if (recipe.version !== 1 && recipe.version !== 2 && recipe.version !== 3) throw new Error('不支持此配方版本，请使用第 1 至 3 版配方。')
  return recipe
}

function validateMotion(raw: unknown, specs: MotionControls): Motion {
  const motion = fields(raw, ['enabled', 'effects'], '动态设置')
  if (typeof motion.enabled !== 'boolean') throw new Error('动态开关必须是布尔值。')
  const source = fields(motion.effects, Object.keys(specs), '动态效果')
  const effects: Motion['effects'] = {}
  for (const [id, spec] of Object.entries(specs)) {
    const item = fields(source[id], ['enabled', 'value'], spec.label)
    if (typeof item.enabled !== 'boolean') throw new Error(spec.label + '开关必须是布尔值。')
    effects[id] = { enabled: item.enabled, value: numeric(item.value, spec.label, spec) }
  }
  return { enabled: motion.enabled, effects }
}

type LayerValidationSpec = {
  id: string
  colorCount: number
  params: Record<string, ParamControl>
}

function validateSettingsPayload(
  rawSettings: unknown,
  rawSeconds: unknown,
  layerSpecs: readonly LayerValidationSpec[],
  model = false,
  motion?: MotionControls,
): { settings: Settings; seconds: number } {
  const seconds = numeric(rawSeconds, '动画时间（秒）', timeRange)
  const keys = ['seed', 'pixels', 'speed', 'rotation', 'light', 'dither', 'layers']
  if (model) keys.push('view')
  if (motion) keys.push('motion')
  const input = fields(rawSettings, keys, '行星设置')
  let view: ModelView | undefined
  if (model) {
    const camera = fields(input.view, [...Object.keys(viewLimits), 'rings'], '三维视图')
    if (typeof camera.rings !== 'boolean') throw new Error('星环开关必须是布尔值。')
    view = {
      yaw: numeric(camera.yaw, '方位角', viewLimits.yaw),
      pitch: numeric(camera.pitch, '俯仰角', viewLimits.pitch),
      zoom: numeric(camera.zoom, '缩放', viewLimits.zoom),
      relief: numeric(camera.relief, '地形起伏', viewLimits.relief),
      rings: camera.rings,
      ringTilt: numeric(camera.ringTilt, '星环倾角', viewLimits.ringTilt),
    }
  }
  if (typeof input.dither !== 'boolean') throw new Error('像素抖动必须是布尔值。')
  if (!Array.isArray(input.light) || input.light.length !== 2) throw new Error('光照位置需要两个坐标。')

  // 图层和参数只能来自目标预设，按预设图层顺序重建，校验失败不修改现有状态。
  const source = fields(input.layers, layerSpecs.map(spec => spec.id), '图层')
  const layers: Settings['layers'] = {}
  for (const spec of layerSpecs) {
    const { id, colorCount, params: paramSpecs } = spec
    const layer = fields(source[id], ['visible', 'colors', 'params'], id)
    if (typeof layer.visible !== 'boolean') throw new Error(`${id} 的可见性必须是布尔值。`)
    if (!Array.isArray(layer.colors) || layer.colors.length !== colorCount ||
        !layer.colors.every(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))) {
      throw new Error(`${id} 需要 ${colorCount} 个 #RRGGBB 格式的颜色。`)
    }
    const keys = Object.keys(paramSpecs)
    const values = fields(layer.params, keys, `${id} 的参数`)
    const params: Record<string, number> = {}
    for (const key of keys) {
      const control = paramSpecs[key]
      params[key] = numeric(values[key], `${id} 的${control.label}`, control)
    }
    layers[id] = {
      visible: layer.visible,
      colors: layer.colors.slice(),
      params,
    }
  }

  return {
    seconds,
    settings: {
      seed: numeric(input.seed, '种子', limits.seed),
      pixels: numeric(input.pixels, '像素分辨率', model ? modelPixels : limits.pixels),
      speed: numeric(input.speed, '播放速度', limits.speed),
      rotation: numeric(input.rotation, '旋转角度', limits.rotation),
      light: [numeric(input.light[0], '光照横坐标', lightRange), numeric(input.light[1], '光照纵坐标', lightRange)],
      dither: input.dither,
      layers,
      ...(motion && { motion: validateMotion(input.motion, motion) }),
      ...(view && { view }),
    },
  }
}

/** 兼容按单份默认状态校验第 1 版 NoAtmosphere 配方的入口。 */
export function decodeRecipe(text: string, defaults: Settings, expectedPreset: string = defaultPreset): { settings: Settings; seconds: number } {
  const recipe = parseJsonEnvelope(text)
  if (recipe.version !== 1) throw new Error('此入口仅支持第 1 版配方。')
  if (recipe.preset !== expectedPreset) {
    throw new Error(expectedPreset === defaultPreset ? '此配方不属于无大气层行星。' : `此配方不属于 ${expectedPreset}。`)
  }
  const layerSpecs: LayerValidationSpec[] = Object.entries(defaults.layers).map(([id, base]) => ({
    id,
    colorCount: base.colors.length,
    params: Object.fromEntries(Object.keys(base.params).map(key => {
      const control = layerControls[key]
      if (!control) throw new Error(`未知的图层参数 ${key}`)
      return [key, control]
    })),
  }))
  return validateSettingsPayload(recipe.settings, recipe.seconds, layerSpecs)
}

/**
 * 面向多预设注册表的配方解码：先定位目标预设并按其专属图层、色位数与参数步长完成全量校验，
 * 校验通过后才返回目标 presetId 与重建后的帧快照；未知预设或损坏数据不会污染当前作品。
 */
export function decodePresetRecipe(
  text: string,
  presets: readonly PresetSchema[],
): { presetId: string; settings: Settings; seconds: number } {
  const recipe = parseJsonEnvelope(text)
  const target = presets.find(preset => preset.id === recipe.preset)
  if (!target) {
    if (presets.length === 1 && presets[0].id === defaultPreset) {
      throw new Error('此配方不属于无大气层行星。')
    }
    throw new Error(`不支持的天体预设：${String(recipe.preset)}。`)
  }
  const layerSpecs: LayerValidationSpec[] = target.layers.map(layer => ({
    id: layer.id,
    colorCount: layer.defaultColors.length,
    params: layer.params,
  }))
  const model = recipe.version === 2
  if (model && !target.model) throw new Error('此预设不支持三维视图。')
  const motion = recipe.version === 3 ? target.motion : undefined
  if (recipe.version === 3 && !motion) throw new Error('此预设不支持像素动态效果。')
  const { settings, seconds } = validateSettingsPayload(recipe.settings, recipe.seconds, layerSpecs, model, motion)
  return { presetId: target.id, settings, seconds }
}
