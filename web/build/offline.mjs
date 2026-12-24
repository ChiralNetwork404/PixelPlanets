// 从与线上版相同的 HTML 入口打包。独立输出，不改动待发布的 dist。
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'vite'
import config from '../vite.config.ts'

const bundle = await build({
  configFile: false,
  plugins: config.plugins,
  build: {
    write: false,
    assetsInlineLimit: Infinity,
    cssCodeSplit: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const files = (Array.isArray(bundle) ? bundle : [bundle]).flatMap(item => item.output)
const scripts = files.filter(file => file.type === 'chunk')
const styles = files.filter(file => file.fileName.endsWith('.css'))
if (scripts.length !== 1 || styles.length !== 1) throw new Error('离线编辑器需要单一脚本和样式。')
const script = scripts[0].code.replace(/<\/script/gi, '<\\/script')
const licenses = files.find(file => file.fileName === 'licenses.txt').source
// Vite 单独输出网页图标，file:// 下也需要将它放进离线文件。
const icon = await readFile(new URL('../src/planet.svg', import.meta.url), 'base64')
const html = files.find(file => file.fileName === 'index.html').source
  .replace(/<link rel="icon"[^>]*>/, '<link rel="icon" href="data:image/svg+xml;base64,' + icon + '">')
  .replace(/<script type="module"[^>]*src="[^"]+"[^>]*><\/script>/, () => '<script type="module">' + script + '</script>')
  .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + styles[0].source + '</style>')
if (!html.includes(script) || !html.includes(styles[0].source)) throw new Error('内联脚本或样式失败。')
await mkdir('test-results', { recursive: true })
const [name, preset] = process.argv.includes('--whalefall') ? ['Whalefall', 'Whalefall']
  : process.argv.includes('--twilight') ? ['Twilight', 'TwilightOcean'] : ['3D', '']
const path = 'test-results/PixelPlanets-' + name + '.html'
const page = preset ? html.replace('<body>', '<body data-initial-preset="' + preset + '">') : html
await writeFile(path, page + '\n<!--\n' + licenses + '\n-->\n')
console.log('离线编辑器已写入', path)
