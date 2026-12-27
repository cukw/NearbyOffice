// All controls share a 24px stroke grid.
const paths = {
  ticket: 'M5 3h14v18H5zM9 8h6m-6 4h6m-6 4h3',
  users: 'M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M9 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 1 0 0 7M16 3.5a3.5 3.5 0 0 1 0 6.5M18 13a5 5 0 0 1 4 5v2',
  link: 'm9 15 6-6m-4-3 2-2a5 5 0 0 1 7 7l-3 3m-4 4-2 2a5 5 0 0 1-7-7l3-3',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3.2v.1',
  dice: 'M5 6 15.5 3A2.6 2.6 0 0 1 19 5l2.5 10.5a2.8 2.8 0 0 1-2 3.5L9 21.5a3 3 0 0 1-3.5-2L2.7 9.4A2.8 2.8 0 0 1 5 6ZM8 9.2h.4M12 12.2h.4M16 15.2h.4',
  close: 'M6 6l12 12M18 6 6 18',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  left: 'm15 5-7 7 7 7',
  right: 'm9 5 7 7-7 7',
  mic: 'M9 5a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4',
  micOff: 'M3 3l18 18M9 9v2a3 3 0 0 0 4 2.8M9.2 4.2A3 3 0 0 1 15 5v5m4 0v1q0 1.6-.6 2.8M5 10v1a7 7 0 0 0 11 5.8M12 18v4',
  mouse: 'M5 9a7 7 0 1 1 14 0v6a7 7 0 1 1-14 0zM12 7v4',
  edit: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 1 0 0 9ZM4 21a8 6 0 0 1 16 0',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  screen: 'M8 17H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-4M12 21V8m-4 4 4-4 4 4',
  stopScreen: 'M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM9 8h6v5H9zM8 21h8',
  expand: 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
  cube: 'M12 2 3 7v10l9 5 9-5V7zM3 7l9 5 9-5m-9 5v10',
  eye: 'M2 12Q12 -3 22 12 12 27 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  center: 'M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0M12 2v5m0 10v5M2 12h5m10 0h5',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
  clear: 'M3 7h18m-12 0V4h6v3m-10 0 1.5 14h11L19 7m-9 4v6m4-6v6',
  leave: 'M3 17c-1 0-2-3-1-5q10-8 20 0c1 2 0 5-1 5l-4-1q-1-.2-1-3a12 12 0 0 0-8 0q0 2.8-1 3z',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  check: 'm5 12 5 5L20 7',
}

export function icon(name: keyof typeof paths) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'more' ? 3.6 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}

export function mountIcons() {
  for (const node of document.querySelectorAll<HTMLElement>('[data-icon]')) {
    node.innerHTML = icon(node.dataset.icon as keyof typeof paths)
  }
}
