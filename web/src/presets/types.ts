import type { Layer } from '../../build/godot.ts'
import type { ModelPipeline } from '../stage.ts'
import type { Motion, Settings } from '../state.ts'

export type NumericRange = {
  min: number
  max: number
  step: number
  unit?: string
}

export type ParamControl = NumericRange & {
  label: string
}

export type LayerSchema = {
  id: string
  label: string
  /** 仅在指定图层打开时生效，保留用户原本的开关偏好。 */
  requires?: string
  /** 每个色位的语义说明（如“深海”、“向光亮面”），用于配色面板展示与无障碍提示 */
  colorLabels?: string[]
  /** 默认可见性，省略时为 true */
  defaultVisible?: boolean
  /** 默认六位小写 #rrggbb 配色 */
  defaultColors: string[]
  /** 该逻辑图层开放的可编辑参数及默认值 */
  params: Record<string, ParamControl & { default: number }>
}

export type PreviewMode = 'empty' | 'static' | 'animated'

export type MotionControls = Record<string, ParamControl & {
  default: number
  unavailable?: (settings: Settings) => string | undefined
}>

export function defaultMotion(controls: MotionControls): Motion {
  const effects = Object.fromEntries(Object.entries(controls).map(([id, spec]) =>
    [id, { enabled: true, value: spec.default }]))
  return { enabled: true, effects }
}

export type PresetSchema = {
  id: string
  title: string
  subtitle: string
  model?: ModelPipeline
  /** 像素模式的可选动态效果。缺少 motion 的旧配方仍按经典画面绘制。 */
  motion?: MotionControls
  /** 非零起始帧可直接展示预设的主要景象。点击时间点只定位，不改编辑历史。 */
  openingSeconds?: number
  moments?: (settings: Settings) => readonly { label: string; seconds: number }[]
  /** 动画无缝循环周期（秒） */
  cycleSeconds: number
  /** 默认全局设置（不含 layers，layers 由 schema 自动汇总） */
  defaultGlobals: {
    seed: number
    pixels: number
    speed: number
    rotation: number
    light: [number, number]
    dither: boolean
  }
  layers: readonly LayerSchema[]
  /** 可根据图层依赖、强度与动画参数判断有没有可绘制、可播放的内容。 */
  previewMode?: (settings: Settings) => PreviewMode
  /** HEX 批量导入弹窗中的顺序引导文案 */
  hexGuide?: string
  /** 按预设特性生成新随机种子（例如旧星规避 mod 1000 碰撞，新星覆盖完整 32 位空间） */
  nextSeed?: (currentSeed: number, random?: () => number) => number
  /** 按预设美术规律生成随机调色板（长度须等于所有图层色位之和） */
  randomPalette: (random?: () => number) => string[]
}

export function previewModeFor(preset: PresetSchema, settings: Settings): PreviewMode {
  const mode = preset.previewMode?.(settings) ??
    (Object.values(settings.layers).some(layer => layer.visible) ? 'animated' : 'empty')
  return mode === 'empty' && settings.view?.rings ? 'static' : mode
}

export type TimeFrame = {
  seconds: number
  cycleSeconds: number
  /** 归一化周期进度 [0, 1) */
  progress: number
  /** 连续弧度相位 [0, 2π)，跨循环边界闭合无跳变 */
  phase: number
}

export type UniformBag = Record<string, { value: unknown }>

