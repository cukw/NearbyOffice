import Stats from 'stats.js'
import type { mountRoom } from './room'

export function benchmark(view: NonNullable<ReturnType<typeof mountRoom>>) {
  const stats = new Stats()
  const label = document.createElement('output')
  label.id = 'benchmark'
  stats.dom.style.top = 'auto'
  stats.dom.style.bottom = '0'
  label.style.cssText = 'position:fixed;left:86px;bottom:6px;z-index:100;background:#111d2c;padding:6px 12px;font:13px monospace;color:white'
  document.body.append(stats.dom, label)
  let next = 0
  view.benchmark(() => {
    stats.update()
    const now = performance.now()
    if (now < next) return
    next = now + 500
    label.value = view.fps.toFixed(1) + ' FPS · DPR ' + view.dpr.toFixed(2)
  })
}
