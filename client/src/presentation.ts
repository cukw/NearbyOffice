import type { Participant, RoomFile } from './types'

export function presentation(socket: WebSocket, roomId: string,
  display: (image?: HTMLImageElement) => void, status: (message: string, state?: string) => void) {
  const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!
  const input = document.querySelector<HTMLInputElement>('#material')!
  const dialog = document.querySelector('dialog')!
  const page = document.querySelector<HTMLElement>('#page')!
  const share = button('share'), expand = button('expand'), stop = button('stop')
  const previous = button('previous'), next = button('next')
  let token = '', allowed = false, current = 1, file: RoomFile | null = null
  let upload: AbortController | undefined
  let loading: HTMLImageElement | undefined

  function controls() {
    share.hidden = !allowed
    share.disabled = !!upload
    share.textContent = upload ? 'Uploading…' : file ? 'Replace file' : 'Present file'
    stop.hidden = !allowed || !file
    stop.disabled = !!upload
    expand.hidden = !file
    previous.hidden = next.hidden = !allowed || !file || file.pages.length < 2
    previous.disabled = current <= 1
    next.disabled = current >= (file?.pages.length ?? 0)
    expand.textContent = file ? current + ' / ' + file.pages.length + ' · ' + file.name : ''
  }

  function send(message: object) {
    if (allowed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }
  previous.onclick = () => send({ type: 'slide:change', page: current - 1 })
  next.onclick = () => send({ type: 'slide:change', page: current + 1 })
  stop.onclick = () => send({ type: 'file:set', fileId: null })
  expand.onclick = () => dialog.showModal()
  button('close').onclick = () => dialog.close()
  share.onclick = () => input.click()
  input.onchange = async () => {
    const selected = input.files?.[0]
    input.value = ''
    if (!selected || !allowed || upload) return
    if (selected.size > 50 * 1024 * 1024) return status('Files must be 50 MB or smaller.', 'offline')
    const body = new FormData()
    body.append('file', selected)
    const request = upload = new AbortController()
    controls()
    try {
      const response = await fetch('/api/rooms/' + roomId + '/upload', {
        method: 'POST', headers: { Authorization: 'Bearer ' + token }, body, signal: request.signal,
      })
      const result = await response.json()
      if (request.signal.aborted) return
      if (!response.ok) return status(result.error || 'Upload failed', 'offline')
      send({ type: 'file:set', fileId: result.fileId })
      status('Connected', 'ready')
    } catch {
      if (!request.signal.aborted) status('Upload failed. Try again.', 'offline')
    } finally {
      if (upload === request) {
        upload = undefined
        controls()
      }
    }
  }

  function show(material: RoomFile | null, number: number) {
    file = material
    current = number
    controls()
    if (loading) loading.removeAttribute('src')
    loading = undefined
    page.replaceChildren()
    display()
    const url = file?.pages[current - 1]
    if (!file || !url) return dialog.close()
    page.textContent = 'Loading page…'
    const image = loading = new Image()
    image.alt = expand.textContent!
    image.onload = () => {
      if (loading !== image) return
      display(image)
      page.replaceChildren(image)
    }
    image.onerror = () => {
      if (loading !== image) return
      page.textContent = 'Unable to load this page.'
      status(page.textContent, 'offline')
    }
    image.src = url
  }

  function access(role?: Participant['role']) {
    allowed = role === 'admin' || role === 'presenter'
    if (!allowed) {
      upload?.abort()
      upload = undefined
    }
    controls()
  }
  return {
    join(value: string) { token = value },
    access, show,
    destroy() {
      access()
      show(null, 1)
      token = ''
    },
  }
}
