// 暮潮星 (TwilightOcean) · 静态地形与港口，可在云层运动期间复用
// 经典画面输出同分辨率半球，动态画面缓存完整经纬图，两者共享高度和聚落函数。
//   R: 连续三维海陆地形高度 h（海洋占主导，群岛与低洼地峡分明，静态不随时间漂移）
//   G: 锚定在基准海岸带的港口聚落潜质分数 g（2~3px 港湾灯群 + 1px 零星灯火）
//   A: 球面可见半球法线深度 nView.z（球外为 0.0）

#include <celestial>

uniform float u_pixels;
uniform uint u_seed;
uniform float u_rotation;
uniform float u_land_scale;
#ifndef PLANET_ATLAS
uniform bool u_living;
uniform float u_lat_intervals;
#endif

const float BASE_SEA_LEVEL = 0.50;

// 屏幕半球与三维模型共用同一套海拔、港口采样函数。局部坐标 Y 向下。
vec2 twilightField(vec3 nBody) {
  int terrainOctaves = u_pixels < 28.0 ? 3 : (u_pixels < 72.0 ? 4 : 5);
#ifndef PLANET_ATLAS
  // 避免小于一个输出像素的碎岛和地形在自转中闪烁。
  if (u_living) terrainOctaves = u_pixels < 50.0 ? 2 : (u_pixels < 128.0 ? 3 : 4);
#endif

  // 1. 海洋主导的群岛与海沟高度场：压低海盆基底，突出弧形群岛与易被涨潮切断的低洼地峡
  vec3 offTerrain = seedOffset3(u_seed, 1u);
  vec3 offRidge = seedOffset3(u_seed, 2u);
  float plate = warpedFbm3d(nBody * (u_land_scale * 0.76) + offTerrain, terrainOctaves, 0.96, vec3(0.0), u_seed);
  float basinShaped = pow(clamp(plate, 0.0, 1.0), 1.32);
  float arc = ridgedFbm3d(nBody * (u_land_scale * 1.30) + offRidge, max(terrainOctaves - 1, 2), u_seed + 71u);
  float arcChains = pow(clamp(arc, 0.0, 1.0), 1.45);
  float fjord = fbm3d(nBody * (u_land_scale * 2.90) + offTerrain * 0.5, max(terrainOctaves - 2, 2), 2.05, 0.5, u_seed + 149u);
  float detailWeight = u_pixels < 24.0 ? 0.03 : 0.13;
#ifndef PLANET_ATLAS
  if (u_living) detailWeight = 0.124;
#endif
  float h = clamp(basinShaped * 0.58 + arcChains * 0.36 + fjord * detailWeight - 0.015, 0.0, 1.0);

  // 2. 沿岸港口聚落潜质：锚定在固定地质基准海岸带 [0.47, 0.63]，涨潮淹没判定留给 Pass 2
  float harbor = 0.0;
  if (u_pixels >= 20.0) {
    vec3 offCity = seedOffset3(u_seed, 3u);
    // 紧贴基准海岸线的低洼港湾平原权重最高（海平面从 0.44 升至 0.60 时将逐批被海水淹没熄灭）
    float coastalBelt = smoothstep(BASE_SEA_LEVEL - 0.065, BASE_SEA_LEVEL - 0.010, h) *
                        (1.0 - smoothstep(BASE_SEA_LEVEL + 0.060, BASE_SEA_LEVEL + 0.145, h));
    // 区域海湾分布：让港口沿海岸断续成串，留出无人暗岸作为节奏呼吸
    float bayRegion = smoothstep(0.40, 0.64, fbm3d(nBody * 4.8 + offCity, 3, 2.0, 0.5, u_seed + 311u));
    // 2~3 px 港口灯簇核心
    float hubNoise = gradNoise3d(nBody * 21.5 + offCity * 1.35, u_seed + 577u);
    float mainCluster = coastalBelt * bayRegion * smoothstep(0.49, 0.74, hubNoise);
    // 1 px 零星沿岸灯火，环绕衬托港口群
    float cellScale = clamp(u_pixels * 0.31, 20.0, 58.0);
    float sparkHash = hash31(ivec3(floor((nBody + 2.0) * cellScale)), u_seed + 829u);
    float singleLamp = coastalBelt * mix(0.42, 1.0, bayRegion) * step(0.79, sparkHash) * (0.42 + 0.24 * sparkHash);
    harbor = clamp(max(mainCluster * 0.94 + 0.06 * step(0.02, mainCluster), singleLamp), 0.0, 1.0);
  }

  return vec2(h, harbor);
}

#ifndef PLANET_ATLAS
void main() {
  vec3 nBody;
  float visibility = 1.0;
  if (u_living) {
    // 逐行包含南北极，横向首尾不重复。这里和投影通道都按 FBO 行号寻址。
    float lat = ((gl_FragCoord.y - 0.5) / u_lat_intervals - 0.5) * PP_PI;
    float lon = (vUv.x - 0.5) * PP_TAU;
    nBody = vec3(sin(lon) * cos(lat), sin(lat), cos(lon) * cos(lat));
  } else {
    vec2 pUv = pixelCenterUv(vUv, u_pixels);
    float bodyRadius = adaptiveBodyRadius(u_pixels, 1.5);
    vec3 nView;
    float radialRatio;
    if (!intersectPlanetSphere(pUv, bodyRadius, nView, radialRatio)) {
      fragColor = vec4(0.0);
      return;
    }
    nBody = rotatePlanetBody(nView, u_rotation, AXIAL_TILT);
    visibility = max(nView.z, 0.008);
  }
  fragColor = vec4(twilightField(nBody), 0.0, visibility);
}
#endif
