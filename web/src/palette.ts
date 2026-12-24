function rgbHex(rgb: number[]): string {
  return '#' + rgb.map(value => Math.round(value * 255).toString(16).padStart(2, '0')).join('')
}

export function toHex(colors: number[]): string[] {
  if (colors.length % 4 !== 0) throw new Error('每个颜色需要完整的 RGBA 分量')
  return Array.from({ length: colors.length / 4 }, (_, i) => rgbHex(colors.slice(i * 4, i * 4 + 3)))
}

function normalizeHex(value: string, index: number): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(value)
  if (!match) throw new Error('第 ' + (index + 1) + ' 个颜色格式有误，请使用 #RRGGBB 或 RRGGBB')
  return '#' + match[1].toLowerCase()
}

export function parsePalette(text: string, count: number): string[] {
  const colors = text.trim() ? text.trim().split(/\s*,\s*|\s+/) : []
  if (colors.length !== count) throw new Error('需要 ' + count + ' 个颜色，当前有 ' + colors.length + ' 个')
  return colors.map(normalizeHex)
}

export function toRGBA(hex: string[], original: number[]): number[] {
  if (hex.length * 4 !== original.length) throw new Error('颜色数量与原始配色不一致')
  // 文本和取色器只编辑 RGB，透明度沿用对应的原始色位。
  const result = original.slice()
  hex.forEach((value, i) => {
    const color = normalizeHex(value, i)
    for (let channel = 0; channel < 3; channel++) {
      const offset = 1 + channel * 2
      result[i * 4 + channel] = Number.parseInt(color.slice(offset, offset + 2), 16) / 255
    }
  })
  return result
}

/** 将 #RRGGBB 颜色数组转换为紧凑的 Float32Array (RGB 三通道归一化浮点)，供原生 GLSL vec3[] uniform 直接上传。 */
export function toRGBFloats(hex: string[], out?: Float32Array): Float32Array {
  const target = out && out.length === hex.length * 3 ? out : new Float32Array(hex.length * 3)
  hex.forEach((value, i) => {
    const color = normalizeHex(value, i)
    for (let channel = 0; channel < 3; channel++) {
      const offset = 1 + channel * 2
      target[i * 3 + channel] = Number.parseInt(color.slice(offset, offset + 2), 16) / 255
    }
  })
  return target
}

export function randomPalette(random: () => number = Math.random): string[] {
  // Planet.gd 的余弦调色板，使用 NoAtmosphere.gd 的色相范围和饱和度 0.7。
  const count = random() < 0.5 ? 3 : 4
  const hue = 0.3 + random() * 0.3
  const frequencies = [random(), random(), random()].map(x => (0.5 + x) * hue)
  const phases = [random(), random(), random()]
  const scale = 1 + random() * 2
  const ground = [0, 1, 2].map(i => {
    const shade = 1 - i / 3
    return rgbHex(frequencies.map((frequency, channel) => {
      const t = frequency * i / (count - 1) + phases[channel] * scale
      const dark = (0.5 + 0.35 * Math.cos(6.28318 * t)) * shade
      return dark + (1 - dark) * shade * 0.2
    }))
  })
  // 陨石坑复用地表的后两色。
  return [...ground, ground[1], ground[2]]
}

export function hslHex(h: number, s: number, l: number): string {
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
