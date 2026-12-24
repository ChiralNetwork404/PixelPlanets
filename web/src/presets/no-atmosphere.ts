import type { Layer } from '../../build/godot.ts'
import { randomPalette, toHex } from '../palette.ts'
import { cycleSeconds, defaultsFor, layerControls } from '../state.ts'
import type { LayerSchema, PresetDefinition, PresetSchema } from './types.ts'

const layerMeta: Record<string, { label: string; colorLabels: string[] }> = {
  Ground: { label: '地表', colorLabels: ['向光亮面', '过渡中调', '背光暗面'] },
  Craters: { label: '陨石坑', colorLabels: ['坑缘暗调', '坑底阴影'] },
}

export function createNoAtmosphereSchema(source: Layer[]): PresetSchema {
  const base = defaultsFor(source)
  const layers: LayerSchema[] = source.map(({ name, params }) => {
    const meta = layerMeta[name]
    const defaultColors = Array.isArray(params.colors) ? toHex(params.colors) : []
    const controls: LayerSchema['params'] = {}
    for (const [key, spec] of Object.entries(layerControls)) {
      if (typeof params[key] === 'number') {
        controls[key] = { ...spec, default: params[key] }
      }
    }
    return {
      id: name,
      label: meta?.label ?? name,
      colorLabels: meta && meta.colorLabels.length === defaultColors.length ? meta.colorLabels : undefined,
      defaultVisible: true,
      defaultColors,
      params: controls,
    }
  })

  return {
    id: 'NoAtmosphere',
    title: '无大气层行星',
    subtitle: 'No atmosphere',
    cycleSeconds,
    defaultGlobals: {
      seed: base.seed,
      pixels: base.pixels,
      speed: base.speed,
      rotation: base.rotation,
      light: [base.light[0], base.light[1]],
      dither: base.dither,
    },
    layers,
    hexGuide: '按地表、陨石坑的顺序输入 5 个色值，可用换行、空格或逗号分隔。',
    nextSeed(currentSeed: number, random: () => number = Math.random) {
      const other = Math.floor(random() * 998) + 1
      return other >= currentSeed % 1000 ? other + 1 : other
    },
    randomPalette,
  }
}

export function createNoAtmospherePreset(source: Layer[]): PresetDefinition {
  return {
    ...createNoAtmosphereSchema(source),
    pipeline: { kind: 'layers', layers: source },
  }
}
