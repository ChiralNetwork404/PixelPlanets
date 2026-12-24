import { createPlanetRenderer, type RendererStats } from './planet.ts'
import { PRESETS } from './presets/index.ts'
import { previewModeFor, type PreviewMode, type PresetDefinition } from './presets/types.ts'
import { createSessionManager, limits, type Frame } from './state.ts'
import { bindControls, bindTabs, renderPresetSwitcher } from './controls.ts'
import { bindNavigation } from './model/navigation.ts'
import { defaultView, type ModelView } from './model/view.ts'
import { encodeModel } from './model/export.ts'
import { bindFiles, downloadBlob } from './files.ts'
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
  const sessions = createSessionManager(initialPresets, document.body.dataset.initialPreset)
  let syncControls = () => {}

  document.addEventListener('pointerdown', hideNotice, { signal })
  document.addEventListener('keydown', hideNotice, { signal })
  bindTabs(signal)

  const previewPanel = canvas.closest<HTMLElement>('.preview')!
  const skies = document.querySelectorAll<HTMLButtonElement>('#backgrounds button')
  for (const sky of skies) {
    sky.addEventListener('click', () => {
      previewPanel.dataset.sky = sky.dataset.sky
      for (const item of skies) item.setAttribute('aria-pressed', String(sky === item))
    }, { signal })
  }
  const moments = document.getElementById('moments')!
  const timeline = document.getElementById('timeline')!
  const seek = document.querySelector<HTMLInputElement>('#seek')!
  const elapsed = document.querySelector<HTMLOutputElement>('#elapsed')!
  function syncTime() {
    if (timeline.hidden) return
    const cycle = sessions.active.cycleSeconds
    const time = sessions.editor.seconds % cycle
    seek.value = String(time)
    seek.style.setProperty('--progress', time * 100 / cycle + '%')
    elapsed.value = time.toFixed(1) + ' s'
    for (const mark of moments.querySelectorAll('button')) {
      const selected = Math.abs(Number(mark.dataset.time) - time) < 0.005
      if (mark.matches('[aria-pressed=true]') !== selected) mark.setAttribute('aria-pressed', String(selected))
    }
  }

  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let last = 0
  let frame = 0
  let lost = false
  let exporting = false
  const lastViews = new Map<string, { view: ModelView; pixels: number }>()
  let mode: PreviewMode = 'empty'

  function tick(now: number) {
    if (now - last >= 1000 / 30 - 1) {
      sessions.editor.advance((now - last) / 1000)
      planet.draw(sessions.editor.seconds)
      syncTime()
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
    seek.disabled = play.disabled
    play.title = mode === 'static' ? '当前设置下画面静止' : ''
    play.querySelector('span')!.textContent = running ? '暂停' : '播放'
    play.querySelector('path')!.setAttribute('d', running ? 'M8 5v14m8-14v14' : 'M6 4v16l13-8z')
    button('save').disabled = lost || mode === 'empty'
  }

  function syncExport() {
    button('save-model').hidden = !sessions.editor.settings.view
    button('save-model').disabled = exporting || lost || mode === 'empty'
  }

  function syncUI(restart = false) {
    syncControls()
    canvas.style.setProperty('--native-width', sessions.editor.settings.pixels + 'px')
    timeline.hidden = !sessions.active.motion || !!sessions.editor.settings.view
    seek.max = String(sessions.active.cycleSeconds - Number(seek.step))
    const marks = sessions.active.moments?.(sessions.editor.settings) ?? []
    moments.hidden = timeline.hidden || !marks.length
    if (marks.length !== moments.childElementCount ||
        marks.some(({ seconds }, i) => moments.children[i].getAttribute('data-time') !== String(seconds))) {
      moments.replaceChildren(...marks.map(({ label, seconds }) => {
        const mark = document.createElement('button')
        mark.type = 'button'
        mark.dataset.time = String(seconds)
        mark.title = '暂停在第 ' + seconds + ' 秒'
        mark.textContent = label
        mark.setAttribute('aria-pressed', 'false')
        return mark
      }))
    }
    syncTime()
    button('undo').disabled = !sessions.editor.canUndo
    button('redo').disabled = !sessions.editor.canRedo
    const next = previewModeFor(sessions.active, sessions.editor.settings)
    if (restart || next !== mode) {
      mode = next
      document.getElementById('empty')!.hidden = mode !== 'empty'
      playback(playing)
    }
    syncExport()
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
    document.querySelector<HTMLElement>('.modes')!.hidden = !active.model

    previewPanel.classList.toggle('timed', !!active.moments)
    renderPresetSwitcher(sessions.presets, active.id, switchPreset, presetEvents.signal)
    const controls = bindControls(sessions.editor, sessions.defaults, active, refresh, presetEvents.signal)
    const navigation = bindNavigation(canvas, sessions.editor, active.title, refresh, presetEvents.signal)
    syncControls = () => { controls(); navigation() }
    syncHexGuide()
  }

  function pipelineFor(preset: PresetDefinition, frame: Frame) {
    if (!frame.settings.view) return preset.pipeline
    if (!preset.model) throw new Error('此预设不支持三维视图。')
    return preset.model
  }

  // 切星、切模式、导入和跨模式撤销都在修改会话前验证候选帧。
  function preview(candidate: Frame, preset = sessions.active) {
    if (lost) throw new Error('正在恢复画面，请稍后重试。')
    const previous = sessions.editor
    const pipeline = pipelineFor(preset, candidate)
    try {
      if (pipeline === pipelineFor(sessions.active, previous)) drawFrame(candidate)
      else planet.mount(pipeline, preset.cycleSeconds, candidate)
    } catch (error) {
      drawFrame(previous)
      throw error
    }
    if (previous.settings.view && !candidate.settings.view) {
      lastViews.set(sessions.active.id, { view: previous.settings.view, pixels: previous.settings.pixels })
    }
  }

  function activate(id: string, recipe?: Frame) {
    const { preset, editor } = sessions.getSession(id)
    const switching = id !== sessions.active.id
    if (!switching && !recipe) return
    preview(recipe ?? editor, preset)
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
    try {
      action()
      syncUI()
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法切换画面。', true)
    }
  }

  function replace(next: Frame) {
    preview(next)
    sessions.editor.restoreFrame(next)
  }

  function setModel(model: boolean) {
    const { settings, seconds } = sessions.editor
    if (model === !!settings.view) return
    const next = structuredClone(settings)
    if (model) {
      const last = lastViews.get(sessions.active.id)
      next.view = { ...(last?.view ?? defaultView) }
      // 只有离开高清模型导致分辨率被截断时，才恢复先前大于 256 的值。
      if (last && last.pixels > limits.pixels.max && next.pixels === limits.pixels.max) {
        next.pixels = last.pixels
      }
    } else {
      delete next.view
      next.pixels = Math.min(next.pixels, limits.pixels.max)
    }
    change(() => replace({ settings: next, seconds }))
  }
  const undo = () => change(() => sessions.editor.undo(preview))
  const redo = () => change(() => sessions.editor.redo(preview))
  button('mode-pixel').addEventListener('click', () => setModel(false), { signal })
  button('mode-model').addEventListener('click', () => setModel(true), { signal })
  button('undo').addEventListener('click', undo, { signal })
  button('redo').addEventListener('click', redo, { signal })
  button('reset-settings').addEventListener('click', () => change(() => {
    const settings = structuredClone(sessions.defaults)
    if (sessions.editor.settings.view) settings.view = { ...defaultView }
    replace({ settings, seconds: sessions.active.openingSeconds ?? 0 })
  }), { signal })
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || document.querySelector('dialog[open]')) return
    if (event.target instanceof HTMLInputElement && ['text', 'number'].includes(event.target.type)) return
    const key = event.key.toLowerCase()
    if (key !== 'z' && key !== 'y') return
    event.preventDefault()
    if (key === 'y' || event.shiftKey) redo()
    else undo()
  }, { signal })

  play.addEventListener('click', () => playback(!playing), { signal })
  function seekTo(seconds: number) {
    if (lost || seek.disabled) return
    playback(false)
    sessions.editor.seek(seconds)
    syncTime()
    planet.draw(sessions.editor.seconds)
  }
  moments.addEventListener('click', event => {
    if (event.target instanceof HTMLButtonElement) seekTo(Number(event.target.dataset.time))
  }, { signal })
  seek.addEventListener('input', () => seekTo(seek.valueAsNumber), { signal })
  document.addEventListener('visibilitychange', () => playback(playing), { signal })
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    lost = true
    playback(playing)
    syncExport()
  }, { signal })
  canvas.addEventListener('webglcontextrestored', () => {
    try {
      // 上下文恢复后原缓存中的 GPU 数据已失效，必须重建所有离屏纹理。
      planet.mount(pipelineFor(sessions.active, sessions.editor), sessions.active.cycleSeconds, sessions.editor)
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

  button('save-model').addEventListener('click', async () => {
    exporting = true
    syncExport()
    const name = sessions.active.id + '-' + sessions.editor.settings.seed + '.glb'
    try {
      // 先冻结点击时刻的几何和材质，再异步编码。动态加载导出器不阻塞初始预览。
      const blob = await encodeModel(planet.snapshot())
      if (signal.aborted) return
      downloadBlob(name, blob)
      notify('已导出静态 GLB 模型，光照与配色已烘焙')
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法导出三维模型。', true)
    } finally {
      exporting = false
      syncExport()
    }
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

  planet.mount(pipelineFor(sessions.active, sessions.editor), sessions.active.cycleSeconds, sessions.editor)
  bindActivePreset()
  syncUI(true)
  if (sessions.active.motion) button('tab-motion').click()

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
