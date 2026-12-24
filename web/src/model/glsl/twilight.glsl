uniform vec3 u_surface[4];
uniform vec3 u_lamps[2];
uniform vec3 u_clouds[2];
uniform vec3 u_air[2];
uniform float u_sea;
uniform float u_density;
uniform float u_cover;
uniform float u_wind;
uniform float u_cloud_radius;
uniform float u_haze;
uniform float u_phase;

// 从球体局部坐标反查等距柱状图。南北极处不依赖未定义的 atan(0,0)。
vec2 mapUv(vec3 n) {
  vec2 dims = vec2(textureSize(u_atlas, 0));
  float lon = dot(n.xz, n.xz) < 1e-10 ? 0. : atan(n.z, -n.x) / PP_TAU;
  float lat = asin(clamp(n.y, -1., 1.)) / PP_PI + 0.5;
  return vec2(lon + 0.5 / dims.x, (lat * (dims.y - 1.) + 0.5) / dims.y);
}

// 风速调节各纬度的漂移幅度。只对整周期相位取正余弦，非整数风速也能无缝循环。
float cloudAt(vec3 d) {
  if (u_cover <= 0.) return 0.;
  vec2 uv = mapUv(d);
  float east = sin(u_phase + d.y * 3.2) - sin(d.y * 3.2);
  float north = cos(u_phase) - 1.;
  vec2 flow = vec2(east * 0.077, north * 0.019) * u_wind * (1. - d.y * d.y);
  float a = texture(u_atlas, uv + flow).b;
  float b = texture(u_atlas, uv + flow * 1.42).a;
  float band = 0.5 + 0.5 * sin(-d.y * 11. + a * 5. + flow.y * 6.);
  float weather = a * 0.69 + band * 0.19 + b * 0.12;
  float edge = mix(0.80, 0.32, u_cover);
  return smoothstep(edge - 0.018, edge + 0.145, weather);
}

// 从地面向光源作射线，与活动云壳求交。云层和挂在地形上的阴影共用同一份天气。
float cloudShadow(float sun) {
  if (u_cover <= 0. || sun <= 0.) return 0.;
  float b = dot(v_body, u_sun);
  float c = dot(v_body, v_body) - u_cloud_radius * u_cloud_radius;
  float t = sqrt(max(0., b*b - c)) - b;
  return t > 0. ? cloudAt(normalize(v_body + u_sun * t)) : 0.;
}

void main() {
  vec3 radial = normalize(v_body);
  vec3 eye = viewRay(radial);
  float day = dot(radial, u_sun);
  float rim = 1. - max(0., dot(radial, eye));
  float noise = jitter();
  vec3 color;
#ifdef ATMOSPHERE
  // 边缘光随相机变化，只在实时渲染中使用。
  float facing = smoothstep(-0.6, 0.88, day);
  float haze = smoothstep(0.36, 0.64, rim) * (1. - smoothstep(0.67, 1., rim));
  float alpha = floor(haze * u_haze * (0.18 + 0.68 * facing) * 12. + 0.5 + noise) / 12.;
  if (alpha < 0.05) discard;
  fragColor = vec4(mix(u_air[1], u_air[0], 0.26 + 0.74 * facing), alpha);
#elif defined(CLOUDS)
  float cloud = cloudAt(radial);
  if (cloud <= 0.035) discard;
  float glow = floor(clamp(day * 0.96 + cloud * 0.25 + noise * 0.10, 0., 1.) * 4.) * 0.25;
  color = mix(u_clouds[1] * (0.56 + cloud * 0.30), u_clouds[0], glow);
  color = mix(color, u_air[0], u_haze * pow(rim, 3.) * 0.28);
  color *= 1. - ringShadow() * smoothstep(0., 0.3, day) * 0.54;
  float alpha = min(1., 0.25 + ceil(cloud * 4.) * 0.21);
  fragColor = vec4(color, alpha);
#else
  vec4 data = texture(u_atlas, v_map);
  float height = data.r - u_sea;
  float light = day;
  float shadow = max(cloudShadow(day), ringShadow());
#ifdef TERRAIN
  vec3 normal = slopeNormal(radial);
  if (u_relief == 0. && height < 0.) discard;
  float slope = dot(normal, u_sun) - day;
  light += 0.78 * slope;
  float h = height + noise * 0.012;
  color = h < 0.021 ? u_surface[2] : u_surface[3];
  if (h >= 0.066) color = mix(u_surface[3], u_surface[2], 0.28);
  if (h >= 0.115) color = mix(u_surface[3], u_surface[2], 0.62);
  if (h >= 0.165) color = mix(u_surface[2], vec3(1.), 0.77);
#else
  if (u_relief == 0. && height >= 0.) discard;
  float depth = -height + noise * 0.014;
  color = depth < 0.025 ? mix(u_surface[1], vec3(0.75, 1., 0.88), 0.49)
    : depth < 0.067 ? u_surface[1]
    : depth < 0.115 ? mix(u_surface[1], u_surface[0], 0.54)
    : depth < 0.17 ? mix(u_surface[1], u_surface[0], 0.78) : u_surface[0];
  float glint = pow(max(0., dot(reflect(-u_sun, radial), eye)), 17.);
  if (glint + noise * 0.43 > 0.72) color = mix(color, vec3(0.87, 1., 1.), 0.76);
#endif
  float lit = (0.12 + light * 0.88) * (1. - 0.64 * shadow);
  float level = floor(clamp(lit + noise * 0.105, 0., 1.) * 6.) / 6.;
  float night = 1. - smoothstep(-0.12, 0.20, day);
  color *= 0.36 + level * 0.96;
  color = mix(color, u_air[1] * 0.88, night * u_haze * 0.92);
  color = mix(color, u_air[0], u_haze * pow(rim, 3.) * smoothstep(-0.2, 0.78, day));
#ifdef TERRAIN
  if (u_density > 0. && day < 0.22 && height >= 0.003) {
    float port = data.g;
    if (port > mix(0.89, 0.16, u_density)) {
      vec3 lamp = port > mix(0.93, 0.42, u_density) ? u_lamps[0] : u_lamps[1];
      color = mix(color, lamp, 1. - smoothstep(0., 0.22, day));
    }
  }
#endif
  fragColor = vec4(color, 1.);
#endif
}
