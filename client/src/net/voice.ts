import type { Participant } from '../types'
import { ROOM_LIMITS, SYNC } from '../../../server/static/room'

type VoiceState = { mic: boolean; observer: boolean; limited: boolean; blocked: boolean }
type Signal =
  | { type: 'rtc:offer' | 'rtc:answer'; from: string; description: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; from: string; candidate: RTCIceCandidateInit }

type Peer = {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  blocked: boolean
  pending: RTCIceCandidateInit[]
  operations: Promise<void>
}

export class Voice {
  private readonly peers = new Map<string, Peer>()
  private iceServers: RTCIceServer[] = []
  private selfId = ''
  private limited = false
  private closed = false
  private requesting = false
  private lastSent?: VoiceState
  private track?: MediaStreamTrack
  private context?: AudioContext
  private source?: MediaStreamAudioSourceNode
  private analyser?: AnalyserNode
  private timer?: number
  private readonly samples = new Float32Array(1024)
  private level = 0

  constructor(
    private readonly send: (event: Record<string, unknown>) => void,
    private readonly onState: (state: VoiceState) => void,
    private readonly onLevel: (level: number) => void,
  ) {}

  setIceServers(servers: RTCIceServer[] = []) {
    this.iceServers = servers
  }

  async requestMic() {
    if (this.closed || this.requesting || this.track || this.limited) return
    this.requesting = true
    try {
      // Initialize before the permission prompt. The track stays muted until requested.
      this.context ??= new AudioContext()
      this.resume()
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      })
      const [track] = stream.getAudioTracks()
      if (!track || this.closed || this.limited) {
        stream.getTracks().forEach(t => t.stop())
        return
      }
      track.enabled = false
      this.track = track
      track.onended = () => this.releaseMic()
      this.source = this.context.createMediaStreamSource(stream)
      this.analyser = this.context.createAnalyser()
      this.analyser.fftSize = this.samples.length
      this.source.connect(this.analyser)
      this.replaceTrack(track)
    } catch {
      // Missing devices and denied permission still allow incoming audio.
      this.releaseMic()
    } finally {
      this.requesting = false
      this.notify()
    }
  }

  get hasMic() { return Boolean(this.track) }

  private replaceTrack(track: MediaStreamTrack | null) {
    for (const { pc } of this.peers.values()) {
      const sender = pc.getTransceivers().find(t => t.receiver.track.kind === 'audio')?.sender
      void sender?.replaceTrack(track).catch(() => {})
    }
  }

  private releaseMic() {
    if (!this.track) return
    this.setMuted(true)
    this.track.onended = null
    this.track.stop()
    this.track = undefined
    this.source?.disconnect()
    this.source = this.analyser = undefined
    this.replaceTrack(null)
    this.notify()
  }

  setMuted(muted: boolean) {
    if (!this.track || this.track.enabled === !muted || (!muted && this.limited)) return
    this.track.enabled = !muted
    if (muted) {
      window.clearInterval(this.timer)
      this.reportLevel(0)
    } else {
      this.resume()
      this.timer = window.setInterval(() => {
        if (!this.analyser) return
        this.analyser.getFloatTimeDomainData(this.samples)
        let sum = 0
        for (const value of this.samples) sum += value * value
        const rms = Math.sqrt(sum / this.samples.length)
        this.reportLevel(Math.round(Math.min(1, Math.max(0, rms - 0.012) * 9) * 100) / 100)
      }, SYNC.speakMs)
    }
    this.notify()
  }

  private reportLevel(level: number) {
    if (level === 0 && this.level === 0) return
    this.level = level
    if (this.closed) return
    this.onLevel(level)
    if (this.selfId && !this.limited) this.send({ type: 'speak', level })
  }

  private notify() {
    if (this.closed) return
    const mic = Boolean(this.track?.enabled)
    const observer = !this.track || this.limited
    const blocked = [...this.peers.values()].some(peer => peer.blocked)
    const state = { mic, observer, limited: this.limited, blocked }
    if (this.selfId && (mic !== this.lastSent?.mic || observer !== this.lastSent.observer)) {
      this.lastSent = state
      this.send({ type: 'mic', mic, observer })
    }
    this.onState(state)
  }

  update(participants: Participant[], selfId: string) {
    if (this.closed) return
    const self = participants.find(p => p.userId === selfId)
    if (!self) return
    if (selfId !== this.selfId) {
      this.dropPeers()
      this.lastSent = undefined
      this.selfId = selfId
    }
    this.limited = self.seat >= ROOM_LIMITS.voiceSeats
    const ids = new Set(participants
      .filter(p => !this.limited && p.seat < ROOM_LIMITS.voiceSeats && p.userId !== selfId)
      .map(p => p.userId))
    for (const id of this.peers.keys()) if (!ids.has(id)) this.drop(id)
    if (this.limited) this.releaseMic()
    if (typeof RTCPeerConnection !== 'undefined') {
      for (const id of ids) if (!this.peers.has(id)) this.connect(id)
    }
    this.notify()
  }

  private connect(id: string) {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers })
    const peer: Peer = { pc, audio: new Audio(), blocked: false, pending: [], operations: Promise.resolve() }
    this.peers.set(id, peer)
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && this.peers.get(id) === peer) {
        this.send({ type: 'rtc:ice', to: id, candidate: candidate.toJSON() })
      }
    }
    pc.ontrack = ({ track }) => {
      if (track.kind !== 'audio' || this.peers.get(id) !== peer) return
      peer.audio.srcObject = new MediaStream([track])
      void this.play(peer)
    }

    // Only the lower ID offers, including after an ICE restart. Reserve the audio
    // channel even before permission resolves so we never need a second offer to speak.
    if (this.selfId < id) {
      pc.onnegotiationneeded = () => this.enqueue(peer, () => this.describe(id, peer))
      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') pc.restartIce()
      }
      const transceiver = pc.addTransceiver(this.track ?? 'audio', { direction: 'sendrecv' })
      this.preferOpus(transceiver)
    }
  }

  private preferOpus(transceiver: RTCRtpTransceiver) {
    const opus = RTCRtpReceiver.getCapabilities?.('audio')?.codecs
      .filter(codec => codec.mimeType.toLowerCase() === 'audio/opus')
    if (opus?.length) transceiver.setCodecPreferences?.(opus)
  }

  private async describe(id: string, peer: Peer) {
    await peer.pc.setLocalDescription()
    const description = peer.pc.localDescription
    if (description && this.peers.get(id) === peer) {
      this.send({ type: 'rtc:' + description.type, to: id, description: description.toJSON() })
    }
  }

  private enqueue(peer: Peer, operation: () => Promise<void>) {
    peer.operations = peer.operations.then(() => {
      if (peer.pc.signalingState !== 'closed') return operation()
    }).catch(() => {
      if (peer.pc.signalingState !== 'closed') console.warn('Could not process a voice signal.')
    })
  }

  signal(event: Signal) {
    const peer = this.peers.get(event.from)
    if (!peer) return
    const { pc, pending } = peer
    this.enqueue(peer, async () => {
      if (event.type === 'rtc:ice') {
        if (pc.remoteDescription) await pc.addIceCandidate(event.candidate)
        else if (pending.length < 64) pending.push(event.candidate)
        return
      }
      const offer = event.type === 'rtc:offer'
      if (offer !== (event.from < this.selfId)) return
      if (event.description.type !== (offer ? 'offer' : 'answer')) return
      await pc.setRemoteDescription(event.description)
      if (offer) {
        // Use the transceiver created by the remote offer, never a second audio line.
        const channel = pc.getTransceivers().find(t => t.receiver.track.kind === 'audio')
        if (!channel) return
        channel.direction = 'sendrecv'
        this.preferOpus(channel)
        await channel.sender.replaceTrack(this.track ?? null)
        await this.describe(event.from, peer)
      }
      for (const ice of pending.splice(0)) await pc.addIceCandidate(ice).catch(() => {})
    })
  }

  private async play(peer: Peer) {
    try {
      await peer.audio.play()
      peer.blocked = false
    } catch {
      peer.blocked = true
    }
    this.notify()
  }

  resume() {
    if (this.context?.state === 'suspended') void this.context.resume().catch(() => {})
    for (const peer of this.peers.values()) if (peer.blocked) void this.play(peer)
  }

  private drop(id: string) {
    const peer = this.peers.get(id)!
    this.peers.delete(id)
    peer.pc.close()
    peer.audio.pause()
    peer.audio.srcObject = null
  }

  private dropPeers() {
    for (const id of this.peers.keys()) this.drop(id)
  }

  destroy() {
    this.closed = true
    this.dropPeers()
    this.releaseMic()
    void this.context?.close().catch(() => {})
  }
}
