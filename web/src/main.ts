import { createPlanet } from './planet'

const canvas = document.querySelector<HTMLCanvasElement>('#planet')!
const form = document.querySelector<HTMLFormElement>('#controls')!
const input = (id: string) => document.querySelector<HTMLInputElement>('#' + id)!
const seed = input('seed')
const pixels = input('pixels')
const speed = input('speed')
const play = document.querySelector<HTMLButtonElement>('#play')!
const status = document.querySelector<HTMLElement>('#status')!

function start() {
  const planet = createPlanet(canvas)
  const events = new AbortController()
  const { signal } = events
  let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches
  let seconds = 0
  let last = 0
  let frame = 0
  let [lightX, lightY] = planet.initialLight

  // 暂停和后台标签页不调度帧，恢复播放时不补算暂停的时间。
  function tick(now: number) {
    if (now - last >= 1000 / 30 - 1) {
      seconds += (now - last) / 1000 * speed.valueAsNumber
      planet.draw(seconds)
      last = now
    }
    frame = requestAnimationFrame(tick)
  }

  function updatePlayback() {
    cancelAnimationFrame(frame)
    if (playing && !document.hidden) {
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    status.textContent = playing ? '实时预览' : '已暂停'
    status.parentElement!.classList.toggle('paused', !playing)
    play.querySelector('span')!.textContent = playing ? '暂停' : '播放'
    play.querySelector('path')!.setAttribute('d', playing ? 'M8 5v14m8-14v14' : 'M6 4v16l13-8z')
  }

  function configure() {
    const size = pixels.valueAsNumber
    document.querySelector('#resolution')!.textContent = size + ' px'
    document.querySelector('#rate')!.textContent = speed.valueAsNumber.toFixed(1) + '×'
    for (const slider of [pixels, speed]) {
      const fraction = (slider.valueAsNumber - Number(slider.min)) / (Number(slider.max) - Number(slider.min))
      slider.style.setProperty('--progress', fraction * 100 + '%')
    }
    if (!seed.validity.valid) return
    planet.configure(seed.valueAsNumber, size, input('dither').checked, input('craters').checked)
    planet.draw(seconds)
  }

  function setLight(x: number, y: number) {
    lightX = Math.max(0, Math.min(x, 1))
    lightY = Math.max(0, Math.min(y, 1))
    planet.light(lightX, lightY)
    planet.draw(seconds)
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
  canvas.addEventListener('keydown', event => {
    const arrows: Record<string, number[]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    }
    if (!arrows[event.key]) return
    event.preventDefault()
    const [dx, dy] = arrows[event.key]
    setLight(lightX + dx * 0.04, lightY + dy * 0.04)
  }, { signal })

  form.addEventListener('input', configure, { signal })
  form.addEventListener('submit', event => event.preventDefault(), { signal })
  document.querySelector('#reset-settings')!.addEventListener('click', () => {
    form.reset()
    seconds = 0
    ;[lightX, lightY] = planet.initialLight
    planet.light(lightX, lightY)
    configure()
  }, { signal })
  document.querySelector('#random')!.addEventListener('click', () => {
    seed.valueAsNumber = Math.floor(Math.random() * 999) + 1
    configure()
  }, { signal })
  play.addEventListener('click', () => {
    playing = !playing
    updatePlayback()
  }, { signal })
  document.addEventListener('visibilitychange', updatePlayback, { signal })
  canvas.addEventListener('webglcontextrestored', configure, { signal })

  document.querySelector('#save')!.addEventListener('click', () => {
    if (!form.reportValidity()) return
    // 同步重绘当前帧即可读回，避免为截图始终保留 WebGL 绘图缓冲区。
    planet.draw(seconds)
    const link = document.createElement('a')
    link.download = 'planet-' + seed.value + '.png'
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
  configure()
  updatePlayback()
}

try {
  start()
} catch (error) {
  console.error(error)
  status.textContent = '渲染不可用'
  canvas.hidden = play.hidden = true
  document.querySelector<HTMLElement>('.error')!.hidden = false
  for (const field of form.querySelectorAll('button, input')) field.setAttribute('disabled', '')
}