export type RenderPassSpec = {
  name: string
  /**
   * 离屏输出采样名（如 'u_field'）。非末尾 Pass 必须提供唯一名称，渲染到 NearestFilter 离屏缓冲
   * 并自动作为同名 sampler2D 绑定到后续所有 Pass。可通过 size 单独指定纹理尺寸。
   * 末尾 Pass 必须省略 target 以直接绘制到透明画布。
   */
  target?: string
  /** 离屏纹理精度：默认 'rgba8' 全设备兼容；'rgba16f' 在支持浮点帧缓冲扩展时启用半精度浮点 */
  precision?: 'rgba8' | 'rgba16f'
  /** 不指定时使用输出图的正方形尺寸。 */
  size?: (settings: Settings) => [width: number, height: number]
  fragmentShader: string
  createUniforms?: () => Record<string, unknown>
  /** 回收本 Pass 创建的资源。上游离屏纹理由渲染器管理。 */
  disposeUniforms?: (uniforms: UniformBag) => void
  configure?: (uniforms: UniformBag, settings: Settings) => void
  updateTime?: (uniforms: UniformBag, time: TimeFrame, settings: Settings) => void
  /** 可选：根据当前设置动态旁路某离屏 Pass（旁路时离屏缓冲自动清空为全透明 0） */
  enabled?: (settings: Settings) => boolean
  /** 仅用于与时间无关的离屏 Pass。键须覆盖影响输出的全部输入。 */
  cacheKey?: (settings: Settings) => string
}

export type LayerStackPipeline = {
  kind: 'layers'
  layers: Layer[]
}

export type MultiPassPipeline = {
  kind: 'multipass'
  passes: readonly RenderPassSpec[]
}

export type RenderPipeline = LayerStackPipeline | MultiPassPipeline | ModelPipeline

export type PresetDefinition = PresetSchema & {
  pipeline: LayerStackPipeline | MultiPassPipeline
}

/** 在挂载前校验多通道管线拓扑，确保离屏纹理命名合法、无冲突且最终输出到主画布。 */
export function validateMultiPass(passes: readonly RenderPassSpec[]): void {
  if (passes.length === 0) throw new Error('多通道渲染管线至少需要一个 Pass')
  const seen = new Set<string>()
  for (let i = 0; i < passes.length; i++) {
    const pass = passes[i]
    const isLast = i === passes.length - 1
    if (isLast) {
      if (pass.target !== undefined) throw new Error(`末尾 Pass "${pass.name}" 不能指定离屏 target，须直接输出到画布`)
    } else {
      if (!pass.target || !/^[A-Za-z_]\w*$/.test(pass.target)) {
        throw new Error(`离屏 Pass "${pass.name}" 需要合法的 GLSL sampler2D 名称作为 target`)
      }
      if (seen.has(pass.target)) {
        throw new Error(`离屏 target "${pass.target}" 重复定义`)
      }
      seen.add(pass.target)
    }
  }
}

export function defaultsFromSchema(schema: PresetSchema): Settings {
  const seen = new Set<string>()
  const layers: Settings['layers'] = {}
  for (const layer of schema.layers) {
    if (seen.has(layer.id)) throw new Error('预设中存在重复的图层名 ' + layer.id)
    if (layer.requires && (layer.requires === layer.id || !schema.layers.some(item => item.id === layer.requires))) {
      throw new Error('无效的图层依赖 ' + layer.requires)
    }
    seen.add(layer.id)
    if (layer.colorLabels && layer.colorLabels.length !== layer.defaultColors.length) {
      throw new Error(`图层 ${layer.id} 的色位标签数量与默认颜色数量不一致`)
    }
    const params: Record<string, number> = {}
    for (const [key, spec] of Object.entries(layer.params)) params[key] = spec.default
    layers[layer.id] = {
      visible: layer.defaultVisible ?? true,
      colors: layer.defaultColors.map(color => color.toLowerCase()),
      params,
    }
  }
  const { seed, pixels, speed, rotation, light, dither } = schema.defaultGlobals
  return {
    seed,
    pixels,
    speed,
    rotation,
    light: [light[0], light[1]],
    dither,
    layers,
    ...(schema.motion && { motion: defaultMotion(schema.motion) }),
  }
}

export function formatHexGuide(schema: PresetSchema): string {
  if (schema.hexGuide) return schema.hexGuide
  const coloredLayers = schema.layers.filter(layer => layer.defaultColors.length > 0)
  const count = coloredLayers.reduce((sum, layer) => sum + layer.defaultColors.length, 0)
  const order = coloredLayers.map(layer => layer.label).join('、')
  return `按${order}的顺序输入 ${count} 个色值，可用换行、空格或逗号分隔。`
}
