import { SCREEN_CAPTURE } from '../../../server/static/presentation'
import type { Participant, ScreenShare, ScreenSignal } from '../types'

type Peer = {
  streamId: string
  track?: MediaStreamTrack
  signal: (event: ScreenSignal) => void
  close: () => void
}

// The presenter offers a single send-only video track to each viewer.
// Audio connections stay intact when the presenter or shared screen changes.
export class ScreenTransport {
  private readonly peers = new Map<string, Peer>()
  private iceServers: RTCIceServer[] = []
  private closed = false

  constructor(
    private readonly send: (event: object) => void,
    private readonly receive: (stream: MediaStream) => void,
    private readonly error: (message: string) => void,
  ) {}

  setIceServers(servers: RTCIceServer[] = []) {
    this.iceServers = servers
  }

  update(screen: ScreenShare | null, members: Participant[], self: string, local?: MediaStream) {
    if (this.closed) return
    const owner = screen?.userId
    const track = owner === self ? local?.getVideoTracks()[0] : undefined
    const ids = new Set<string>()
    if (owner && members.some(m => m.userId === owner) && members.some(m => m.userId === self)) {
      if (owner !== self) ids.add(owner)
      else if (track?.readyState === 'live') {
        for (const { userId } of members) if (userId !== self) ids.add(userId)
      }
    }
    for (const [id, peer] of this.peers) {
      if (ids.has(id) && peer.streamId === screen?.streamId && peer.track === track) continue
      peer.close()
      this.peers.delete(id)
    }
    if (!screen || typeof RTCPeerConnection === 'undefined') return
    for (const id of ids) {
      if (this.peers.has(id)) continue
      try {
        this.peers.set(id, this.connect(id, screen.streamId, track))
      } catch {
        this.error('Could not connect to the shared screen.')
      }
    }
  }

  private connect(to: string, streamId: string, track?: MediaStreamTrack): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers })
    const active = () => pc.signalingState !== 'closed'
    const pending: RTCIceCandidateInit[] = []
    let operations = Promise.resolve()
    const enqueue = (operation: () => Promise<void>) => {
      operations = operations.then(() => {
        if (active()) return operation()
      }).catch(() => {
        if (active()) this.error('Could not negotiate a screen sharing connection.')
      })
    }
    const describe = async () => {
      await pc.setLocalDescription()
      const description = pc.localDescription
      if (active() && description) {
        this.send({ type: 'screen:' + description.type, streamId, to, description: description.toJSON() })
      }
    }
    pc.onicecandidate = ({ candidate }) => {
      if (active() && candidate) this.send({ type: 'screen:ice', streamId, to, candidate: candidate.toJSON() })
    }
    if (track) {
      pc.onnegotiationneeded = () => enqueue(describe)
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') pc.restartIce()
      }
      try {
        pc.addTransceiver(track, {
          direction: 'sendonly',
          sendEncodings: [{ maxBitrate: SCREEN_CAPTURE.maxBitrate, maxFramerate: SCREEN_CAPTURE.maxFrameRate }],
        })
      } catch (error) {
        pc.close()
        throw error
      }
    } else {
      pc.ontrack = event => {
        if (active() && event.track.kind === 'video') this.receive(new MediaStream([event.track]))
      }
    }

    const signal = (event: ScreenSignal) => enqueue(async () => {
      if (event.type === 'screen:ice') {
        if (pc.remoteDescription) await pc.addIceCandidate(event.candidate).catch(() => {})
        else if (pending.length < 64) pending.push(event.candidate)
        return
      }
      const expected = track ? 'answer' : 'offer'
      if (event.type !== 'screen:' + expected || event.description.type !== expected) return
      await pc.setRemoteDescription(event.description)
      if (!track && active()) await describe()
      for (const ice of pending.splice(0)) await pc.addIceCandidate(ice).catch(() => {})
    })
    return { streamId, track, signal, close: () => pc.close() }
  }

  signal(event: ScreenSignal) {
    const peer = this.peers.get(event.from)
    if (peer && peer.streamId === event.streamId) peer.signal(event)
  }

  destroy() {
    this.closed = true
    for (const peer of this.peers.values()) peer.close()
    this.peers.clear()
  }
}
