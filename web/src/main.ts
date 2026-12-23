import layers from 'virtual:planet'
import { createPlanet } from './planet'
import { defaultsFor, createEditor } from './state'
import { bindControls } from './controls'
import { bindFiles } from './files'
import { hideNotice } from './notice'

const canvas = document.querySelector<HTMLCanvasElement>('#planet')!
const button = (id: string) => document.getElementById(id) as HTMLButtonElement
const play = button('play')
const status = document.getElementById('status')!

function start() {
  const defaults = defaultsFor(layers)
  const editor = createEditor(defaults)
  const planet = createPlanet(canvas, layers)
  const events = new AbortController()
  const { signal } = events
  document.addEventListener('pointerdown', hideNotice, { signal })
  document.addEventListener('keydown', hideNotice, { signal })
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let last = 0
  let frame = 0
  let lost = false
  let empty = false

  function tick(now: number) {
    if (now - last >= 1000 / 30 - 1) {
      editor.advance((now - last) / 1000)
      planet.draw(editor.seconds)
      last = now
    }
    frame = requestAnimationFrame(tick)
  }

  function playback(active: boolean) {
    playing = active
    cancelAnimationFrame(frame)
    const running = playing && !lost && !empty
    if (running && !document.hidden) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    status.textContent = lost ? '正在恢复画面' : running ? '实时预览' : '已暂停'
    status.parentElement!.classList.toggle('paused', !running)
    play.disabled = empty || lost
    play.querySelector('span')!.textContent = running ? '暂停' : '播放'
    play.querySelector('path')!.setAttribute('d', running ? 'M8 5v14m8-14v14' : 'M6 4v16l13-8z')
    button('save').disabled = lost || empty
  }

  const syncControls = bindControls(editor, defaults, refresh, signal)
  bindFiles(editor, defaults, refresh, () => playback(false), signal)

  function refresh() {
    syncControls()
    button('undo').disabled = !editor.canUndo
    button('redo').disabled = !editor.canRedo
    const hidden = !Object.values(editor.settings.layers).some(layer => layer.visible)
    if (hidden !== empty) {
      empty = hidden
      document.getElementById('empty')!.hidden = !empty
      playback(playing)
    }
    if (lost) return
    planet.configure(editor.settings)
    planet.draw(editor.seconds)
  }

  function change(action: () => void) {
    action()
    refresh()
  }
  button('undo').addEventListener('click', () => change(editor.undo), { signal })
  button('redo').addEventListener('click', () => change(editor.redo), { signal })
  button('reset-settings').addEventListener('click', () => change(editor.reset), { signal })
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return
    if (event.target instanceof HTMLInputElement && ['text', 'number'].includes(event.target.type)) return
    const key = event.key.toLowerCase()
    if (key !== 'z' && key !== 'y') return
    event.preventDefault()
    change(key === 'y' || event.shiftKey ? editor.redo : editor.undo)
  }, { signal })

  const percent = (n: number) => Math.round(Math.max(0, Math.min(n, 1)) * 100) / 100
  function setLight(x: number, y: number) {
    const [a, b] = [percent(x), percent(y)]
    if (a === editor.settings.light[0] && b === editor.settings.light[1]) return
    editor.edit(state => { state.light = [a, b] }, 'light')
    refresh()
  }

  function drag(event: PointerEvent) {
    if (!canvas.hasPointerCapture(event.pointerId)) return
    const rect = canvas.getBoundingClientRect()
    setLight((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height)
  }
  canvas.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return
    canvas.setPointerCapture(event.pointerId)
    drag(event)
  }, { signal })
  canvas.addEventListener('pointermove', drag, { signal })
  canvas.addEventListener('lostpointercapture', editor.endEdit, { signal })
  canvas.addEventListener('keydown', event => {
    const arrows: Record<string, number[]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    }
    if (!Object.hasOwn(arrows, event.key)) return
    event.preventDefault()
    const [dx, dy] = arrows[event.key]
    const [x, y] = editor.settings.light
    setLight(x + dx * 0.01, y + dy * 0.01)
  }, { signal })
  canvas.addEventListener('keyup', editor.endEdit, { signal })
  play.addEventListener('click', () => playback(!playing), { signal })
  document.addEventListener('visibilitychange', () => playback(playing), { signal })
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    lost = true
    playback(playing)
  }, { signal })
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
    refresh()
    playback(playing)
  }, { signal })

  button('save').addEventListener('click', () => {
    // 同步重绘当前帧即可读回，避免为截图始终保留 WebGL 绘图缓冲区。
    planet.draw(editor.seconds)
    const link = document.createElement('a')
    link.download = 'planet-' + editor.settings.seed + '.png'
    link.href = canvas.toDataURL('image/png')
    link.click()
  }, { signal })

  function dispose() {
    events.abort()
    cancelAnimationFrame(frame)
    planet.dispose()
  }
  window.addEventListener('pagehide', event => {
    if (!event.persisted) dispose()
  }, { signal })
  import.meta.hot?.dispose(dispose)
  refresh()
  playback(playing)
}

try {
  start()
} catch (error) {
  console.error(error)
  status.textContent = '渲染不可用'
  canvas.hidden = play.hidden = true
  document.querySelector<HTMLElement>('.error')!.hidden = false
  for (const field of document.querySelectorAll('button, input')) field.setAttribute('disabled', '')
}
