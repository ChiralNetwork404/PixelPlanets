import { layerControls, limits, type Settings } from './state.ts'

const version = 1
const preset = 'NoAtmosphere'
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

export function encodeRecipe(settings: Settings, seconds: number): string {
  numeric(seconds, '动画时间（秒）', timeRange)
  return JSON.stringify({ version, preset, seconds, settings }, null, 2)
}

export function decodeRecipe(text: string, defaults: Settings): { settings: Settings; seconds: number } {
  let data: unknown
  try {
    data = JSON.parse(text.trim())
  } catch {
    throw new Error('无法解析配方，请选择有效的 JSON 文件。')
  }
  const recipe = fields(data, ['version', 'preset', 'seconds', 'settings'], '配方')
  if (recipe.version !== version) throw new Error('不支持此配方版本，请使用第 1 版配方。')
  if (recipe.preset !== preset) throw new Error('此配方不属于无大气层行星。')
  const seconds = numeric(recipe.seconds, '动画时间（秒）', timeRange)
  const input = fields(recipe.settings, ['seed', 'pixels', 'speed', 'rotation', 'light', 'dither', 'layers'], '行星设置')
  if (typeof input.dither !== 'boolean') throw new Error('像素抖动必须是布尔值。')
  if (!Array.isArray(input.light) || input.light.length !== 2) throw new Error('光照位置需要两个坐标。')

  // 图层和参数只能来自当前场景，按场景顺序重建，校验失败不修改现有状态。
  const source = fields(input.layers, Object.keys(defaults.layers), '图层')
  const layers: Settings['layers'] = {}
  for (const [id, base] of Object.entries(defaults.layers)) {
    const layer = fields(source[id], ['visible', 'colors', 'params'], id)
    if (typeof layer.visible !== 'boolean') throw new Error(`${id} 的可见性必须是布尔值。`)
    if (!Array.isArray(layer.colors) || layer.colors.length !== base.colors.length ||
        !layer.colors.every(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))) {
      throw new Error(`${id} 需要 ${base.colors.length} 个 #RRGGBB 格式的颜色。`)
    }
    const keys = Object.keys(base.params)
    const values = fields(layer.params, keys, `${id} 的参数`)
    const params: Record<string, number> = {}
    for (const key of keys) {
      const control = layerControls[key]
      params[key] = numeric(values[key], `${id} 的${control.label}`, control)
    }
    layers[id] = { visible: layer.visible, colors: layer.colors, params }
  }

  return {
    seconds,
    settings: {
      seed: numeric(input.seed, '种子', limits.seed),
      pixels: numeric(input.pixels, '像素分辨率', limits.pixels),
      speed: numeric(input.speed, '播放速度', limits.speed),
      rotation: numeric(input.rotation, '旋转角度', limits.rotation),
      light: [numeric(input.light[0], '光照横坐标', lightRange), numeric(input.light[1], '光照纵坐标', lightRange)],
      dither: input.dither,
      layers,
    },
  }
}
