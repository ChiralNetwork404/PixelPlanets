export const RADIUS = 0.413
export const TILT = 0.49

export type Swim = {
  pixels: number; seed: number; seconds: number; rotation: number
  size: number; swim: number; glow: number; spout: number
}

const { sin, cos, min, max, abs, floor, round, sqrt, PI } = Math
const c = cos(TILT), s = sin(TILT)
const tau = 2 * PI
const clamp = (x: number) => max(0, min(1, x))
function smooth(a: number, b: number, t: number) {
  const f = clamp((t - a) / (b - a))
  return f * f * (3 - 2 * f)
}

type Point = { x: number; y: number; z: number }
type Vertex = Point & { pigment: number }

// 将曲面直接光栅化到逻辑像素。红色为相机方向的深度，绿蓝存屏幕法线，
// A 标记发光强度 (1..99)、皮肤明度 (100..199) 或喷雾 (200..255)。
// 坐标从左上角起算，DataTexture 不需要像离屏 FBO 那样反转行号。
function triangle(data: Uint8Array, n: number, a: Vertex, b: Vertex, d: Vertex) {
  const left = max(0, Math.ceil(min(a.x, b.x, d.x)))
  const right = min(n - 1, floor(max(a.x, b.x, d.x)))
  const top = max(0, Math.ceil(min(a.y, b.y, d.y)))
  const bottom = min(n - 1, floor(max(a.y, b.y, d.y)))
  if (right < left || top > bottom) return
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z
  const dx = d.x - a.x, dy = d.y - a.y, dz = d.z - a.z
  const det = bx * dy - by * dx
  if (abs(det) < 1e-7) return
  const nx = (by * dz - bz * dy) * n * RADIUS / det
  const ny = (bz * dx - bx * dz) * n * RADIUS / det
  const scale = 127 / sqrt(1 + nx * nx + ny * ny)
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const u = ((x - a.x) * dy - (y - a.y) * dx) / det
      const v = ((y - a.y) * bx - (x - a.x) * by) / det
      if (u < -1e-6 || v < -1e-6 || u + v > 1.000001) continue
      const i = (y * n + x) * 4
      const depth = round((a.z + u * bz + v * dz) * 112) + 103
      if (depth <= data[i]) continue
      data[i] = depth
      data[i + 1] = round(128 + nx * scale)
      data[i + 2] = round(128 + ny * scale)
      data[i + 3] = 100 + round(99 * (a.pigment * (1 - u - v) + b.pigment * u + d.pigment * v))
    }
  }
}

// 沿脊柱的一组截面，依次为轴向位置、半宽、半高和中心抬升量。头宽、尾柄窄。
const ribs = [
  [-.62, .009, .008, 0], [-.54, .026, .031, 0], [-.44, .036, .040, 0],
  [-.34, .052, .064, .006], [-.25, .073, .092, .011], [-.14, .100, .117, .010],
  [0, .124, .14, .002], [.12, .137, .151, 0], [.23, .141, .154, -.002],
  [.31, .140, .145, -.005], [.38, .133, .130, -.009], [.46, .116, .103, -.009],
  [.52, .091, .081, -.009], [.565, .052, .05, -.006], [.585, .002, .002, -.004],
]

