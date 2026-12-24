// PixelPlanets GLSL 3 (ES 3.00) 像素天体公共着色器核心库
// 提供跨显卡一致的 32 位整数哈希、三维球面梯度噪声与域扭曲、
// 解析球体/包络边距几何变换、4x4 Bayer 有序像素抖动以及 OKLab 感知色彩插值。

const float PP_PI = 3.141592653589793;
const float PP_TAU = 6.283185307179586;

// --- 1. 32 位无符号整数确定性哈希 (PCG3D, Jarzynski & Olano 2020) ---
// 完全规避 sin() 在不同 GPU 驱动下的浮点精度漂移，完整利用 32 位种子空间。
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  return v;
}

// 将完整 32 位种子拆分为互不相关的三维空间采样偏移（如地形、水系、聚落、云层各自取不同 salt）。
vec3 seedOffset3(uint seed, uint salt) {
  uvec3 h = pcg3d(uvec3(seed, salt * 747796405u + 2891336453u, seed ^ (salt * 277803737u)));
  return vec3(h & 0xffffu) / 65535.0 * 128.0 + vec3(17.0, 31.0, 47.0);
}

float hash31(ivec3 p, uint seed) {
  uvec3 u = uvec3(p + ivec3(32768)) ^ uvec3(seed, seed * 2654435761u, seed * 2246822519u);
  return float(pcg3d(u).x & 0xffffffu) / 16777215.0;
}

vec3 hashGrad3(ivec3 p, uint seed) {
  uvec3 u = uvec3(p + ivec3(32768)) ^ uvec3(seed, seed * 2654435761u, seed * 2246822519u);
  vec3 g = vec3(pcg3d(u) & 0xffffu) / 32767.5 - 1.0;
  float len2 = dot(g, g);
  return len2 > 1e-6 ? g * inversesqrt(len2) : vec3(1.0, 0.0, 0.0);
}

// --- 2. C^2 连续三维球面梯度噪声、FBM 与旋度域扭曲 ---
// 使用五次平滑曲线，保证对高度场求空间一阶导数（海岸曲率、山脊法线）时无网格折痕。
float gradNoise3d(vec3 p, uint seed) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  ivec3 ip = ivec3(i);

  float n000 = dot(hashGrad3(ip + ivec3(0, 0, 0), seed), f - vec3(0.0, 0.0, 0.0));
  float n100 = dot(hashGrad3(ip + ivec3(1, 0, 0), seed), f - vec3(1.0, 0.0, 0.0));
  float n010 = dot(hashGrad3(ip + ivec3(0, 1, 0), seed), f - vec3(0.0, 1.0, 0.0));
  float n110 = dot(hashGrad3(ip + ivec3(1, 1, 0), seed), f - vec3(1.0, 1.0, 0.0));
  float n001 = dot(hashGrad3(ip + ivec3(0, 0, 1), seed), f - vec3(0.0, 0.0, 1.0));
  float n101 = dot(hashGrad3(ip + ivec3(1, 0, 1), seed), f - vec3(1.0, 0.0, 1.0));
  float n011 = dot(hashGrad3(ip + ivec3(0, 1, 1), seed), f - vec3(0.0, 1.0, 1.0));
  float n111 = dot(hashGrad3(ip + ivec3(1, 1, 1), seed), f - vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return clamp(mix(nxy0, nxy1, u.z) * 0.85 + 0.5, 0.0, 1.0);
}

float fbm3d(vec3 p, int octaves, float lacunarity, float gain, uint seed) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  int count = clamp(octaves, 1, 8);
  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    sum += gradNoise3d(p, seed + uint(i) * 1013u) * amp;
    norm += amp;
    p *= lacunarity;
    amp *= gain;
  }
  return norm > 0.0 ? sum / norm : 0.0;
}

float ridgedFbm3d(vec3 p, int octaves, uint seed) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  int count = clamp(octaves, 1, 8);
  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    float r = 1.0 - abs(gradNoise3d(p, seed + uint(i) * 1619u) * 2.0 - 1.0);
    sum += r * r * amp;
    norm += amp;
    p *= 2.05;
    amp *= 0.5;
  }
  return norm > 0.0 ? sum / norm : 0.0;
}

// 域扭曲三维 FBM：用于生成具有洋流、裂谷与科里奥利气旋拉丝感的海岸线或云层。
float warpedFbm3d(vec3 p, int octaves, float warpStrength, vec3 flowOffset, uint seed) {
  vec3 warp = vec3(
    fbm3d(p + vec3(5.2, 1.3, 2.8) + flowOffset * 0.6, max(octaves - 1, 2), 2.0, 0.5, seed + 11u),
    fbm3d(p + vec3(1.7, 9.2, 4.1) - flowOffset * 0.4, max(octaves - 1, 2), 2.0, 0.5, seed + 23u),
    fbm3d(p + vec3(8.3, 2.8, 6.4) + flowOffset * 0.5, max(octaves - 1, 2), 2.0, 0.5, seed + 37u)
  ) - 0.5;
  return fbm3d(p + warp * warpStrength + flowOffset, octaves, 2.02, 0.5, seed + 53u);
}

// 闭合三维圆周相位偏移：phase 在 [0, 2*PI) 循环时首尾完全重合，跨周期零跳帧。
vec3 loopOffset3(float phase, float radius) {
  float c = cos(phase);
  float s = sin(phase);
  return vec3(c, s, (c - s) * 0.70710678) * radius;
}

