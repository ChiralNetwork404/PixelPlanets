import { toRGBFloats } from '../palette.ts'
import { composeFragmentShader } from './glsl/compose.ts'
import type { PresetDefinition, PresetSchema } from './types.ts'

function hslHex(h: number, s: number, l: number): string {
  const hue = ((h % 1) + 1) % 1
  const sat = Math.max(0, Math.min(1, s))
  const lig = Math.max(0, Math.min(1, l))
  const a = sat * Math.min(lig, 1 - lig)
  const channel = (n: number) => {
    const k = (n + hue * 12) % 12
    const c = lig - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255).toString(16).padStart(2, '0')
  }
  return '#' + channel(0) + channel(8) + channel(4)
}

/**
 * 为暮潮星生成具备海洋行星色彩层次的 10 色调色板：
 * 深海与浅海保持色相递进与明度拉开、沙岸温暖高对比、高地沉稳植被/岩层色、
 * 港口灯群保持高明度暖金与珊瑚色以确保夜面可读性、云墙与大气球缘呼应恒星色温。
 */
export function randomTwilightPalette(random: () => number = Math.random): string[] {
  const seaHue = (0.50 + (random() - 0.5) * 0.16 + 1) % 1 // 蓝青至孔雀绿海洋基调
  const deepSea = hslHex(seaHue + 0.06, 0.62 + random() * 0.18, 0.15 + random() * 0.06)
  const shallowSea = hslHex(seaHue - 0.04, 0.58 + random() * 0.22, 0.40 + random() * 0.10)
  const shoreHue = (0.10 + (random() - 0.5) * 0.08 + 1) % 1
  const shoreSand = hslHex(shoreHue, 0.45 + random() * 0.25, 0.72 + random() * 0.10)
  const landHue = (seaHue - 0.18 + (random() - 0.5) * 0.18 + 1) % 1
  const highland = hslHex(landHue, 0.34 + random() * 0.24, 0.38 + random() * 0.12)

  const lampHue = 0.09 + random() * 0.06
  const mainLamp = hslHex(lampHue, 0.92, 0.74 + random() * 0.08)
  const minorLamp = hslHex(lampHue - 0.04, 0.86, 0.62 + random() * 0.08)

  const nightHue = (seaHue + 0.18 + random() * 0.08) % 1
  const litCloud = hslHex(shoreHue, 0.22 + random() * 0.18, 0.90 + random() * 0.05)
  const nightCloud = hslHex(nightHue, 0.26 + random() * 0.16, 0.42 + random() * 0.08)

  const rimCyan = hslHex(seaHue - 0.05, 0.85 + random() * 0.12, 0.72 + random() * 0.10)
  const nightAtmo = hslHex(nightHue + 0.03, 0.48 + random() * 0.20, 0.16 + random() * 0.06)

  return [
    deepSea, shallowSea, shoreSand, highland,
    mainLamp, minorLamp,
    litCloud, nightCloud,
    rimCyan, nightAtmo,
  ]
}

