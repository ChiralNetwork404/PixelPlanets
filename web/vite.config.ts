import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { compileScene } from './build/godot.ts'

const preset = 'Planets/NoAtmosphere/NoAtmosphere.tscn'
const moduleId = 'virtual:planet'

export default defineConfig({
  base: './',
  // 将稳定的 Three.js 依赖单独缓存，调整参数或着色器时只更新应用代码。
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [
          { name: 'three-core', test: /three\.core\.js$/ },
          { name: 'three-renderer', test: /three\.module\.js$/ },
        ] },
      },
    },
  },
  plugins: [{
    name: 'godot-planet',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'licenses.txt',
        source: [
          'PixelPlanets — https://github.com/Deep-Fold/PixelPlanets',
          readFileSync(new URL('../LICENSE', import.meta.url), 'utf8'),
          'Three.js — https://threejs.org/',
          readFileSync(new URL('./node_modules/three/LICENSE', import.meta.url), 'utf8'),
          'Silkscreen Expanded by Jason Kottke — https://kottke.org/plus/type/silkscreen/',
        ].join('\n\n'),
      })
    },
    resolveId(id) {
      if (id === moduleId) return '\0' + id
    },
    load(id) {
      if (id !== '\0' + moduleId) return
      const read = (path: string) => {
        if (path !== preset && !/^Planets\/\w+\/\w+\.gdshader$/.test(path)) {
          throw new Error('着色器路径无效 ' + path)
        }
        const file = fileURLToPath(new URL('../' + path, import.meta.url))
        this.addWatchFile(file)
        return readFileSync(file, 'utf8')
      }
      return 'export default ' + JSON.stringify(compileScene(read(preset), read))
    },
  }],
})
