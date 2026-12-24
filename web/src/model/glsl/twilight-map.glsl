void main() {
  vec3 d = atlasDirection() * vec3(1., -1., 1.);
  vec2 ground = twilightField(d);
  // 两个气象场随球面缓存，云壳与地面投影通过相同的三维方向查询它们。
  vec3 wind = seedOffset3(u_seed, 4u);
  float weather = warpedFbm3d(d * vec3(2.5, 5., 2.5) + wind, 4, 1.28, vec3(0.), u_seed + 97u);
  float wisps = fbm3d(d * 12. + wind, 3, 2.1, 0.5, u_seed + 257u);
  fragColor = vec4(ground, weather, wisps);
}
