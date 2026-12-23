export type Param = number | boolean | number[]
export type Layer = { name: string; shader: string; params: Record<string, Param> }

// 仅读取当前实验用到的场景数据。未知数据应在构建时报错，避免在 GPU 上静默丢失图层。
function parseValue(value: string): Param {
  if (value === 'true' || value === 'false') return value === 'true'
  const match = /^(?:Vector2|PackedColorArray)\((.+)\)$/.exec(value)
  if (match) {
    const values = match[1].split(',').map(Number)
    if (values.every(Number.isFinite)) return values
  }
  if (value.trim() && Number.isFinite(Number(value))) return Number(value)
  throw new Error('无法解析材质参数 ' + value)
}

function toGLSL(source: string, params: Layer['params']): string {
  // 使用场景中的实际参数，去掉 Godot 编辑器的类型提示和默认值。
  const body = source.replaceAll('\r', '')
    .replace(/^(?:shader_type canvas_item|render_mode blend_mix);$/gm, '')
    .replace(/^uniform (\w+) (\w+)(?:\[(\d+)\])?[^;]*;/gm, (_, type, name, count) => {
      const value = params[name]
      if (value === undefined) throw new Error('场景缺少参数 ' + name)
      if (count && (!Array.isArray(value) || value.length !== Number(count) * 4)) {
        throw new Error('配色数量不符 ' + name)
      }
      return 'uniform ' + type + ' ' + name + (count ? '[' + count + ']' : '') + ';'
    })
    .replace('void fragment()', 'void main()')
    .replace(/\bUV\b/g, 'vUv')
    .replace(/\bCOLOR\b/g, 'fragColor')
    // 球面外的负开方和零半径的 smoothstep 在不同 WebGL 驱动上结果未定义。
    .replace('sqrt(1.0 - dot(centered.xy, centered.xy))', 'sqrt(max(0.0, 1.0 - dot(centered, centered)))')
    .replace('float r = h*0.25;', 'float r = max(h * 0.25, 0.000001);')
  return 'in vec2 vUv;\nout vec4 fragColor;\n' + body
}

export function compileScene(text: string, readShader: (path: string) => string): Layer[] {
  const shaders = new Map<string, string>()
  const materials = new Map<string, Omit<Layer, 'name'>>()
  const layers: Layer[] = []

  for (const block of text.replaceAll('\r', '').split(/(?=^\[)/m)) {
    const header = block.split('\n', 1)[0]
    const id = /\bid="([^"]+)"/.exec(header)?.[1]
    if (header.startsWith('[ext_resource type="Shader"')) {
      const path = /path="res:\/\/([^"]+)"/.exec(header)?.[1]
      if (!path || !id) throw new Error('无效的着色器引用 ' + header)
      shaders.set(id, readShader(path))
    } else if (header.startsWith('[sub_resource type="ShaderMaterial"')) {
      const ref = /^shader = ExtResource\("([^"]+)"\)/m.exec(block)?.[1]
      const source = ref && shaders.get(ref)
      if (!source || !id) throw new Error('找不到外部着色器 ' + header)
      const params: Layer['params'] = {}
      for (const [, name, value] of block.matchAll(/^shader_parameter\/(\w+) = (.+)$/gm)) {
        params[name] = parseValue(value)
      }
      materials.set(id, { shader: toGLSL(source, params), params })
    } else if (header.startsWith('[node ') && header.includes('type="ColorRect"')) {
      const name = /name="([^"]+)"/.exec(header)?.[1]
      const ref = /^material = SubResource\("([^"]+)"\)/m.exec(block)?.[1]
      const material = ref && materials.get(ref)
      if (!name || !material) throw new Error('图层缺少材质 ' + header)
      layers.push({ name, ...material })
    }
  }
  if (!layers.length) throw new Error('场景没有可绘制的图层')
  return layers
}
