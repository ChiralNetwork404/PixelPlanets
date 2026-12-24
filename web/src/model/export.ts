import type { Group, Mesh, MeshBasicMaterial } from 'three'

export async function encodeModel(model: Group) {
  try {
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
    const data = await new GLTFExporter().parseAsync(model, { binary: true })
    if (!(data instanceof ArrayBuffer)) throw new Error('无法生成 GLB 文件。')
    return new Blob([data], { type: 'model/gltf-binary' })
  } finally {
    // 仅释放快照的独立资源。在等待编码时用户可继续编辑或切换预设。
    for (const child of model.children) {
      const { geometry, material } = child as Mesh
      geometry.dispose()
      const surface = material as MeshBasicMaterial
      surface.map?.dispose()
      surface.dispose()
    }
  }
}
