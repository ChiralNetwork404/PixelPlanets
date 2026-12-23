import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { compileScene } from '../build/godot.ts'
import { createEditor, defaultsFor, paletteOf, setPalette } from '../src/state.ts'
import { decodeRecipe, encodeRecipe } from '../src/recipe.ts'

const read = (path: string) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8')
const scene = compileScene(read('Planets/NoAtmosphere/NoAtmosphere.tscn'), read)
const defaults = defaultsFor(scene)

test('场景自动生成图层、颜色、可编辑的参数以及有效配方', () => {
  assert.deepEqual(paletteOf(defaults), ['#a3a7c2', '#4c6885', '#3a3f5e', '#4c6885', '#3a3f5e'])
  assert.deepEqual(defaults.layers.Ground.params, {
    size: 8, OCTAVES: 4, dither_size: 2, light_border_1: 0.615, light_border_2: 0.729,
  })
  assert.deepEqual(defaults.layers.Craters.params, { size: 5, light_border: 0.465 })
  assert.deepEqual(decodeRecipe(encodeRecipe(defaults, 0), defaults).settings, defaults)
  assert.throws(() => defaultsFor([scene[0], scene[0]]), /重复/)
})

test('图层名称取自场景，调色板按每层实际长度分配', () => {
  const layers = [...scene, { ...scene[0], name: 'Extra' }]
  const state = defaultsFor(layers)
  const colors = Array.from({ length: 8 }, (_, i) => '#00000' + i)
  setPalette(state, colors)
  assert.deepEqual(state.layers.Extra.colors, colors.slice(-3))
  assert.deepEqual(paletteOf(state), colors)
  assert.throws(() => setPalette(state, colors.slice(1)), /数量/)
  assert.deepEqual(paletteOf(state), colors)
})

test('连续拖动只产生一次撤销，动画时间不会占用历史或污染默认状态', () => {
  const editor = createEditor(defaults)
  editor.advance(2)
  assert.equal(editor.canUndo, false)
  for (let x = 0; x <= 100; x++) editor.edit(draft => { draft.light[0] = x / 100 }, 'drag')
  editor.endEdit()
  editor.advance(1)
  editor.undo()
  assert.equal(editor.seconds, 2)
  assert.equal(editor.canUndo, false)
  assert.deepEqual(editor.settings.light, [0.25, 0.25])
  editor.redo()
  assert.equal(editor.seconds, 3)
  assert.deepEqual(editor.settings.light, [1, 0.25])
  editor.reset()
  assert.equal(editor.seconds, 0)
  assert.deepEqual(editor.settings, defaults)
  editor.undo()
  editor.edit(draft => { draft.layers.Ground.visible = false })
  assert.equal(editor.canRedo, false)
  assert.equal(defaults.layers.Ground.visible, true)
})

test('恢复配方只占一步历史，最多回退 60 步', () => {
  const editor = createEditor(defaults)
  for (let i = 0; i < 100; i++) editor.edit(draft => { draft.seed = i })
  editor.restoreFrame({ settings: defaults, seconds: 2 })
  editor.undo()
  assert.equal(editor.settings.seed, 99)
  assert.equal(editor.seconds, 0)
  let count = 1
  while (editor.canUndo) { editor.undo(); count++ }
  assert.equal(count, 60)
})

test('在默认画面重置不会删除重做，循环播放后仍可保存配方', () => {
  const editor = createEditor(defaults)
  editor.edit(state => { state.rotation = 27 })
  editor.undo()
  editor.reset()
  assert.ok(editor.canRedo)
  editor.restoreFrame({ settings: defaults, seconds: 1e9 })
  editor.advance(0.125)
  assert.equal(editor.seconds, 0.125)
  assert.equal(decodeRecipe(encodeRecipe(editor.settings, editor.seconds), defaults).seconds, 0.125)
})
