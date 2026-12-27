import { ROLES, ROUTES } from '../../server/static/room'
import { UPLOAD_BYTES, UPLOAD_SIZE_MESSAGE } from '../../server/static/presentation'
import type { Participant, RoomFile, ServerEvent } from './types'
import { screenSharing } from './net/sharing'
import { icon } from './ui/icons'
import { button, byId } from './ui/panels'
import { setupViewer } from './ui/viewer'

export function presentation(socket: WebSocket, roomId: string,
  display: (image?: HTMLImageElement | HTMLVideoElement, fileId?: string) => void, toast: (message: string) => void) {
  const input = byId<HTMLInputElement>('material')
  const viewer = setupViewer()
  const share = button('share'), expand = button('expand'), stop = button('stop')
  const previous = button('previous'), next = button('next')
  const cast = button('share-screen')
  const sharing = screenSharing(send, controls, liveSource, toast)
  let self = '', admin = false
  let video: HTMLVideoElement | undefined
  let connectTimer = 0
  let token = '', allowed = false, current = 1, file: RoomFile | null = null
  let upload: AbortController | undefined
  const cache = new Map<number, HTMLImageElement>()
  let sequence = 0

  function controls() {
    const live = !!sharing.active
    const own = sharing.active?.userId === self
    const title = own ? 'Your screen' : (sharing.owner?.name ?? 'Presenter') + '’s screen'
    const action = live ? (own ? 'Stop sharing' : 'End share') : sharing.pending ? 'Connecting…' : 'Share screen'
    cast.hidden = live ? !own && !admin : !allowed
    cast.disabled = !!upload || sharing.pending
    cast.classList.toggle('stopping', live)
    if (cast.getAttribute('aria-label') !== action) {
      cast.title = action
      cast.setAttribute('aria-label', action)
      cast.innerHTML = icon(live ? 'stopScreen' : 'screen') + '<span>' + action + '</span>'
    }
    share.hidden = !allowed || live
    share.disabled = !!upload || sharing.pending
    share.querySelector('span')!.textContent = upload ? 'Uploading…' : file ? 'Replace' : 'Present'
    share.setAttribute('aria-label', upload ? 'Uploading' : file ? 'Replace file' : 'Present file')
    stop.hidden = !allowed || !file || live
    stop.disabled = !!upload
    expand.disabled = !live && !file
    expand.title = live ? 'Expand ' + title : 'Expand presentation'
    expand.classList.toggle('sharing', live)
    expand.querySelector('i')!.hidden = expand.disabled
    button('page-prev').hidden = button('page-next').hidden = previous.hidden = next.hidden = live
    button('page-prev').disabled = previous.disabled = live || !allowed || current <= 1
    button('page-next').disabled = next.disabled = live || !allowed || current >= (file?.pages.length ?? 0)
    const label = file ? 'Slide ' + current + ' / ' + file.pages.length : 'No slides'
    expand.querySelector('span')!.textContent = live ? 'Live · ' + (own ? 'You' : sharing.owner?.name ?? 'Screen') : label
    byId('page-count').classList.toggle('sharing', live)
    byId('page-count').textContent = live ? 'Live screen' : label
    byId('file-name').textContent = live ? title : file?.name ?? ''
  }

  function send(message: object) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  function step(delta: number) {
    if (!allowed || sharing.active) return
    const target = current + delta
    if (file && target > 0 && target <= file.pages.length) send({ type: 'slide:change', roomId, page: target })
  }
  button('page-prev').onclick = previous.onclick = () => step(-1)
  button('page-next').onclick = next.onclick = () => step(1)
  cast.onclick = () => {
    if (!allowed || upload) return
    if (!sharing.active) void sharing.start()
    else if (admin || sharing.active.userId === self) sharing.stop()
  }
  stop.onclick = () => {
    if (allowed && !sharing.active) send({ type: 'file:set', fileId: null })
  }
  share.onclick = () => input.click()
  input.onchange = async () => {
    const selected = input.files?.[0]
    input.value = ''
    if (!selected || !allowed || upload || sharing.active || sharing.pending) return
    if (selected.size > UPLOAD_BYTES) return toast(UPLOAD_SIZE_MESSAGE)
    const body = new FormData()
    body.append('file', selected)
    const request = upload = new AbortController()
    controls()
    try {
      const response = await fetch(ROUTES.rooms + '/' + roomId + ROUTES.uploadSuffix, {
        method: 'POST', headers: { Authorization: 'Bearer ' + token }, body, signal: request.signal,
      })
      const result = await response.json()
      if (request.signal.aborted || sharing.active) return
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

  function clearVideo() {
    clearTimeout(connectTimer)
    if (!video) return
    video.onresize = video.onloadeddata = null
    video.pause()
    video.srcObject = null
    video = undefined
  }

  function liveSource(stream?: MediaStream) {
    ++sequence
    display()
    clearVideo()
    if (!sharing.active) {
      void show(file, current, true)
      return
    }
    viewer.message('Connecting to shared screen…')
    connectTimer = window.setTimeout(() => {
      const message = 'Waiting for the shared screen. Check your network connection.'
      viewer.message(message)
      toast(message)
    }, 12_000)
    if (!stream) return
    const player = video = document.createElement('video')
    player.muted = player.playsInline = true
    player.setAttribute('aria-label', 'Shared screen')
    player.onloadeddata = () => {
      if (player !== video || !sharing.active) return
      clearTimeout(connectTimer)
      viewer.show(player, true)
      display(player, sharing.active.streamId)
    }
    player.srcObject = stream
    void player.play().catch(() => {
      if (player !== video) return
      clearTimeout(connectTimer)
      viewer.message('Unable to play the shared screen.')
    })
  }

  // Bound decoded image memory. The GPU uses a single reusable slide texture per file.
  function evict(number: number) {
    cache.get(number)?.removeAttribute('src')
    cache.delete(number)
  }

  async function show(material: RoomFile | null, number: number, resetZoom = false) {
    const operation = ++sequence
    const newFile = material?.fileId !== file?.fileId
    if (newFile) {
      for (const key of cache.keys()) evict(key)
      if (!sharing.active) display()
    }
    file = material
    current = number
    controls()
    if (sharing.active) return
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
      viewer.show(image, newFile || resetZoom)
    } catch {
      if (operation !== sequence) return
      evict(current)
      display()
      viewer.message('Unable to load this slide.')
      toast('Unable to load this slide.')
    }
  }

  function access(people: Participant[]) {
    const role = people.find(p => p.userId === self)?.role
    admin = role === ROLES.admin
    allowed = admin || role === ROLES.presenter
    sharing.update(people, allowed)
    if (!allowed) {
      upload?.abort()
      upload = undefined
    }
    controls()
  }
  return {
    join(data: Extract<ServerEvent, { type: 'joined' }>) {
      token = data.token
      self = data.userId
      sharing.join(self, data.iceServers)
      access(data.participants)
      if (data.screen) sharing.set(data.screen)
      void show(data.file, data.page)
    },
    access, show, step, sharing,
    destroy() {
      sharing.destroy()
      display()
      clearVideo()
      access([])
      void show(null, 1)
      token = ''
    },
  }
}
