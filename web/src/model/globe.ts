import {
  DataTexture, DoubleSide, FrontSide, GLSL3, Group, LinearFilter, Matrix4, Mesh, MeshBasicMaterial, NearestFilter, NoBlending,
  OrthographicCamera, PerspectiveCamera, Quaternion, RepeatWrapping, RingGeometry, Scene, ShaderMaterial,
  SphereGeometry, SRGBColorSpace, Vector2, Vector3, WebGLRenderTarget,
} from 'three'
import { FULLSCREEN_VERTEX_SHADER } from '../presets/glsl/compose.ts'
import type { UniformBag } from '../presets/types.ts'
import type { StageContext, ModelPipeline, MountedStage } from '../stage.ts'
import type { Settings } from '../state.ts'
import { atlasHeight, atlasWidth, bakeTerrain, latitude, longitude, positionCamera, rad, reliefScale, ringInner, ringOuter } from './geometry.ts'
import vertexShader from './glsl/globe.vert.glsl?raw'

type Shell = {
  name: string
  transparent?: boolean
  viewDependent?: boolean
}

export type GlobeSpec = {
  mapShader: string
  fragmentShader: string
  shells: readonly Shell[]
  tilt: number
  spin: boolean
  // 返回纹理缓存键、每层半径和专属 uniform。隐藏层以 null 表示。
  parameters: (settings: Settings, scale: number) => {
    key: string
    radii: Record<string, number | null>
    uniforms: Record<string, unknown>
  }
}

export function globePipeline(spec: GlobeSpec): ModelPipeline {
  return { kind: 'model', mount: (context, cycle) => createGlobe(context, cycle, spec) }
}