export function drawWhale(data: Uint8Array, motion: Swim) {
  data.fill(0)
  const { pixels: n, seconds: t, rotation, size, swim, glow, spout } = motion
  if (!size || t <= 8 || t >= 51) return 0
  const r = n * RADIUS
  const center = (n - 1) / 2
  const angle = rotation * PI / 180
  const rise = smooth(8, 21, t) * (1 - smooth(35, 46, t))
  const breath = smooth(27.5, 31.4, t) * (1 - smooth(34, 37, t))
  const longitude = (time: number) => (time - 23) * .119 - .18 * smooth(25, 34, time) - .45 * smooth(33, 42, time)
  const stride = longitude(t)
  const beat = (t - 23) * tau / 5.8
  const roll = 1.04 + 0.10 * sin(beat * 0.5) - 0.87 * breath
  const path = (time: number) => -0.36 * (1 - smooth(11, 22, time)) + 0.18 * smooth(32, 44, time)
  function project(lon: number, lat: number, radius: number): Point {
    const x = sin(lon - angle) * cos(lat) * radius
    const y = sin(lat) * radius
    return { x: center + r * (c * x + s * y), y: center + r * (c * y - s * x),
      z: cos(lon - angle) * cos(lat) * radius }
  }
  // 脊柱沿大圆弯曲，尾柄上下摆动。上浮和下潜从头部开始，尾部滞后。
  function skin(x: number, across: number, up: number, pigment: number): Vertex {
    const tail = smooth(0, 0.60, -x)
    const sway = tail * swim * sin(beat + 5 * x + 4.55)
    const twist = roll * (1 - 0.86 * tail)
    const lat = path(t) + size * (across * cos(twist) - up * sin(twist) - 0.121 * sway - 0.040 * tail)
    const lift = smooth(-0.55, 0.28, x)
    const depth = 0.148 + (1 - rise) * 0.56 / size - (0.052 * lift + 0.012) * breath
                  - 0.052 * tail - 0.032 * sway
    const radius = 1 - depth * size + size * (across * sin(twist) + up * cos(twist))
    return { ...project(stride + x * size, lat, radius), pigment }
  }
  function surface(rows: number, cols: number, point: (i: number, j: number) => Vertex) {
    let prev: Vertex[] = []
    for (let i = 0; i <= rows; i++) {
      const row: Vertex[] = []
      for (let j = 0; j <= cols; j++) {
        row.push(point(i, j / cols))
        if (!i || !j) continue
        triangle(data, n, prev[j - 1], row[j - 1], row[j])
        triangle(data, n, prev[j - 1], row[j], prev[j])
      }
      prev = row
    }
  }
  surface(ribs.length - 1, 32, (i, j) => {
    const [x, width, height, offset] = ribs[i]
    const a = j * tau
    const stripe = cos(a)
    const throat = x > 0.2 && stripe < 0.04 + (x - 0.3) * 0.60
    const belly = stripe < -0.24 && x > -0.24
    const lip = x > 0.29 && abs(stripe - 0.17) < 0.077
    const grooves = (round(j * 32) % 2 === 0 && x > .24) ? .70 : .97
    const color = lip ? 0.02 : throat ? grooves : belly ? 0.74 : stripe > 0.83 ? 0.34 : 0.09
    return skin(x, width * sin(a), offset + height * stripe, color)
  })
  for (const sign of [-1, 1]) {
    // 双叶尾鳍，后缘凹进，末梢随尾柄弯折。
    surface(14, 4, (i, v) => {
      const u = i / 14
      const chord = (0.12 + 0.134 * sin(PI * u)) * (1 - u ** 4)
      return skin(-0.393 - 0.43 * u ** 2.1 - chord * v, sign * u * .289,
        0.024 * u * sin(beat - 1.25) - 0.014 * v, v === 1 || u > .9 ? .94 : .08)
    })
    // 座头鲸的长胸鳍从眼后伸向两侧，鳍尖后掠。
    surface(16, 5, (i, v) => {
      const u = i / 16
      const chord = 0.13 * (1 - u ** 2) + 0.015 * sin(u * PI * 5)
      return skin(0.22 - 0.355 * u ** 1.26 - v * chord, sign * (0.107 + 0.155 * u),
        0.018 - 0.225 * u + 0.033 * sin(beat + sign * 0.5) * u + 0.012 * sin(v * PI),
        u < .19 ? .13 : v < .18 || u > .76 ? 1 : .48)
    })
    surface(6, 3, (i, v) => {
      const u = i / 6
      return skin(-0.1 - 0.14 * u - 0.13 * v * (1 - u), sign * .022 * (1 - u),
        .085 + .148 * u, .27)
    })
  }

  function mark(p: Point, pigment: number, radius = 0) {
    const x = round(p.x), y = round(p.y)
    const z = round(p.z * 112) + 103
    if (z <= 0 || x < 0 || x >= n || y < 0 || y >= n) return
    for (let j = -radius; j <= radius; j++) for (let k = -radius; k <= radius; k++) {
      if (j*j + k*k > radius*radius || x+k < 0 || x+k >= n || y+j < 0 || y+j >= n) continue
      const ix = ((y + j) * n + x + k) * 4
      if (z + 2 < data[ix]) continue
      data[ix] = min(255, z)
      data[ix + 3] = pigment
    }
  }
  if (n >= 80) {
    // 眼斑和吻突附着在鲸背上，跟随身体的翻滚、俯仰与水下遮挡。
    for (const sign of [-1, 1]) {
      const eye = skin(.309, .136 * sign, .045, 0)
      // 鲸背上的斑点按截面定位，避免身体转动时沿轮廓滑动。
      for (let i = 3; i <= 9; i++) {
        const [x, width, height, h] = ribs[i]
        const a = .67 + .18 * sin(i * 3.81)
        mark(skin(x, sign * width * sin(a), h + height * cos(a), 0), i % 2 ? 181 : 196)
        if (i > 4 && i < 9) mark(skin(x, sign * width * .87, h + height * .51, 0), 168)
      }
      mark(eye, 100, n >= 155 ? 1 : 0)
      mark(eye, 199)
      for (let i = 0; i < 5; i++) {
        const [x, width, height, offset] = ribs[9 + i]
        mark(skin(x, width * .56 * sign, offset + height * .84, 0), 191)
      }
    }
  }
  // 只按种子和发射序号取样，任意次跳转到相同时间都会恢复同一批粒子。
  let state = motion.seed
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }

  // 浮游生物由经过的鲸尾和两侧胸鳍依次激活。光留在水中，随时间扩散、衰减。
  if (glow) {
    for (let i = 0; i < 640; i++) {
      const time = 12 + random() * 26
      const side = random() < 0.5 ? -1 : 1
      const fin = random() < .34
      const offset = random(), speed = random(), sparkle = random()
      const age = t - time
      if (age < 0 || age >= 10) continue
      const stroke = (time - 23) * tau / 5.8
      const lon = longitude(time) - size * (fin ? .02 : .52) + 0.024 * age * (offset - .6)
      const lat = path(time) + size * (fin ? side * .22 :
        side * (.05 + .13 * offset) - .12 * swim * sin(stroke + 1.55) - .04)
      const p = project(lon, lat + side * (.025 * speed * age - .04 * offset), .976)
      if (p.z < .02) continue
      const fade = smooth(0, .6, age) * (1 - smooth(.7, 10, age))
      const energy = glow * fade * smooth(13, 20, time) * (1 - smooth(35, 38, time))
      const intensity = energy * (.66 + .33 * sin(age * 2 + i) + .70 * sparkle)
      const reach = max(1, r * .055 * sqrt(intensity))
      for (let y = max(0, Math.ceil(p.y - reach)); y <= min(n - 1, p.y + reach); y++) {
        for (let x = max(0, Math.ceil(p.x - reach)); x <= min(n - 1, p.x + reach); x++) {
          const j = (y * n + x) * 4 + 3
          if (data[j] >= 100) continue
          const dist = (p.x - x) ** 2 + (p.y - y) ** 2
          const core = dist < .40 ? .82 * intensity : 0
          const spill = .20 * intensity * clamp(1 - dist / (reach * reach)) ** 2
          data[j] = min(99, data[j] + round((core + spill) * 99))
        }
      }
    }
  }

  // 喷息由过去各时刻的呼吸孔位置发射，升起时收束，顶端分成两束冰晶后回落。
  if (!spout || t < 30 || t >= 36.5) return 0
  state = motion.seed ^ 0x741ae36f
  const power = spout * (.56 + .44 * smooth(32, 100, n))
  // 对任意经度，横向投影最大为 cos(倾角 - |纬度|)，纵向最大为 sin(倾角 + |纬度|)。
  // 按整段弹道可能经过的最大纬度约束初速度，保留点半径和一整像素的外边距。
  const margin = n > 166 ? 2 : 1
  const limit = (n / 2 - margin - 0.01) / r
  for (let i = 0; i < 520; i++) {
    const time = 30 + 3.7 * random()
    const side = random() < .5 ? -1 : 1
    const velocity = random(), spread = random(), forward = random(), crystal = random()
    const age = (t - time) / (1.6 + velocity * 1.2)
    if (age < 0 || age >= 1) continue
    const force = smooth(30, 31.4, time) * (1 - smooth(32.4, 33.7, time))
    const origin = path(time) - .026 * size
    const drift = power * (side * (.04 + spread * .34) - .144)
    const bound = max(abs(origin), abs(origin + drift))
    const extent = max(cos(max(0, TILT - bound)), sin(TILT + bound))
    const height = min(power * force * (.15 + .082 * velocity), limit / extent - 1 - .063 * size)
    const lon = longitude(time) + .266 * size + (.09 + .20 * (forward - .5)) * age
    const lat = origin + drift * age ** 1.42
    const radius = 1 + .063 * size * (1 - age) + 4 * height * age * (1 - age)
    const p = project(lon, lat, radius)
    const pigment = crystal > .91 || age < .17 ? 255 : 201 + round(43 * (1 - age) * (.55 + velocity * .49))
    mark(p, pigment, age > .28 && n > 166 && crystal < .24 ? 1 : 0)
  }
  return smooth(30, 33, t) * (1 - smooth(33, 36.5, t)) * spout
}
