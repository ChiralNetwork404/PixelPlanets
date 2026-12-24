#include <celestial>

uniform float u_pixels, u_phase, u_rotation;
uniform bool u_dither, u_surface;
uniform uint u_seed;
uniform vec2 u_light;
uniform sampler2D u_shelf, u_whale;
uniform vec3 u_colors[12];
uniform float u_depth, u_extent, u_fog, u_glints, u_floes, u_mist, u_splash;

#define ABYSS u_colors[0]
#define SEA u_colors[1]
#define REEF u_colors[2]
#define SHADE u_colors[3]
#define CLIFF u_colors[4]
#define SNOW u_colors[5]
#define SUN u_colors[6]
#define BACK u_colors[7]
#define CHIN u_colors[8]
#define GLOW u_colors[9]
#define DUSK u_colors[10]
#define FROST u_colors[11]

float steps(float f, float n) {
  return floor(clamp(f, 0.0, 1.0) * n + 0.5) / n;
}

// 将受光后的颜色投影到各材质的离散色阶上。即便雾、波光和荧光叠加，
// 仍只会产生这些色阶里的颜色。端点直接来自用户的 12 个色位。
void ramp(inout vec4 best, vec3 color, vec3 a, vec3 b, float count) {
  vec3 axis = b - a;
  float proportion = dot(color - a, axis) / max(dot(axis, axis), 1e-6);
  vec3 candidate = mix(a, b, steps(proportion, count));
  vec3 delta = candidate - color;
  float error = dot(delta, delta);
  if (error < best.a) best = vec4(candidate, error);
}

vec3 snap(vec3 col, bool skin, bool plankton) {
  vec4 best = vec4(4.0);
  ramp(best, col, ABYSS, SEA, 4.0);
  ramp(best, col, SEA, REEF, 8.0);
  ramp(best, col, ABYSS, SHADE, 7.0);
  ramp(best, col, SHADE, CLIFF, 6.0);
  ramp(best, col, SHADE, DUSK, 6.0);
  ramp(best, col, CLIFF, SNOW, 6.0);
  ramp(best, col, SNOW, SUN, 3.0);
  ramp(best, col, REEF, FROST, 6.0);
  ramp(best, col, SEA, FROST, 8.0);
  ramp(best, col, CLIFF, FROST, 5.0);
  ramp(best, col, SEA, DUSK, 7.0);
  ramp(best, col, CLIFF, DUSK, 6.0);
  if (plankton) {
    ramp(best, col, SEA, GLOW, 8.0);
    ramp(best, col, GLOW, FROST, 5.0);
  }
  if (skin) {
    ramp(best, col, BACK, CHIN, 9.0);
    ramp(best, col, BACK, SEA, 6.0);
    ramp(best, col, BACK, REEF, 7.0);
  }
  return best.rgb;
}

vec4 shelf(ivec2 px) {
  vec4 a = fetchField(u_shelf, px, u_pixels);
  // 深沟沿断层蚀入板面。低分辨率只保留冰板的大轮廓。
  float seam = smoothstep(55.0, 168.0, u_pixels) * (1.0 - smoothstep(0.008, 0.060, a.b));
  a.r += u_extent - 0.5 - seam * 0.15;
  a.g -= seam * 0.20;
  return a;
}

vec3 iceRamp(float key, float d) {
  float t = key + d;
  if (t < -0.43) return mix(ABYSS, SHADE, 0.32);
  if (t < -0.20) return mix(ABYSS, SHADE, 0.63);
  if (t < 0.02) return SHADE;
  if (t < 0.19) return mix(SHADE, DUSK, 0.48);
  if (t < 0.34) return mix(SHADE, CLIFF, 0.62);
  if (t < 0.53) return CLIFF;
  if (t < 0.68) return mix(CLIFF, SNOW, 0.50);
  if (t < 0.86) return SNOW;
  if (t < 1.02) return mix(SNOW, SUN, 0.66);
  return SUN;
}

