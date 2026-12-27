import { button, byId } from './panels'

// Magnification and scrolling are private to this browser. The slide number
// still comes exclusively from the room server.
export function setupViewer() {
  const dialog = byId<HTMLDialogElement>('viewer')
  const page = byId('page')
  const minus = button('zoom-out'), plus = button('zoom-in'), fit = button('fit')
  const scales = [1, 1.25, 1.5, 2, 2.5, 3]
  let step = 0

  function zoom(index: number) {
    const scale = scales[index]
    if (!scale) return
    const x = (page.scrollLeft + page.clientWidth / 2) / (page.scrollWidth || 1)
    const y = (page.scrollTop + page.clientHeight / 2) / (page.scrollHeight || 1)
    step = index
    page.style.setProperty('--zoom', String(scale))
    page.classList.toggle('zoomed', step > 0)
    fit.textContent = scale * 100 + '%'
    minus.disabled = fit.disabled = step === 0
    plus.disabled = step === scales.length - 1
    if (dialog.open) page.scrollTo(x * page.scrollWidth - page.clientWidth / 2, y * page.scrollHeight - page.clientHeight / 2)
  }
  minus.onclick = () => zoom(step - 1)
  plus.onclick = () => zoom(step + 1)
  fit.onclick = () => zoom(0)
  button('expand').onclick = button('monitor-open').onclick = () => {
    zoom(0)
    dialog.showModal()
  }
  button('close').onclick = () => dialog.close()

  // Touch devices already provide inertial scrolling inside the viewport.
  let x = 0, y = 0
  page.onpointerdown = event => {
    if (!step || event.button !== 0 || event.pointerType === 'touch') return
    page.setPointerCapture(event.pointerId)
    x = page.scrollLeft + event.clientX
    y = page.scrollTop + event.clientY
  }
  page.onpointermove = event => {
    if (event.pointerType !== 'touch' && page.hasPointerCapture(event.pointerId)) {
      page.scrollTo(x - event.clientX, y - event.clientY)
    }
  }

  return {
    close() { dialog.close(); page.replaceChildren() },
    message(text: string) {
      const status = document.createElement('span')
      status.textContent = text
      page.replaceChildren(status)
    },
    show(image: HTMLImageElement | HTMLVideoElement, newFile: boolean) {
      if (newFile) zoom(0)
      image.draggable = false
      if (image instanceof HTMLVideoElement) {
        const resize = () => image.style.setProperty('--ratio', String(image.videoWidth / image.videoHeight))
        image.onresize = resize
        resize()
      } else image.style.setProperty('--ratio', String(image.naturalWidth / image.naturalHeight))
      page.replaceChildren(image)
      if (dialog.open) page.scrollTo((page.scrollWidth - page.clientWidth) / 2, 0)
    },
  }
}
