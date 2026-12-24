import type { ModelView } from './model/view.ts'
import type { Layer } from '../build/godot.ts'
import { toHex } from './palette.ts'
import { defaultsFromSchema, type PresetSchema } from './presets/types.ts'

export type LayerState = { visible: boolean; colors: string[]; params: Record<string, number> }
export type Motion = {
  enabled: boolean
  effects: Record<string, { enabled: boolean; value: number }>
}
export type Settings = {
  seed: number
  pixels: number
  speed: number
  rotation: number
  light: [number, number]
  dither: boolean
  motion?: Motion
  view?: ModelView
  layers: Record<string, LayerState>
}

type Range = { min: number; max: number; step: number }
export const limits = {
  seed: { min: 0, max: 4294967295, step: 1 },
  pixels: { min: 12, max: 256, step: 1 },
  speed: { min: 0.1, max: 3, step: 0.1 },
  rotation: { min: 0, max: 360, step: 1 },
}

// 原版 Godot 材质通用参数映射，新预设可在各自 LayerSchema.params 中定义专属参数与范围。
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

export type Frame = { settings: Settings; seconds: number }

// 原版无大气层场景默认循环秒数；多预设模式下各预设可指定独立的 cycleSeconds。
export const cycleSeconds = 50

// 时间只在编辑边界取快照，播放动画不写历史。连续拖动在松手时结束同一笔编辑。
export function createEditor(defaults: Settings, cycle: number = cycleSeconds, openingSeconds = 0) {
  const base = structuredClone(defaults)
  const undo: Frame[] = []
  const redo: Frame[] = []
  let group: string | undefined
  let current: Frame = { settings: structuredClone(base), seconds: openingSeconds }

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

  function restore(from: Frame[], to: Frame[], preview?: (candidate: Frame) => void) {
    const frame = from.at(-1)
    if (frame) {
      // 跨管线撤销也须先成功绘制。失败时保留两个栈和当前编辑分组。
      preview?.(frame)
      group = undefined
      from.pop()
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
      current.seconds = (current.seconds + delta * current.settings.speed) % cycle
    },
    seek(seconds: number) {
      current.seconds = seconds % cycle
    },
    edit(update: (draft: Settings) => void, key?: string) {
      const draft = structuredClone(current.settings)
      update(draft)
      replace({ settings: draft, seconds: current.seconds }, key)
    },
    endEdit() { group = undefined },
    restoreFrame(frame: Frame) { replace({ settings: structuredClone(frame.settings), seconds: frame.seconds }) },
    reset() { replace({ settings: structuredClone(base), seconds: openingSeconds }) },
    undo(preview?: (candidate: Frame) => void) { restore(undo, redo, preview) },
    redo(preview?: (candidate: Frame) => void) { restore(redo, undo, preview) },
  }
}

export type Editor = ReturnType<typeof createEditor>

type SessionEntry<T extends PresetSchema> = {
  preset: T
  defaults: Settings
  editor: Editor
}

/**
 * 多预设会话管理器：每颗星独立维护各自的默认快照、当前帧时间与 60 步撤销/重做栈，
 * 切换预设不会丢失原作品，跨星导入配方时先定位目标会话再写入历史。
 */
export function createSessionManager<T extends PresetSchema>(presets: readonly T[], initialId?: string) {
  if (presets.length === 0) throw new Error('至少需要注册一个天体预设')
  const entries = new Map<string, SessionEntry<T>>()
  for (const preset of presets) {
    if (entries.has(preset.id)) throw new Error('重复的预设标识 ' + preset.id)
    const defaults = defaultsFromSchema(preset)
    entries.set(preset.id, {
      preset,
      defaults,
      editor: createEditor(defaults, preset.cycleSeconds, preset.openingSeconds),
    })
  }
  let current = initialId ? entries.get(initialId) : entries.get(presets[0].id)
  if (!current) throw new Error('找不到初始预设 ' + initialId)

  function getSession(id: string) {
    const entry = entries.get(id)
    if (!entry) throw new Error('未知的天体预设 ' + id)
    return entry
  }

  return {
    presets,
    getSession,
    get active(): T { return current!.preset },
    get defaults(): Settings { return current!.defaults },
    get editor(): Editor { return current!.editor },
    select(id: string): boolean {
      const next = getSession(id)
      current!.editor.endEdit()
      if (next === current) return false
      current = next
      return true
    },
    applyRecipe(decoded: { presetId: string; settings: Settings; seconds: number }): boolean {
      const changed = this.select(decoded.presetId)
      current!.editor.restoreFrame({ settings: decoded.settings, seconds: decoded.seconds })
      return changed
    },
  }
}

export type SessionManager<T extends PresetSchema = PresetSchema> = ReturnType<typeof createSessionManager<T>>
