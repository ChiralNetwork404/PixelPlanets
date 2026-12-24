// R 云密度，GB 动态画面投影后的海拔和聚落，A 标记球面。
#include <celestial>

uniform float u_pixels;
uniform uint u_seed;
uniform float u_rotation;
uniform vec2 u_light;
uniform float u_phase;
uniform float u_wind_speed;
uniform bool u_living;
uniform bool u_weather;
uniform float u_cyclone;
uniform sampler2D u_field;

// 跨经线双线性采样，不把两极连在一起。先采连续高度，合成时再量化海岸。
vec2 surfaceAt(vec3 p) {
  ivec2 size = textureSize(u_field, 0);
  float lon = dot(p.xz, p.xz) > 1e-10 ? atan(p.x, p.z) : 0.0;
  vec2 grid = vec2((lon / PP_TAU + 0.5) * float(size.x) - 0.5,
                   (asin(clamp(p.y, -1.0, 1.0)) / PP_PI + 0.5) * float(size.y - 1));
  ivec2 a = ivec2(floor(grid));
  a.x = (a.x + size.x) % size.x;
  ivec2 b = ivec2((a.x + 1) % size.x, min(a.y + 1, size.y - 1));
  vec2 f = fract(grid);
  return mix(mix(texelFetch(u_field, a, 0).rg, texelFetch(u_field, ivec2(b.x, a.y), 0).rg, f.x),
             mix(texelFetch(u_field, ivec2(a.x, b.y), 0).rg, texelFetch(u_field, b, 0).rg, f.x), f.y);
}

// 在风暴中心的局部切平面上卷起螺旋云臂，中心留出清晰风眼。
float hurricane(vec3 p, vec3 center, float turn, float cloud, float grain) {
  float r = length(p - center);
  if (r >= 0.53) return cloud;
  vec3 east = normalize(vec3(center.z, 0.0, -center.x));
  vec2 q = vec2(dot(p, east), dot(p, cross(center, east)));
  float angle = dot(q, q) > 1e-10 ? atan(q.y, q.x) : 0.0;
  float arm = sin(angle * 2.0 + r * 23.0 + turn + grain * 3.5);
  float bands = 0.61 + 0.135 * arm + grain * 0.42 + 0.04 * sin(angle * 5.0 + r * 48.0 + turn * 2.0);
  float inner = 1.0 - smoothstep(0.075, 0.15, r);
  float vortex = mix(bands, 0.91, inner) * smoothstep(0.037, 0.063, r);
  return mix(cloud, vortex, u_cyclone * (1.0 - smoothstep(0.20, 0.53, r)));
}

float weather(vec3 p, vec3 offset, float daylight) {
  float t = u_wind_speed > 0.0 ? u_phase : 0.0;
  float wind = u_wind_speed;
  // 赤道信风和中纬度急流错向漂移，纬度连续变化，整轮相位在同一经度闭合。
  float drift = wind * (0.29 * sin(t) * cos(7.5 * p.y) + 0.11 * sin(2.0 * t + 5.0 * p.y));
  vec3 air = rotatePlanetBody(p, drift, 0.0);
  vec3 pos = air * vec3(2.5, 4.1, 2.5) + offset;
  vec3 flow = loopOffset3(t, 0.55 * wind);
  float grain = warpedFbm3d(pos, u_pixels < 64.0 ? 2 : 3, 1.12, flow, u_seed + 97u) - 0.5;
  float band = sin(air.y * 13.0 + grain * 4.1 + 1.7 * air.x + flow.x);
  float cloud = 0.47 + grain * 0.84 + band * 0.086 + daylight * 0.7;
  if (u_cyclone > 0.0) {
    float lon = -0.43 + 0.22 * wind * sin(t) + (hash31(ivec3(4), u_seed) - 0.5) * 0.22;
    float lat = -0.32 + 0.06 * wind * sin(2.0 * t);
    vec3 center = vec3(sin(lon) * cos(lat), sin(lat), cos(lon) * cos(lat));
    float turn = 3.0 * t + (wind - 1.0) * sin(t);
    cloud = hurricane(p, center, turn, cloud, grain);
    cloud = hurricane(p, -center, turn, cloud, grain);
  }
  return clamp(cloud, 0.0, 1.0);
}

void main() {
  vec2 pUv = pixelCenterUv(vUv, u_pixels);
  vec3 nView;
  float radialRatio;
  if (!intersectPlanetSphere(pUv, adaptiveBodyRadius(u_pixels, 1.5), nView, radialRatio)) {
    fragColor = vec4(0.0);
    return;
  }
  vec3 nBody = rotatePlanetBody(nView, u_rotation, AXIAL_TILT);
  vec3 lightDir = starDirection3d(u_light);
  float dayConvection = smoothstep(-0.30, 0.85, dot(nView, lightDir)) * 0.09 - 0.03;
  vec3 offCloud = seedOffset3(u_seed, 4u);
  if (u_living) {
    float density = u_weather ? weather(nBody, offCloud, dayConvection) : 0.0;
    fragColor = vec4(density, surfaceAt(nBody), 1.0);
    return;
  }
  int cloudOctaves = u_pixels < 28.0 ? 3 : 4;

  // 潮汐锁定信风云带与气旋云墙：纬向条带调制留出通透海洋视窗与夜侧观灯空隙，闭合相位零跳帧
  vec3 flow = loopOffset3(u_phase, u_wind_speed * 1.15);
  vec3 cloudCoord = vec3(nBody.x * 1.02, nBody.y * 1.95, nBody.z * 1.02) * 2.45 + offCloud;
  float swirl = warpedFbm3d(cloudCoord, cloudOctaves, 1.28, flow, u_seed + 97u);
  // 叠加纬向信风带波纹，使云层凝聚为有呼吸间隙的云墙条带而非整片糊满
  float bandWave = sin(nBody.y * 9.5 + swirl * 4.2 + flow.x * 0.85) * 0.5 + 0.5;
  float cloud = clamp(swirl * 0.78 + bandWave * 0.22 + dayConvection, 0.0, 1.0);

  fragColor = vec4(cloud, 0.0, 0.0, 1.0);
}
