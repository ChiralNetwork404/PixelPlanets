# PixelPlanets 开发交接

更新于 2026-12-23，已验证的代码版本为 [`1d9cb87`](https://github.com/ChiralNetwork404/PixelPlanets/commit/1d9cb870c5072c92a6e3d0e0a7afd7dbd643b3ca)。本文面向接手本仓库的 AI 和开发者。

**当前优先级是做出一颗有辨识度的复杂行星。** 网页目前只有「无大气层行星」。下面的「暮潮星」是设计提案，名称、视觉和参数都可以调整，尚未写入运行代码。用户希望先看到方案，再开始制作。素材导出扩展和专项优化暂缓，遇到阻碍新星球实现的具体问题再改系统。

## 接手时先确认什么

| 项目 | 当前情况 |
| --- | --- |
| 工作仓库 | [ChiralNetwork404/PixelPlanets](https://github.com/ChiralNetwork404/PixelPlanets)，默认分支 `main`，推送目标为 `origin` |
| 原版基线 | 直接 Fork 自 [Deep-Fold/PixelPlanets](https://github.com/Deep-Fold/PixelPlanets/tree/8ec6ee305527946ae415f4e7875587c974add273)。已有本地副本将它命名为 `upstream`，新克隆可能只有 `origin` |
| 两个入口 | 根目录的 [project.godot](project.godot) 用 Godot 4.2.1 打开，保留 12 种预设。网页代码和 npm 命令都在 [web/](web/) 下 |
| 已弃用的路线 | 早期参考过 Timur310 版，仓库已重新从 Deep-Fold 建立。旧 `master`、`dat.gui`、`out.js`、旧版新增行星及部署说明均不适用于当前分支 |
| 发布状态 | [GitHub Actions](.github/workflows/check-web.yml) 运行构建和测试。写本文时 GitHub Pages 未开启，本地预览地址只在本机服务运行期间有效 |

在仓库根目录检查分支、工作区和最近提交，保留现有未提交改动。若当前提交更新，请以实际代码和用户最新指示为准。

```sh
git status --short --branch
git log -5 --oneline
git remote -v
cd web
npm ci
npm test
npm run dev
```

建议使用 Node.js 24。浏览器需支持 WebGL 2。开发地址以 Vite 输出为准，生产包预览用 `npm run preview`。网页运行依赖只有 Three.js r188，构建使用 TypeScript 和 Vite，具体版本见 [package.json](web/package.json)。Godot 可以独立运行。

## 已经完成的操作

1. **保留原版。** 在 [`8ec6ee3`](https://github.com/Deep-Fold/PixelPlanets/commit/8ec6ee305527946ae415f4e7875587c974add273) 上开始工作。已核对 `Planets/`、`GUI/`、`addons/`、`project.godot` 和 [MIT 许可](LICENSE) 与基线一致。网页通过 `web/.gdignore` 与 Godot 编辑器隔离。
2. **跑通一颗星球。** [`83c4f45`](https://github.com/ChiralNetwork404/PixelPlanets/commit/83c4f45d44960384c32ebb658fa07e51fe79f36a) 建立构建流程。直接读取原版场景和两个外部着色器，在 Three.js 中合成地表和陨石坑。加入透明 PNG、暂停绘制、GPU 资源释放、Godot 参考图和浏览器测试。
3. **完成单星编辑器。** [`1d9cb87`](https://github.com/ChiralNetwork404/PixelPlanets/commit/1d9cb870c5072c92a6e3d0e0a7afd7dbd643b3ca) 加入旋转、光照、图层参数、五色编辑、随机及恢复配色、HEX 文本交换、最多 60 步撤销重做和 JSON 配方。导入成功后暂停在保存的帧，校验失败则保留原画面。用 [sunset.json](web/docs/sunset.json) 可复现 [README 预览](web/docs/preview.png)。

### 从哪里读代码

| 要解决的问题 | 入口和容易忽略的约束 |
| --- | --- |
| 原版算法和参数从哪里来 | [NoAtmosphere.tscn](Planets/NoAtmosphere/NoAtmosphere.tscn) 定义材质和绘制顺序，[NoAtmosphere.gd](Planets/NoAtmosphere/NoAtmosphere.gd) 定义种子、动画和配色行为。[Vite 插件](web/vite.config.ts) 固定读取这一个场景，[转换器](web/build/godot.ts) 仅处理当前用到的 Godot 语法，不执行 GDScript |
| 如何绘制 | [planet.ts](web/src/planet.ts) 用正交相机和共享平面按层绘制。顶点阶段已经翻转 Y，左上角是光照原点。画布按素材像素绘制，CSS 放大预览。星空和页面光晕不会进入 PNG |
| 谁管理参数 | [state.ts](web/src/state.ts) 从场景生成默认值、可编辑范围和历史快照。[controls.ts](web/src/controls.ts) 绑定面板，[main.ts](web/src/main.ts) 处理帧调度、拖动和 WebGL 恢复。一次拖动记作一步，动画本身不写历史 |
| 怎么复现 | [recipe.ts](web/src/recipe.ts) 严格校验版本、预设、层名、参数范围和色位数量。[files.ts](web/src/files.ts) 负责本地文件及 HEX 交换，[palette.ts](web/src/palette.ts) 按地表三色、陨石坑两色处理。种子不能代替完整配方 |

## 下一颗星球提案 · 暮潮星

暂用内部标识 `TwilightOcean`。它是一颗潮汐锁定的海洋行星，同一面长期朝向恒星。**最重要的画面是一条穿过群岛的晨昏线。** 日侧能看见青绿浅海、深蓝海沟和米白色云墙，夜侧沉入靛紫色，暖灯沿刚进入黑暗的港湾断续排列。先让人从 100 × 100 的静帧读出海岸、光源方向和聚落，再加运动。

最能说明设计是否成立的操作是**升高海平面**。低洼半岛应断成岛链，原来被淹没的灯随之熄灭。云团经过海岸时，地表先出现偏移的云影，云本身再盖住灯光。几个效果依赖同一张地形和同一片云，用户改变一个参数就能看出联系。

### 建议的画面生成顺序

| 顺序 | 做法 | 第一版检查点 |
| --- | --- | --- |
| 1. 海陆 | 在像素网格上由圆盘坐标求可见半球法线，用球面三维坐标采样连续高度。用海平面和近岸高度差划分深海、浅海、沙岸与高地 | 固定种子时海岸稳定，改变视角后大陆能绕到背面，跨经线无裂缝 |
| 2. 昼夜 | 在行星坐标中计算表面法线与恒星方向的点积，分级着色。旋转改变观察经度，地形与晨昏线一起转。拖动光照可重新设定恒星直射方向 | 静置时大陆与日夜边界相对固定。调光不重新生成地形 |
| 3. 聚落 | 用固定种子和基准海平面选出沿岸港口。再按当前水位和日照筛选，只让夜侧、仍露出水面的港口亮灯。用零星单像素灯衬托两三像素的港口群 | 涨潮时被淹的灯熄灭，退潮后在原位恢复。降低聚落密度不影响海岸 |
| 4. 云与云影 | 云带用独立相位缓慢移动。沿光照方向偏移采样同一云场，在受光面压暗一档，最后合成云层 | 关闭云时影子一起消失。暂停时云、影、灯都能复现 |
| 5. 薄大气 | 预留球缘像素，在向光侧画窄青边，背光侧收暗。低分辨率时减少细节 | 光边来自着色器，透明 PNG 四角仍为空，12 px 下能识别主轮廓 |

首批建议开放海平面、陆块尺度、云量、风速、聚落密度和大气强度。保持现有中文面板。首张构图可从 **160 px、种子 731、光源偏左上、可见夜面约三分之一** 开始试画，这些是待验证的美术建议。

## 只为新星球改动必要的系统

1. **保留旧路径，增加第二个预设。** 旧星继续使用 `virtual:planet`。新星建议在 `web/src/presets/` 以原生 GLSL 和预设配置接入，经 Vite 的 `?raw` 引入。可参考原版 [海陆](Planets/LandMasses/PlanetLandmass.gdshader)、[云](Planets/LandMasses/Clouds.gdshader)和[河流](Planets/Rivers/LandRivers.gdshader)的分色方法。先复用正交平面，不必先写完整 Godot 解释器。
2. **让显示开关与绘制方式分开。** 目前一层对应一个同名 Mesh。新星建议先在一个片元着色器中共用高度、岸线和昼夜计算，面板保留地表、聚落、云、大气开关。明确隐藏地表时灯与云影也隐藏，关闭云时云影也关闭。若实测需要独立材质再拆分。
3. **按预设决定时间、种子和色位。** 旧星保留 `(seed % 1000) / 100`、50 秒循环及原版五色规则。新星用完整种子分别确定地形、云和聚落，时间只驱动天气等动态效果。用连续的循环相位避免回绕跳帧。将图层标签、参数范围、调色规则与页面标题移到预设配置，检查 [index.html](web/index.html) 及 HEX 提示中的旧星名称。
4. **先验证配方，再切换场景。** 保持第 1 版 `NoAtmosphere` 配方可读。新星按自己的预设标识、层名和参数校验。目标资源准备成功后再切换，释放旧材质和事件绑定，隔离两颗星的历史。未知预设、缺字段或损坏的配方不能清空当前作品。

### 建议分三次交付

- [ ] **先看静帧。** 做可切换的第二个预设，先实现海陆、晨昏线和沿岸灯。给出同一种子下两档海平面的并排预览。关灯、调光、换种子应各自只影响预期部分。
- [ ] **再看运动。** 加入云、云影与大气。检查同一视角下地形不漂移、云影同步、播放跨越循环边界无跳变，并看 12、100、160、256 px 下的轮廓与透明边缘。
- [ ] **补齐编辑功能并回归测试。** 新星应支持图层、调色、撤销、暂停、PNG 及配方往返。反复切换两颗星没有重复事件、双倍动画或持续增加的 GPU 资源。为原创星保留独立的网页参考图和示例配方，明确标注来源。

暂缓 GIF、序列图、批量导出、其余 11 种预设的批量移植和通用性能重构。若新星出现明显卡顿或资源累积，先记录复现条件，针对具体问题改进。

## 如何判定交接成功

在 `web/` 目录运行 `npm test`，再执行下面的浏览器测试。它使用刚构建的生产包，自行启动临时服务，无需常驻开发服务器。

```sh
npx playwright install chromium
npm run test:browser
```

已安装 Chrome 的 Windows 环境也可在 PowerShell 中设置 `$env:BROWSER_CHANNEL = 'chrome'`，直接执行 `npm run test:browser`。

- **基线版本 `1d9cb87` 已通过 17 项单元测试、类型检查、构建和浏览器测试。** 本机 Chrome 输出的[默认帧](web/tests/no-atmosphere.png)和[编辑帧](web/tests/no-atmosphere-edited.png)各有 10,000 个像素，与相应的 Godot 参考图逐像素一致。另见[该版本的 CI 记录](https://github.com/ChiralNetwork404/PixelPlanets/actions/runs/51347714461)。
- **修改后先检查旧星。** 透明通道完全一致，任一 RGB 通道误差超过 1 的可见像素不超过全图 1%。旧配方能加载，编辑后非零时刻的配方能还原同一帧，WebGL 恢复后保持画面。测试截图在 `web/test-results/`。参考图的重建条件见 [ROADMAP.zh-CN.md](ROADMAP.zh-CN.md)。
- **交付时记录进度。** 功能变动同步更新 [README](README.md)、[更新记录](CHANGELOG.zh-CN.md)及本文的进度。推送后核对远端提交和 [Actions](https://github.com/ChiralNetwork404/PixelPlanets/actions) 结果，把实际完成项、未解决的问题和下一步记录清楚。
