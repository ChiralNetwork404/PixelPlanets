import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileScene } from '../build/godot.ts'

const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const source = read('Planets/NoAtmosphere/NoAtmosphere.tscn')

test('直接读取原场景，保留地表和陨石坑的叠放顺序、颜色与独立时间步长', () => {
  const layers = compileScene(source, read)
  assert.deepEqual(layers.map(layer => layer.name), ['Ground', 'Craters'])
  const [ground, craters] = layers.map(layer => layer.params)
  assert.deepEqual(ground.light_origin, [0.25, 0.25])
  assert.equal(ground.time_speed, 0.4)
  assert.equal(craters.time_speed, 0.001)
  assert.ok(Array.isArray(ground.colors) && ground.colors.length === 12)
  assert.ok(Array.isArray(craters.colors) && craters.colors.length === 8)
})

test('转换后保留原算法和全部 uniform，移除 Godot 专用语法', () => {
  for (const { shader, params } of compileScene(source, read)) {
    assert.match(shader, /void main\(\)/)
    assert.match(shader, /floor\(vUv\*pixels\)/)
    assert.doesNotMatch(shader, /\b(shader_type|render_mode|hint_range|source_color|UV|COLOR)\b/)
    const names = Array.from(shader.matchAll(/^uniform \w+ (\w+)/gm), match => match[1])
    assert.deepEqual(names.sort(), Object.keys(params).sort())
  }
})

test('缺失材质参数或损坏的配色应当阻止构建', () => {
  assert.throws(() => compileScene(source.replace(/^shader_parameter\/size = .+$/m, ''), read), /缺少参数/)
  assert.throws(() => compileScene(source.replace(/PackedColorArray\(.+\)/, 'PackedColorArray(1,1,1,1)'), read), /配色数量/)
})
