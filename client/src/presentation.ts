import type { Participant, RoomFile } from './types'
import { button, byId } from './ui/panels'
import { setupViewer } from './ui/viewer'

export function presentation(socket: WebSocket, roomId: string,
  display: (image?: HTMLImageElement, fileId?: string) => void, toast: (message: string) => void) {
  const input = byId<HTMLInputElement>('material')
  const viewer = setupViewer()
  const share = button('share'), expand = button('expand'), stop = button('stop')
  const previous = button('previous'), next = button('next')
  let token = '', allowed = false, current = 1, file: RoomFile | null = null
  let upload: AbortController | undefined
  const cache = new Map<number, HTMLImageElement>()
  let sequence = 0

  function controls() {
    share.hidden = !allowed
    share.disabled = !!upload
    share.querySelector('span')!.textContent = upload ? 'Uploading…' : file ? 'Replace' : 'Present'
    share.setAttribute('aria-label', upload ? 'Uploading' : file ? 'Replace file' : 'Present file')
    stop.hidden = !allowed || !file
    stop.disabled = !!upload
    expand.disabled = !file
    expand.querySelector('i')!.hidden = !file
    button('page-prev').disabled = previous.disabled = !allowed || current <= 1
    button('page-next').disabled = next.disabled = !allowed || current >= (file?.pages.length ?? 0)
    const label = file ? 'Slide ' + current + ' / ' + file.pages.length : 'No slides'
    expand.querySelector('span')!.textContent = byId('page-count').textContent = label
    byId('file-name').textContent = file?.name ?? ''
  }

  function send(message: object) {
    if (allowed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  function step(delta: number) {
    const target = current + delta
    if (file && target > 0 && target <= file.pages.length) send({ type: 'slide:change', roomId, page: target })
  }
  button('page-prev').onclick = previous.onclick = () => step(-1)
  button('page-next').onclick = next.onclick = () => step(1)
  stop.onclick = () => send({ type: 'file:set', fileId: null })
  share.onclick = () => input.click()
  input.onchange = async () => {
    const selected = input.files?.[0]
    input.value = ''
    if (!selected || !allowed || upload) return
    if (selected.size > 50 * 1024 * 1024) return toast('Files must be 50 MB or smaller.')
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
      if (!response.ok) return toast(result.error || 'Upload failed')
      send({ type: 'file:set', fileId: result.fileId })
    } catch {
      if (!request.signal.aborted) toast('Upload failed. Try again.')
    } finally {
      if (upload === request) {
        upload = undefined
        controls()
      }
    }
  }

  // Bound decoded image memory. The GPU uses a single reusable slide texture per file.
  function evict(number: number) {
    cache.get(number)?.removeAttribute('src')
    cache.delete(number)
  }

  async function show(material: RoomFile | null, number: number) {
    const operation = ++sequence
    const newFile = material?.fileId !== file?.fileId
    if (newFile) {
      for (const key of cache.keys()) evict(key)
      display()
    }
    file = material
    current = number
    controls()
    const url = file?.pages[current - 1]
    if (!file || !url) return viewer.close()
    viewer.message('Loading slide…')
    let image = cache.get(current)
    if (!image) {
      image = new Image()
      image.alt = file.name + ' · Slide ' + current
      image.src = url
    }
    cache.delete(current)
    cache.set(current, image)
    if (cache.size > 3) evict(cache.keys().next().value!)
    try {
      await image.decode()
      if (operation !== sequence) return
      display(image, file.fileId)
      viewer.show(image, newFile)
    } catch {
      if (operation !== sequence) return
      evict(current)
      display()
      viewer.message('Unable to load this slide.')
      toast('Unable to load this slide.')
    }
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
    access, show, step,
    destroy() {
      access()
      void show(null, 1)
      token = ''
    },
  }
}
