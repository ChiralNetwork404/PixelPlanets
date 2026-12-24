# PixelPlanets · 像素行星

**[打开在线编辑器](https://chiralnetwork404.github.io/PixelPlanets/)**　·　[构建与发布记录](https://github.com/ChiralNetwork404/PixelPlanets/actions/workflows/check-web.yml)

在支持 WebGL 2 的浏览器中拖动行星调整光照，切换图层、配色，导出透明 PNG 或 JSON 配方。图像渲染和配方读写都在本地浏览器完成。

根目录保留 [Deep-Fold 的 Godot 原版](https://github.com/Deep-Fold/PixelPlanets/tree/8ec6ee305527946ae415f4e7875587c974add273)。`web/` 下的 Three.js 编辑器有两颗行星。

- **无大气层行星（`NoAtmosphere`）** 在构建时读取原版 Godot 场景和外部着色器，并用 Godot 4.2.1 参考图做回归对照。
- **暮潮星（`TwilightOcean`）** 是原创的海洋群岛行星。升高海平面可以淹没港湾、熄灭灯火，降低海平面后灯火在原位恢复。云层移动时会投下阴影，球缘可见一层薄大气。

[![暮潮星编辑器预览](web/docs/preview.png)](https://chiralnetwork404.github.io/PixelPlanets/)

## 本地开发

接手开发请先读 [AGENTS.md](AGENTS.md)。

使用 Node.js 24 和支持 WebGL 2 的浏览器。在仓库根目录执行

```sh
cd web
npm ci
npm run dev
```

打开终端输出的本地地址。编辑面板顶部可随时切换「无大气层行星」与「暮潮星」；点顶部「导入配方」可选择仓库内的 [web/docs/sunset.json](web/docs/sunset.json)（无大气层暖色示例）或 [web/docs/twilight-ocean.json](web/docs/twilight-ocean.json)（暮潮星示例），编辑器会先校验目标预设再自动切星并停在保存的那一帧，点击「播放」可继续动画。

## 编辑一颗行星

| 面板 | 操作 |
| --- | --- |
| 参数 | 顶部切换天体预设；设置种子、12 至 256 px 分辨率、0 至 360° 旋转角、动画速度与抖动。拖动行星、在画布上按方向键或输入 X、Y 百分比调整光照，左上角为原点。 |
| 图层 | 按当前预设独立显示或隐藏逻辑图层（例如暮潮星的地表、聚落、云层、大气；隐藏地表时聚落灯与云影同步隐藏，关闭云层时云影一并消失）。展开图层可调节海平面、陆块尺度、聚落密度、云量、风速等专属参数。地表关闭时暂时禁用聚落并保留原设置。关云、云量或风速为零时，暮潮星自动停止连续绘制。大气强度为零与关闭大气效果相同。 |
| 配色 | 每个色位均标注语义角色（如深海、浅海、沙岸、高地、主港暖灯等）。点击色块打开取色器，或输入六位 HEX 色值。支持按预设美术规律随机配色、仅恢复颜色和批量导入导出。 |

手动输入数字或色值后按回车或移开焦点确认。每颗星独立维护各自的编辑状态与最多 60 步撤销 / 重做历史（`Ctrl / ⌘ + Z` 和 `Ctrl / ⌘ + Shift + Z`），切换星球不会丢失之前的编辑进度。连续拖动算一步。

- **保存 PNG** 只导出透明背景上的行星，图片边长与像素分辨率一致。没有有效图层时不能保存，完全透明的帧也会被拦截。
- **保存配方** 将预设标识、种子、角度、光照、播放速度、动画时间、各层参数、可见性和配色写入本地 JSON（上限 64 KiB）。导入跨预设配方时先完成全量校验，成功绘制首帧后才切换到对应天体。校验或着色器编译失败时保留当前画面和历史。
- **导入 / 导出 HEX** 接受每行一个色值，也可用空格或逗号分隔，颜色总数与顺序随当前激活预设自动适配。

## 运行 Godot 原版

使用 Godot 4.2.1 导入根目录的 [project.godot](project.godot)，运行 [GUI/GUI.tscn](GUI/GUI.tscn)。Godot 保留 12 种预设，无需安装 Node.js。也可体验 [Deep-Fold 的网页版](https://deep-fold.itch.io/pixel-planet-generator)，原版场景和着色器位于 [Planets](Planets/)。

## 构建与验证

在 `web/` 下执行

```sh
npm test
npx playwright install chromium
npm run test:browser
```

- `npm test` 执行 24 项单元测试（覆盖 Godot 场景转换、GLSL 3 天体核心库展开、多通道离屏拓扑校验、双星会话隔离与跨预设配方校验）、TypeScript 严格类型检查并构建到 `web/dist/`。运行 `npm run preview` 可预览生产包。
- 本机已安装 Chrome 时可跳过 Chromium 下载。PowerShell 中先设置 `$env:BROWSER_CHANNEL = 'chrome'` 再运行浏览器测试。
- 浏览器测试将「无大气层行星」导出的透明 PNG 与 Godot 的[默认画面](web/tests/no-atmosphere.png)和[编辑画面](web/tests/no-atmosphere-edited.png)逐像素比较，将「暮潮星」与[网页参考帧](web/tests/twilight-ocean.png)对照，并检查潮位与灯光、光照经过球心、60 秒循环相邻帧、12～256 px 透明轮廓、静态停绘、编译失败回退、两颗星的 WebGL 上下文恢复及窄屏布局。连续往返切星 10 次后检查几何体、纹理和程序计数。截图保存在 `web/test-results/`。
- 图像对照允许 RGB 任一通道误差大于 1 的可见像素不超过全图的 1%。旧星透明度必须一致，新星的透明边界必须一致，半透明区域的 Alpha 值允许相差 1。

## GitHub Pages 发布

[GitHub Actions](.github/workflows/check-web.yml) 在推送到 `main` 或向其提交合并请求时运行检查。只有 `main` 的推送或手动运行通过检查后，才将已验证的 `web/dist/` 发布到 GitHub Pages。合并请求只做检查。仓库 Pages 的构建来源选择 GitHub Actions。

Vite 使用相对资源路径，支持 `/PixelPlanets/` 子目录。静态构建包含 [许可与字体署名](https://chiralnetwork404.github.io/PixelPlanets/licenses.txt)。

## 项目结构与后续计划

[场景转换](web/build/godot.ts) 在构建时编译 [NoAtmosphere.tscn](Planets/NoAtmosphere/NoAtmosphere.tscn)；[预设目录](web/src/presets/) 统一定义预设契约，包含 [GLSL 3 天体公共库](web/src/presets/glsl/celestial.glsl)（`pcg3d` 整数哈希、三维域扭曲噪声、解析球体求交、4×4 Bayer 抖动与 OKLab 插值）以及「暮潮星」的[静态地形与港口](web/src/presets/glsl/twilight-field.glsl)、[动态天气](web/src/presets/glsl/twilight-clouds.glsl)和[邻域合成](web/src/presets/glsl/twilight-composite.glsl)。[渲染器](web/src/planet.ts) 在单一 `WebGLRenderer` 上同时支持传统叠层与离屏多通道（Multi-Pass FBO）管线，[会话状态](web/src/state.ts)、[面板控件](web/src/controls.ts)、[配色](web/src/palette.ts)与[跨星配方校验](web/src/recipe.ts)均可独立测试。浏览器运行依赖只有 Three.js。

详见 [开发计划与验收方法](ROADMAP.zh-CN.md) 和 [更新记录](CHANGELOG.zh-CN.md)。

## 来源与许可

保留 Deep-Fold 的 [MIT 许可](LICENSE) 及插件许可。原作者列出的其他移植项目包括 [MonoGame](https://github.com/EnthusiastGuy/MonoGame-Pixel-Planets)、[Unity（Hmc）](https://github.com/hmcGit/UniPixelPlanet)、[Unity（Marcus-garvey）](https://github.com/marcus-garvey/UniPixelPlanet)、[Defold](https://github.com/selimanac/defold-pixel-planets) 和 [JavaScript（Timur310）](https://github.com/Timur310/PixelPlanets)。
