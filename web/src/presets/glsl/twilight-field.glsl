// 暮潮星 (TwilightOcean) · Pass 1：三维球面物理场生成
// 输出至同分辨率 NearestFilter 离屏缓冲 u_field (RGBA16F / RGBA8 归一化 [0, 1])：
//   R: 连续三维海陆地形高度 h（海洋占主导，群岛与低洼地峡分明，静态不随时间漂移）
//   G: 锚定在基准海岸带的港口聚落潜质分数 g（2~3px 港湾灯群 + 1px 零星灯火）
//   B: 闭合圆周相位驱动的气旋云带密度 c（带状涡旋，跨 60 秒周期边界零跳帧）
//   A: 球面可见半球法线深度 nView.z（球外为 0.0）

#include <celestial>

uniform float u_pixels;
uniform uint u_seed;
uniform float u_rotation;
uniform vec2 u_light;
uniform float u_phase;
uniform float u_land_scale;
uniform float u_wind_speed;

const float AXIAL_TILT = 0.24;
const float BASE_SEA_LEVEL = 0.50;

void main() {
  vec2 pUv = pixelCenterUv(vUv, u_pixels);
  float bodyRadius = adaptiveBodyRadius(u_pixels, 1.5);
  vec3 nView;
  float radialRatio;
  if (!intersectPlanetSphere(pUv, bodyRadius, nView, radialRatio)) {
    fragColor = vec4(0.0);
    return;
  }

  // 真三维经度自转 + 轴倾角：旋转角度时群岛真实绕向星球背面，跨经线零接缝
  vec3 nBody = rotatePlanetBody(nView, u_rotation, AXIAL_TILT);
  int terrainOctaves = u_pixels < 28.0 ? 3 : (u_pixels < 72.0 ? 4 : 5);
  int cloudOctaves = u_pixels < 28.0 ? 3 : 4;

  // 1. 海洋主导的群岛与海沟高度场：压低海盆基底，突出弧形群岛与易被涨潮切断的低洼地峡
  vec3 offTerrain = seedOffset3(u_seed, 1u);
  vec3 offRidge = seedOffset3(u_seed, 2u);
  float plate = warpedFbm3d(nBody * (u_land_scale * 0.76) + offTerrain, terrainOctaves, 0.96, vec3(0.0), u_seed);
  float basinShaped = pow(clamp(plate, 0.0, 1.0), 1.32);
  float arc = ridgedFbm3d(nBody * (u_land_scale * 1.30) + offRidge, max(terrainOctaves - 1, 2), u_seed + 71u);
  float arcChains = pow(clamp(arc, 0.0, 1.0), 1.45);
  float fjord = fbm3d(nBody * (u_land_scale * 2.90) + offTerrain * 0.5, max(terrainOctaves - 2, 2), 2.05, 0.5, u_seed + 149u);
  float detailWeight = u_pixels < 24.0 ? 0.03 : 0.13;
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

  // 3. 潮汐锁定信风云带与气旋云墙：纬向条带调制留出通透海洋视窗与夜侧观灯空隙，闭合相位零跳帧
  vec3 offCloud = seedOffset3(u_seed, 4u);
  vec3 flow = loopOffset3(u_phase, u_wind_speed * 1.15);
  vec3 cloudCoord = vec3(nBody.x * 1.02, nBody.y * 1.95, nBody.z * 1.02) * 2.45 + offCloud;
  float swirl = warpedFbm3d(cloudCoord, cloudOctaves, 1.28, flow, u_seed + 97u);
  // 叠加纬向信风带波纹，使云层凝聚为有呼吸间隙的云墙条带而非整片糊满
  float bandWave = sin(nBody.y * 9.5 + swirl * 4.2 + flow.x * 0.85) * 0.5 + 0.5;
  vec3 lightDir = starDirection3d(u_light);
  float dayConvection = smoothstep(-0.30, 0.85, dot(nView, lightDir)) * 0.09 - 0.03;
  float cloud = clamp(swirl * 0.78 + bandWave * 0.22 + dayConvection, 0.0, 1.0);

  fragColor = vec4(h, harbor, cloud, max(nView.z, 0.008));
}
