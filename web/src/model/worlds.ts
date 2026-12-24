import { toRGBFloats } from '../palette.ts'
import { CELESTIAL_GLSL, composeFragmentShader } from '../presets/glsl/index.ts'
import { globePipeline } from './globe.ts'
import { terrainRadius } from './geometry.ts'
import atlas from './glsl/atlas.glsl?raw'
import body from './glsl/body.glsl?raw'
import rings from './glsl/rings.glsl?raw'
import lunarMap from './glsl/lunar-map.glsl?raw'
import lunar from './glsl/lunar.glsl?raw'
import twilightMap from './glsl/twilight-map.glsl?raw'
import twilight from './glsl/twilight.glsl?raw'
import twilightField from '../presets/glsl/twilight-field.glsl?raw'

const mapLibrary = CELESTIAL_GLSL + '\nuniform vec2 u_intervals;\n' + atlas
function surfaceShader(source: string) {
  return [CELESTIAL_GLSL, body, rings, '#ifndef RINGS', source, '#endif'].join('\n')
}

export const lunarModel = globePipeline({
  mapShader: composeFragmentShader(lunarMap, mapLibrary),
  fragmentShader: surfaceShader(lunar),
  tilt: 0.16,
  spin: true,
  shells: [{ name: 'TERRAIN' }],
  parameters({ seed, layers: { Ground, Craters } }) {
    const land = Ground.params
    const pits = Craters.params
    return {
      key: [seed, land.size, land.OCTAVES, pits.size, Craters.visible].join('/'),
      radii: { TERRAIN: Ground.visible || Craters.visible ? 1 : null },
      uniforms: {
        u_ring_colors: toRGBFloats([Ground.colors[0], Ground.colors[2]]),
        u_body_radius: Ground.visible ? 1 : 0,
        u_base: Ground.visible, u_impacts: Craters.visible,
        u_ground: toRGBFloats(Ground.colors), u_pits: toRGBFloats(Craters.colors),
        u_scale: land.size, u_octaves: land.OCTAVES, u_craters: pits.size,
        u_borders: [land.light_border_1, land.light_border_2], u_edge: pits.light_border,
        u_dither_size: land.dither_size,
      },
    }
  },
})

export const twilightModel = globePipeline({
  mapShader: composeFragmentShader('#define PLANET_ATLAS\n' + twilightField + '\n' + twilightMap, mapLibrary),
  fragmentShader: surfaceShader(twilight),
  tilt: 0.24,
  spin: false,
  shells: [
    { name: 'TERRAIN' }, { name: 'OCEAN' },
    { name: 'CLOUDS', transparent: true }, { name: 'ATMOSPHERE', transparent: true, viewDependent: true },
  ],
  parameters({ seed, layers: { Surface, Settlements, Clouds, Atmosphere } }, scale) {
    const { land_scale, sea_level } = Surface.params
    const water = terrainRadius(sea_level, scale)
    const clouds = Math.max(water, terrainRadius(0.60, scale)) + 0.021
    const cover = Clouds.visible ? Clouds.params.cloud_cover : 0
    const haze = Atmosphere.visible ? Atmosphere.params.atmo_strength : 0
    return {
      key: [seed, land_scale].join('/'),
      radii: {
        TERRAIN: Surface.visible ? 1 : null, OCEAN: Surface.visible ? water : null,
        CLOUDS: cover > 0 ? clouds : null, ATMOSPHERE: haze > 0 ? clouds + 0.028 : null,
      },
      uniforms: {
        // 固定地质采样尺度，分辨率只影响最终栅格，不会在缩放时生成另一批港口。
        u_ring_colors: toRGBFloats([Surface.colors[2], Surface.colors[1]]),
        u_body_radius: Surface.visible ? water : 0,
        u_pixels: 160, u_land_scale: land_scale, u_sea: sea_level,
        u_surface: toRGBFloats(Surface.colors), u_lamps: toRGBFloats(Settlements.colors),
        u_clouds: toRGBFloats(Clouds.colors), u_air: toRGBFloats(Atmosphere.colors),
        u_density: Settlements.visible ? Settlements.params.settlement_density : 0,
        u_cloud_radius: clouds, u_cover: cover, u_wind: Clouds.params.wind_speed, u_haze: haze,
      },
    }
  },
})
