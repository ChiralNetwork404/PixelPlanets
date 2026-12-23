import {
  GLSL3, Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderer,
} from 'three'
import layers from 'virtual:planet'

// 画布直接使用素材分辨率，展示尺寸和屏幕 DPR 都不增加片元数量。
export function createPlanet(canvas: HTMLCanvasElement) {
  const initialLight = layers[0].params.light_origin
  if (!Array.isArray(initialLight) || initialLight.length !== 2) throw new Error('缺少光照位置')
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
    // 对应 Planet.gd 的 get_multiplier 和 NoAtmosphere.gd 的 update_time。
    const rate = Math.round(Number(params.size)) * 2 / Number(params.time_speed) * 0.02
    return { mesh, uniforms, rate }
  })

  function configure(seed: number, pixels: number, dither: boolean, craters: boolean) {
    if (canvas.width !== pixels || canvas.height !== pixels) renderer.setSize(pixels, pixels, false)
    for (const { mesh, uniforms } of parts) {
      uniforms.seed.value = (seed % 1000) / 100
      uniforms.pixels.value = pixels
      if (uniforms.should_dither) uniforms.should_dither.value = dither
      if (mesh.name === 'Craters') mesh.visible = craters
    }
  }

  function light(x: number, y: number) {
    for (const { uniforms } of parts) uniforms.light_origin.value = [x, y]
  }

  function draw(seconds: number) {
    for (const part of parts) part.uniforms.time.value = seconds * part.rate
    renderer.render(scene, camera)
  }

  function dispose() {
    for (const { mesh } of parts) mesh.material.dispose()
    plane.dispose()
    renderer.dispose()
  }

  return { initialLight, configure, light, draw, dispose }
}
