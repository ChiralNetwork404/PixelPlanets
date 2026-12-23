import type { Layer } from '../build/godot.ts'
import { toHex } from './palette.ts'

export type LayerState = { visible: boolean; colors: string[]; params: Record<string, number> }
export type Settings = {
  seed: number
  pixels: number
  speed: number
  rotation: number
  light: [number, number]
  dither: boolean
  layers: Record<string, LayerState>
}

type Range = { min: number; max: number; step: number }
export const limits = {
  seed: { min: 0, max: 4294967295, step: 1 },
  pixels: { min: 12, max: 256, step: 1 },
  speed: { min: 0.1, max: 3, step: 0.1 },
  rotation: { min: 0, max: 360, step: 1 },
}

// 只有出现在当前材质里的参数才会生成控件，范围也用于校验配方。
export const layerControls: Record<string, Range & { label: string }> = {
  size: { label: '噪声尺寸', min: 1, max: 32, step: 1 },
  OCTAVES: { label: '噪声层数', min: 1, max: 8, step: 1 },
  dither_size: { label: '抖动宽度', min: 0, max: 10, step: 0.1 },
  light_border_1: { label: '亮部边界', min: 0, max: 1, step: 0.001 },
  light_border_2: { label: '暗部边界', min: 0, max: 1, step: 0.001 },
  light_border: { label: '明暗边界', min: 0, max: 1, step: 0.001 },
}

export function defaultsFor(source: Layer[]): Settings {
  const light = source[0].params.light_origin
  if (!Array.isArray(light) || light.length !== 2) throw new Error('缺少光照位置')
  const layers = Object.fromEntries(source.map(({ name, params }) => {
    const editable: Record<string, number> = {}
    for (const key of Object.keys(layerControls)) {
      if (typeof params[key] === 'number') editable[key] = params[key]
    }
    const colors = Array.isArray(params.colors) ? toHex(params.colors) : []
    return [name, { visible: true, colors, params: editable }]
  }))
  if (Object.keys(layers).length !== source.length) throw new Error('场景中存在重复的图层名')
  return {
    seed: 731, pixels: 100, speed: 1, rotation: 0, light: [light[0], light[1]],
    dither: source.some(layer => layer.params.should_dither === true), layers,
  }
}

// 与原版 get_colors / set_colors 一致，按绘制顺序展平各层色位。
export function paletteOf(settings: Settings): string[] {
  return Object.values(settings.layers).flatMap(layer => layer.colors)
}

export function setPalette(settings: Settings, colors: string[]) {
  if (colors.length !== paletteOf(settings).length) throw new Error('配色数量与场景不匹配')
  let offset = 0
  for (const layer of Object.values(settings.layers)) {
    layer.colors = colors.slice(offset, offset + layer.colors.length)
    offset += layer.colors.length
  }
}

type Frame = { settings: Settings; seconds: number }

// 本场景两层纹理每 50 秒各平移整整两个噪声周期。限制相位可避免长时间播放的浮点抖动。
export const cycleSeconds = 50

// 时间只在编辑边界取快照，播放动画不写历史。连续拖动在松手时结束同一笔编辑。
export function createEditor(defaults: Settings) {
  const undo: Frame[] = []
  const redo: Frame[] = []
  let group: string | undefined
  let current: Frame = { settings: defaults, seconds: 0 }

  function replace(next: Frame, key?: string) {
    if (key === undefined || key !== group) {
      if (next.seconds === current.seconds && JSON.stringify(next.settings) === JSON.stringify(current.settings)) return
      undo.push(current)
      if (undo.length > 60) undo.shift()
    }
    current = next
    group = key
    redo.length = 0
  }

  function restore(from: Frame[], to: Frame[]) {
    group = undefined
    const frame = from.pop()
    if (frame) {
      to.push(current)
      current = frame
    }
  }

  return {
    get settings() { return current.settings },
    get seconds() { return current.seconds },
    get canUndo() { return undo.length > 0 },
    get canRedo() { return redo.length > 0 },
    advance(delta: number) {
      current.seconds = (current.seconds + delta * current.settings.speed) % cycleSeconds
    },
    edit(update: (draft: Settings) => void, key?: string) {
      const draft = structuredClone(current.settings)
      update(draft)
      replace({ settings: draft, seconds: current.seconds }, key)
    },
    endEdit() { group = undefined },
    restoreFrame(frame: Frame) { replace(frame) },
    reset() { replace({ settings: defaults, seconds: 0 }) },
    undo() { restore(undo, redo) },
    redo() { restore(redo, undo) },
  }
}

export type Editor = ReturnType<typeof createEditor>
