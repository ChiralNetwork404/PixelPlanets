uniform vec3 u_ground[3];
uniform vec3 u_pits[2];
uniform bool u_base;
uniform bool u_impacts;
uniform vec2 u_borders;
uniform float u_edge;
uniform float u_dither_size;

void main() {
  vec4 data = texture(u_atlas, v_map);
  vec3 radial = normalize(v_body);
  vec3 normal = slopeNormal(radial);
  float impact = u_impacts ? (data.g * 2. - 1.) : 0.;
  if (!u_base && abs(impact) < 0.055) discard;
  float day = dot(radial, u_sun);
  float slope = dot(normal, u_sun) - day;
  float grain = (data.b - 0.5) * 0.52 + (data.a - 0.5) * 0.30;
  float level = day * 0.39 + slope * 0.30 + grain + jitter() * u_dither_size * 0.042;
  vec3 stone = mix(u_ground[2], u_ground[1], step(0.75 - u_borders.y, level));
  stone = mix(stone, u_ground[0], step(0.81 - u_borders.x, level));
  if (abs(impact) >= 0.055) {
    vec3 pit = mix(u_pits[1], u_pits[0], step(0.42 - u_edge, level + impact * 0.17));
    stone = mix(stone, pit, smoothstep(0.06, 0.42, -impact));
    if (!u_base) stone = pit;
    if (impact > 0.065 && day > -0.02) {
      stone = mix(stone, u_base ? u_ground[0] : u_pits[0], 0.68);
      if (level > 0.23) stone = mix(stone, vec3(1., 0.96, 0.92), 0.50);
    }
  }
  float q = clamp(floor((level + 0.46) * 9.) / 8., 0., 1.);
  stone *= (0.54 + q * 0.56) * (0.84 + floor(data.a * 5.) * 0.06);
  float rim = 1. - clamp(dot(viewRay(radial), radial), 0., 1.);
  if (rim > 0.74 && day > 0.1) stone = mix(stone, vec3(0.89,0.91,1.), 0.36);
  stone *= 1. - ringShadow() * smoothstep(0., 0.3, day) * 0.68;
  fragColor = vec4(stone, 1.);
}
