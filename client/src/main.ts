import { ROOM_LIMITS, ROOM_LINK, ROLES, ROUTES, SYNC } from '../../server/static/room'
import { TICKET_EVENT } from '../../server/static/tickets'
import { UPLOAD_FORMATS } from '../../server/static/presentation'
import { setupTickets } from './ui/tickets'
import './style.css'
import { mountRoom } from './scene/room'
import { Voice } from './net/voice'
import { sharePosition } from './net/position'
import { presentation } from './presentation'
import { setupAvatar } from './ui/avatar'
import { mountIcons, icon } from './ui/icons'
import { button, byId, cameraControls, meetingMode, roster, toast } from './ui/panels'
import type { Participant, ServerEvent } from './types'

mountIcons()
const form = byId<HTMLFormElement>('setup')
const name = byId<HTMLInputElement>('name')
name.maxLength = ROOM_LIMITS.displayName
byId<HTMLInputElement>('material').accept = UPLOAD_FORMATS.map(extension => '.' + extension).join(',')
const enter = button('enter')
const mic = button('mic')
const status = byId('status')
const view = mountRoom(byId('room'), button('monitor-open'), cameraControls)
button('view-mode').onclick = () => view?.changeView()
button('recenter').onclick = () => view?.recenter()
let invite = ROOM_LINK.exec(location.pathname)?.[1]
let members: Participant[] = []
let self = ''
let connection: WebSocket | undefined
const speakers = new Map<string, number>()
const profile = setupAvatar(value => {
  if (self) send({ type: 'profile', profile: value })
  else preview()
})

function send(event: object) {
  if (connection?.readyState === WebSocket.OPEN) connection.send(JSON.stringify(event))
}

function preview() {
  const names = ['You', 'Ava', 'Max', 'Mia', 'Leo', 'Ivy', 'Ben', 'Kai', 'Nia', 'Zoe', 'Lee', 'Jan', 'Ari', 'Jay', 'Sam']
  const sample = import.meta.env.DEV && new URLSearchParams(location.search).has('bench') ? 15 : 5
  const people = names.slice(0, sample).map((label, seat): Participant => ({
    name: sample === 5 && seat ? '' : label, seat, userId: 'preview-' + seat, role: ROLES.participant,
    mic: false, observer: false,
    profile: seat === 0 ? profile : {
      jacket: [0, 2, 3, 1, 5][seat % 5]!, skin: (seat * 3) % 5,
      hair: seat % 4 === 3 ? 'bald' : seat % 3 === 1 ? 'long' : 'short',
    },
  }))
  view?.update(people, 'preview-0')
}

function lobby(rejoin = false) {
  meetingMode(false)
  byId('room-name').textContent = invite ? 'Room ' + invite.slice(0, 6).toUpperCase() : 'Room preview'
  enter.querySelector('span')!.textContent = rejoin ? 'Rejoin room' : invite ? 'Join room' : 'Create room'
  enter.disabled = false
  preview()
}
lobby()

if (import.meta.env.DEV && view && new URLSearchParams(location.search).has('bench')) {
  void import('./scene/benchmark').then(({ benchmark }) => benchmark(view))
}

function joinError(message: string) {
  const node = byId('join-error')
  node.textContent = message
  node.hidden = !message
  enter.disabled = false
}

function speaking(id: string, level: number) {
  clearTimeout(speakers.get(id))
  if (level > 0) speakers.set(id, window.setTimeout(() => speaking(id, 0), SYNC.speakingTimeoutMs))
  else speakers.delete(id)
  byId('member-' + id)?.classList.toggle('talking', level > 0)
  view?.speak(id, level)
}

