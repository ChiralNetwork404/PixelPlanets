# PixelPlanets · 像素行星

本仓库基于 [Deep-Fold 的 Godot 原版](https://github.com/Deep-Fold/PixelPlanets/tree/8ec6ee305527946ae415f4e7875587c974add273)。根目录保留完整 Godot 工程，`web/` 用 **无大气层行星** 验证 Three.js 像素编辑器。两端共用一份场景和着色器源码。

**接手开发请先读 [AGENTS.md](AGENTS.md)**，了解已完成的操作、代码入口、验证方法和下一颗行星「暮潮星」的设计提案。

![无大气层行星在 Chrome 中的实际预览](web/docs/preview.png)

## 运行网页实验

使用 Node.js 24 和支持 WebGL 2 的浏览器。在仓库根目录执行

```sh
cd web
npm ci
npm run dev
```

打开终端输出的本地地址。要复现上图，点右上角的「导入配方」，选择仓库内的 [web/docs/sunset.json](web/docs/sunset.json)。导入后画面会停在保存的那一帧，点击「播放」可继续动画。

## 编辑一颗行星

| 面板 | 操作 |
| --- | --- |
| 参数 | 设置种子、12 至 256 px 分辨率、0 至 360° 旋转角、动画速度与抖动。拖动行星、在画布上按方向键或输入 X、Y 百分比调整光照，左上角为原点。 |
| 图层 | 独立显示或隐藏地表和陨石坑。展开名称可调节对应的噪声、明暗边界等参数。隐藏所有层时暂停渲染并禁用 PNG 保存。 |
| 配色 | 点击色块打开取色器，或输入六位 HEX 色值。支持随机配色、仅恢复颜色和批量导入导出。原版顺序为地表三色、陨石坑两色。 |

手动输入数字或色值后按回车或移开焦点确认。预览区右上角可撤销或重做，快捷键为 `Ctrl / ⌘ + Z` 和 `Ctrl / ⌘ + Shift + Z`，最多保留 60 步。连续拖动算一步。

- **保存 PNG** 只导出透明背景上的行星，图片边长与像素分辨率一致。
- **保存配方** 将种子、角度、光照、播放速度、动画时间、各层参数、可见性和配色写入本地 JSON。只导入当前预设的第 1 版配方，文件上限为 64 KiB。校验失败时保留当前画面。
- **导入 / 导出 HEX** 接受每行一个色值，也可用空格或逗号分隔。复制或下载 TXT 后可在原版配色面板中粘贴。随机配色的结果会写入配方，单独保存种子无法复现手动调整。

## 运行 Godot 原版

使用 Godot 4.2.1 导入根目录的 [project.godot](project.godot)，运行 [GUI/GUI.tscn](GUI/GUI.tscn)。Godot 保留 12 种预设，无需安装 Node.js。也可体验 [Deep-Fold 的网页版](https://deep-fold.itch.io/pixel-planet-generator)，更细的噪声、光照与颜色选项见 [Planets](Planets/) 中的场景和着色器。

## 构建与验证

在 `web/` 下执行

```sh
npm test
npx playwright install chromium
npm run test:browser
```

- `npm test` 检查场景解析、图层顺序和材质参数，执行 TypeScript 检查并构建到 `web/dist/`。运行 `npm run preview` 可预览生产包。
- 本机已安装 Chrome 时可跳过 Chromium 下载。PowerShell 中先设置 `$env:BROWSER_CHANNEL = 'chrome'` 再运行浏览器测试。
- 浏览器测试将实际下载的透明 PNG 与 Godot 的[默认画面](web/tests/no-atmosphere.png)和[编辑画面](web/tests/no-atmosphere-edited.png)逐像素比较，并覆盖图层、光照、调色、历史记录、配方往返、暂停绘制、上下文恢复及窄屏布局。截图保存在 `web/test-results/`。
- [GitHub Actions](.github/workflows/check-web.yml) 在推送或向 `main` 提交合并请求时运行检查。

## 项目结构与后续计划

[场景转换](web/build/godot.ts) 在构建时读取 [NoAtmosphere.tscn](Planets/NoAtmosphere/NoAtmosphere.tscn) 引用的地表与陨石坑 Shader，生成 GLSL 和材质参数。[编辑器状态](web/src/state.ts) 统一管理参数及历史记录，[面板](web/src/controls.ts) 按图层生成控件，[渲染器](web/src/planet.ts) 将状态同步到已有材质。[配色](web/src/palette.ts)和[配方校验](web/src/recipe.ts)可单独测试。浏览器运行依赖只有 Three.js。

详见 [开发计划与验收方法](ROADMAP.zh-CN.md) 和 [更新记录](CHANGELOG.zh-CN.md)。

## 来源与许可

保留 Deep-Fold 的 [MIT 许可](LICENSE) 及插件许可。原作者列出的其他移植项目包括 [MonoGame](https://github.com/EnthusiastGuy/MonoGame-Pixel-Planets)、[Unity（Hmc）](https://github.com/hmcGit/UniPixelPlanet)、[Unity（Marcus-garvey）](https://github.com/marcus-garvey/UniPixelPlanet)、[Defold](https://github.com/selimanac/defold-pixel-planets) 和 [JavaScript（Timur310）](https://github.com/Timur310/PixelPlanets)。
