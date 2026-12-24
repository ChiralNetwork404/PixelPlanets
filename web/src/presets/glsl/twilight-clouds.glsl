// 暮潮星 · 动态天气。R 保存云密度，A 标记球面，用于合成时采样偏移云影。
#include <celestial>

uniform float u_pixels;
uniform uint u_seed;
uniform float u_rotation;
uniform vec2 u_light;
uniform float u_phase;
uniform float u_wind_speed;

void main() {
  vec2 pUv = pixelCenterUv(vUv, u_pixels);
  vec3 nView;
  float radialRatio;
  if (!intersectPlanetSphere(pUv, adaptiveBodyRadius(u_pixels, 1.5), nView, radialRatio)) {
    fragColor = vec4(0.0);
    return;
  }
  vec3 nBody = rotatePlanetBody(nView, u_rotation, AXIAL_TILT);
  int cloudOctaves = u_pixels < 28.0 ? 3 : 4;

  // 潮汐锁定信风云带与气旋云墙：纬向条带调制留出通透海洋视窗与夜侧观灯空隙，闭合相位零跳帧
  vec3 offCloud = seedOffset3(u_seed, 4u);
  vec3 flow = loopOffset3(u_phase, u_wind_speed * 1.15);
  vec3 cloudCoord = vec3(nBody.x * 1.02, nBody.y * 1.95, nBody.z * 1.02) * 2.45 + offCloud;
  float swirl = warpedFbm3d(cloudCoord, cloudOctaves, 1.28, flow, u_seed + 97u);
  // 叠加纬向信风带波纹，使云层凝聚为有呼吸间隙的云墙条带而非整片糊满
  float bandWave = sin(nBody.y * 9.5 + swirl * 4.2 + flow.x * 0.85) * 0.5 + 0.5;
  vec3 lightDir = starDirection3d(u_light);
  float dayConvection = smoothstep(-0.30, 0.85, dot(nView, lightDir)) * 0.09 - 0.03;
  float cloud = clamp(swirl * 0.78 + bandWave * 0.22 + dayConvection, 0.0, 1.0);

  fragColor = vec4(cloud, 0.0, 0.0, 1.0);
}
