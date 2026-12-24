uniform sampler2D u_atlas;
uniform float u_relief;
uniform float u_radius;
uniform mat4 u_ringTransform;
uniform bool u_bake;
out vec3 v_body;
out vec2 v_map;

void main() {
  vec2 dims = vec2(textureSize(u_atlas, 0));
  v_map = (uv * vec2(dims.x, dims.y - 1.) + 0.5) / dims;
  float r = u_radius;
#ifdef TERRAIN
  float height = textureLod(u_atlas, v_map, 0.).r;
  r += clamp(height - 0.5, -0.25, 0.25) * u_relief;
#endif
  vec3 local = position * r;
#ifdef RINGS
  v_body = mat3(u_ringTransform) * local;
#else
  v_body = local;
#endif
  // 在经纬平面上再次光栅化同一组面片，得到可移植的 GLB 表面纹理。
  gl_Position = u_bake ? vec4(uv * 2. - 1., 0., 1.)
    : projectionMatrix * modelViewMatrix * vec4(local, 1.);
}
