import { presentation } from './presentation'
import './style.css'
import { Voice, MESH_SIZE } from './net/voice'

const mic = document.querySelector<HTMLButtonElement>('#mic')!
const listen = document.querySelector<HTMLButtonElement>('#listen')!
import { mountRoom } from './scene/room'
import { HAIR, type Participant, type ServerEvent } from './types'

const view = mountRoom(document.querySelector<HTMLElement>('#room')!)
const statusLabel = document.querySelector<HTMLElement>('#status')!
const form = document.querySelector('form')!
const meeting = document.querySelector<HTMLElement>('#meeting')!
const enter = document.querySelector<HTMLButtonElement>('#enter')!
const name = document.querySelector<HTMLInputElement>('#name')!
let invite = location.pathname.match(/^\/(?:room|r)\/([a-f0-9-]+)\/?$/)?.[1]
if (invite) enter.textContent = 'Join room'

function choices(id: string, options: readonly string[]) {
  const select = document.querySelector<HTMLSelectElement>('#' + id)!
  for (const option of options) select.add(new Option(option))
  return select
}
const jacket = choices('jacket', ['Blue', 'Teal', 'Coral', 'Gold', 'Green', 'Purple', 'Pink', 'Grey'])
const skin = choices('skin', ['Light', 'Fair', 'Medium', 'Brown', 'Deep'])
const hair = choices('hair', HAIR)
function profile() {
  return { jacket: jacket.selectedIndex, skin: skin.selectedIndex, hair: HAIR[hair.selectedIndex]! }
}
function preview() {
  view?.([{ seat: 0, profile: profile() }])
}
form.onchange = preview
preview()

function status(message: string, state = '') {
  statusLabel.textContent = message
  statusLabel.dataset.state = state
}

const speakers = new Map<string, number>()
let members: Participant[] = []

function speaking(id: string, level: number) {
  const person = members.find(p => p.userId === id)
  if (!person) return
  clearTimeout(speakers.get(id))
  if (level > 0) speakers.set(id, window.setTimeout(() => speaking(id, 0), 850))
  else speakers.delete(id)
  const marker = document.querySelector<HTMLElement>('.speaker[data-seat="' + person.seat + '"]')
  if (marker) {
    marker.hidden = !level
    marker.textContent = person.name
  }
  document.querySelector('ol')!.children[person.seat]?.classList.toggle('talking', level > 0)
}

function moderation(person: Participant, socket: WebSocket) {
  const actions = document.createElement('div')
  actions.className = 'actions'
  const { userId, name, role } = person
  const promote = document.createElement('button')
  const remove = document.createElement('button')
  promote.textContent = role === 'presenter' ? 'Revoke presenter' : 'Make presenter'
  remove.textContent = 'Remove'
  for (const button of [promote, remove]) {
    button.setAttribute('aria-label', button.textContent + ' · ' + name)
    button.dataset.user = userId
    actions.append(button)
  }
  promote.onclick = () => {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'role:assign', userId,
        role: role === 'presenter' ? 'participant' : 'presenter' }))
    }
  }
  remove.onclick = () => {
    if (confirm('Remove “' + name + '” from this meeting?') && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'kick', userId }))
    }
  }
  return actions
}

function roster(people: Participant[], self: string, socket: WebSocket) {
  const role = people.find(p => p.userId === self)?.role
  const list = document.querySelector('ol')!
  const focused = document.activeElement
  const focusId = focused instanceof HTMLButtonElement ? focused.dataset.user : undefined
  const action = focused?.previousElementSibling ? 1 : 0
  document.querySelector('#role')!.textContent = role ?? ''

  members = people
  for (const [id, timer] of speakers) {
    if (!people.some(p => p.userId === id && p.mic)) {
      clearTimeout(timer)
      speakers.delete(id)
    }
  }
  view?.(people)
  document.querySelector('#count')!.textContent = 'Participants · ' + people.length
  list.replaceChildren(...people.map(person => {
    const item = document.createElement('li')
    item.value = person.seat + 1
    item.textContent = person.name + (person.userId === self ? ' (you)' : '')
    item.textContent += ' · ' + (person.seat >= MESH_SIZE ? 'No audio' : person.mic ? 'Mic on' : 'Muted')
    item.textContent += ' · ' + person.role
    if (role === 'admin' && person.userId !== self) item.append(moderation(person, socket))
    const active = speakers.has(person.userId)
    item.classList.toggle('talking', active)
    const marker = document.querySelector<HTMLElement>('.speaker[data-seat="' + person.seat + '"]')
    if (marker) {
      marker.hidden = !active
      marker.textContent = person.name
    }
    return item
  }))
  if (focusId) {
    const buttons = [...list.querySelectorAll('button')].filter(b => b.dataset.user === focusId)
    ;(buttons[action] ?? document.querySelector<HTMLElement>('#count'))?.focus()
  }
}