vec3 glacier(ivec2 px, vec4 f, vec3 n, vec3 sun, float d) {
  vec4 l = shelf(px - ivec2(1, 0)), r = shelf(px + ivec2(1, 0));
  vec4 t = shelf(px - ivec2(0, 1)), b = shelf(px + ivec2(0, 1));
  vec2 slope = vec2(l.g - r.g, t.g - b.g);
  float key = dot(n, sun);
  float side = dot(slope, sun.xy) * 1.8;
  float value = key + 0.34 * (f.g - 0.48) + 0.69 * (f.a - 0.53);
  float detail = smoothstep(26.0, 144.0, u_pixels);
  float cut = min(min(l.r, r.r), min(t.r, b.r));
  // 台地外沿向投影中心露出断面，其余边缘只留一行受光的雪唇。
  float drop = clamp(u_pixels * 0.021, 1.0, 6.0);
  vec4 upper = shelf(px + ivec2(round(n.xy * drop)));
  bool face = upper.r < 0.0 && upper.a > 0.0;
  if (face) {
    float light = key * 0.63 + side * 0.36 - 0.20 + f.a * 0.25;
    return mix(iceRamp(light, d), key > 0.13 ? REEF : SEA, 0.31);
  }
  if (f.b < 0.037 && detail > 0.3) value -= f.b < 0.014 ? 0.48 : 0.23;
  if (cut < 0.0 && u_pixels >= 52.0) value += 0.21;
  if (f.a > 0.618 && f.b > 0.055) value += 0.12 * detail;
  return iceRamp(value + detail * clamp(side, -0.52, 0.39), d);
}

// 碎冰受海流搬运，喷息后的涌浪把近处冰片向外推开。
float floe(vec3 p, vec4 f) {
  if (u_floes == 0.0 || f.r >= 0.0 || f.r < -0.26 || u_pixels < 48.0) return 0.0;
  vec3 q = p * 10.0;
  q.x += 0.42 * u_floes * sin(u_phase + 3.0 * p.y);
  q.y += 0.23 * u_floes * cos(2.0 * u_phase + 4.0 * p.x);
  q.z -= 0.29 * u_floes * sin(u_phase + 2.0 * p.z);
  vec3 hit = q - vec3(9.6, 0.0, 2.8);
  q -= 1.4 * u_splash * u_floes * hit / (1.0 + dot(hit, hit));
  float dist = length(fract(q) - 0.5);
  float r = hash31(ivec3(floor(q)), u_seed) * 0.49 + f.r * 0.7 - 0.015;
  return dist < r ? (dist < r * 0.73 ? 1.0 : 0.5) : 0.0;
}

vec3 water(vec3 n, vec4 f, vec3 sun, ivec2 px, float d) {
  float key = dot(n, sun);
  float depth = u_extent < -0.5 ? 0.0 : smoothstep(-0.40, 0.04, f.r);
  float value = 0.23 + 0.47 * key - u_depth * 0.40 + 0.46 * depth + (f.a - 0.5) * 0.53;
  vec3 col = value < 0.25 ? mix(ABYSS, SEA, steps((value + d + 0.28) * 1.9, 4.0)) :
             mix(SEA, REEF, steps((value + d - 0.25) * 1.4, 8.0));
  if (f.r > -0.045) col = mix(col, key > 0.18 ? CLIFF : REEF, 0.45);
  if (key > 0.0 && shelf(px + ivec2(round(sun.xy * u_pixels * 0.024))).r > 0.0) col *= 0.73;
  float glint = pow(max(dot(normalize(sun + vec3(0,0,1)), n), 0.0), 12.0);
  if (u_glints > 0.0) {
    float ripple = gradNoise3d(vec3(n.x * 12.0, n.y * 56.0, n.z * 8.0)
                          + loopOffset3(u_phase * 4.0, 0.81), u_seed);
    float spec = smoothstep(0.66, 0.84, ripple) * (glint * 1.9 + 0.31 * depth) * u_glints;
    col = mix(col, FROST, steps(spec, 5.0));
  }
  return col;
}

