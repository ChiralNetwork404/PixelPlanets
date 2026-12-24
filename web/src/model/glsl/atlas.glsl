// 等距柱状投影与 Three.js SphereGeometry 的 UV 一致。两极使用精确的相同方向。
vec3 atlasDirection() {
  vec2 uv = (gl_FragCoord.xy - 0.5) / u_intervals;
  if (uv.y == 0.0) return vec3(0., -1., 0.);
  if (uv.y == 1.0) return vec3(0., 1., 0.);
  float phi = uv.x * PP_TAU;
  float theta = (uv.y - 0.5) * PP_PI;
  return vec3(-cos(phi) * cos(theta), sin(theta), sin(phi) * cos(theta));
}