// --- 3. 像素网格对齐、自适应球外包络半径与三维天体坐标变换 ---
ivec2 pixelCoord(vec2 uv, float pixels) {
  return clamp(ivec2(floor(uv * pixels)), ivec2(0), ivec2(int(pixels) - 1));
}

vec2 pixelCenterUv(vec2 uv, float pixels) {
  return (floor(uv * pixels) + 0.5) / pixels;
}

// 根据分辨率自动预留球外安全边距（用于外溢薄大气散射或日冕），极低分辨率 (<=18px) 自动收敛以保住清晰主轮廓。
float adaptiveBodyRadius(float pixels, float maxHaloPixels) {
  float halo = pixels <= 18.0 ? 0.0 : (pixels < 48.0 ? min(1.0, maxHaloPixels) : maxHaloPixels);
  return max(0.25, 0.5 - halo / pixels);
}

// 解析光线-球体求交：给定像素中心 UV 和球体 UV 半径，返回是否命中球面及可见半球单位法线。
bool intersectPlanetSphere(vec2 pUv, float bodyRadius, out vec3 viewNormal, out float radialRatio) {
  vec2 centered = (pUv - 0.5) / max(bodyRadius, 1e-5);
  float r2 = dot(centered, centered);
  radialRatio = sqrt(r2);
  if (r2 > 1.0) {
    viewNormal = vec3(0.0, 0.0, 1.0);
    return false;
  }
  viewNormal = vec3(centered, sqrt(max(0.0, 1.0 - r2)));
  return true;
}

// 真三维星体坐标旋转：先施加自转轴倾角 (tilt)，再绕自转轴旋转经度 (spin)，使大陆与云带能真实绕到星球背面。
vec3 rotatePlanetBody(vec3 viewNormal, float spinRadians, float axialTiltRadians) {
  float ct = cos(axialTiltRadians);
  float st = sin(axialTiltRadians);
  // 绕 Z/X 施加轻微轴倾角
  vec3 tilted = vec3(
    viewNormal.x,
    viewNormal.y * ct - viewNormal.z * st,
    viewNormal.y * st + viewNormal.z * ct
  );
  float cs = cos(spinRadians);
  float ss = sin(spinRadians);
  return vec3(
    tilted.x * cs + tilted.z * ss,
    tilted.y,
    -tilted.x * ss + tilted.z * cs
  );
}

// 将左上角为原点 [0..1, 0..1] 的 UI 光照位置映射为三维恒星入射方向单位向量。
// (0.5, 0.5) 为正对直射，向边缘拖动时平滑过渡为斜射新月直至背光日食边缘。
vec3 starDirection3d(vec2 lightOrigin) {
  vec2 offset = (lightOrigin - 0.5) * 2.25;
  float r2 = dot(offset, offset);
  float z = 1.0 - r2 * 0.72;
  vec3 dir = vec3(offset, z);
  float len2 = dot(dir, dir);
  return len2 > 1e-6 ? dir * inversesqrt(len2) : vec3(0.0, 0.0, 1.0);
}

// --- 4. 4x4 Bayer 有序像素抖动与 OKLab 感知色相插值 ---
// 返回 [-0.46875, +0.46875] 的 16 阶对称像素抖动阈值。
float bayer4x4(ivec2 px) {
  int x = px.x & 3;
  int y = px.y & 3;
  int b0 = ((x ^ y) & 1) << 3;
  int b1 = (y & 1) << 2;
  int b2 = (((x >> 1) ^ (y >> 1)) & 1) << 1;
  int b3 = (y >> 1) & 1;
  return (float(b0 | b1 | b2 | b3) + 0.5) / 16.0 - 0.5;
}

// 带边界宽度的多阶像素量化：只在明暗交界带内触发有序抖动，平坦区保持干净纯色块。
int quantizeBand(float value, int bands, ivec2 px, float ditherSpread, bool enableDither) {
  float jitter = enableDither ? bayer4x4(px) * ditherSpread : 0.0;
  float scaled = clamp(value + jitter, 0.0, 0.999999) * float(bands);
  return clamp(int(floor(scaled)), 0, bands - 1);
}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 linearToSrgb(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}

vec3 srgbToOklab(vec3 srgb) {
  vec3 c = srgbToLinear(srgb);
  float l = pow(max(0.0, 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b), 1.0 / 3.0);
  float m = pow(max(0.0, 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b), 1.0 / 3.0);
  float s = pow(max(0.0, 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
  );
}

vec3 oklabToSrgb(vec3 lab) {
  float l_ = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m_ = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s_ = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;
  vec3 lin = vec3(
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
  return clamp(linearToSrgb(lin), 0.0, 1.0);
}

// 在 OKLab 感知空间插值两个 RGB 色值，避免晨昏线或深浅海过渡在传统 sRGB 混合下发灰发脏。
vec3 mixOklab(vec3 rgbA, vec3 rgbB, float t) {
  return oklabToSrgb(mix(srgbToOklab(rgbA), srgbToOklab(rgbB), clamp(t, 0.0, 1.0)));
}

// --- 5. 多通道离屏缓冲 (Pass 1 -> Pass 2) 精确整像素邻域读取 ---
// 顶点阶段将左上角映射为 vUv=(0,0)，对应 WebGL 帧缓冲顶部行 (limit - y)，在此统一换算。
vec4 fetchField(sampler2D fieldTex, ivec2 px, float pixels) {
  int limit = max(int(pixels) - 1, 0);
  ivec2 clamped = clamp(px, ivec2(0), ivec2(limit));
  return texelFetch(fieldTex, ivec2(clamped.x, limit - clamped.y), 0);
}
