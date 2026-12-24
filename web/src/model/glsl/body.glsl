in vec3 v_body;
in vec2 v_map;
out vec4 fragColor;
uniform sampler2D u_atlas;
uniform vec3 u_sun;
uniform vec3 u_eye;
uniform bool u_dither;
uniform bool u_bake;
uniform float u_relief;

vec3 viewRay(vec3 radial) {
  return u_bake ? radial : normalize(u_eye - v_body);
}

float jitter() {
  return u_dither ? bayer4x4(ivec2(gl_FragCoord.xy)) : 0.;
}

// 面片法线来自实际位移后的三角形。径向法线限制掠射处的高频闪烁。
vec3 slopeNormal(vec3 radial) {
  vec3 n = cross(dFdx(v_body), dFdy(v_body));
  n *= inversesqrt(max(dot(n, n), 1e-20));
  return normalize(radial * 0.44 + n * 0.56);
}
