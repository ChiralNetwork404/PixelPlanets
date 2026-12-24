import { lunarModel, twilightModel } from '../model/worlds.ts'
import noAtmosphereLayers from 'virtual:planet'
import { CELESTIAL_GLSL } from './glsl/index.ts'
import twilightCloudsSource from './glsl/twilight-clouds.glsl?raw'
import twilightCompositeSource from './glsl/twilight-composite.glsl?raw'
import twilightFieldSource from './glsl/twilight-field.glsl?raw'
import twilightLifeSource from './glsl/twilight-life.glsl?raw'
import { createNoAtmospherePreset } from './no-atmosphere.ts'
import { createTwilightOceanPreset } from './twilight-ocean.ts'
import shelf from './glsl/whalefall-shelf.glsl?raw'
import sea from './glsl/whalefall-sea.glsl?raw'
import { createWhalefallPreset } from './whalefall.ts'
import type { PresetDefinition } from './types.ts'

export const noAtmospherePreset = { ...createNoAtmospherePreset(noAtmosphereLayers), model: lunarModel }
export const twilightOceanPreset = {
  model: twilightModel,
  ...createTwilightOceanPreset(
    twilightFieldSource,
    twilightCloudsSource,
    twilightCompositeSource,
    CELESTIAL_GLSL,
    twilightLifeSource,
  ),
}

export const PRESETS: readonly PresetDefinition[] = [
  noAtmospherePreset,
  twilightOceanPreset,
  createWhalefallPreset(shelf, sea, CELESTIAL_GLSL),
]
