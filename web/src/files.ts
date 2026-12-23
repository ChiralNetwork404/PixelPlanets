import { parsePalette } from './palette'
import { decodeRecipe, encodeRecipe } from './recipe'
import { paletteOf, setPalette, type Editor, type Settings } from './state'
import { notify } from './notice'

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.download = name
  link.href = url
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function bindFiles(editor: Editor, defaults: Settings, refresh: () => void,
                          pause: () => void, signal: AbortSignal) {
  const button = (id: string, action: () => void) =>
    document.getElementById(id)!.addEventListener('click', action, { signal })

  const file = document.querySelector<HTMLInputElement>('#recipe-file')!
  button('load-recipe', () => file.click())
  file.addEventListener('change', async () => {
    const recipe = file.files?.[0]
    file.value = ''
    if (!recipe) return
    try {
      if (recipe.size > 64 * 1024) throw new Error('请选择不超过 64 KB 的 JSON 配方。')
      const frame = decodeRecipe(await recipe.text(), defaults)
      // 验证成功后才切换状态，暂停在配方记录的准确时间。
      pause()
      editor.restoreFrame(frame)
      refresh()
      notify('已恢复配方，停在保存的画面')
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法读取此配方', true)
    }
  }, { signal })
  button('save-recipe', () => {
    const { settings, seconds } = editor
    download('planet-' + settings.seed + '.json', encodeRecipe(settings, seconds), 'application/json')
    notify('已导出 JSON 配方')
  })

  const dialog = document.querySelector<HTMLDialogElement>('#hex-dialog')!
  const text = document.querySelector<HTMLTextAreaElement>('#hex-text')!
  const message = document.getElementById('hex-message')!
  const count = paletteOf(defaults).length
  document.getElementById('hex-guide')!.textContent = '按地表、陨石坑的顺序输入 ' + count + ' 个色值，可用换行、空格或逗号分隔。'
  button('edit-hex', () => {
    text.value = paletteOf(editor.settings).join('\n')
    message.textContent = ''
    dialog.showModal()
    text.select()
  })
  button('close-hex', () => dialog.close())
  text.addEventListener('input', () => { message.textContent = '' }, { signal })

  function onValid(id: string, use: (colors: string[]) => void) {
    button(id, () => {
      try {
        use(parsePalette(text.value, count))
      } catch (error) {
        message.textContent = error instanceof Error ? error.message : '配色无效'
        text.focus()
      }
    })
  }
  onValid('apply-hex', colors => {
    editor.edit(state => setPalette(state, colors))
    refresh()
    dialog.close()
  })
  onValid('download-hex', colors => download('palette.txt', colors.join('\n') + '\n', 'text/plain'))
  onValid('copy-hex', async colors => {
    try {
      await navigator.clipboard.writeText(colors.join('\n'))
      message.textContent = '已复制配色'
    } catch {
      text.select()
      message.textContent = '未能写入剪贴板，已选中文字，请手动复制。'
    }
  })
}