vec3 whaleColor(vec4 sampleData, vec3 sun, float depth, vec3 water, float d) {
  vec2 xy = (sampleData.gb * 255.0 - 128.0) / 127.0;
  vec3 normal = vec3(xy, sqrt(max(0.0, 1.0 - dot(xy, xy))));
  float light = clamp(dot(normal, sun), 0.0, 1.0);
  float pigment = (sampleData.a * 255.0 - 100.0) / 99.0;
  float shine = pow(max(dot(normal, normalize(sun + vec3(0,0,1))), 0.0), 25.0);
  float shade = pigment * (0.85 + light * 0.13) + 0.20 * light + 0.43 * shine + d - 0.125;
  vec3 skin = mix(BACK, CHIN, steps(shade, 7.0));
  if (pigment < 0.4 && shade > 0.26) skin = mix(skin, REEF, 0.37);
  if (pigment > 0.994) skin = SUN;
  if (pigment > 0.95 && pigment < 0.98) skin = FROST;
  if (depth <= 0.01 && pigment < 0.4) skin = mix(skin, FROST, 0.13);
  // 沿视线穿过的水越厚，细节越弱。潜入深水后只剩下轮廓。
  float fog = smoothstep(0.065, 0.61, depth * (0.57 + u_depth));
  float fade = steps(0.08 + 0.92 * fog, 9.0);
  return mix(skin, water, fade);
}

void main() {
  fragColor = vec4(0);
  if (!u_surface) return;
  ivec2 px = pixelCoord(vUv, u_pixels);
  vec3 n;
  float radius;
  bool onBody = intersectPlanetSphere(pixelCenterUv(vUv, u_pixels), BODY_RADIUS, n, radius);
  vec3 sun = starDirection3d(u_light);
  vec4 life = texelFetch(u_whale, px, 0);
  float id = round(life.a * 255.0);
  float z = (life.r * 255.0 - 103.0) / 112.0;
  if (id > 199.0 && (!onBody || z >= n.z)) {
    vec3 spray = id > 250.0 ? SUN : mix(CLIFF, FROST, steps((id - 200.0) / 41.0, 4.0));
    fragColor = vec4(spray, id > 237.0 ? 1.0 : 0.38 + steps((id - 200.0) / 70.0, 6.0));
    return;
  }
  if (!onBody) {
    if (id >= 100.0) fragColor = vec4(snap(whaleColor(life, sun, 0.0, SEA, 0.0), true, false), 1.0);
    return;
  }
  vec3 p = bodyPoint(n, u_rotation);
  vec4 f = shelf(px);
  float d = u_dither ? bayer4x4(px) * 0.069 : 0.0;
  float piece = floe(p, f);
  vec3 col = f.r >= 0.0 ? glacier(px, f, n, sun, d) : water(n, f, sun, px, d);
  bool skin = id >= 100.0 && id < 200.0 && z > 0.0 && (f.r < 0.0 || z > n.z);
  bool plankton = id > 0.0 && id < 100.0 && f.r < 0.025;
  if (skin) {
    col = whaleColor(life, sun, n.z - z, col, d);
  }
  if (plankton) {
    float energy = steps(id / 99.0, 9.0);
    if (f.r >= 0.0 || piece > 0.0) energy *= 0.4;
    col = mix(col, GLOW, energy);
    if (energy > 0.88) col = mix(GLOW, FROST, 0.72);
  }
  if (u_splash > 0.0 && f.r < 0.0 && id < 100.0) {
    float t = u_phase * 60.0 / PP_TAU - 30.0;
    float move = length(p - vec3(0.952, 0.0, 0.306)) - 0.064 * t + 0.12 * (f.a - 0.5);
    float ripple = 1.0 - smoothstep(0.0, 0.022, min(abs(move), abs(move - 0.094)));
    col = mix(col, FROST, steps(ripple * u_splash, 5.0));
  }
  if (piece > 0.0) col = iceRamp(dot(n, sun) + piece * 0.53 - 0.31, d);

  if (u_fog > 0.0) {
    float key = dot(n, sun);
    float cloud = 0.0;
    if (u_mist > 0.0) {
      vec3 q = p * vec3(3.5, 14.0, 3.5) + loopOffset3(u_phase, 0.83);
      cloud = smoothstep(0.64, 0.85, gradNoise3d(q, u_seed)) * u_mist;
    }
    float mist = 0.31 * cloud + (0.65 + cloud * 0.47) * smoothstep(0.77, 1.0, radius);
    float rim = (1.0 - radius) * BODY_RADIUS * u_pixels;
    if (rim < 1.35) mist += 0.60;
    col = mix(col, key > 0.14 ? FROST : DUSK, steps(mist * u_fog * (id >= 100.0 && z > n.z ? 0.13 : 1.0), 8.0));
  }
  fragColor = vec4(snap(col, skin, plankton), 1.0);
}
