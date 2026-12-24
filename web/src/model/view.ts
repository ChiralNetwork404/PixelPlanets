// 相机绕行和轴向自转是两个独立变换。所有角度用整度，百分数用整数，
// 可直接写入配方和历史，无需保存 Three.js 的矩阵或运行时对象。
export const viewLimits = {
  yaw: { min: 0, max: 359, step: 1 },
  pitch: { min: -90, max: 90, step: 1 },
  zoom: { min: 50, max: 350, step: 1 },
  ringTilt: { min: -75, max: 75, step: 1 },
  relief: { min: 0, max: 200, step: 1 },
}

export const modelPixels = { min: 12, max: 512, step: 1 }
export type ModelView = Record<keyof typeof viewLimits, number> & { rings: boolean }
export const homeView = { yaw: 0, pitch: 0, zoom: 100 }
export const defaultView: Readonly<ModelView> = { ...homeView, relief: 100, rings: false, ringTilt: 12 }

export function orbit(view: ModelView, yaw: number, pitch: number, zoom = view.zoom): ModelView {
  return {
    ...view,
    yaw: (Math.round(yaw) % 360 + 360) % 360,
    pitch: Math.max(viewLimits.pitch.min, Math.min(viewLimits.pitch.max, Math.round(pitch))),
    zoom: Math.max(viewLimits.zoom.min, Math.min(viewLimits.zoom.max, Math.round(zoom))),
  }
}