function start(roomId: string, adminKey?: string) {
  const url = new URL(ROUTES.socket, location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = connection = new WebSocket(url)
  const events = new AbortController()
  const options = { signal: events.signal }
  const publishSeat = sharePosition(send, events.signal)
  const tickets = setupTickets(send)
  const screen = presentation(socket, roomId, (image, id) => view?.display(image, id), toast)
  let reason = 'Connection lost. Try again.'
  let enabled = false
  let held = false
  let requesting = true
  const voice = new Voice(send, state => {
    enabled = state.mic
    const limited = state.limited || typeof RTCPeerConnection === 'undefined'
    mic.disabled = limited || requesting
    mic.setAttribute('aria-pressed', String(enabled))
    const action = limited ? 'No audio' : requesting ? 'Connecting…' : enabled ? 'Mute' : 'Unmute'
    mic.innerHTML = icon(enabled ? 'mic' : 'micOff') + '<span>' + action + '</span>'
    mic.setAttribute('aria-label', action)
    const note = byId('audio-note')
    note.hidden = !state.blocked && !limited && (requesting || !state.observer)
    button('listen').hidden = !state.blocked
    note.querySelector('span')!.textContent = limited ? 'Voice is available to the first ' + ROOM_LIMITS.voiceSeats + ' seats.'
      : state.blocked ? 'Audio playback is paused.'
      : !isSecureContext ? 'Microphone access requires HTTPS.'
      : 'Listening only. Allow microphone access to talk.'
  }, level => speaking(self, level))

  async function requestMic() {
    requesting = true
    mic.disabled = true
    await voice.requestMic()
    requesting = false
    if (self && connection === socket) voice.update(members, self)
  }
  if (typeof RTCPeerConnection !== 'undefined') void requestMic()
  else requesting = false
  button('listen').onclick = () => voice.resume()
  mic.onclick = async event => {
    if (event.detail) mic.blur()
    if (!voice.hasMic) await requestMic()
    if (voice.hasMic && !held) voice.setMuted(enabled)
  }

  function release() {
    if (!held) return
    held = false
    voice.setMuted(true)
  }
  window.addEventListener('keydown', event => {
    if (!self || event.altKey || event.metaKey || event.ctrlKey || event.target instanceof HTMLInputElement) return
    if (byId<HTMLDialogElement>('dialog').open || byId<HTMLDialogElement>('tickets').open) return
    if (event.code === 'Space') {
      if (event.target instanceof HTMLButtonElement && event.target.matches(':focus-visible')) return
      event.preventDefault()
      if (!event.repeat && !enabled && voice.hasMic) {
        held = true
        voice.setMuted(false)
      }
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (byId<HTMLDialogElement>('viewer').open) event.preventDefault()
      screen.step(event.key === 'ArrowRight' ? 1 : -1)
    }
  }, options)
  window.addEventListener('keyup', event => { if (event.code === 'Space') release() }, options)
  window.addEventListener('blur', release, options)
  document.addEventListener('visibilitychange', () => { if (document.hidden) release() }, options)

  const timeout = window.setTimeout(() => socket.close(), 10000)
  socket.onopen = () => send({ type: 'join', roomId, adminKey, name: name.value.trim(), profile })
  socket.onmessage = event => {
    const data: ServerEvent = JSON.parse(event.data)
    if (data.type === 'joined') {
      clearTimeout(timeout)
      self = data.userId
      invite = roomId
      history.replaceState({ adminKey }, '', ROUTES.room + '/' + roomId)
      meetingMode(true)
      byId('room-name').textContent = 'Room ' + roomId.slice(0, 6).toUpperCase()
      status.textContent = 'Connected'
      tickets.join(self, data.tickets)
      screen.join(data)
      voice.setIceServers(data.iceServers)
    }
    if (data.type === 'joined' || data.type === 'participants') {
      members = data.participants
      tickets.roster(members)
      if (data.type === 'participants') screen.access(members)
      roster(members, self, send)
      view?.update(members, self, publishSeat)
      for (const id of speakers.keys()) {
        if (members.some(p => p.userId === id && p.mic)) byId('member-' + id).classList.add('talking')
        else speaking(id, 0)
      }
      voice.update(members, self)
    } else if (data.type === 'move' && data.look) view?.look(data.userId, data.look)
    else if (data.type === TICKET_EVENT.saved || data.type === TICKET_EVENT.removed || data.type === TICKET_EVENT.error) tickets.receive(data)
    else if (data.type === 'monitor') screen.show(data.file, data.page)
    else if (data.type === 'screen') screen.sharing.set(data.screen)
    else if (data.type === 'screen:denied') screen.sharing.denied(data.message)
    else if (data.type === 'screen:offer' || data.type === 'screen:answer' || data.type === 'screen:ice') screen.sharing.signal(data)
    else if (data.type === 'speak') speaking(data.userId, data.level)
    else if (data.type === 'rtc:offer' || data.type === 'rtc:answer' || data.type === 'rtc:ice') voice.signal(data)
    else if (data.type === 'error' && self) toast(data.message)
    else if (data.type === 'error' || data.type === 'kicked') {
      reason = data.type === 'error' ? data.message : 'Removed from room'
      socket.close()
    }
  }
  function leave() {
    send({ type: 'leave' })
    screen.destroy()
    voice.destroy()
    socket.close()
  }
  button('leave').onclick = () => {
    leave()
    location.assign('/')
  }
  window.addEventListener('pagehide', leave, options)
  socket.onclose = () => {
    events.abort()
    clearTimeout(timeout)
    screen.destroy()
    voice.destroy()
    for (const timer of speakers.values()) clearTimeout(timer)
    speakers.clear()
    members = []
    connection = undefined
    tickets.close()
    lobby(Boolean(self))
    self = ''
    joinError(reason)
  }
}

form.onsubmit = async event => {
  event.preventDefault()
  if (enter.disabled || connection) return
  if (!name.value.trim()) return joinError('Enter your display name.')
  joinError('')
  enter.disabled = true
  enter.querySelector('span')!.textContent = 'Connecting…'
  try {
    let roomId = invite
    let adminKey: string | undefined = roomId ? history.state?.adminKey : undefined
    if (!roomId) {
      const response = await fetch(ROUTES.rooms, { method: 'POST', signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw new Error()
      const room = await response.json()
      roomId = room.roomId
      adminKey = room.adminKey
    }
    start(roomId!, adminKey)
  } catch {
    lobby()
    joinError('Server unavailable. Try again.')
  }
}
