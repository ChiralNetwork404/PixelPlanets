import { defaultView, modelPixels, viewLimits } from './model/view.ts'
import { defaultMotion, type PresetSchema } from './presets/types.ts'
import { limits, paletteOf, setPalette, type Editor, type Settings } from './state.ts'
import { notify } from './notice.ts'

const input = (id: string) => document.getElementById(id) as HTMLInputElement

export function bindTabs(signal: AbortSignal) {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=tab]'))
  function select(active: HTMLButtonElement) {
    for (const button of buttons) {
      const selected = button === active
      button.tabIndex = selected ? 0 : -1
      button.setAttribute('aria-selected', String(selected))
      document.getElementById(button.getAttribute('aria-controls')!)!.hidden = !selected
    }
  }
  buttons.forEach(button => {
    button.addEventListener('click', () => select(button), { signal })
    button.addEventListener('keydown', event => {
      const visible = buttons.filter(item => !item.hidden)
      const index = visible.indexOf(button)
      const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: visible.length - 1 }
      if (!Object.hasOwn(target, event.key)) return
      event.preventDefault()
      const active = visible[(target[event.key as keyof typeof target] + visible.length) % visible.length]
      select(active)
      active.focus()
    }, { signal })
  })
}

export function renderPresetSwitcher(
  presets: readonly PresetSchema[],
  activeId: string,
  onSelect: (id: string) => void,
  signal: AbortSignal,
) {
  const switcher = document.getElementById('preset-switcher')!
  const focused = switcher.contains(document.activeElement)
  switcher.replaceChildren()
  switcher.hidden = presets.length <= 1
  if (presets.length <= 1) return
  for (const preset of presets) {
    const item = document.createElement('button')
    item.type = 'button'
    item.dataset.preset = preset.id
    item.textContent = preset.title
    item.setAttribute('aria-pressed', String(preset.id === activeId))
    item.addEventListener('click', () => onSelect(preset.id), { signal })
    switcher.append(item)
    if (focused && preset.id === activeId) item.focus({ preventScroll: true })
  }
}

function nextFullSeed(currentSeed: number, random: () => number = Math.random): number {
  const span = limits.seed.max
  const candidate = Math.floor(random() * span)
  return candidate >= currentSeed ? candidate + 1 : candidate
}

