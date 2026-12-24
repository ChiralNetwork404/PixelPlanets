import {
  GLSL3, HalfFloatType, Mesh, NearestFilter, NoBlending, OrthographicCamera,
  PlaneGeometry, Scene, ShaderMaterial, UnsignedByteType, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import type { Layer } from '../build/godot.ts'
import { FULLSCREEN_VERTEX_SHADER } from './presets/glsl/compose.ts'
import {
  validateMultiPass,
  type LayerStackPipeline,
  type MultiPassPipeline,
  type RenderPipeline,
  type TimeFrame,
  type UniformBag,
} from './presets/types.ts'
import { cycleSeconds as defaultCycleSeconds, type Settings } from './state.ts'
import { toRGBA } from './palette.ts'

type MountedStage = {
  configure: (settings: Settings) => void
  draw: (seconds: number) => void
  dispose: () => void
}

export type RendererStats = {
  geometries: number
  textures: number
  programs: number
}

// 整个应用生命周期只创建一个 WebGLRenderer 与共享正交平面，切换预设时仅替换材质与离屏缓冲。
export function createPlanetRenderer(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: false })
  renderer.autoClear = false
  renderer.setClearColor(0x000000, 0)
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2)
  camera.position.z = 1
  const plane = new PlaneGeometry(2, 2)
  let stage: MountedStage | undefined

  function ensureCanvasSize(pixels: number) {
    if (canvas.width !== pixels || canvas.height !== pixels) {
      renderer.setSize(pixels, pixels, false)
    }
  }

  function supportsHalfFloat(): boolean {
    return renderer.extensions.has('EXT_color_buffer_half_float') ||
      renderer.extensions.has('EXT_color_buffer_float')
  }

  function mountLayerStack(pipeline: LayerStackPipeline, cycleSeconds: number): MountedStage {
    const scene = new Scene()
    const parts = pipeline.layers.map(({ name, params, shader }, index) => {
      const uniforms: UniformBag = Object.fromEntries(
        Object.entries(params).map(([key, value]) => [key, { value: structuredClone(value) }]),
      )
      const material = new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        vertexShader: FULLSCREEN_VERTEX_SHADER,
        fragmentShader: shader,
      })
      const mesh = new Mesh(plane, material)
      mesh.name = name
      mesh.renderOrder = index
      scene.add(mesh)
      return { mesh, material, uniforms, params, rate: 0, colors: [] as string[] }
    })

    return {
      configure(settings: Settings) {
        const { pixels, seed, light, rotation, dither } = settings
        ensureCanvasSize(pixels)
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
            part.colors = layer.colors.slice()
          }
          // 对应 Planet.gd 的 get_multiplier 和 NoAtmosphere.gd 的 update_time。
          const speed = Number(params.time_speed)
          part.rate = speed ? Math.round(Number(uniforms.size?.value ?? 1)) * 2 / speed * 0.02 : 0
        }
      },
      draw(seconds: number) {
        const wrapped = ((seconds % cycleSeconds) + cycleSeconds) % cycleSeconds
        for (const part of parts) {
          if (part.uniforms.time) part.uniforms.time.value = wrapped * part.rate
        }
        renderer.setRenderTarget(null)
        renderer.clearColor()
        renderer.render(scene, camera)
      },
      dispose() {
        for (const { mesh, material } of parts) {
          scene.remove(mesh)
          material.dispose()
        }
      },
    }
  }

  function mountMultiPass(pipeline: MultiPassPipeline, cycleSeconds: number): MountedStage {
    validateMultiPass(pipeline.passes)
    const halfFloat = supportsHalfFloat()
    const upstreamTargets: Record<string, WebGLRenderTarget> = {}
    let activeSettings: Settings | undefined

    const compiled = pipeline.passes.map(spec => {
      let renderTarget: WebGLRenderTarget | null = null
      if (spec.target) {
        renderTarget = new WebGLRenderTarget(1, 1, {
          minFilter: NearestFilter,
          magFilter: NearestFilter,
          type: spec.precision === 'rgba16f' && halfFloat ? HalfFloatType : UnsignedByteType,
          depthBuffer: false,
          stencilBuffer: false,
          generateMipmaps: false,
        })
      }

      const uniforms: UniformBag = {
        u_pixels: { value: 100 },
        u_seed: { value: 731 },
        u_rotation: { value: 0 },
        u_light: { value: [0.25, 0.25] },
        u_dither: { value: true },
        u_time: { value: 0 },
        u_phase: { value: 0 },
      }
      for (const [name, target] of Object.entries(upstreamTargets)) {
        uniforms[name] = { value: target.texture }
      }
      if (spec.createUniforms) {
        for (const [key, value] of Object.entries(spec.createUniforms())) {
          uniforms[key] = { value }
        }
      }

      if (spec.target && renderTarget) {
        upstreamTargets[spec.target] = renderTarget
      }

      // 离屏数据通道禁用 Alpha 混合，保证 RGBA 四个通道都能无损存储高度、海岸曲率、云量等独立标量场。
      const isOffscreen = renderTarget !== null
      const material = new ShaderMaterial({
        glslVersion: GLSL3,
        uniforms,
        transparent: !isOffscreen,
        blending: isOffscreen ? NoBlending : undefined,
        depthTest: false,
        depthWrite: false,
        vertexShader: FULLSCREEN_VERTEX_SHADER,
        fragmentShader: spec.fragmentShader,
      })
      const scene = new Scene()
      const mesh = new Mesh(plane, material)
      mesh.name = spec.name
      scene.add(mesh)
      return { spec, scene, mesh, material, uniforms, renderTarget, clearedWhileDisabled: false }
    })

    return {
      configure(settings: Settings) {
        activeSettings = settings
        const { pixels, seed, rotation, light, dither } = settings
        ensureCanvasSize(pixels)
        for (const pass of compiled) {
          if (pass.renderTarget && (pass.renderTarget.width !== pixels || pass.renderTarget.height !== pixels)) {
            pass.renderTarget.setSize(pixels, pixels)
            pass.clearedWhileDisabled = false
          }
          pass.uniforms.u_pixels.value = pixels
          pass.uniforms.u_seed.value = seed >>> 0
          pass.uniforms.u_rotation.value = rotation * Math.PI / 180
          pass.uniforms.u_light.value = light
          pass.uniforms.u_dither.value = dither
          pass.spec.configure?.(pass.uniforms, settings)
        }
      },
      draw(seconds: number) {
        if (!activeSettings) return
        if (compiled.some(p => p.spec.precision === 'rgba16f')) supportsHalfFloat()
        const wrapped = cycleSeconds > 0 ? ((seconds % cycleSeconds) + cycleSeconds) % cycleSeconds : 0
        const progress = cycleSeconds > 0 ? wrapped / cycleSeconds : 0
        const timeFrame: TimeFrame = {
          seconds: wrapped,
          cycleSeconds,
          progress,
          phase: progress * Math.PI * 2,
        }
        for (const pass of compiled) {
          const enabled = pass.spec.enabled ? pass.spec.enabled(activeSettings) : true
          if (!enabled && pass.renderTarget) {
            if (!pass.clearedWhileDisabled) {
              renderer.setRenderTarget(pass.renderTarget)
              renderer.clearColor()
              pass.clearedWhileDisabled = true
            }
            continue
          }
          pass.clearedWhileDisabled = false
          pass.uniforms.u_time.value = timeFrame.seconds
          pass.uniforms.u_phase.value = timeFrame.phase
          pass.spec.updateTime?.(pass.uniforms, timeFrame, activeSettings)
          renderer.setRenderTarget(pass.renderTarget)
          renderer.clearColor()
          renderer.render(pass.scene, camera)
        }
        renderer.setRenderTarget(null)
      },
      dispose() {
        for (const { scene, mesh, material, renderTarget } of compiled) {
          scene.remove(mesh)
          material.dispose()
          renderTarget?.dispose()
        }
      },
    }
  }

  function mount(pipeline: RenderPipeline, cycleSeconds: number = defaultCycleSeconds) {
    const next = pipeline.kind === 'layers'
      ? mountLayerStack(pipeline, cycleSeconds)
      : mountMultiPass(pipeline, cycleSeconds)
    stage?.dispose()
    stage = next
  }

  function configure(settings: Settings) {
    if (!stage) throw new Error('渲染管线尚未挂载预设')
    stage.configure(settings)
  }

  function draw(seconds: number) {
    if (!stage) throw new Error('渲染管线尚未挂载预设')
    stage.draw(seconds)
  }

  function stats(): RendererStats {
    return {
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
    }
  }

  function dispose() {
    stage?.dispose()
    stage = undefined
    plane.dispose()
    renderer.dispose()
  }

  return { mount, configure, draw, stats, dispose }
}

export type PlanetRenderer = ReturnType<typeof createPlanetRenderer>

// 兼容单场景直接挂载的旧入口。
export function createPlanet(canvas: HTMLCanvasElement, layers: Layer[], cycleSeconds: number = defaultCycleSeconds) {
  const planet = createPlanetRenderer(canvas)
  planet.mount({ kind: 'layers', layers }, cycleSeconds)
  return planet
}
