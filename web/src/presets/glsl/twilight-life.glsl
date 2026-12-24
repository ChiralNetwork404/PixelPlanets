// 暮潮星的像素动态效果。所有运动只取决于种子、球面位置和同一闭合相位。
uniform bool u_living;
uniform float u_rotation;
uniform float u_phase;
uniform uint u_seed;
uniform float u_waves;
uniform float u_lightning;
uniform float u_aurora;
uniform float u_cities;
uniform float u_ships;

// 按材质分别选色阶，避免同一盏灯因背景不同产生大量相邻色。
float rampStep(float weight, float steps) {
  return floor(clamp(weight, 0.0, 1.0) * steps + 0.5) / steps;
}

vec3 nightLight(vec3 under, vec3 ink, vec3 source, float weight) {
  float stepWeight = rampStep(weight, 8.0);
  return stepWeight > 0.0 ? mix(ink, source, stepWeight) : under;
}

float meridian(vec3 p) {
  return dot(p.xz, p.xz) > 1e-10 ? atan(p.x, p.z) : 0.0;
}

// 高光集中在反射方向，沿纬线断成小段。浪花随水深等值线向岸边推进。
float sunlight(vec3 p, float depth, float spec, float pixels, bool shore) {
  float scale = min(pixels, 144.0);
  float swell = sin(p.z * 34.0 - 3.0 * u_phase + 17.0 * p.x);
  float ripple = sin(scale * (p.y + 0.009 * swell) + 8.0 * u_phase);
  float chop = sin(scale * (0.30 * p.x + 0.20 * p.z) - 5.0 * u_phase);
  float fleck = 0.52 * ripple + 0.30 * chop + 0.18 * sin(scale * (p.y * 0.66 - p.x * 0.51) + 4.0 * u_phase);
  float glint = step(1.08, spec + 0.91 * fleck) * (0.52 + 0.48 * step(0.54, fleck));
  float foam = sin(118.0 * depth + 10.0 * u_phase + p.x * 12.0 + p.z * 7.0);
  float breaking = step(0.74, foam + 0.32 * chop) * (shore ? 0.80 : 0.45 * (1.0 - smoothstep(0.0, 0.045, depth)));
  return u_waves * max(glint, breaking);
}

// 低海拔河谷的支路和枢纽。灯带固定在地表上，潮位和晨昏线由合成通道统一裁剪。
float cityLights(vec3 p, float elevation, float density, float pixels) {
  float lon = meridian(p);
  float district = gradNoise3d(p * 5.5, u_seed + 317u);
  float road = sin(p.y * 18.0 + sin(4.0 * lon + p.y * 7.0) * 2.0 + 2.3 * district);
  float branch = sin(lon * 7.0 - p.y * 9.0 + district * 3.0);
  float width = 10.0 / pixels;
  float along = step(min(abs(road), abs(branch) * 1.5), width);
  float node = step(max(abs(road), abs(branch)), width * 2.4);
  float occupied = smoothstep(0.65 - 0.34 * density, 0.81 - 0.34 * density, district);
  return u_cities * occupied * sqrt(density) * (1.0 - smoothstep(0.09, 0.18, elevation)) * max(along * 1.02, node * 1.75);
}

// 两个方向的航线绕经线闭合。以弧长控制船头和尾迹的像素宽度，只在海面点灯。
float navigationLights(vec3 p, float pixels) {
  float lon = meridian(p);
  float lane = p.y * 5.0 + 0.35 * sin(3.0 * lon) + 0.14 * sin(lon * 7.0);
  float index = floor(lane + 0.5);
  if (abs(index) > 3.0) return 0.0;
  float direction = mod(index, 2.0) * 2.0 - 1.0;
  float offset = hash31(ivec3(int(index), 15, 0), u_seed);
  float travel = direction * lon * 7.0 - 2.0 * u_phase + offset * PP_TAU;
  float along = (fract(travel / PP_TAU + 0.5) - 0.5) * (PP_TAU / 7.0) * length(p.xz);
  vec2 d = vec2(along, (lane - index) / 5.0) * (pixels * 0.5);
  float lamp = 1.0 - smoothstep(0.55, 1.02, length(d));
  float wake = (1.0 - smoothstep(0.3, 0.8, abs(d.y))) * smoothstep(-3.2, -0.6, d.x) * step(d.x, 0.0);
  return u_ships * max(lamp, wake * 0.35);
}

// 每四秒一次局部放电机会，只有落在夜侧云团内才可见。脉冲外改变位置不会产生跳帧。
float cloudFlash(vec2 xy, float night, float thickness, vec2 sun) {
  float clock = u_phase / PP_TAU * 15.0;
  float dt = fract(clock) - 0.25;
  float pulse = 1.0 - smoothstep(0.0, 0.07, abs(dt));
  if (pulse * night <= 0.0) return 0.0;
  ivec3 event = ivec3(int(clock), 17, 9);
  float angle = (hash31(event, u_seed) - 0.5) * 1.95;
  vec2 center = -mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * sun;
  float radius = 0.69 + 0.20 * hash31(event, u_seed + 1u);
  float bolt = 1.0 - smoothstep(0.01, 0.29, length(xy - center * radius));
  return u_lightning * pulse * night * (0.65 + 0.35 * smoothstep(0.0, 0.12, thickness)) * bolt;
}

// 追随磁纬度的两条光幕。沿经度的细丝在极区向外舒展，绿弧下缘渐变到紫色上缘。
vec4 polarLights(vec3 p, float night, float strength, float pixels) {
  if (abs(p.y) < 0.53 || night <= 0.0) return vec4(0.0);
  float lon = meridian(p);
  float fold = sin(4.0 * lon + 2.0 * u_phase) + 0.5 * sin(9.0 * lon - 3.0 * u_phase);
  float band = abs(p.y) - (0.716 + 0.048 * fold);
  float thread = sin(lon * 31.0 + 3.0 * fold + 4.0 * u_phase);
  float height = 0.158 + 0.044 * thread + 0.032 * sin(lon * 19.0 - 2.0 * u_phase);
  float curtain = smoothstep(-0.014, 0.005, band) * (1.0 - smoothstep(0.008, height, band));
  float edge = 1.0 - smoothstep(0.003, max(0.018, 0.7 / pixels), abs(band));
  float echo = 1.0 - smoothstep(0.003, 0.026, abs(band + 0.055 + 0.012 * fold));
  float intensity = max(max(edge, 0.25 * echo), curtain * (0.80 + 0.20 * thread));
  intensity *= 0.75 + 0.25 * sin(6.0 * lon - u_phase * 2.0 + fold);
  float purple = rampStep(smoothstep(0.0, 0.067, band), 3.0);
  vec3 color = mix(vec3(0.24, 1.0, 0.76), vec3(0.66, 0.40, 1.0), purple);
  return vec4(color, u_aurora * rampStep(intensity * night * strength * 1.75, 6.0));
}
