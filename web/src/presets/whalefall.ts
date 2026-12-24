import { DataTexture } from 'three'
import { hslHex, toRGBFloats } from '../palette.ts'
import type { Settings } from '../state.ts'
import { composeFragmentShader } from './glsl/compose.ts'
import type { MotionControls, PresetDefinition, PresetSchema, UniformBag } from './types.ts'
import { drawWhale, RADIUS, TILT } from './whale.ts'

const opening = 23
const percent = { min: 1, max: 100, step: 1, unit: '%' }
const sea = (s: Settings) => s.layers.Ocean.visible ? undefined : '需要开启海洋'
const whale = (s: Settings) => sea(s) ?? (!s.layers.Whale.visible ? '需要开启巨鲸' :
  s.pixels < 32 ? '巨鲸至少需要 32 px' : undefined)
const moving = (s: Settings) => whale(s) ?? (!s.motion?.effects.swim.enabled ? '需要开启鲸游' : undefined)
const motion: MotionControls = {
  glints: { label: '粼粼波光', ...percent, default: 70, unavailable: sea },
  floes: { label: '浮冰漂移', ...percent, default: 72,
    unavailable: s => sea(s) ?? (!s.layers.Ice.visible ? '需要开启冰原' :
      s.pixels < 48 ? '浮冰至少需要 48 px' : undefined) },
  swim: { label: '鲸游摆尾', ...percent, default: 85, unavailable: whale },
  glow: { label: '浮游荧光', ...percent, default: 88, unavailable: moving },
  spout: { label: '喷息冰晶', ...percent, default: 90, unavailable: moving },
  mist: { label: '冰雾流动', ...percent, default: 60,
    unavailable: s => sea(s) ?? (!s.layers.Mist.visible ? '需要开启冰雾' : undefined) },
}

function amount(s: Settings, key: string) {
  const effect = s.motion?.effects[key]
  if (!s.motion?.enabled || !effect?.enabled || motion[key].unavailable?.(s)) return 0
  return effect.value / 100
}

export const whalefallSchema: PresetSchema = {
  id: 'Whalefall',
  title: '鲸眠星',
  subtitle: 'Whalefall',
  cycleSeconds: 60,
  openingSeconds: opening,
  moments: s => !amount(s, 'swim') ? [] : [
    { label: '静海', seconds: 0 }, { label: '鲸游', seconds: opening },
    ...(amount(s, 'spout') ? [{ label: '喷息', seconds: 32.5 }] : []),
    { label: '下潜', seconds: 38 },
  ],
  motion,
  previewMode(s) {
    if (!s.layers.Ocean.visible) return 'empty'
    return Object.keys(motion).some(key => amount(s, key)) ? 'animated' : 'static'
  },
  defaultGlobals: { seed: 731, pixels: 208, speed: 1, rotation: 0, light: [0.26, 0.29], dither: true },
  layers: [
    {
      id: 'Ocean', label: '海洋', colorLabels: ['海渊', '深海', '浅滩'],
      defaultColors: ['#0c1535', '#183562', '#26bbcd'],
      params: { depth: { label: '海水深度', ...percent, default: 55 } },
    },
    {
      id: 'Ice', label: '冰原', requires: 'Ocean', colorLabels: ['冰影', '断面', '冰川', '日照'],
      defaultColors: ['#526aab', '#83c9df', '#d5f3f4', '#fff3dc'],
      params: {
        extent: { label: '冰盖范围', min: 20, max: 80, step: 1, default: 50, unit: '%' },
        breakup: { label: '冰板密度', min: 2, max: 9, step: 0.1, default: 4.6 },
      },
    },
    {
      id: 'Whale', label: '巨鲸', requires: 'Ocean', colorLabels: ['鲸背', '鲸腹', '荧光'],
      defaultColors: ['#101933', '#b6e5ff', '#52f5d1'],
      params: { size: { label: '鲸身尺度', min: 60, max: 115, step: 1, default: 100, unit: '%' } },
    },
    {
      id: 'Mist', label: '冰雾', requires: 'Ocean', colorLabels: ['暮紫', '霜光'],
      defaultColors: ['#bc9beb', '#a5fcff'],
      params: { density: { label: '雾气浓度', ...percent, default: 62 } },
    },
  ],
  hexGuide: '依次输入海洋 3 色、冰原 4 色、巨鲸 3 色、冰雾 2 色，共 12 色。',
  randomPalette(random = Math.random) {
    const h = 0.46 + random() * 0.21
    const night = h + 0.06 + random() * 0.05
    const glow = h - 0.04 - random() * 0.19
    return [
      hslHex(night, .62, .13), hslHex(h + .05, .65, .25), hslHex(h - .025, .7, .48),
      hslHex(night, .4, .50), hslHex(h, .62, .71), hslHex(h - .03, .62, .90), hslHex(random() * .15, .92, .93),
      hslHex(night + .02, .55, .105), hslHex(h + .03, .78, .82), hslHex(glow, .96, .65),
      hslHex(night + .08, .8, .75), hslHex(h - .075, .88, .82),
    ]
  },
}

