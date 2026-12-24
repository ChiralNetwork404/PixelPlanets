// 暮潮星 (TwilightOcean) · 邻域感知像素着色、潮位夜灯、偏移云影与薄大气合成
// 经典画面直接读取半球地形。动态画面的地形随云层一起投影到屏幕像素。
//   1. 深蓝海沟 / 青绿浅海大陆架 / 1px 邻域拍岸浅滩 / 暖沙海岸 / 带坡面微浮雕的群岛高地
//   2. 穿过群岛的晨昏线（覆盖约 1/3 可见夜面）+ 4x4 Bayer 有序抖动 + OKLab 靛紫夜侧色相偏移
//   3. 受当前海平面与夜侧双重控制的港湾暖灯（涨潮淹没即灭，退潮原位恢复，含 1px 海湾微光倒影）
//   4. 沿恒星反方向清晰偏移的海陆云影，以及遮挡下方地形与夜灯的米白色气旋云墙
//   5. 向光球缘窄青边与夜侧球缘收暗，透明 PNG 四角严格保持 Alpha = 0

#include <celestial>

uniform sampler2D u_field;
uniform sampler2D u_clouds;
uniform float u_pixels;
uniform vec2 u_light;
uniform bool u_dither;

uniform bool u_show_surface;
uniform bool u_show_settlements;
uniform bool u_show_clouds;
uniform bool u_show_atmo;

uniform float u_sea_level;
uniform float u_settlement_density;
uniform float u_cloud_cover;
uniform float u_atmo_strength;

uniform vec3 u_surface_colors[4];    // 0:深海, 1:浅海, 2:沙岸, 3:高地
uniform vec3 u_settlement_colors[2]; // 0:主港暖灯, 1:零星灯火
uniform vec3 u_cloud_colors[2];      // 0:向光云墙, 1:暮夜暗云
uniform vec3 u_atmo_colors[2];       // 0:向光青缘, 1:夜侧深暮

float cloudThreshold(float cover) {
  return cover <= 0.001 ? 1.05 : mix(0.84, 0.34, clamp(cover, 0.0, 1.0));
}

vec4 terrain(ivec2 px) {
  if (u_living) return fetchField(u_clouds, px, u_pixels).gbra;
  return fetchField(u_field, px, u_pixels);
}

