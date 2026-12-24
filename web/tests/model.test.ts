import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  atlasHeight, atlasWidth, bakeTerrain, latitude, longitude, positionCamera, reliefScale, terrainRadius,
} from '../src/model/geometry.ts'
import { defaultView, orbit, viewLimits } from '../src/model/view.ts'
import { twilightOceanSchema } from '../src/presets/twilight-ocean.ts'
import { defaultsFromSchema, type PresetSchema } from '../src/presets/types.ts'
import { decodePresetRecipe, encodeRecipe } from '../src/recipe.ts'
import { createEditor } from '../src/state.ts'

const preset: PresetSchema = {
  ...twilightOceanSchema,
  model: { kind: 'model', mount() { throw new Error('校验配方不应访问 GPU') } },
}

test('三维配方严格校验视角与分辨率，旧配方保持第 1 版', () => {
  const pixel = defaultsFromSchema(preset)
  delete pixel.motion // 经典像素配方
  const model = { ...pixel, pixels: 512, view: { ...defaultView, yaw: 359, pitch: -90 } }
  const text = encodeRecipe(model, 15.5, preset.id)
  const recipe = JSON.parse(text)
  assert.equal(recipe.version, 2)
  assert.deepEqual(decodePresetRecipe(text, [preset]), { presetId: preset.id, seconds: 15.5, settings: model })
  assert.throws(() => decodePresetRecipe(text, [twilightOceanSchema]), /不支持三维/)
  const decode = (settings: unknown, version = 2) =>
    decodePresetRecipe(JSON.stringify({ ...recipe, version, settings }), [preset])
  assert.throws(() => decode(model, 1), /字段/)
  assert.throws(() => decode(pixel), /字段/)
  assert.throws(() => decode({ ...pixel, pixels: 257 }, 1), /像素/)
  assert.throws(() => decode({ ...model, pixels: 513 }), /像素/)
  assert.throws(() => decode({ ...model, view: { ...model.view, a: 1 } }), /字段/)
  assert.throws(() => decode({ ...model, view: { ...model.view, rings: 1 } }), /星环/)
  for (const [key, { min, max }] of Object.entries(viewLimits)) {
    for (const invalid of [min - 1, max + 1, min + 0.5, String(max), undefined, null]) {
      assert.throws(() => decode({ ...model, view: { ...model.view, [key]: invalid } }))
    }
  }
  assert.equal(JSON.parse(encodeRecipe(pixel, 0, preset.id)).version, 1)
})

test('撤销、重做在候选管线验证失败后仍可重试，视角与时间同时恢复', () => {
  const editor = createEditor(defaultsFromSchema(preset), 60)
  editor.edit(s => { s.view = { ...defaultView } })
  editor.advance(4)
  const fail = () => { throw new Error('挂载失败') }
  assert.throws(() => editor.undo(fail))
  assert.ok(editor.canUndo && !editor.canRedo)
  assert.deepEqual(editor.settings.view, defaultView)
  editor.undo()
  assert.throws(() => editor.redo(fail))
  assert.ok(!editor.canUndo && editor.canRedo)
  assert.equal(editor.settings.view, undefined)
  editor.redo()
  assert.equal(editor.seconds, 4)
  assert.deepEqual(editor.settings.view, defaultView)
})

test('环绕跨越经线连续，正负极和最小视距下相机仍对准球心且在大气外', () => {
  assert.equal(orbit(defaultView, -1, 0).yaw, 359)
  assert.equal(orbit(defaultView, 1081, 0).yaw, 1)
  assert.equal(orbit(defaultView, 0, 160, 999).zoom, 350)
  const camera = new PerspectiveCamera(32, 1, 0.025, 16)
  const direction = new Vector3()
  for (const pitch of [-100, 0, 90]) {
    for (const yaw of [0, 45, 180, 277]) {
      const v = orbit(defaultView, yaw, pitch, 350)
      positionCamera(camera, v)
      const maxRadius = terrainRadius(0.75, reliefScale({ ...v, relief: 200 })) + 0.049
      assert.ok(camera.position.length() - camera.near > maxRadius)
      assert.ok(camera.getWorldDirection(direction).dot(camera.position.clone().normalize()) < -0.99999)
      if (pitch !== 0) assert.ok(Math.abs(direction.y + Math.sign(pitch)) < 1e-6)
    }
  }
})

test('模型烘焙与顶点采样对齐，极点与经线闭合，零起伏可恢复正球', () => {
  const data = new Uint8Array(atlasWidth * atlasHeight * 4)
  for (let i = 0; i < data.length; i += 4) data[i] = (i / 4) % 251
  const scale = reliefScale(defaultView)
  const globe = bakeTerrain(data, scale)
  const vertices = globe.getAttribute('position')
  const normals = globe.getAttribute('normal')
  const point = new Vector3()
  assert.equal(vertices.count, (longitude + 1) * (latitude + 1))
  for (let i = 0; i < vertices.count; i++) {
    const col = i % (longitude + 1)
    const row = Math.floor(i / (longitude + 1))
    const coord = row === 0 || row === latitude ? 0 : (col * 2) % atlasWidth
    const h = data[(atlasWidth * (atlasHeight - 1 - 2 * row) + coord) * 4] / 255
    assert.ok(Math.abs(point.fromBufferAttribute(vertices, i).length() - terrainRadius(h, scale)) < 1e-6)
    assert.ok(Math.abs(point.fromBufferAttribute(normals, i).length() - 1) < 1e-5)
  }
  const flat = bakeTerrain(data, 0)
  assert.equal(flat.getAttribute('position').getY(0), 1)
  assert.throws(() => bakeTerrain(data.subarray(4), scale), /尺寸/)
  flat.dispose()
  globe.dispose()
})
