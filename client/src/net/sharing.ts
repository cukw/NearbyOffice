import { MONITOR, SCREEN_CAPTURE } from '../../../server/static/presentation'
import { ScreenTransport } from './screen'
import type { Participant, ScreenShare, ScreenSignal } from '../types'

// Capture starts only on a user gesture. Wait for the room's acknowledgement
// before sending any frames, even if the browser granted permission immediately.
export function screenSharing(send: (event: object) => void, controls: () => void,
  show: (stream?: MediaStream) => void, report: (message: string) => void) {
  let self = '', members: Participant[] = []
  let active: ScreenShare | null = null
  let local: MediaStream | undefined
  let pending = false, request = 0, timeout = 0
  const transport = new ScreenTransport(send, show, report)

  function release() {
    ++request
    clearTimeout(timeout)
    pending = false
    for (const track of local?.getTracks() ?? []) {
      track.onended = null
      track.stop()
    }
    local = undefined
  }

  function stop() {
    release()
    transport.update(null, members, self)
    if (active) send({ type: 'screen:stop', streamId: active.streamId })
    controls()
  }

  function denied(message: string) {
    if (!pending) return
    release()
    report(message)
    controls()
  }

  async function start() {
    if (!self || active || pending) return
    if (!isSecureContext) return report('Screen sharing requires HTTPS or localhost.')
    if (!navigator.mediaDevices?.getDisplayMedia || typeof RTCPeerConnection === 'undefined') {
      return report('Screen sharing is unavailable here. Try a desktop browser.')
    }
    const id = ++request
    pending = true
    controls()
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        audio: false,
        video: { width: { ideal: MONITOR.width, max: SCREEN_CAPTURE.maxWidth }, height: { ideal: MONITOR.height, max: SCREEN_CAPTURE.maxHeight }, frameRate: { ideal: SCREEN_CAPTURE.idealFrameRate, max: SCREEN_CAPTURE.maxFrameRate } },
      })
      // Permission prompts can outlive a role change, another share or the room itself.
      if (id !== request) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      local = stream
      const [track] = stream.getVideoTracks()
      if (track?.readyState !== 'live') return denied('No screen was selected.')
      track.contentHint = 'detail'
      track.onended = stop
      send({ type: 'screen:start' })
      timeout = window.setTimeout(() => denied('Screen sharing timed out. Try again.'), 10_000)
    } catch (error) {
      if (id !== request) return
      denied(error instanceof DOMException && ['AbortError', 'NotAllowedError'].includes(error.name)
        ? 'Screen sharing was cancelled or permission was denied.'
        : 'Could not share the screen. Check screen recording permissions.')
    }
  }

  return {
    get active() { return active },
    get pending() { return pending },
    get owner() { return members.find(person => person.userId === active?.userId) },
    join(id: string, servers?: RTCIceServer[]) {
      self = id
      transport.setIceServers(servers)
    },
    update(people: Participant[], allowed: boolean) {
      members = people
      if (!allowed && (pending || local)) release()
      transport.update(active, members, self, local)
    },
    set(screen: ScreenShare | null) {
      active = screen
      if (active?.userId !== self) release()
      else {
        pending = false
        clearTimeout(timeout)
        if (!local) return stop()
      }
      transport.update(active, members, self, local)
      show(local)
      controls()
    },
    start, stop, denied,
    signal(event: ScreenSignal) { transport.signal(event) },
    destroy() {
      self = ''
      active = null
      release()
      transport.destroy()
    },
  }
}
