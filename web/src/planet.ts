import {
  GLSL3, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderer,
} from 'three'
import type { Layer } from '../build/godot'
import { cycleSeconds, type Settings } from './state'
import { toRGBA } from './palette'

// 只在加载场景时创建 GPU 资源。画布直接使用素材分辨率，与预览尺寸和 DPR 无关。
export function createPlanet(canvas: HTMLCanvasElement, layers: Layer[]) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false })
  const scene = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2)
  camera.position.z = 1
  const plane = new PlaneGeometry(2, 2)
  const parts = layers.map(({ name, params, shader }, index) => {
    const uniforms = Object.fromEntries(Object.entries(params).map(([key, value]) => [key, { value }]))
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
        out vec2 vUv;
        void main() {
          vUv = vec2(uv.x, 1.0 - uv.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: shader,
    })
    const mesh = new Mesh(plane, material)
    mesh.name = name
    mesh.renderOrder = index
    scene.add(mesh)
    return { mesh, uniforms, params, rate: 0, colors: [] as string[] }
  })

  function configure(settings: Settings) {
    const { pixels, seed, light, rotation, dither } = settings
    if (canvas.width !== pixels || canvas.height !== pixels) renderer.setSize(pixels, pixels, false)
    for (const part of parts) {
      const { mesh, uniforms, params } = part
      const layer = settings.layers[mesh.name]
      mesh.visible = layer.visible
      if (uniforms.seed) uniforms.seed.value = (seed % 1000) / 100
      if (uniforms.pixels) uniforms.pixels.value = pixels
      if (uniforms.light_origin) uniforms.light_origin.value = light
      if (uniforms.rotation) uniforms.rotation.value = rotation * Math.PI / 180
      if (uniforms.should_dither) uniforms.should_dither.value = dither
      for (const [key, value] of Object.entries(layer.params)) uniforms[key].value = value
      if (Array.isArray(params.colors) && layer.colors.some((color, i) => color !== part.colors[i])) {
        uniforms.colors.value = toRGBA(layer.colors, params.colors)
        part.colors = layer.colors
      }
      // 对应 Planet.gd 的 get_multiplier 和 NoAtmosphere.gd 的 update_time。
      const speed = Number(params.time_speed)
      part.rate = speed ? Math.round(Number(uniforms.size?.value ?? 1)) * 2 / speed * 0.02 : 0
    }
  }

  function draw(seconds: number) {
    for (const part of parts) {
      if (part.uniforms.time) part.uniforms.time.value = (seconds % cycleSeconds) * part.rate
    }
    renderer.render(scene, camera)
  }

  function dispose() {
    for (const { mesh } of parts) mesh.material.dispose()
    plane.dispose()
    renderer.dispose()
  }

  return { configure, draw, dispose }
}
