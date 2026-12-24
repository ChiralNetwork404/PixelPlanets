import noAtmosphereLayers from 'virtual:planet'
import { CELESTIAL_GLSL } from './glsl/index.ts'
import twilightCompositeSource from './glsl/twilight-composite.glsl?raw'
import twilightFieldSource from './glsl/twilight-field.glsl?raw'
import { createNoAtmospherePreset } from './no-atmosphere.ts'
import { createTwilightOceanPreset } from './twilight-ocean.ts'
import type { PresetDefinition } from './types.ts'

export const noAtmospherePreset = createNoAtmospherePreset(noAtmosphereLayers)
export const twilightOceanPreset = createTwilightOceanPreset(
  twilightFieldSource,
  twilightCompositeSource,
  CELESTIAL_GLSL,
)

export const PRESETS: readonly PresetDefinition[] = [
  noAtmospherePreset,
  twilightOceanPreset,
]
