import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePalette, randomPalette, toHex, toRGBA } from '../src/palette.ts'

test('原场景归一化颜色转为六位 RGB，修改时保留各自的透明度', () => {
  const original = [0.639216, 0.654902, 0.760784, 0.45, 0, 1, 0.5, 0]
  assert.deepEqual(toHex(original), ['#a3a7c2', '#00ff80'])
  const edited = toRGBA(['#0123AB', '#ff0000'], original)
  assert.deepEqual(edited, [1 / 255, 35 / 255, 171 / 255, 0.45, 1, 0, 0, 0])
  assert.deepEqual(toHex(original), ['#a3a7c2', '#00ff80'])
  assert.throws(() => toRGBA(['#ffffff'], original), /颜色数量/)
  assert.throws(() => toHex([1, 1, 1]), /RGBA/)
})

test('混合逗号、空白和换行的配色可以规范化后按行导出并再次导入', () => {
  const colors = parsePalette('  #a3A7C2, 4C6885\t#3a3f5E\r\n4c6885 ,\n3A3F5E  ', 5)
  assert.deepEqual(colors, ['#a3a7c2', '#4c6885', '#3a3f5e', '#4c6885', '#3a3f5e'])
  assert.deepEqual(parsePalette(colors.join('\n'), 5), colors)
})

test('不接受短色值、透明度、非法字符、空色位或错误的颜色数量', () => {
  for (const value of ['#fff', '#000000ff', 'zzzzzz', '##abc123', '0xabcdef']) {
    assert.throws(() => parsePalette('#ffffff ' + value, 2), /第 2 个颜色格式有误/)
  }
  assert.throws(() => parsePalette('ffffff,,000000', 3), /格式有误/)
  assert.throws(() => parsePalette('', 5), /需要 5 个颜色/)
  assert.throws(() => parsePalette('ffffff 000000', 1), /需要 1 个颜色/)
})

test('三色和四色采样都只取前三色作为地表，并将后两色用于陨石坑', () => {
  assert.deepEqual(randomPalette(() => 0), ['#e0e0e0', '#9a9a9a', '#494949', '#9a9a9a', '#494949'])
  const sequence = [0.75, 0.2, 0.3, 0.5, 0.9, 0.7, 0.1, 0.4, 0.1]
  assert.deepEqual(randomPalette(() => sequence.shift()!), ['#bfcd52', '#9b6f4d', '#542744', '#9b6f4d', '#542744'])
})
