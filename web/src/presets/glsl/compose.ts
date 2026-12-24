export const FULLSCREEN_VERTEX_SHADER = `
out vec2 vUv;
void main() {
  vUv = vec2(uv.x, 1.0 - uv.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

/**
 * 将片元着色器与像素天体公共库组合：
 * - 若源码含有 `#include <celestial>`，在对应位置精确展开；
 * - 若未显式写 `#include <celestial>` 且尚未包含公共库，自动前置注入公共库；
 * - 自动补齐标准顶点插值输入 `in vec2 vUv;` 与输出 `out vec4 fragColor;`。
 */
export function composeFragmentShader(source: string, celestialLibrary: string): string {
  const cleanSource = source.replaceAll('\r', '')
  const cleanLib = celestialLibrary.replaceAll('\r', '')
  let expanded: string
  if (cleanSource.includes('#include <celestial>')) {
    expanded = cleanSource.replaceAll('#include <celestial>', () => cleanLib)
  } else if (cleanLib && !cleanSource.includes('uvec3 pcg3d(')) {
    expanded = cleanLib + '\n' + cleanSource
  } else {
    expanded = cleanSource
  }
  const header: string[] = []
  if (!/\bin\s+vec2\s+vUv\s*;/.test(expanded)) header.push('in vec2 vUv;')
  if (!/\bout\s+vec4\s+fragColor\s*;/.test(expanded)) header.push('out vec4 fragColor;')
  return (header.length ? header.join('\n') + '\n' : '') + expanded
}
