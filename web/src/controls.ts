import { layerControls, limits, paletteOf, setPalette, type Editor, type Settings } from './state'
import { randomPalette } from './palette'
import { notify } from './notice'

const names: Record<string, string> = { Ground: '地表', Craters: '陨石坑' }
const input = (id: string) => document.getElementById(id) as HTMLInputElement

function tabs(signal: AbortSignal) {
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[role=tab]'))
  function select(active: HTMLButtonElement) {
    for (const button of buttons) {
      const selected = button === active
      button.tabIndex = selected ? 0 : -1
      button.setAttribute('aria-selected', String(selected))
      document.getElementById(button.getAttribute('aria-controls')!)!.hidden = !selected
    }
  }
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => select(button), { signal })
    button.addEventListener('keydown', event => {
      const target = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: buttons.length - 1 }
      if (!Object.hasOwn(target, event.key)) return
      event.preventDefault()
      const active = buttons[(target[event.key as keyof typeof target] + buttons.length) % buttons.length]
      select(active)
      active.focus()
    }, { signal })
  })
}

export function bindControls(editor: Editor, defaults: Settings, refresh: () => void, signal: AbortSignal) {
  tabs(signal)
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
    sync.push(state => {
      const value = get(state)
      const progress = (value - range.min) / (range.max - range.min)
      field.style.setProperty('--progress', progress * 100 + '%')
      output.value = value.toFixed(Math.round(-Math.log10(range.step))) + unit
    })
  }

  const sliders = document.getElementById('sliders')!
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

  const layers = document.getElementById('layers')!
  const colors = document.getElementById('colors')!
  for (const [id, layer] of Object.entries(defaults.layers)) {
    const label = names[id] ?? id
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

    const details = document.createElement('details')
    const summary = document.createElement('summary')
    summary.textContent = label
    summary.title = '展开或折叠' + label + '参数'
    details.name = 'layer-settings'
    details.open = layers.childElementCount === 1
    details.append(summary)
    for (const key of Object.keys(layer.params)) {
      const range = layerControls[key]
      slider(details, id + '-' + key, range.label, range,
        state => state.layers[id].params[key], (state, value) => { state.layers[id].params[key] = value })
    }
    if (Object.keys(layer.params).length) row.append(details)
    else row.append(label)

    const group = document.createElement('fieldset')
    const legend = document.createElement('legend')
    legend.textContent = label
    group.append(legend)
    layer.colors.forEach((_, index) => {
      const cell = document.createElement('div')
      const picker = document.createElement('input')
      const hex = document.createElement('input')
      const name = label + '颜色 ' + (index + 1)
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
  action('random', state => {
    const other = Math.floor(Math.random() * 998) + 1
    state.seed = other >= state.seed % 1000 ? other + 1 : other
  })
  action('random-colors', state => setPalette(state, randomPalette()))
  action('reset-colors', state => setPalette(state, paletteOf(defaults)))

  return () => {
    for (const render of sync) render(editor.settings)
  }
}