function createGlobe(
  { renderer, plane, prepareScene, ensureCanvasSize }: StageContext,
  cycle: number,
  spec: GlobeSpec,
): MountedStage {
  // 经纬纹理全程留在 GPU。转动模型、移动相机或播放动画均无需重新计算地形。
  const atlas = new WebGLRenderTarget(atlasWidth, atlasHeight, {
    wrapS: RepeatWrapping, minFilter: LinearFilter, magFilter: LinearFilter,
    depthBuffer: false, generateMipmaps: false,
  })
  const mapCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 2)
  mapCamera.position.z = 1
  const mapScene = new Scene()
  const mapUniforms: UniformBag = {
    u_intervals: { value: new Vector2(atlasWidth, atlasHeight - 1) },
  }
  const mapMaterial = new ShaderMaterial({
    glslVersion: GLSL3, vertexShader: FULLSCREEN_VERTEX_SHADER, fragmentShader: spec.mapShader,
    uniforms: mapUniforms, blending: NoBlending, depthTest: false, depthWrite: false,
  })
  mapScene.add(new Mesh(plane, mapMaterial))

  const camera = new PerspectiveCamera(32, 1, 0.025, 16)
  const scene = new Scene()
  const globe = new Group()
  scene.add(globe)
  const terrain = new SphereGeometry(1, longitude, latitude)
  const shell = new SphereGeometry(1, longitude / 2, latitude / 2)
  const ring = new RingGeometry(ringInner, ringOuter, longitude)
  const ringTransform = new Matrix4()
  const sun = new Vector3()
  const eye = new Vector3()
  const inverse = new Quaternion()
  const light = new Vector3()
  const common = {
    u_rings: { value: false }, u_ringTransform: { value: ringTransform },
    u_radii: { value: new Vector2(ringInner, ringOuter) },
    u_sun: { value: sun }, u_eye: { value: eye }, u_atlas: { value: atlas.texture },
    u_bake: { value: false }, u_relief: { value: 0 }, u_phase: { value: 0 }, u_dither: { value: false },
  }
  const shells: Shell[] = [...spec.shells, { name: 'RINGS' }]
  const parts = shells.map(({ name, transparent, viewDependent }, index) => {
    const uniforms: UniformBag = { ...common, u_radius: { value: 1 } }
    const material = new ShaderMaterial({
      glslVersion: GLSL3, defines: { [name]: 1 }, vertexShader, fragmentShader: spec.fragmentShader,
      uniforms, transparent: !!transparent, depthTest: true, depthWrite: !transparent,
      side: name === 'RINGS' ? DoubleSide : FrontSide,
    })
    // 海陆共享网格分段，避免低起伏时海底三角形穿过海面。云和大气使用较轻的球壳。
    const mesh = new Mesh(name === 'RINGS' ? ring : transparent ? shell : terrain, material)
    mesh.name = name
    mesh.renderOrder = index
    globe.add(mesh)
    return { mesh, material, uniforms, viewDependent }
  })
  let spin = 0
  let key: string
  let renderedKey: string | undefined

  function configure(settings: Settings) {
    const { view, pixels, rotation, dither, light: [x, y] } = settings
    if (!view) throw new Error('缺少三维相机参数。')
    ensureCanvasSize(pixels)
    positionCamera(camera, view)
    spin = rotation * rad
    light.set((x - 0.5) * 2.25, (0.5 - y) * 2.25, 0)
    light.z = 0.74 - light.lengthSq() * 0.80
    light.normalize().applyQuaternion(camera.quaternion)
    common.u_dither.value = dither
    common.u_rings.value = view.rings
    common.u_relief.value = reliefScale(view)
    const config = spec.parameters(settings, common.u_relief.value)
    key = config.key
    // 多个材质引用同一 uniform 容器，保留编译后的 WebGL uniform 绑定。
    for (const [id, value] of Object.entries({ u_seed: settings.seed, ...config.uniforms })) {
      const slot = mapUniforms[id] ??= { value }
      slot.value = value
      for (const part of parts) part.uniforms[id] = slot
    }
    for (const { mesh, uniforms } of parts) {
      if (mesh.name === 'RINGS') {
        mesh.visible = view.rings
        mesh.rotation.set((view.ringTilt - 90) * rad, 0, -0.34, 'ZXY')
        mesh.updateMatrix()
        ringTransform.copy(mesh.matrix)
        continue
      }
      const radius = config.radii[mesh.name]
      mesh.visible = radius != null
      uniforms.u_radius.value = radius ?? 1
    }
  }

  function draw(seconds: number) {
    if (key !== renderedKey) {
      renderer.setRenderTarget(atlas)
      renderer.render(mapScene, mapCamera)
      renderedKey = key
    }
    const phase = cycle > 0 ? ((seconds % cycle + cycle) % cycle) / cycle * Math.PI * 2 : 0
    common.u_phase.value = phase
    globe.rotation.set(spec.tilt, -spin - (spec.spin ? phase : 0), 0)
    inverse.copy(globe.quaternion).invert()
    eye.copy(camera.position).applyQuaternion(inverse)
    sun.copy(light).applyQuaternion(inverse)
    renderer.setRenderTarget(null)
    renderer.clear(true, true, false)
    renderer.render(scene, camera)
  }

  function read(target: WebGLRenderTarget) {
    const bytes = new Uint8Array(target.width * target.height * 4)
    renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, bytes)
    return bytes
  }

  function snapshot() {
    const group = new Group()
    // 将当前观察方向置于 GLB 的正面，缩放仍由模型查看器控制。
    group.quaternion.copy(camera.quaternion).invert().multiply(globe.quaternion)
    const visible = parts.filter(part => part.mesh.visible)
    const target = new WebGLRenderTarget(atlasWidth, atlasHeight - 1, { depthBuffer: false })
    try {
      renderer.setRenderTarget(target)
      const gl = renderer.getContext()
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        throw new Error('无法创建模型纹理烘焙缓冲。')
      }
      common.u_bake.value = true
      for (const { mesh } of visible) mesh.visible = false
      for (const { mesh, material, uniforms, viewDependent } of visible) {
        if (viewDependent) continue
        // 离屏目标与默认画布可能采用不同颜色空间，单独管理临时着色器程序。
        // 每个球壳独立烘焙，关闭混合，避免云层颜色预乘两次。
        const bake = new ShaderMaterial({
          glslVersion: GLSL3, defines: material.defines, vertexShader,
          fragmentShader: material.fragmentShader, uniforms, blending: NoBlending, depthTest: false,
        })
        try {
          mesh.material = bake
          mesh.visible = true
          renderer.clearColor()
          renderer.render(scene, camera)
          const texels = read(target)
          if (!texels.some((value, i) => i % 4 === 3 && value > 0)) continue
          const map = new DataTexture(texels, target.width, target.height)
          map.colorSpace = SRGBColorSpace
          map.wrapS = RepeatWrapping
          map.minFilter = map.magFilter = NearestFilter
          map.needsUpdate = true
          const geometry = mesh.name === 'TERRAIN'
            ? bakeTerrain(read(atlas), common.u_relief.value)
            : mesh.geometry.clone()
          const baked = new Mesh(geometry, new MeshBasicMaterial({
            map, side: material.side, transparent: material.transparent, alphaTest: material.transparent ? 0 : 0.5,
          }))
          baked.name = mesh.name
          baked.quaternion.copy(mesh.quaternion)
          baked.scale.setScalar(Number(uniforms.u_radius.value))
          group.add(baked)
        } finally {
          mesh.visible = false
          mesh.material = material
          bake.dispose()
        }
      }
      if (!group.children.length) throw new Error('请开启有可见表面的模型图层。')
      return group
    } finally {
      common.u_bake.value = false
      for (const { mesh } of visible) mesh.visible = true
      renderer.setRenderTarget(null)
      target.dispose()
    }
  }

  return {
    prepare() {
      prepareScene(mapScene, atlas, mapCamera)
      prepareScene(scene, null, camera)
    },
    configure, draw, snapshot,
    dispose() {
      for (const part of parts) part.material.dispose()
      mapMaterial.dispose()
      terrain.dispose()
      shell.dispose()
      ring.dispose()
      atlas.dispose()
    },
  }
}