export const twilightOceanSchema: PresetSchema = {
  id: 'TwilightOcean',
  title: '暮潮星',
  subtitle: 'Twilight ocean',
  cycleSeconds: 60,
  defaultGlobals: {
    seed: 731,
    pixels: 160,
    speed: 1,
    rotation: 0,
    light: [0.28, 0.32],
    dither: true,
  },
  layers: [
    {
      id: 'Surface',
      label: '地表',
      colorLabels: ['深海', '浅海', '沙岸', '高地'],
      defaultColors: ['#10254a', '#2c93a3', '#e2c792', '#4d8859'],
      params: {
        sea_level: { label: '海平面', min: 0.25, max: 0.75, step: 0.01, default: 0.50 },
        land_scale: { label: '陆块尺度', min: 1.8, max: 6.5, step: 0.1, default: 3.2 },
      },
    },
    {
      id: 'Settlements',
      label: '聚落',
      colorLabels: ['主港暖灯', '零星灯火'],
      defaultColors: ['#ffd27d', '#ff965b'],
      params: {
        settlement_density: { label: '聚落密度', min: 0, max: 1, step: 0.01, default: 0.62 },
      },
    },
    {
      id: 'Clouds',
      label: '云层',
      colorLabels: ['向光云墙', '暮夜暗云'],
      defaultColors: ['#f4efe4', '#5c628f'],
      params: {
        cloud_cover: { label: '云量', min: 0, max: 1, step: 0.01, default: 0.46 },
        wind_speed: { label: '风速', min: 0, max: 2, step: 0.05, default: 0.8 },
      },
    },
    {
      id: 'Atmosphere',
      label: '大气',
      colorLabels: ['向光青缘', '夜侧深暮'],
      defaultColors: ['#72e8ff', '#1e1945'],
      params: {
        atmo_strength: { label: '大气强度', min: 0, max: 1, step: 0.01, default: 0.72 },
      },
    },
  ],
  hexGuide: '按地表（4）、聚落（2）、云层（2）、大气（2）的顺序输入 10 个色值，可用换行、空格或逗号分隔。',
  randomPalette: randomTwilightPalette,
}

export function createTwilightOceanPreset(
  fieldShaderSource: string,
  compositeShaderSource: string,
  celestialLibrary: string,
): PresetDefinition {
  const surfaceBuffer = new Float32Array(12)
  const settlementBuffer = new Float32Array(6)
  const cloudBuffer = new Float32Array(6)
  const atmoBuffer = new Float32Array(6)

  return {
    ...twilightOceanSchema,
    pipeline: {
      kind: 'multipass',
      passes: [
        {
          name: 'twilight-field',
          target: 'u_field',
          precision: 'rgba16f',
          fragmentShader: composeFragmentShader(fieldShaderSource, celestialLibrary),
          createUniforms: () => ({
            u_land_scale: 3.2,
            u_wind_speed: 0.8,
          }),
          configure(uniforms, settings) {
            uniforms.u_land_scale.value = settings.layers.Surface.params.land_scale
            uniforms.u_wind_speed.value = settings.layers.Clouds.params.wind_speed
          },
          enabled: settings => settings.layers.Surface.visible || settings.layers.Clouds.visible,
        },
        {
          name: 'twilight-composite',
          fragmentShader: composeFragmentShader(compositeShaderSource, celestialLibrary),
          createUniforms: () => ({
            u_show_surface: true,
            u_show_settlements: true,
            u_show_clouds: true,
            u_show_atmo: true,
            u_sea_level: 0.50,
            u_settlement_density: 0.62,
            u_cloud_cover: 0.46,
            u_atmo_strength: 0.72,
            u_surface_colors: surfaceBuffer,
            u_settlement_colors: settlementBuffer,
            u_cloud_colors: cloudBuffer,
            u_atmo_colors: atmoBuffer,
          }),
          configure(uniforms, settings) {
            const { Surface, Settlements, Clouds, Atmosphere } = settings.layers
            uniforms.u_show_surface.value = Surface.visible
            uniforms.u_show_settlements.value = Settlements.visible
            uniforms.u_show_clouds.value = Clouds.visible
            uniforms.u_show_atmo.value = Atmosphere.visible

            uniforms.u_sea_level.value = Surface.params.sea_level
            uniforms.u_settlement_density.value = Settlements.params.settlement_density
            uniforms.u_cloud_cover.value = Clouds.params.cloud_cover
            uniforms.u_atmo_strength.value = Atmosphere.params.atmo_strength

            uniforms.u_surface_colors.value = toRGBFloats(Surface.colors, surfaceBuffer)
            uniforms.u_settlement_colors.value = toRGBFloats(Settlements.colors, settlementBuffer)
            uniforms.u_cloud_colors.value = toRGBFloats(Clouds.colors, cloudBuffer)
            uniforms.u_atmo_colors.value = toRGBFloats(Atmosphere.colors, atmoBuffer)
          },
        },
      ],
    },
  }
}
