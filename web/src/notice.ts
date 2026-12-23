let timeout: number
const notice = document.getElementById('notice')!

export function notify(message: string, error = false) {
  clearTimeout(timeout)
  notice.textContent = message
  notice.hidden = false
  notice.classList.toggle('failure', error)
  timeout = window.setTimeout(hideNotice, error ? 6000 : 2600)
}

export function hideNotice() {
  notice.hidden = true
}
