import { Euler, PerspectiveCamera, SphereGeometry, Vector3 } from 'three'
import type { ModelView } from './view.ts'

// 0 和 1 经度共用一列。南北两极各占一整行，网格顶点恰好落在偶数纹素上。
export const longitude = 256
export const latitude = longitude / 2
export const atlasWidth = longitude * 2
export const atlasHeight = latitude * 2 + 1
export const rad = Math.PI / 180
export const ringInner = 1.32
export const ringOuter = 1.78

export function positionCamera(camera: PerspectiveCamera, view: ModelView) {
  // 直接指定相机姿态，避免 lookAt 在极点翻转。拉近相机时透视和遮挡一起变化。
  camera.quaternion.setFromEuler(new Euler(-view.pitch * rad, view.yaw * rad, 0, 'YXZ'))
  // 极端起伏下仍要让最高海平面外的大气层完整落在初始画幅内。
  const extent = 420 + Math.max(0, view.relief - 100) * 0.42
  const distance = view.rings ? Math.hypot(ringOuter, 665 / view.zoom) : Math.hypot(1, extent / view.zoom)
  camera.position.set(0, 0, distance).applyQuaternion(camera.quaternion)
  camera.updateMatrixWorld()
}

export function reliefScale(view: ModelView) {
  return view.relief * 0.0044
}

export function terrainRadius(height: number, scale: number) {
  return 1 + Math.max(-0.25, Math.min(0.25, height - 0.5)) * scale
}

// GLB 不能携带 WebGL 顶点程序。仅在导出时读取高度图，按与 GPU 一致的采样点固化位移。
export function bakeTerrain(rgba: Uint8Array, scale: number) {
  if (rgba.length !== atlasWidth * atlasHeight * 4) throw new Error('模型高度图尺寸不匹配。')
  const geometry = new SphereGeometry(1, longitude, latitude)
  const positions = geometry.getAttribute('position')
  for (let row = 0; row <= latitude; row++) {
    for (let col = 0; col <= longitude; col++) {
      const i = row * (longitude + 1) + col
      const x = row === 0 || row === latitude ? 0 : (col % longitude) * 2
      const y = (latitude - row) * 2
      const r = terrainRadius(rgba[(y * atlasWidth + x) * 4] / 255, scale)
      positions.setXYZ(i, positions.getX(i) * r, positions.getY(i) * r, positions.getZ(i) * r)
    }
  }
  geometry.computeVertexNormals()
  // 球体按 UV 展开后，两侧接缝与极点由不同索引表示。合并同位置法线，
  // 顺带补上首尾两枚没有被三角形引用的极点顶点，保证导出全部为单位法线。
  const normals = geometry.getAttribute('normal')
  const normal = new Vector3()
  const other = new Vector3()
  for (let row = 0; row <= latitude; row++) {
    const start = row * (longitude + 1)
    if (row === 0 || row === latitude) {
      for (let col = 0; col <= longitude; col++) normals.setXYZ(start + col, 0, row === 0 ? 1 : -1, 0)
    } else {
      normal.fromBufferAttribute(normals, start).add(other.fromBufferAttribute(normals, start + longitude)).normalize()
      normals.setXYZ(start, normal.x, normal.y, normal.z)
      normals.setXYZ(start + longitude, normal.x, normal.y, normal.z)
    }
  }
  return geometry
}
