uniform uint u_seed;
uniform float u_scale;
uniform float u_craters;
uniform int u_octaves;
uniform bool u_impacts;

// 只检查包围当前点的八个格点。偏移 + 最大半径 < 1，格子外的坑不会被截断。
// 将陨石中心投影到球面切平面，得到隆起的环形山和下陷的碗状坑底。
float impacts(vec3 d, float frequency, uint seed) {
  vec3 p = d * frequency;
  ivec3 cell = ivec3(floor(p));
  float profile = 0.;
  for (int i = 0; i < 8; i++) {
    ivec3 lattice = cell + ivec3(i & 1, (i >> 1) & 1, (i >> 2) & 1);
    uvec3 bits = pcg3d(uvec3(lattice + 64) ^ uvec3(seed, seed * 17u, seed * 73u));
    vec3 offset = vec3(bits & 65535u) / 65535. - 0.5;
    vec3 delta = vec3(lattice) + offset * 0.40 - p;
    float radius = 0.115 + float(bits.x >> 16u) * (0.31 / 65535.);
    float depth = dot(delta, d);
    float r = length(delta - d * depth) / radius;
    float weight = 1. - smoothstep(0.08, 0.31, abs(depth));
    weight *= smoothstep(0.14, 0.37, float(bits.z >> 16u) / 65535.);
    float rim = smoothstep(0.68, 0.92, r) * (1. - smoothstep(0.92, 1.28, r));
    float basin = 1. - smoothstep(0.30, 0.88, r);
    float q = weight * (rim * 0.50 - basin);
    if (abs(q) > abs(profile)) profile = q;
  }
  return profile;
}

void main() {
  vec3 d = atlasDirection();
  vec3 offset = seedOffset3(u_seed, 21u);
  float broad = fbm3d(d * (u_scale * 0.42) + offset, u_octaves, 2.02, 0.52, u_seed);
  float dust = fbm3d(d * u_scale * 2.8 + offset, 3, 2.1, 0.48, u_seed + 37u);
  // 转动采样格，防止不同尺度的撞击点沿相同经线排成行。
  vec3 tilted = rotatePlanetBody(d, 0.87, 0.63);
  float major = impacts(tilted, 1.2 + u_craters * 0.50, u_seed + 5u);
  float minor = impacts(rotatePlanetBody(d, 2.46, -0.82), 3. + u_craters * 1.45, u_seed + 23u);
  float crater = abs(major) > 0.09 ? major : minor * 0.55;
  float h = 0.50 + (broad - 0.50) * 0.38 + (dust - 0.50) * 0.075;
  fragColor = vec4(h + (u_impacts ? crater * 0.205 : 0.), 0.5 + crater * 0.5, broad, dust);
}
