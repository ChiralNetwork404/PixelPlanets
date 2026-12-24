import type { Camera, Group, PlaneGeometry, Scene, WebGLRenderer, WebGLRenderTarget } from 'three'
import type { Settings } from './state.ts'

export type MountedStage = {
  prepare: () => void
  configure: (settings: Settings) => void
  draw: (seconds: number) => void
  /** 导出独立的静态几何体和已烘焙纹理，不能借用在线场景的可变资源。 */
  snapshot?: () => Group
  dispose: () => void
}

export type StageContext = {
  renderer: WebGLRenderer
  plane: PlaneGeometry
  prepareScene: (scene: Scene, target: WebGLRenderTarget | null, camera?: Camera) => void
  ensureCanvasSize: (pixels: number) => void
}

export type ModelPipeline = {
  kind: 'model'
  mount: (context: StageContext, cycleSeconds: number) => MountedStage
}
