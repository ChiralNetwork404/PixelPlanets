// 冰盖的几何数据留在屏幕分辨率的离屏纹理里。海水、冰崖与游鲸共用同一条岸线。
#include <celestial>

uniform float u_pixels;
uniform uint u_seed;
uniform float u_rotation;
uniform float u_breakup;

// 球面穿过三维 Voronoi 晶格。最近两块冰的距离差给出断层，晶格编号决定板面高差。
vec2 plates(vec3 p) {
  ivec3 cell = ivec3(floor(p));
  vec3 f = fract(p);
  float nearest = 8.0, second = 8.0, height = 0.0;
  for (int i = 0; i < 27; i++) {
    ivec3 d = ivec3(i % 3, (i / 3) % 3, i / 9) - 1;
    uvec3 h = pcg3d(uvec3(cell + d) ^ uvec3(u_seed));
    vec3 delta = vec3(d) + 0.14 + 0.72 * vec3(h & 65535u) / 65535.0 - f;
    float dist = dot(delta, delta);
    if (dist < nearest) {
      second = nearest;
      nearest = dist;
      height = float(h.x >> 16u) / 65535.0;
    } else {
      second = min(second, dist);
    }
  }
  return vec2(sqrt(second) - sqrt(nearest), height);
}

void main() {
  vec3 n;
  float radius;
  if (!intersectPlanetSphere(pixelCenterUv(vUv, u_pixels), BODY_RADIUS, n, radius)) {
    fragColor = vec4(0.0);
    return;
  }
  vec3 p = bodyPoint(n, u_rotation);
  vec3 offset = seedOffset3(u_seed, 23u);
  float broad = fbm3d(p * 2.7 + offset, 3, 2.1, 0.49, u_seed);
  float grain = fbm3d(p * 13.0 + offset, 3, 2.04, 0.5, u_seed + 13u);
  vec2 plate = plates(p * u_breakup + offset + (grain - 0.5) * 0.24);
  float ridges = ridgedFbm3d(p * vec3(4.5, 7.0, 5.0) + offset, 3, u_seed + 7u);
  float relief = 0.52 * plate.y + 0.28 * grain + 0.20 * ridges;

  // 两块极冰间留一条斜贯球面的深槽。中心深、两翼破碎，赤道的鲸道始终连通。
  float center = 0.125 * (p.x * p.x - 0.34) + 0.24 * p.x * p.z;
  float coast = abs(p.y - center) - 0.38 + 0.11 * p.x * p.x
              + (broad - 0.5) * 0.66 + (plate.y - 0.5) * 0.18 + (grain - 0.5) * 0.13;
  coast = min(coast, abs(p.y) * 1.55 - 0.39 + 0.16 * abs(p.x));
  // R 距冰岸的有符号距离，G 隆起，B 冰缝，A 积雪与水下浅脊的纹理。
  fragColor = vec4(clamp(0.5 + coast, 0.0, 1.0), relief, plate.x,
                   0.42 * broad + 0.36 * ridges + 0.22 * grain);
}