document.querySelector<HTMLButtonElement>('#copy')!.onclick = async () => {
  try {
    await navigator.clipboard.writeText(location.href)
    status('Invite link copied', 'ready')
  } catch {
    status('Copy the URL from the address bar')
  }
}

form.onsubmit = async event => {
  event.preventDefault()
  if (enter.disabled) return
  enter.disabled = true
  status('Connecting…')
  let self = ''
  let reason = 'Connection lost. Try again.'
  try {
    let roomId = invite
    let adminKey: string | undefined = roomId ? history.state?.adminKey : undefined
    if (!roomId) {
      const response = await fetch('/api/rooms', { method: 'POST', signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw new Error()
      const room = await response.json()
      roomId = room.roomId
      adminKey = room.adminKey
    }
    const socket = new WebSocket('/ws')
    const screen = presentation(socket, roomId!, image => view?.display(image), status)
    let enabled = false
    let pending = false
    const supported = typeof RTCPeerConnection !== 'undefined'
    const voice = new Voice(
      message => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
      },
      state => {
        enabled = state.mic
        mic.disabled = !supported || state.limited || pending
        mic.textContent = !supported ? 'WebRTC unavailable' : state.limited ? 'Audio limited to first 6 seats'
          : pending ? 'Requesting mic…' : enabled ? 'Mute' : 'Unmute'
        mic.classList.toggle('live', enabled)
        listen.hidden = !state.blocked
      },
      level => speaking(self, level),
    )
    listen.onclick = () => voice.resume()
    mic.onclick = async () => {
      if (!voice.hasMic) {
        pending = true
        mic.disabled = true
        mic.textContent = 'Requesting mic…'
        await voice.requestMic()
        pending = false
        if (socket.readyState !== WebSocket.OPEN) return
        voice.update(members, self)
        if (!voice.hasMic) {
          status(isSecureContext ? 'Check microphone access and retry' : 'Microphone requires HTTPS', 'offline')
          return
        }
      }
      voice.setMuted(enabled)
      status('Connected', 'ready')
    }
    const timeout = setTimeout(() => socket.close(), 10000)
    socket.onopen = () => socket.send(JSON.stringify({
      type: 'join', roomId, adminKey, name: name.value.trim(), profile: profile(),
    }))
    socket.onmessage = event => {
      const data: ServerEvent = JSON.parse(event.data)
      if (data.type === 'joined') {
        clearTimeout(timeout)
        self = data.userId
        screen.join(data.token)
        screen.show(data.file, data.page)
        invite = roomId
        history.replaceState({ adminKey }, '', '/room/' + roomId)
        form.hidden = true
        meeting.hidden = false
        voice.setIceServers(data.iceServers)
        status('Connected', 'ready')
        screen.access(data.participants.find(p => p.userId === self)?.role)
        roster(data.participants, self, socket)
        voice.update(data.participants, self)
      } else if (data.type === 'participants') {
        screen.access(data.participants.find(p => p.userId === self)?.role)
        roster(data.participants, self, socket)
        voice.update(data.participants, self)
      } else if (data.type === 'monitor') {
        screen.show(data.file, data.page)
      } else if (data.type === 'speak') {
        speaking(data.userId, data.level)
      } else if (data.type === 'rtc:offer' || data.type === 'rtc:answer' || data.type === 'rtc:ice') {
        voice.signal(data)
      } else if (data.type === 'error' && self) {
        status(data.message, 'offline')
      } else if (data.type === 'error' || data.type === 'kicked') {
        reason = data.type === 'error' ? data.message : 'Removed from room'
        socket.close()
      }
    }
    document.querySelector<HTMLButtonElement>('#leave')!.onclick = () => {
      voice.destroy()
      socket.close()
      location.assign('/')
    }
    socket.onclose = () => {
      screen.destroy()
      voice.destroy()
      for (const timer of speakers.values()) clearTimeout(timer)
      speakers.clear()
      members = []
      document.querySelector('ol')!.replaceChildren()
      document.querySelector('details')!.open = false
      document.querySelectorAll('.speaker').forEach(marker => marker.setAttribute('hidden', ''))
      clearTimeout(timeout)
      if (self) enter.textContent = 'Rejoin room'
      form.hidden = false
      meeting.hidden = true
      enter.disabled = false
      status(reason, 'offline')
      preview()
    }
  } catch {
    status('Server unavailable. Try again.', 'offline')
    enter.disabled = false
  }
}
