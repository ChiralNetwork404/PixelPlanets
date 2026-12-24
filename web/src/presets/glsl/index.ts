import celestialSource from './celestial.glsl?raw'
import { composeFragmentShader, FULLSCREEN_VERTEX_SHADER } from './compose.ts'

export { composeFragmentShader, FULLSCREEN_VERTEX_SHADER }
export const CELESTIAL_GLSL = celestialSource

export function withCelestial(fragmentSource: string): string {
  return composeFragmentShader(fragmentSource, CELESTIAL_GLSL)
}
