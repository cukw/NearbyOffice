import { DEFAULT_PROFILE, HAIR, JACKETS, SKINS, type Profile } from '../../../server/static/avatar'
import { icon } from './icons'

const KEY = 'co-op:avatar'
const jackets = ['Blue', 'Teal', 'Coral', 'Gold', 'Green', 'Purple', 'Pink', 'Slate']
const skinTones = ['Light', 'Fair', 'Medium', 'Brown', 'Deep']

export function portrait({ jacket, skin, hair }: Profile) {
  const color = SKINS[skin]
  const back = hair === 'long' ? '<path fill="#392a26" d="M8 32V17C8 6 15 2 24 2s16 6 16 15v15l-6 4H14z"/>' : ''
  const fringe = hair === 'bald' ? '' : '<path fill="#513831" d="M10 21C6 8 14 3 23 3c12-3 18 8 14 18l-3-5-4-4c-3 4-11 5-16 4l-3 5z"/><path fill="#65483c" d="M10 15Q12 2 26 3l5 3q-4 7-21 9"/>'
  return `<svg class="portrait" viewBox="0 0 48 44" aria-hidden="true">
    ${back}<path fill="${JACKETS[jacket]}" d="M4 44q1-12 20-12t20 12z"/>
    <path fill="${color}" d="M19 29h10v6q-5 5-10 0z"/>
    <path fill="#402217" opacity=".18" d="M19 30h10v4l-10 2z"/>
    <g fill="${color}"><circle cx="11" cy="22" r="3.5"/><circle cx="37" cy="22" r="3.5"/><rect x="11" y="5" width="26" height="28" rx="12"/></g>
    ${fringe}<g fill="#261e21"><ellipse cx="19" cy="22" rx="1.3" ry="1.8"/><ellipse cx="29" cy="22" rx="1.3" ry="1.8"/></g>
    <path d="M22 27q2 1.7 4 0" fill="none" stroke="#673f38" stroke-linecap="round" stroke-width="1.2"/>
  </svg>`
}

function saved(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (p && Number.isInteger(p.jacket) && JACKETS[p.jacket] && Number.isInteger(p.skin)
        && SKINS[p.skin] && HAIR.includes(p.hair)) return { jacket: p.jacket, skin: p.skin, hair: p.hair }
  } catch { /* Private windows may disable storage. */ }
  return { ...DEFAULT_PROFILE }
}

export function setupAvatar(change: (profile: Profile) => void) {
  const profile = saved()
  const inputs: HTMLInputElement[] = []
  for (const key of ['jacket', 'skin', 'hair'] as const) {
    const options = key === 'jacket' ? jackets : key === 'skin' ? skinTones : HAIR
    const group = document.createElement('div')
    group.className = 'choices'
    document.getElementById(key)!.append(group)
    options.forEach((value, index) => {
      const label = document.createElement('label')
      const radio = document.createElement('input')
      radio.type = 'radio'
      radio.name = key
      radio.value = String(key === 'hair' ? value : index)
      radio.setAttribute('aria-label', value)
      radio.onchange = () => {
        if (key === 'hair') profile.hair = HAIR[index]!
        else profile[key] = index
        update()
      }
      inputs.push(radio)
      const face = document.createElement('span')
      if (key === 'hair') {
        face.className = 'hair-choice'
      } else {
        face.className = 'swatch'
        face.style.backgroundColor = (key === 'jacket' ? JACKETS : SKINS)[index]!
        face.innerHTML = icon('check')
        if (key === 'skin' && index < 3 || key === 'jacket' && index === 3) face.style.color = '#1f2429'
      }
      label.append(radio, face)
      label.title = value
      group.append(label)
    })
  }

  function update(save = true) {
    for (const input of inputs) input.checked = String(profile[input.name as keyof Profile]) === input.value
    document.querySelectorAll('.hair-choice').forEach((face, i) => {
      const hair = HAIR[i]!
      face.innerHTML = portrait({ ...profile, hair }) + hair
    })
    if (save) {
      try { localStorage.setItem(KEY, JSON.stringify(profile)) } catch { /* Keep the in-memory profile. */ }
      change({ ...profile })
    }
  }

  document.getElementById('shuffle')!.onclick = () => {
    profile.jacket = (profile.jacket + 1 + Math.floor(Math.random() * (JACKETS.length - 1))) % JACKETS.length
    profile.skin = Math.floor(Math.random() * SKINS.length)
    profile.hair = HAIR[Math.floor(Math.random() * HAIR.length)]!
    update()
  }
  update(false)
  return profile
}
