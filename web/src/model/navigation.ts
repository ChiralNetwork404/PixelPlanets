import type { Editor } from '../state.ts'
import { homeView, orbit, viewLimits, type ModelView } from './view.ts'

const button = (id: string) => document.getElementById(id) as HTMLButtonElement
const percent = (n: number) => Math.round(Math.max(0, Math.min(n, 1)) * 100) / 100
type Point = { x: number; y: number }

export function bindNavigation(
  canvas: HTMLCanvasElement, editor: Editor, title: string, refresh: () => void, signal: AbortSignal,
) {
  let lightTool = false
  let model = false
  let wheelTimer = 0
  const pointers = new Map<number, Point>()
  let anchor: { point: Point; view: ModelView; distance: number } | undefined
  signal.addEventListener('abort', () => clearTimeout(wheelTimer))

  function sync() {
    const { view } = editor.settings
    if (model !== !!view) {
      model = !!view
      pointers.clear()
      anchor = undefined
      lightTool = false
    }
    const preview = canvas.closest('.preview')!
    preview.classList.toggle('model', model)
    preview.querySelector<HTMLElement>('.hint')!.hidden = model
    document.getElementById('tools')!.hidden = !model
    document.getElementById('zoom-tools')!.hidden = !model
    canvas.classList.toggle('orbit', model && !lightTool)
    canvas.setAttribute('aria-label', title + (model && !lightTool
      ? '，拖动或方向键环绕，加减键缩放，Home 复位视角' : '，可拖动或用方向键调整光照'))
    button('mode-pixel').setAttribute('aria-pressed', String(!model))
    button('mode-model').setAttribute('aria-pressed', String(model))
    button('orbit').setAttribute('aria-pressed', String(!lightTool))
    button('illuminate').setAttribute('aria-pressed', String(lightTool))
    if (view) {
      button('home-view').textContent = view.zoom + '%'
      button('zoom-in').disabled = view.zoom >= viewLimits.zoom.max
      button('zoom-out').disabled = view.zoom <= viewLimits.zoom.min
    }
  }

  function move(next: ModelView, group?: string) {
    const view = editor.settings.view
    if (!view || (view.yaw === next.yaw && view.pitch === next.pitch && view.zoom === next.zoom)) return
    editor.edit(state => { state.view = next }, group)
    refresh()
  }
  function home() {
    if (editor.settings.view) move({ ...editor.settings.view, ...homeView })
  }
  function zoomBy(delta: number, group?: string) {
    const v = editor.settings.view
    if (v) move(orbit(v, v.yaw, v.pitch, v.zoom + delta), group)
  }
  function light(x: number, y: number) {
    const [a, b] = [percent(x), percent(y)]
    const current = editor.settings.light
    if (a === current[0] && b === current[1]) return
    editor.edit(state => { state.light = [a, b] }, 'light')
    refresh()
  }
  button('orbit').addEventListener('click', () => { lightTool = false; sync() }, { signal })
  button('illuminate').addEventListener('click', () => { lightTool = true; sync() }, { signal })
  button('home-view').addEventListener('click', home, { signal })
  button('reset-view').addEventListener('click', home, { signal })
  button('zoom-in').addEventListener('click', () => zoomBy(10), { signal })
  button('zoom-out').addEventListener('click', () => zoomBy(-10), { signal })

  function beginOrbit() {
    const view = editor.settings.view
    const [point, other] = pointers.values()
    anchor = view && point ? {
      point, view, distance: other ? Math.max(1, Math.hypot(other.x - point.x, other.y - point.y)) : 0,
    } : undefined
  }
  function drag(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return
    const rect = canvas.getBoundingClientRect()
    const point = { x: event.clientX, y: event.clientY }
    pointers.set(event.pointerId, point)
    if (!anchor) {
      light((point.x - rect.left) / rect.width, (point.y - rect.top) / rect.height)
      return
    }
    const { view, distance } = anchor
    if (distance) {
      const [a, b] = pointers.values()
      const ratio = Math.hypot(a.x - b.x, a.y - b.y) / distance
      move(orbit(view, view.yaw, view.pitch, view.zoom * ratio), 'gesture')
    } else {
      const speed = 180 / (rect.width * (view.zoom / 100))
      move(orbit(view, view.yaw - (point.x - anchor.point.x) * speed,
        view.pitch + (point.y - anchor.point.y) * speed), 'gesture')
    }
  }
  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointers.size >= 2 || (!event.isPrimary && !anchor)) return
    clearTimeout(wheelTimer)
    canvas.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (model && (!lightTool && !event.shiftKey || pointers.size > 1)) beginOrbit()
    else drag(event)
  }, { signal })
  canvas.addEventListener('pointermove', drag, { signal })
  function endPointer(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return
    beginOrbit()
    if (!pointers.size) editor.endEdit()
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(name, endPointer, { signal })
  }
  canvas.addEventListener('wheel', event => {
    if (!model || event.ctrlKey || pointers.size || !event.deltaY) return
    event.preventDefault()
    zoomBy(-Math.sign(event.deltaY) * 5, 'wheel')
    clearTimeout(wheelTimer)
    wheelTimer = window.setTimeout(editor.endEdit, 220)
  }, { signal, passive: false })

  canvas.addEventListener('keydown', event => {
    const view = editor.settings.view
    if (view && ['Home', '+', '=', '-'].includes(event.key)) {
      event.preventDefault()
      if (event.key === 'Home') home()
      else zoomBy(event.key === '-' ? -5 : 5, 'keyboard')
      return
    }
    const arrows: Record<string, number[]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    }
    if (!Object.hasOwn(arrows, event.key)) return
    event.preventDefault()
    const [dx, dy] = arrows[event.key]
    if (view && !lightTool && !event.shiftKey) {
      move(orbit(view, view.yaw + dx * 5, view.pitch - dy * 5), 'keyboard')
    } else {
      const [x, y] = editor.settings.light
      light(x + dx * 0.01, y + dy * 0.01)
    }
  }, { signal })
  canvas.addEventListener('keyup', editor.endEdit, { signal })
  return sync
}