export function bindControls(
  editor: Editor,
  defaults: Settings,
  schema: PresetSchema,
  refresh: () => void,
  signal: AbortSignal,
) {
  const sync: ((settings: Settings) => void)[] = []
  const form = document.querySelector<HTMLFormElement>('#controls')!
  form.addEventListener('submit', event => event.preventDefault(), { signal })
  form.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement &&
        ['number', 'text'].includes(event.target.type)) {
      event.preventDefault()
      if (event.target.reportValidity()) event.target.blur()
    }
  }, { signal })

  function bind(field: HTMLInputElement, get: (state: Settings) => string,
                set: (state: Settings, field: HTMLInputElement) => void) {
    const render = (state: Settings) => {
      const value = get(state)
      if (field.type === 'checkbox') field.checked = value === 'true'
      else if (field.value !== value) field.value = value
    }
    sync.push(render)
    // 文本框输入完成后才提交，防止越界数值的有效前缀意外写入配方。
    const manual = field.type === 'number' || field.type === 'text'
    field.addEventListener(manual ? 'change' : 'input', () => {
      if (!field.validity.valid) return
      editor.edit(draft => set(draft, field), field.id)
      refresh()
    }, { signal })
    if (field.type === 'range') {
      for (const event of ['pointerup', 'lostpointercapture', 'keyup']) {
        field.addEventListener(event, editor.endEdit, { signal })
      }
    } else {
      field.addEventListener('change', editor.endEdit, { signal })
    }
    field.addEventListener('blur', () => {
      if (!field.validity.valid) {
        notify(field.type === 'number'
          ? '请输入 ' + field.min + ' 到 ' + field.max + ' 之间的整数。已恢复上次的值。'
          : '请使用六位 HEX 色值。已恢复上次的颜色。', true)
      }
      render(editor.settings)
      editor.endEdit()
    }, { signal })
  }

  function slider(parent: HTMLElement, id: string, label: string,
                  range: { min: number; max: number; step: number },
                  get: (state: Settings) => number, set: (state: Settings, value: number) => void,
                  unit = '') {
    const container = document.createElement('div')
    container.className = 'field'
    const title = document.createElement('label')
    title.htmlFor = id
    title.textContent = label
    const output = document.createElement('output')
    output.htmlFor.add(id)
    title.append(output)
    const field = document.createElement('input')
    Object.assign(field, { type: 'range', id }, range)
    container.append(title, field)
    parent.append(container)
    bind(field, state => String(get(state)), (state, control) => set(state, control.valueAsNumber))
    // 0.05 和 0.01 均需保留两位小数。
    const decimals = String(range.step).split('.')[1]?.length ?? 0
    sync.push(state => {
      const value = get(state)
      const progress = (value - range.min) / (Number(field.max) - range.min)
      field.style.setProperty('--progress', progress * 100 + '%')
      output.value = value.toFixed(decimals) + unit
    })
  }

  const sliders = document.getElementById('sliders')!
  const layers = document.getElementById('layers')!
  const colors = document.getElementById('colors')!
  sliders.replaceChildren()
  layers.replaceChildren()
  colors.replaceChildren()

  const viewSliders = document.getElementById('view-sliders')!
  viewSliders.replaceChildren()
  const viewTab = document.getElementById('tab-view')!
  const motionTab = document.getElementById('tab-motion')!
  sync.push(state => {
    viewTab.hidden = !state.view
    motionTab.hidden = !!state.view || !schema.motion
    if ([viewTab, motionTab].some(tab => tab.hidden && tab.getAttribute('aria-selected') === 'true')) {
      document.getElementById('tab-basic')!.click()
    }
    input('pixels').max = String(state.view ? modelPixels.max : limits.pixels.max)
  })
  const labels = { yaw: '方位角', pitch: '俯仰角', zoom: '缩放', relief: '地形起伏', ringTilt: '星环倾角' }
  for (const key of Object.keys(labels) as (keyof typeof viewLimits)[]) {
    const parent = key === 'ringTilt' ? document.getElementById('ring-tilt')! : viewSliders
    if (key === 'ringTilt') parent.replaceChildren()
    slider(parent, 'view-' + key, labels[key], viewLimits[key],
      state => (state.view ?? defaultView)[key],
      (state, value) => { if (state.view) state.view[key] = value },
      key === 'yaw' || key === 'pitch' || key === 'ringTilt' ? '°' : '%')
  }
  bind(input('view-rings'), state => String(!!state.view?.rings), (state, control) => {
    if (state.view) state.view.rings = control.checked
  })
  sync.push(state => { document.getElementById('ring-tilt')!.hidden = !state.view?.rings })

  const effects = document.getElementById('effects')!
  effects.replaceChildren()
  const motion = schema.motion
  if (motion) {
    document.getElementById('cycle-label')!.textContent = schema.cycleSeconds + ' 秒循环'
    const note = document.getElementById('motion-note')!
    bind(input('motion-enabled'), state => String(!!state.motion?.enabled), (state, control) => {
      state.motion ??= defaultMotion(motion)
      state.motion.enabled = control.checked
    })
    for (const [id, spec] of Object.entries(motion)) {
      const row = document.createElement('div')
      const toggle = document.createElement('input')
      Object.assign(toggle, { type: 'checkbox', id: 'enable-' + id })
      toggle.setAttribute('role', 'switch')
      toggle.setAttribute('aria-label', '开启' + spec.label)
      row.append(toggle)
      effects.append(row)
      bind(toggle, state => String(!!state.motion?.effects[id].enabled),
        (state, control) => { if (state.motion) state.motion.effects[id].enabled = control.checked })
      slider(row, 'effect-' + id, spec.label, spec,
        state => state.motion?.effects[id].value ?? spec.default,
        (state, value) => { if (state.motion) state.motion.effects[id].value = value }, spec.unit)
      const range = input('effect-' + id)
      sync.push(state => {
        const reason = spec.unavailable?.(state)
        toggle.disabled = !state.motion?.enabled || !!reason
        range.disabled = toggle.disabled || !toggle.checked
        row.title = reason ?? ''
      })
    }
    sync.push(state => {
      const reasons = new Set(Object.values(motion).map(spec => spec.unavailable?.(state)).filter(Boolean))
      note.textContent = state.motion?.enabled ? [...reasons].join('，') : '当前为经典画面。开启动态生态后可调整各项效果。'
      note.hidden = !note.textContent
    })
  }

  const seed = input('seed')
  Object.assign(seed, limits.seed)
  bind(seed, state => String(state.seed), (state, control) => { state.seed = control.valueAsNumber })
  bind(input('dither'), state => String(state.dither), (state, control) => { state.dither = control.checked })
  for (const [axis, id] of ['light-x', 'light-y'].entries()) {
    bind(input(id), state => String(Math.round(state.light[axis] * 100)),
      (state, control) => { state.light[axis] = control.valueAsNumber / 100 })
  }
  const controls = { pixels: ['像素分辨率', ' px'], rotation: ['旋转角度', '°'], speed: ['动画速度', '×'] }
  for (const key of Object.keys(controls) as (keyof typeof controls)[]) {
    slider(sliders, key, controls[key][0], limits[key],
      state => state[key], (state, value) => { state[key] = value }, controls[key][1])
  }

  for (const layerSchema of schema.layers) {
    const { id, label, colorLabels, params, requires } = layerSchema
    const layer = defaults.layers[id]
    const row = document.createElement('div')
    row.className = 'layer'
    const visible = document.createElement('input')
    Object.assign(visible, { type: 'checkbox', id: id.toLowerCase() })
    visible.setAttribute('role', 'switch')
    visible.setAttribute('aria-label', '显示' + label)
    visible.title = '显示' + label
    row.append(visible)
    layers.append(row)
    bind(visible, state => String(state.layers[id].visible),
      (state, control) => { state.layers[id].visible = control.checked })
    if (requires) {
      const dependency = schema.layers.find(item => item.id === requires)!
      const hint = document.createElement('span')
      hint.className = 'layer-hint'
      hint.textContent = '需要开启' + dependency.label
      row.append(hint)
      sync.push(state => {
        const disabled = !state.layers[requires].visible
        visible.disabled = disabled
        visible.checked = !disabled && state.layers[id].visible
        visible.title = disabled ? hint.textContent! : '显示' + label
        hint.hidden = !disabled
      })
    }

    const details = document.createElement('details')
    const summary = document.createElement('summary')
    summary.textContent = label
    summary.title = '展开或折叠' + label + '参数'
    details.name = 'layer-settings'
    details.open = layers.childElementCount === 1
    details.append(summary)
    for (const [key, range] of Object.entries(params)) {
      slider(details, id + '-' + key, range.label, range,
        state => state.layers[id].params[key],
        (state, value) => { state.layers[id].params[key] = value },
        range.unit ?? '')
    }
    if (Object.keys(params).length) row.append(details)
    else row.append(label)

    const group = document.createElement('fieldset')
    const legend = document.createElement('legend')
    legend.textContent = label
    group.append(legend)
    layer.colors.forEach((_, index) => {
      const cell = document.createElement('div')
      const picker = document.createElement('input')
      const hex = document.createElement('input')
      const role = colorLabels?.[index]
      const name = role ? `${label}颜色 ${index + 1}（${role}）` : `${label}颜色 ${index + 1}`
      const key = id + '-color-' + index
      Object.assign(picker, { type: 'color', id: key, title: name })
      Object.assign(hex, { type: 'text', id: key + '-hex', pattern: '#?[0-9a-fA-F]{6}',
        required: true, maxLength: 7, spellcheck: false, title: '输入六位十六进制颜色' })
      picker.setAttribute('aria-label', name)
      hex.setAttribute('aria-label', name + ' HEX')
      const get = (state: Settings) => state.layers[id].colors[index]
      const set = (state: Settings, control: HTMLInputElement) => {
        state.layers[id].colors[index] = '#' + control.value.replace('#', '').toLowerCase()
      }
      bind(picker, get, set)
      bind(hex, get, set)
      hex.addEventListener('focus', () => hex.select(), { signal })
      if (role) {
        const caption = document.createElement('span')
        caption.className = 'swatch-label'
        caption.textContent = role
        caption.title = role
        cell.append(caption)
      }
      cell.append(picker, hex)
      group.append(cell)
    })
    if (layer.colors.length) colors.append(group)
  }

  function action(id: string, update: (state: Settings) => void) {
    document.getElementById(id)!.addEventListener('click', () => {
      editor.edit(update)
      refresh()
    }, { signal })
  }
  const chooseSeed = schema.nextSeed ?? nextFullSeed
  action('random', state => { state.seed = chooseSeed(state.seed) })
  action('random-colors', state => setPalette(state, schema.randomPalette()))
  action('reset-colors', state => setPalette(state, paletteOf(defaults)))

  return () => {
    for (const render of sync) render(editor.settings)
  }
}
