# PixelPlanets · 像素行星

本仓库基于 [Deep-Fold 的 Godot 原版](https://github.com/Deep-Fold/PixelPlanets/tree/8ec6ee305527946ae415f4e7875587c974add273)。根目录保留完整 Godot 工程，`web/` 用 **无大气层行星** 验证 Three.js 渲染、构建和图像回归测试。两端共用一份场景和着色器源码。

![无大气层行星在 Chrome 中的实际预览](web/docs/preview.png)

## 运行网页实验

使用 Node.js 24 和支持 WebGL 2 的浏览器。在仓库根目录执行

```sh
cd web
npm ci
npm run dev
```

打开终端输出的本地地址。拖动星球或聚焦后用方向键调整光照。可以更换种子、调整分辨率和动画速度，开关陨石坑和抖动。保存 PNG 时只导出透明背景上的行星，图片边长与像素分辨率一致。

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
- 浏览器测试将实际下载的透明 PNG 与 [Godot 参考图](web/tests/no-atmosphere.png) 逐像素比较，并覆盖参数重置、光照、暂停绘制和窄屏布局。桌面与移动端截图保存在 `web/test-results/`。
- [GitHub Actions](.github/workflows/check-web.yml) 在推送或向 `main` 提交合并请求时运行检查。

## 项目结构与后续计划

[场景转换](web/build/godot.ts) 在构建时读取 [NoAtmosphere.tscn](Planets/NoAtmosphere/NoAtmosphere.tscn) 引用的地表与陨石坑 Shader，生成 GLSL 和材质参数。[渲染器](web/src/planet.ts) 负责图层、时间和 GPU 资源，[交互入口](web/src/main.ts) 负责控制面板和帧调度。浏览器运行依赖只有 Three.js。

详见 [优化计划与验收方法](ROADMAP.zh-CN.md) 和 [更新记录](CHANGELOG.zh-CN.md)。

## 来源与许可

保留 Deep-Fold 的 [MIT 许可](LICENSE) 及插件许可。原作者列出的其他移植项目包括 [MonoGame](https://github.com/EnthusiastGuy/MonoGame-Pixel-Planets)、[Unity（Hmc）](https://github.com/hmcGit/UniPixelPlanet)、[Unity（Marcus-garvey）](https://github.com/marcus-garvey/UniPixelPlanet)、[Defold](https://github.com/selimanac/defold-pixel-planets) 和 [JavaScript（Timur310）](https://github.com/Timur310/PixelPlanets)。
