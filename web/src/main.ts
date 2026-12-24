import { createPlanetRenderer, type RendererStats } from './planet.ts'
import { PRESETS } from './presets/index.ts'
import { previewModeFor, type PreviewMode, type PresetDefinition } from './presets/types.ts'
import { createSessionManager, type Frame } from './state.ts'
import { bindControls, bindTabs, renderPresetSwitcher } from './controls.ts'
import { bindFiles } from './files.ts'
import { hideNotice, notify } from './notice.ts'

const canvas = document.querySelector<HTMLCanvasElement>('#planet')!
const button = (id: string) => document.getElementById(id) as HTMLButtonElement
const play = button('play')
const status = document.getElementById('status')!

export type AppHandle = {
  readonly activePresetId: string
  stats: () => RendererStats
}

declare global {
  interface Window {
    pixelPlanets?: AppHandle
  }
}

function start(initialPresets: readonly PresetDefinition[]) {
  const planet = createPlanetRenderer(canvas)
  const appEvents = new AbortController()
  const { signal } = appEvents
  let presetEvents: AbortController | undefined
  const sessions = createSessionManager(initialPresets)
  let syncControls = () => {}

  document.addEventListener('pointerdown', hideNotice, { signal })
  document.addEventListener('keydown', hideNotice, { signal })
  bindTabs(signal)

  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let last = 0
  let frame = 0
  let lost = false
  let mode: PreviewMode = 'empty'

  function tick(now: number) {
    if (now - last >= 1000 / 30 - 1) {
      sessions.editor.advance((now - last) / 1000)
      planet.draw(sessions.editor.seconds)
      last = now
    }
    frame = requestAnimationFrame(tick)
  }

  function playback(active: boolean) {
    playing = active
    cancelAnimationFrame(frame)
    const running = playing && !lost && mode === 'animated'
    if (running && !document.hidden) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    status.textContent = lost ? '正在恢复画面' : running ? '实时预览' : mode === 'static' ? '静态预览' : '已暂停'
    status.parentElement!.classList.toggle('paused', !running)
    play.disabled = mode !== 'animated' || lost
    play.title = mode === 'static' ? '当前设置下画面静止' : ''
    play.querySelector('span')!.textContent = running ? '暂停' : '播放'
    play.querySelector('path')!.setAttribute('d', running ? 'M8 5v14m8-14v14' : 'M6 4v16l13-8z')
    button('save').disabled = lost || mode === 'empty'
  }

  function syncUI(restart = false) {
    syncControls()
    button('undo').disabled = !sessions.editor.canUndo
    button('redo').disabled = !sessions.editor.canRedo
    const next = previewModeFor(sessions.active, sessions.editor.settings)
    if (restart || next !== mode) {
      mode = next
      document.getElementById('empty')!.hidden = mode !== 'empty'
      playback(playing)
    }
  }

  function drawFrame({ settings, seconds }: Frame) {
    planet.configure(settings)
    planet.draw(seconds)
  }

  function refresh() {
    syncUI()
    if (!lost) drawFrame(sessions.editor)
  }

  function bindActivePreset() {
    const active = sessions.active
    presetEvents?.abort()
    presetEvents = new AbortController()
    document.title = 'PixelPlanets · ' + active.title
    document.getElementById('planet-subtitle')!.textContent = active.subtitle
    document.getElementById('planet-name')!.textContent = active.title
    canvas.setAttribute('aria-label', active.title + '，可拖动或用方向键调整光照')

    renderPresetSwitcher(sessions.presets, active.id, switchPreset, presetEvents.signal)
    syncControls = bindControls(sessions.editor, sessions.defaults, active, refresh, presetEvents.signal)
    syncHexGuide()
  }

  // 先绘制候选帧。成功前保留旧会话、历史、播放意图和事件绑定。
  function activate(id: string, recipe?: Frame) {
    if (lost) throw new Error('正在恢复画面，请稍后重试。')
    const { preset, editor } = sessions.getSession(id)
    const switching = id !== sessions.active.id
    if (!switching && !recipe) return
    try {
      if (switching) planet.mount(preset.pipeline, preset.cycleSeconds, recipe ?? editor)
      else drawFrame(recipe!)
    } catch (error) {
      // 准备候选帧时画布尺寸可能改变，按原时间重新绘制旧星。
      drawFrame(sessions.editor)
      throw error
    }
    if (recipe) {
      sessions.applyRecipe({ presetId: id, settings: recipe.settings, seconds: recipe.seconds })
      playing = false
    } else {
      sessions.select(id)
    }
    if (switching) bindActivePreset()
    syncUI(true)
  }

  function switchPreset(id: string) {
    try {
      activate(id)
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法切换天体预设。', true)
    }
  }

  const syncHexGuide = bindFiles(sessions, recipe => activate(recipe.presetId, recipe), refresh, signal)

  function change(action: () => void) {
    action()
    refresh()
  }
  button('undo').addEventListener('click', () => change(() => sessions.editor.undo()), { signal })
  button('redo').addEventListener('click', () => change(() => sessions.editor.redo()), { signal })
  button('reset-settings').addEventListener('click', () => change(() => sessions.editor.reset()), { signal })
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return
    if (event.target instanceof HTMLInputElement && ['text', 'number'].includes(event.target.type)) return
    const key = event.key.toLowerCase()
    if (key !== 'z' && key !== 'y') return
    event.preventDefault()
    change(() => (key === 'y' || event.shiftKey ? sessions.editor.redo() : sessions.editor.undo()))
  }, { signal })

  const percent = (n: number) => Math.round(Math.max(0, Math.min(n, 1)) * 100) / 100
  function setLight(x: number, y: number) {
    const [a, b] = [percent(x), percent(y)]
    const current = sessions.editor.settings.light
    if (a === current[0] && b === current[1]) return
    sessions.editor.edit(state => { state.light = [a, b] }, 'light')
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
  canvas.addEventListener('lostpointercapture', () => sessions.editor.endEdit(), { signal })
  canvas.addEventListener('keydown', event => {
    const arrows: Record<string, number[]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    }
    if (!Object.hasOwn(arrows, event.key)) return
    event.preventDefault()
    const [dx, dy] = arrows[event.key]
    const [x, y] = sessions.editor.settings.light
    setLight(x + dx * 0.01, y + dy * 0.01)
  }, { signal })
  canvas.addEventListener('keyup', () => sessions.editor.endEdit(), { signal })
  play.addEventListener('click', () => playback(!playing), { signal })
  document.addEventListener('visibilitychange', () => playback(playing), { signal })
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    lost = true
    playback(playing)
  }, { signal })
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      // 上下文恢复后原缓存中的 GPU 数据已失效，必须重建所有离屏纹理。
      planet.mount(sessions.active.pipeline, sessions.active.cycleSeconds, sessions.editor)
      lost = false
      syncUI(true)
    } catch (error) {
      status.textContent = '恢复失败'
      notify(error instanceof Error ? error.message : '请保存配方后刷新页面。', true)
    }
  }, { signal })

  button('save').addEventListener('click', () => {
    // 同步重绘当前帧即可读回，避免为截图始终保留 WebGL 绘图缓冲区。
    planet.draw(sessions.editor.seconds)
    if (!planet.hasVisiblePixels()) {
      notify('当前帧完全透明，请调整图层或参数后再保存。', true)
      return
    }
    const link = document.createElement('a')
    link.download = 'planet-' + sessions.editor.settings.seed + '.png'
    link.href = canvas.toDataURL('image/png')
    link.click()
  }, { signal })

  function dispose() {
    presetEvents?.abort()
    appEvents.abort()
    cancelAnimationFrame(frame)
    planet.dispose()
    delete window.pixelPlanets
  }
  window.addEventListener('pagehide', event => {
    if (!event.persisted) dispose()
  }, { signal })
  import.meta.hot?.dispose(dispose)

  planet.mount(sessions.active.pipeline, sessions.active.cycleSeconds, sessions.editor)
  bindActivePreset()
  syncUI(true)

  window.pixelPlanets = {
    get activePresetId() { return sessions.active.id },
    stats: () => planet.stats(),
  }
}

try {
  start(PRESETS)
} catch (error) {
  console.error(error)
  status.textContent = '渲染不可用'
  canvas.hidden = play.hidden = true
  document.querySelector<HTMLElement>('.error')!.hidden = false
  for (const field of document.querySelectorAll('button, input')) field.setAttribute('disabled', '')
}
