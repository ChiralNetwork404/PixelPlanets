# PixelPlanets · 像素行星

**[打开在线编辑器](https://chiralnetwork404.github.io/PixelPlanets/)**　·　[构建与发布记录](https://github.com/ChiralNetwork404/PixelPlanets/actions/workflows/check-web.yml)

在支持 WebGL 2 的浏览器中生成像素行星。三颗星均支持像素 2D，前两颗也可切换到模型 3D，两种视图共享种子、图层和配色。渲染、配方读写、透明 PNG 和静态 GLB 导出均在本地浏览器完成。

根目录保留 [Deep-Fold 的 Godot 原版](https://github.com/Deep-Fold/PixelPlanets/tree/8ec6ee305527946ae415f4e7875587c974add273)。`web/` 下的 Three.js 编辑器有三颗行星。

- **无大气层行星（`NoAtmosphere`）** 在构建时读取原版 Godot 场景和外部着色器，并用 Godot 4.2.1 参考图做回归对照。
- **暮潮星（`TwilightOcean`）** 是原创的海洋群岛行星。升高海平面可以淹没港湾、熄灭灯火，降低海平面后灯火在原位恢复。云层移动时会投下阴影，球缘可见一层薄大气。
- **鲸眠星（`Whalefall`）** 是一颗覆盖着浮冰的海洋星球。鲸尾掠过时，浮游生物沿鲸道亮起。巨鲸在球缘换气，冰晶落入海中后，波纹向外扩散。

[![暮潮星编辑器预览](web/docs/preview.png)](https://chiralnetwork404.github.io/PixelPlanets/)

## 鲸眠星 · 60 秒冰海循环

选「鲸眠星」或导入[鲸游配方](web/docs/whalefall.json)。初次进入和重置都从第 23 秒开始。点击画布顶部的时间点会暂停，按播放可以从该处继续。

| 静海 · 0 秒 | 鲸游 · 23 秒 | 喷息 · 32.5 秒 | 下潜 · 38 秒 |
| :---: | :---: | :---: | :---: |
| ![静海](web/docs/whalefall-quiet.png) | ![鲸游](web/tests/whalefall.png) | ![喷息](web/docs/whalefall-spout.png) | ![下潜](web/docs/whalefall-dive.png) |

- **看鲸**　在「参数」中把旋转角调到 0°。停在鲸游帧试着转到 180°，巨鲸会游到背面。改变光照可以观察鲸背和冰崖受光面的变化。
- **调节冰海**　在「图层」中改变水深、冰盖范围、冰板密度、鲸身尺度和冰雾浓度。「配色」提供 12 个色位，导出的 PNG 保留球外喷息和透明背景。
- **控制运动**　在「动态」中分别调整波光、浮冰、鲸游、荧光、喷息和冰雾。关闭鲸游会固定鲸身姿态并停用荧光和喷息，隐藏巨鲸图层可单独观赏冰海。低于 32 px 时隐藏巨鲸，低于 48 px 时隐藏漂移浮冰。
- **离线体验**　在 `web/` 下执行 `node build/offline.mjs --whalefall`，用支持 WebGL 2 的浏览器打开生成的 `test-results/PixelPlanets-Whalefall.html`。

## 暮潮星 2D 动态生态

选「暮潮星」并打开「动态」。默认每 60 秒自转一圈，云带随纬度漂移，夜侧的港灯、船灯和极光随之显现。拖动预览底部的时间轴会暂停在指定帧。可用[动态示例配方](web/docs/twilight-motion.json)从头体验。

- 设为原速时，第 7.5 秒达到第一次涨潮峰值，22.5 秒落到低潮。关掉自转能更清楚地看见同一片海岸怎样进退。
- 第 9 秒附近可看到夜云内部的闪电。关闭云层会同时隐藏气旋、闪电和云影。关掉聚落会隐藏港灯、内陆灯带和船灯。低于 48 px 时，内陆灯带和船灯自动隐藏。
- 八项效果都有独立开关和滑块。关闭「动态生态」恢复经典画面，重新开启后保留之前的调节值。系统开启减少动态效果时初始画面暂停。
- 预览左下角可切换星云、纯色、透明棋盘。棋盘在空间足够且浏览器支持 CSS `round()` 时按整数倍展示。背景只影响预览，不写入 PNG 或配方。

## 观察三维行星

选择「无大气层行星」或「暮潮星」，点预览区顶部的「模型 3D」，再打开右侧「视角」。也可以直接导入[带星环的暮潮星配方](web/docs/twilight-model.json)。拖动观察岛屿转到背面时的遮挡，把「地形起伏」调到零再调高，观察山脉如何改变球缘。无大气层行星的三维版使用球面陨石坑和凸起的坑缘，原 Godot 参考效果保留在 2D 模式。

![开启星环的暮潮星三维编辑器](web/docs/model-preview.png)

| 操作 | 鼠标、触屏与键盘 |
|---|---|
| 环绕 | 拖动画布，或聚焦画布后用方向键。方位角可连续转过 360°，俯仰角可到达两个极点。参数页的旋转角控制星球自转。 |
| 缩放 | 滚轮、双指、预览区的加减按钮或键盘加减键，范围为 50% 到 350%。点击缩放百分比、按 Home 或点「复位视角」回到全景。 |
| 调光 | 点「调光」再拖动，或按住 Shift 拖动。光照位置以屏幕为参照，环绕后仍可直接调整向光面。 |
| 星环 | 在「视角」页打开星环并调整倾角。开启后自动拉远相机，环与地表相互遮挡和投影。 |
| 保存 | PNG 保留当前视角与缩放，放大时可截取局部。GLB 输出完整静态模型，包含位移网格和当帧可见层的烘焙配色、光照、云层与星环。随视角变化的大气光晕和动画不写入 GLB。继续编辑、播放或还原原视角请保存 JSON。 |

## 本地开发

接手开发请先读 [AGENTS.md](AGENTS.md)。

使用 Node.js 24 和支持 WebGL 2 的浏览器。在仓库根目录执行

```sh
cd web
npm ci
npm run dev
```

如果需要离线使用，可在 `web/` 下执行 `node build/offline.mjs`，用浏览器打开生成的 `test-results/PixelPlanets-3D.html`。执行 `node build/offline.mjs --twilight` 可生成直接打开暮潮星动态面板的 `test-results/PixelPlanets-Twilight.html`。离线版内嵌脚本、样式、星云背景、字体和图标，不会修改发布目录。

打开终端输出的本地地址。编辑面板顶部可随时切换三个预设。点顶部「导入配方」可选择仓库内的 [web/docs/sunset.json](web/docs/sunset.json)（无大气层暖色示例）或 [web/docs/twilight-ocean.json](web/docs/twilight-ocean.json)（暮潮星示例），编辑器会先校验目标预设再自动切星并停在保存的那一帧，点击「播放」可继续动画。

## 编辑一颗行星

| 面板 | 操作 |
| --- | --- |
| 参数 | 顶部切换天体预设；设置种子、分辨率（2D 为 12 至 256 px，3D 为 12 至 512 px）、0 至 360° 旋转角、动画速度与抖动。在 2D 模式或 3D 调光工具下，拖动行星、按方向键或输入 X、Y 百分比调整光照，左上角为原点。 |
| 图层 | 按当前预设独立显示或隐藏逻辑图层（例如暮潮星的地表、聚落、云层、大气；隐藏地表时聚落灯与云影同步隐藏，关闭云层时云影一并消失）。展开图层可调节海平面、陆块尺度、聚落密度、云量、风速等专属参数。地表关闭时暂时禁用聚落并保留原设置。没有可播放的效果且云层关闭、云量或风速为零时，暮潮星自动停止连续绘制。大气强度为零与关闭大气效果相同。 |
| 配色 | 每个色位均标注语义角色（如深海、浅海、沙岸、高地、主港暖灯等）。点击色块打开取色器，或输入六位 HEX 色值。支持按预设美术规律随机配色、仅恢复颜色和批量导入导出。 |

手动输入数字或色值后按回车或移开焦点确认。切换模式也可撤销。回到 2D 时分辨率最高为 256 px，未改动分辨率就切回 3D 会恢复之前的高清尺寸。每颗星独立维护各自的编辑状态与最多 60 步撤销 / 重做历史（`Ctrl / ⌘ + Z` 和 `Ctrl / ⌘ + Shift + Z`），切换星球不会丢失之前的编辑进度。连续拖动算一步。

- **保存 PNG** 只导出透明背景上的行星，图片边长与像素分辨率一致。没有有效图层时不能保存，完全透明的帧也会被拦截。
- **保存配方** 将预设标识、种子、角度、光照、播放速度、动画时间、各层参数、可见性和配色写入本地 JSON（上限 64 KiB）。经典像素配方使用第 1 版，模型配方使用第 2 版。带动态设置的暮潮星和鲸眠星使用第 3 版，包含效果开关和数值。导入第 1 版暮潮星配方会还原经典画面。导入跨预设配方时先完成全量校验，成功绘制首帧后才切换到对应天体。校验或着色器编译失败时保留当前画面和历史。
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

- `npm test` 执行 35 项单元测试（覆盖 Godot 场景转换、GLSL 3 天体核心库展开、多通道离屏拓扑校验、双星会话隔离与跨预设配方校验）、TypeScript 严格类型检查并构建到 `web/dist/`。运行 `npm run preview` 可预览生产包。
- 本机已安装 Chrome 时可跳过 Chromium 下载。PowerShell 中先设置 `$env:BROWSER_CHANNEL = 'chrome'` 再运行浏览器测试。
- 浏览器测试将「无大气层行星」导出的透明 PNG 与 Godot 的[默认画面](web/tests/no-atmosphere.png)和[编辑画面](web/tests/no-atmosphere-edited.png)逐像素比较，将「暮潮星」与[经典参考帧](web/tests/twilight-ocean.png)和[动态参考帧](web/tests/twilight-motion.png)对照，并检查潮位与灯光、光照经过球心、60 秒循环相邻帧、12～256 px 透明轮廓、静态停绘、编译失败回退、三颗星的 WebGL 上下文恢复及窄屏布局。连续往返切星 10 次后检查几何体、纹理和程序计数。截图保存在 `web/test-results/`。
- [鲸眠星浏览器测试](web/tests/whalefall.mjs) 对照[鲸游参考帧](web/tests/whalefall.png)，检查六个动态开关、球缘喷息、背面遮挡、循环首尾、分辨率切换、地形缓存及跨星导入。
- [三维浏览器测试](web/tests/model.mjs) 检查着色器失败回退、环绕撤销、地形改变轮廓、海平面和港灯、星环、缓存、视角配方、跨模式恢复与资源计数。直接解析下载的 GLB 文件，确认存在真实顶点位移和内嵌 PNG 纹理。
- 图像对照允许 RGB 任一通道误差大于 1 的可见像素不超过全图的 1%。旧星透明度必须一致，新星的透明边界必须一致，半透明区域的 Alpha 值允许相差 1。

## GitHub Pages 发布

[GitHub Actions](.github/workflows/check-web.yml) 在推送到 `main` 或向其提交合并请求时运行检查。只有 `main` 的推送或手动运行通过检查后，才将已验证的 `web/dist/` 发布到 GitHub Pages。合并请求只做检查。仓库 Pages 的构建来源选择 GitHub Actions。

Vite 使用相对资源路径，支持 `/PixelPlanets/` 子目录。静态构建包含 [许可与字体署名](https://chiralnetwork404.github.io/PixelPlanets/licenses.txt)。

## 项目结构与后续计划

[场景转换](web/build/godot.ts) 在构建时编译 [NoAtmosphere.tscn](Planets/NoAtmosphere/NoAtmosphere.tscn)；[预设目录](web/src/presets/) 统一定义预设契约，包含 [GLSL 3 天体公共库](web/src/presets/glsl/celestial.glsl)（`pcg3d` 整数哈希、三维域扭曲噪声、解析球体求交、4×4 Bayer 抖动与 OKLab 插值）以及「暮潮星」的[静态地形与港口](web/src/presets/glsl/twilight-field.glsl)、[动态天气与地表投影](web/src/presets/glsl/twilight-clouds.glsl)、[海浪、灯光与极光](web/src/presets/glsl/twilight-life.glsl)和[邻域合成](web/src/presets/glsl/twilight-composite.glsl)。[渲染器](web/src/planet.ts) 在同一 `WebGLRenderer` 上支持传统叠层、离屏多通道与[透视网格](web/src/model/globe.ts)三条路径，[会话状态](web/src/state.ts)、[面板控件](web/src/controls.ts)、[配色](web/src/palette.ts)与[跨星配方校验](web/src/recipe.ts)均可独立测试。浏览器运行依赖只有 Three.js。

详见 [开发计划与验收方法](ROADMAP.zh-CN.md) 和 [更新记录](CHANGELOG.zh-CN.md)。

## 来源与许可

保留 Deep-Fold 的 [MIT 许可](LICENSE) 及插件许可。原作者列出的其他移植项目包括 [MonoGame](https://github.com/EnthusiastGuy/MonoGame-Pixel-Planets)、[Unity（Hmc）](https://github.com/hmcGit/UniPixelPlanet)、[Unity（Marcus-garvey）](https://github.com/marcus-garvey/UniPixelPlanet)、[Defold](https://github.com/selimanac/defold-pixel-planets) 和 [JavaScript（Timur310）](https://github.com/Timur310/PixelPlanets)。