// 球体投影、鲸道和喷息轨迹以相同的半径、轴倾角为基准。
const coordinates = `
const float BODY_RADIUS = ${RADIUS};
const float TILT = ${TILT};
vec3 bodyPoint(vec3 n, float rotation) {
  float c = cos(TILT), s = sin(TILT);
  vec2 xy = mat2(c, s, -s, c) * n.xy;
  return rotatePlanetBody(vec3(xy, n.z), rotation, 0.0);
}
`

function textureOf(uniforms: UniformBag) {
  return uniforms.u_whale.value as DataTexture
}

export function createWhalefallPreset(shelf: string, sea: string, library: string): PresetDefinition {
  return {
    ...whalefallSchema,
    pipeline: {
      kind: 'multipass',
      passes: [{
        name: 'whalefall-shelf',
        target: 'u_shelf',
        fragmentShader: composeFragmentShader(shelf, library + coordinates),
        cacheKey: s => [s.seed, s.pixels, s.rotation, s.layers.Ice.params.breakup].join('/'),
        createUniforms: () => ({ u_breakup: 0 }),
        configure(u, s) { u.u_breakup.value = s.layers.Ice.params.breakup },
      }, {
        name: 'whalefall-sea',
        fragmentShader: composeFragmentShader(sea, library + coordinates),
        createUniforms: () => ({
          u_whale: new DataTexture(), u_colors: new Float32Array(36),
          u_extent: 0, u_depth: 0, u_fog: 0, u_glints: 0, u_floes: 0, u_mist: 0, u_surface: false,
          u_splash: 0,
        }),
        disposeUniforms(u) { textureOf(u).dispose() },
        configure(u, s) {
          const { Ocean, Ice, Mist } = s.layers
          u.u_surface.value = Ocean.visible
          u.u_extent.value = Ice.visible ? (Ice.params.extent - 50) / 200 : -1
          u.u_depth.value = Ocean.params.depth / 100
          u.u_fog.value = Mist.visible ? Mist.params.density / 100 : 0
          for (const key of ['glints', 'floes', 'mist']) u['u_' + key].value = amount(s, key)
          toRGBFloats(whalefallSchema.layers.flatMap(layer => s.layers[layer.id].colors), u.u_colors.value as Float32Array)
          if (textureOf(u).image.width !== s.pixels) {
            textureOf(u).dispose()
            u.u_whale.value = new DataTexture(new Uint8Array(s.pixels ** 2 * 4), s.pixels, s.pixels)
          }
        },
        updateTime(u, time, s) {
          const texture = textureOf(u)
          const swim = amount(s, 'swim')
          u.u_splash.value = drawWhale(texture.image.data as Uint8Array, {
            pixels: s.pixels, rotation: s.rotation, seed: s.seed, seconds: swim ? time.seconds : opening,
            size: whale(s) ? 0 : s.layers.Whale.params.size / 100,
            swim, glow: amount(s, 'glow'), spout: amount(s, 'spout'),
          })
          texture.needsUpdate = true
        },
      }],
    },
  }
}