void main() {
  ivec2 px = pixelCoord(vUv, u_pixels);
  vec2 pUv = pixelCenterUv(vUv, u_pixels);
  float discDist = distance(pUv, vec2(0.5));
  if (discDist > 0.49999) {
    fragColor = vec4(0.0);
    return;
  }

  float bodyRadius = adaptiveBodyRadius(u_pixels, 1.5);
  vec3 nView;
  float radialRatio;
  bool onBody = intersectPlanetSphere(pUv, bodyRadius, nView, radialRatio);
  vec3 lightDir = starDirection3d(u_light);
  vec2 limbDir = normalize(pUv - vec2(0.5) + vec2(1e-6));
  // 正面入射时，云影位移与球缘的方向偏好一起收敛到零。
  float projected = length(lightDir.xy);
  vec2 sunScreenDir = lightDir.xy / max(projected, 1e-5) * smoothstep(0.0, 0.30, projected);
  float sunAlignment = clamp(dot(limbDir, sunScreenDir) * 0.5 + 0.5, 0.0, 1.0);
  float detail = u_living ? smoothstep(24.0, 160.0, u_pixels) * 0.48 : 1.0;
  float bayer = u_dither ? bayer4x4(px) * detail : 0.0;

  // --- 球外 1~1.5px 薄大气瑞利散射窄青边 ---
  if (!onBody) {
    if (!u_show_atmo || u_atmo_strength <= 0.001) {
      fragColor = vec4(0.0);
      return;
    }
    float outerSpan = max(0.5 - bodyRadius, 1.0 / u_pixels);
    float shellT = clamp((discDist - bodyRadius) / outerSpan, 0.0, 1.0);
    float dayArc = pow(sunAlignment, 1.55) * clamp(lightDir.z * 0.65 + 0.65, 0.25, 1.0);
    float haloAlpha = (1.0 - shellT * 0.70) * mix(0.12, 0.88, dayArc) * u_atmo_strength;
    if (haloAlpha < 0.08) {
      fragColor = vec4(0.0);
      return;
    }
    if (u_living) {
      dayArc = rampStep(dayArc, 4.0);
      haloAlpha = rampStep(haloAlpha, 8.0);
    }
    vec3 haloColor = mixOklab(u_atmo_colors[1], u_atmo_colors[0], clamp(dayArc * 1.18, 0.0, 1.0));
    fragColor = vec4(haloColor, clamp(haloAlpha, 0.0, 1.0));
    return;
  }

  vec4 center = terrain(px);
  vec4 fN = terrain(px + ivec2(0, -1));
  vec4 fS = terrain(px + ivec2(0, 1));
  vec4 fW = terrain(px + ivec2(-1, 0));
  vec4 fE = terrain(px + ivec2(1, 0));
  vec3 body = rotatePlanetBody(nView, u_rotation, AXIAL_TILT);

  float h = center.r;
  float harbor = center.g;
  float cloud = u_show_clouds ? fetchField(u_clouds, px, u_pixels).r : 0.0;
  float ndotl = dot(nView, lightDir);
  float cCutoff = cloudThreshold(u_cloud_cover);
  // 低强度下逐渐移除夜面和暗云的固定色调，保留默认强度下的配色。
  float tint = u_show_atmo ? smoothstep(0.0, 0.5, u_atmo_strength) : 0.0;
  vec3 nightInk = mix(u_surface_colors[0] * 0.35, u_atmo_colors[1], tint);

  vec3 outColor = vec3(0.0);
  float outAlpha = 0.0;

  // --- 1 & 2. 海陆分级、1px 邻域浅滩、高地浮雕与晨昏线（约 1/3 可见夜面） ---
  if (u_show_surface) {
    bool isLand = h >= u_sea_level;
    bool nLandN = fN.a > 0.0 && fN.r >= u_sea_level;
    bool nLandS = fS.a > 0.0 && fS.r >= u_sea_level;
    bool nLandW = fW.a > 0.0 && fW.r >= u_sea_level;
    bool nLandE = fE.a > 0.0 && fE.r >= u_sea_level;
    bool touchesLand = !isLand && (nLandN || nLandS || nLandW || nLandE);
    bool touchesSea = isLand && ((fN.a > 0.0 && !nLandN) || (fS.a > 0.0 && !nLandS) ||
                                 (fW.a > 0.0 && !nLandW) || (fE.a > 0.0 && !nLandE));

    vec3 albedo;
    float localLight = ndotl;

    if (!isLand) {
      float depth = u_sea_level - h;
      float shelfBand = 0.058;
      float trenchBand = 0.145;
      if (touchesLand && u_pixels >= 32.0) {
        // 环绕群岛的 1px 青翠拍岸浅滩亮边
        albedo = mixOklab(u_surface_colors[1], u_surface_colors[2], 0.25);
      } else if (depth < shelfBand + bayer * 0.018) {
        // 青绿大陆架浅海
        albedo = u_surface_colors[1];
      } else if (depth < trenchBand + bayer * 0.024) {
        // 远洋中深海
        albedo = mixOklab(u_surface_colors[1], u_surface_colors[0], 0.68);
      } else {
        // 深蓝海沟
        albedo = mixOklab(u_surface_colors[0], u_surface_colors[0] * 0.58, 0.55);
      }
      // 日下点附近洋面细碎像素波光（结合 Bayer 阈值打散为星点波光而非圆斑）
      vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
      float spec = pow(max(0.0, dot(nView, halfVec)), 30.0) * smoothstep(0.22, 0.60, ndotl);
      if (u_living) {
        if (!touchesLand && depth >= shelfBand) {
          // 中深海按大陆坡的深度分带。小画布保留连贯的大色块。
          float deep = depth < trenchBand ? 0.64 : 1.0;
          if (u_pixels >= 96.0 && depth >= 0.097 && depth < trenchBand) deep = 0.82;
          albedo = mix(u_surface_colors[1], u_surface_colors[0], deep);
          albedo += vec3(0.015, 0.048, 0.13) * deep;
        }
        float gleam = sunlight(body, depth, spec, u_pixels, touchesLand);
        float shine = rampStep(gleam * smoothstep(0.18, 0.72, ndotl), 5.0);
        if (shine > 0.0) albedo = mix(u_surface_colors[1], vec3(0.85, 1.0, 0.98), shine);
      } else if (spec + bayer * 0.38 > 0.79) {
        albedo = mixOklab(albedo, mixOklab(u_surface_colors[1], vec3(0.96, 0.99, 1.0), 0.62), 0.55);
      }
    } else {
      float alt = h - u_sea_level;
      float shoreBand = u_pixels < 32.0 ? 0.028 : 0.022;
      if (alt < shoreBand + bayer * 0.010 || (touchesSea && alt < shoreBand * 1.55 && u_pixels >= 40.0)) {
        albedo = u_surface_colors[2];
      } else if (alt < 0.110 + bayer * 0.020) {
        albedo = u_surface_colors[3];
      } else {
        albedo = mixOklab(u_surface_colors[3], u_surface_colors[2], 0.26);
      }
      // 离屏四邻域差分坡面浮雕阴影
      float dhx = (fE.a > 0.0 ? fE.r : h) - (fW.a > 0.0 ? fW.r : h);
      float dhy = (fS.a > 0.0 ? fS.r : h) - (fN.a > 0.0 ? fN.r : h);
      float slope = dot(vec2(-dhx, -dhy), lightDir.xy) * 2.5;
      if (u_living) {
        // 只在背光坡和峰顶增加明暗色块，保留沙岸边界。
        localLight += clamp(slope * 0.65, -0.14, 0.14);
        if (alt > 0.056 && slope < -0.05) albedo = mix(albedo, u_surface_colors[0], 0.36);
        if (alt > 0.13 && slope > 0.035) albedo = mix(albedo, u_surface_colors[2], 0.55);
      } else {
        localLight += clamp(slope, -0.16, 0.18);
      }
    }

    // 偏移云影：向恒星方向偏移读取云场，在日侧与晨昏受光面压暗一档（关闭云层时同步消失）
    bool inCloudShadow = false;
    if (u_show_clouds && u_cloud_cover > 0.001 && localLight > 0.04) {
      float shadowDist = max(2.0, round(u_pixels * 0.030));
      ivec2 shadowPx = px + ivec2(round(sunScreenDir * shadowDist));
      vec4 shadowSample = fetchField(u_clouds, shadowPx, u_pixels);
      if (shadowSample.a > 0.0 && shadowSample.r > cCutoff + 0.008) {
        inCloudShadow = true;
      }
    }

    // 将晨昏线锚定在 ndotl ≈ 0.20，使默认左上光照下约 1/3 球面落入饱满的靛紫夜侧
    float litScore = clamp((localLight - 0.02) / 0.88, 0.0, 1.0);
    if (inCloudShadow) litScore = max(0.05, litScore - 0.28);
    int tier = quantizeBand(litScore, 5, px, 0.16 * detail, u_dither);

    vec3 nightTint = albedo * 0.20;
    vec3 duskTint = albedo * 0.44;
    if (tint > 0.0) {
      nightTint = mix(nightTint, mixOklab(albedo * 0.22, u_atmo_colors[1], 0.52 + 0.36 * u_atmo_strength), tint);
      vec3 dusk = mixOklab(u_atmo_colors[1], vec3(0.58, 0.31, 0.60), 0.42);
      duskTint = mix(duskTint, mixOklab(albedo * 0.52, dusk, 0.46 * u_atmo_strength + 0.16), tint);
    }

    if (tier == 4) {
      outColor = mixOklab(albedo, vec3(0.96, 0.99, 1.0), isLand ? 0.07 : 0.12);
    } else if (tier == 3) {
      outColor = albedo;
    } else if (tier == 2) {
      outColor = mixOklab(duskTint, albedo, 0.56);
    } else if (tier == 1) {
      outColor = duskTint;
    } else {
      outColor = nightTint;
    }
    outAlpha = 1.0;

    // --- 3. 刚进入黑暗港湾即点亮的潮位联动聚落暖灯 ---
    // 晨昏线暗侧 (ndotl < 0.24) 且仍露出当前海平面 (h >= u_sea_level + 0.003) 的港口亮起暖灯
    if (u_show_settlements && u_settlement_density > 0.001 && ndotl < 0.24) {
      float nightDepth = 1.0 - smoothstep(0.04, 0.24, ndotl);
      float densityGate = mix(0.92, 0.20, clamp(u_settlement_density, 0.0, 1.0));
      float mainGate = mix(0.96, 0.48, clamp(u_settlement_density, 0.0, 1.0));

      if (isLand && h >= u_sea_level + 0.003 && harbor >= densityGate) {
        bool isMainHub = harbor >= mainGate;
        vec3 lampColor = isMainHub ? u_settlement_colors[0] : u_settlement_colors[1];
        float lampStrength = clamp(nightDepth * (isMainHub ? 1.0 : 0.88), 0.0, 1.0);
        outColor = u_living ? nightLight(outColor, nightInk, lampColor, lampStrength)
                            : mixOklab(outColor, lampColor, lampStrength);
      } else if (isLand && h >= u_sea_level + 0.003 && u_cities > 0.0) {
        float city = cityLights(body, h - u_sea_level, u_settlement_density, u_pixels);
        outColor = nightLight(outColor, nightInk, u_settlement_colors[1], city * nightDepth);
      } else if (!isLand && touchesLand && nightDepth > 0.35 && u_pixels >= 44.0) {
        // 紧贴未淹没主港口的 1px 夜侧海湾水面暖光映照
        float neighborPort = 0.0;
        if (nLandN && fN.r >= u_sea_level + 0.003) neighborPort = max(neighborPort, fN.g);
        if (nLandS && fS.r >= u_sea_level + 0.003) neighborPort = max(neighborPort, fS.g);
        if (nLandW && fW.r >= u_sea_level + 0.003) neighborPort = max(neighborPort, fW.g);
        if (nLandE && fE.r >= u_sea_level + 0.003) neighborPort = max(neighborPort, fE.g);
        if (neighborPort >= mainGate) {
          outColor = u_living ? nightLight(outColor, nightInk, u_settlement_colors[0], 0.30 * nightDepth)
                              : mixOklab(outColor, u_settlement_colors[0], 0.30 * nightDepth);
        }
      } else if (!isLand && !touchesLand && u_ships > 0.0) {
        float lamp = navigationLights(body, u_pixels);
        outColor = nightLight(outColor, nightInk, u_settlement_colors[0], lamp * nightDepth * sqrt(u_settlement_density));
      }
    }
  }

  // --- 4. 米白色气旋云墙合成（遮盖下方海陆、云影与港口夜灯） ---
  if (u_show_clouds && u_cloud_cover > 0.001 && cloud > cCutoff) {
    float thickness = clamp((cloud - cCutoff) / max(1.0 - cCutoff, 0.15), 0.0, 1.0);
    float cloudLit = clamp((ndotl - 0.02) / 0.86 + thickness * 0.20, 0.0, 1.0);
    float facing = dot(vec2(fW.b - fE.b, fN.b - fS.b), -sunScreenDir);
    if (u_living) {
      cloudLit += clamp(1.4 * facing, -0.17, 0.17);
    }
    int cTier = quantizeBand(cloudLit, 4, px, 0.17 * detail, u_dither);

    vec3 dayCloud = u_cloud_colors[0];
    vec3 midCloud = mixOklab(u_cloud_colors[1], u_cloud_colors[0], 0.68);
    vec3 duskCloud = u_cloud_colors[1];
    vec3 deepNightCloud = mix(u_cloud_colors[1] * 0.42,
      mixOklab(u_cloud_colors[1] * 0.46, u_atmo_colors[1], 0.55), tint);

    vec3 cloudColor = cTier == 3 ? dayCloud : (cTier == 2 ? midCloud : (cTier == 1 ? duskCloud : deepNightCloud));
    // 云顶迎光缘保留亮白，较薄的外臂和背光坡使用偏冷的中间色。
    if (u_living && cTier == 3) {
      float relief = thickness + 0.85 * facing;
      if (relief < 0.16) cloudColor = mix(dayCloud, midCloud, relief < 0.055 ? 0.85 : 0.44);
    }
    if (u_lightning > 0.0) {
      float flash = cloudFlash(nView.xy, 1.0 - smoothstep(-0.16, 0.15, ndotl), thickness, sunScreenDir);
      cloudColor = mix(cloudColor, vec3(0.75, 0.89, 1.0), rampStep(flash, 6.0));
    }
    float cloudOpacity = thickness > 0.12 || (u_living && outAlpha > 0.0) ? 1.0 : 0.80;
    outColor = outAlpha > 0.0 ? mix(outColor, cloudColor, cloudOpacity) : cloudColor;
    outAlpha = max(outAlpha, cloudOpacity);
  }

  // --- 5. 球内边缘菲涅尔薄大气青边与背光收暗 ---
  if (u_show_atmo && u_atmo_strength > 0.001) {
    float limb = 1.0 - nView.z;
    float fresnel = pow(clamp(limb, 0.0, 1.0), 2.8);
    float sunRim = smoothstep(-0.08, 0.65, ndotl) * mix(0.35, 1.0, sunAlignment);
    float nightRim = 1.0 - smoothstep(-0.45, 0.25, ndotl);

    if (outAlpha > 0.0) {
      float rimGlow = fresnel * sunRim * 0.75 * u_atmo_strength;
      if (rimGlow + bayer * 0.08 > 0.15) {
        float rim = clamp(rimGlow * 1.18, 0.0, 0.88);
        outColor = mixOklab(outColor, u_atmo_colors[0], u_living ? rampStep(rim, 4.0) : rim);
      }
      float darkEdge = fresnel * nightRim * 0.52 * u_atmo_strength;
      if (darkEdge > 0.08) {
        float dark = clamp(darkEdge, 0.0, 0.68);
        outColor = mixOklab(outColor, u_atmo_colors[1] * 0.58, u_living ? rampStep(dark, 4.0) : dark);
      }
    } else {
      float shellAlpha = fresnel * mix(0.22, 0.88, sunRim) * u_atmo_strength;
      if (shellAlpha > 0.06) {
        float haze = clamp(sunRim * 1.1, 0.0, 1.0);
        outColor = mixOklab(u_atmo_colors[1], u_atmo_colors[0], u_living ? rampStep(haze, 5.0) : haze);
        outAlpha = u_living ? rampStep(shellAlpha, 8.0) : clamp(shellAlpha, 0.0, 1.0);
      }
    }
  }

  if (u_aurora > 0.0) {
    vec4 arc = polarLights(body, 1.0 - smoothstep(-0.25, 0.23, ndotl), u_atmo_strength, u_pixels);
    if (arc.a > 0.0) {
      float alpha = arc.a + outAlpha * (1.0 - arc.a);
      vec3 base = outAlpha < 1.0 ? outColor : nightInk;
      outColor = mix(base, arc.rgb, arc.a / alpha);
      outAlpha = alpha;
    }
  }

  fragColor = vec4(outColor, outAlpha);
}
