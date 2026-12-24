uniform mat4 u_ringTransform;
uniform vec2 u_radii;
uniform bool u_rings;
uniform vec3 u_ring_colors[2];
uniform float u_body_radius;

float ringDust(float r) {
  float t = (r - u_radii.x) / (u_radii.y - u_radii.x);
  if (t < 0.0 || t > 1.0 || (t > 0.58 && t < 0.68) || (t > 0.85 && t < 0.90)) return 0.;
  if (t < 0.08) return 0.22;
  if (t > 0.90) return 0.42;
  return floor((0.78 + 0.13 * sin(t * 39.) + 0.09 * sin(t * 96.)) * 6.) / 6.;
}

float ringShadow() {
  if (!u_rings) return 0.;
  vec3 n = u_ringTransform[2].xyz;
  float incidence = dot(n, u_sun);
  if (abs(incidence) < 0.0001) return 0.;
  float dist = -dot(n, v_body) / incidence;
  return dist > 0. ? ringDust(length(v_body + u_sun * dist)) : 0.;
}

#ifdef RINGS
void main() {
  float density = ringDust(length(v_body));
  if (density == 0.) discard;
  // 环背面向恒星追踪，掠过行星时形成弧形本影和半影。
  float ray = max(0., -dot(v_body, u_sun));
  float separation = length(v_body + ray * u_sun);
  float sunlit = smoothstep(u_body_radius - 0.04, u_body_radius + 0.04, separation + jitter() * 0.06);
  vec3 dust = mix(u_ring_colors[1], u_ring_colors[0], density);
  dust = mix(dust, vec3(1., 0.90, 0.82), density * 0.42);
  fragColor = vec4(dust * (0.49 + density * 0.59) * (0.37 + 0.63 * sunlit), 1.);
}
#endif
