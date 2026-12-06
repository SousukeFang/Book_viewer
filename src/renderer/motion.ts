import type { Page } from './model'
import { node } from './ui'

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const turnEase = 'cubic-bezier(.23,.68,.25,1)'
type Point = { x: number; y: number }

export async function play(
  element: HTMLElement, keyframes: Keyframe[], timing: KeyframeAnimationOptions, signal: AbortSignal,
) {
  if (signal.aborted) return
  const animation = element.animate(keyframes, timing)
  const cancel = () => animation.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    await animation.finished.catch(() => {})
  } finally {
    signal.removeEventListener('abort', cancel)
    animation.cancel()
  }
}

function intersect(
  points: Point[], value: (point: Point) => number, bound: number, keepAbove: boolean,
): Point[] {
  const clipped: Point[] = []
  const inside = (distance: number) => keepAbove ? distance >= bound : distance <= bound
  for (let index = 0; index < points.length; index++) {
    const point = points[index]
    const next = points[(index + 1) % points.length]
    const a = value(point)
    const b = value(next)
    if (inside(a)) clipped.push(point)
    if (inside(a) !== inside(b)) {
      const ratio = (bound - a) / (b - a)
      clipped.push({ x: point.x + (next.x - point.x) * ratio, y: point.y + (next.y - point.y) * ratio })
    }
  }
  return clipped
}

async function sheetArt(page: Page) {
  if (page.content) {
    return { make: () => page.content!.cloneNode(true) as HTMLElement, release: () => {} }
  }
  if (!page.canvas) return { make: () => node('div', 'paper-fill'), release: () => {} }

  // Decode one bounded texture per side, shared by the projected strips.
  const source = page.canvas
  const texture = document.createElement('canvas')
  const density = Math.min(1, 1600 / Math.max(source.width, source.height))
  texture.width = Math.max(1, Math.round(source.width * density))
  texture.height = Math.max(1, Math.round(source.height * density))
  texture.getContext('2d')!.drawImage(source, 0, 0, texture.width, texture.height)
  const blob = await new Promise<Blob | null>(resolve => texture.toBlob(resolve, 'image/webp', .92))
  texture.width = 0
  if (!blob) throw new Error('Page texture unavailable')
  const url = URL.createObjectURL(blob)
  const image = node('img', 'pdf-page')
  image.alt = ''
  image.src = url
  try {
    await image.decode()
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
  return { make: () => image.cloneNode() as HTMLImageElement, release: () => URL.revokeObjectURL(url) }
}

type TurnArtwork = Awaited<ReturnType<typeof sheetArt>>

export async function prepareCurl(front: Page, rear: Page) {
  const face = await sheetArt(front)
  try {
    const back = await sheetArt(rear)
    return { face, back }
  } catch (error) {
    face.release()
    throw error
  }
}

type CurlParameters = {
  rect: DOMRect
  hostRect: DOMRect
  direction: -1 | 1
  single: boolean
  artwork: { face: TurnArtwork; back: TurnArtwork }
  signal: AbortSignal
}

export async function curlPage(host: HTMLElement, parameters: CurlParameters) {
  const { rect, hostRect, direction, single, artwork, signal } = parameters
  const width = rect.width
  const height = rect.height
  const spine = direction > 0 ? 0 : width
  const layers = 15
  const wrap = node('div', 'page-curl')
  wrap.setAttribute('aria-hidden', 'true')
  Object.assign(wrap.style, {
    left: `${rect.left - hostRect.left}px`, top: `${rect.top - hostRect.top}px`,
    width: `${width}px`, height: `${height}px`,
  })
  const shadow = node('div', 'curl-shadow')
  wrap.append(shadow)
  const bands = Array.from({ length: layers + 2 }, (_, index) => {
    const strip = node('div', 'curl-strip')
    const backside = index > layers / 2
    const content = (backside ? artwork.back : artwork.face).make()
    if (backside) content.classList.add('reverse-paper')
    const light = node('div', 'curl-light')
    strip.append(content, light)
    wrap.append(strip)
    return { strip, light }
  })
  const corners = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }]
  const draw = (time: number) => {
    // Unroll a diagonal cylinder. Its axis straightens as the sheet reaches the spine.
    const progress = time * time * (3 - 2 * time)
    const angle = .82 * (1 - progress) ** 1.18
    const nx = direction * Math.cos(angle)
    const ny = Math.sin(angle)
    const radius = Math.max(.06, Math.min(width, height) * .085 * Math.sin(Math.PI * progress) ** .63)
    const circumference = Math.PI * radius
    const projection = (point: Point) => nx * (point.x - spine) + ny * point.y
    const extent = Math.abs(nx) * width + ny * height
    const fold = extent * (1 - progress) - circumference * progress / 2
    shadow.style.opacity = String(.32 * Math.sin(Math.PI * progress))
    const cssAngle = Math.atan2(nx, -ny) * 180 / Math.PI
    shadow.style.backgroundImage = `linear-gradient(${cssAngle}deg, transparent calc(${fold}px - 10px), var(--fold-shadow) calc(${fold}px + 4px), transparent ${fold + radius * 2.35 + 8}px)`
    if (single) wrap.style.opacity = String(1 - Math.max(0, (time - .88) / .12))

    for (let index = 0; index < bands.length; index++) {
      const { strip, light } = bands[index]
      const first = index === 0
      const last = index === layers + 1
      const low = fold + (index - 1) * circumference / layers
      const high = fold + index * circumference / layers
      let shape = first ? corners : intersect(corners, projection, low - .2, true)
      if (!last) shape = intersect(shape, projection, high + .2, false)
      if (shape.length < 3) {
        strip.hidden = true
        continue
      }
      strip.hidden = false
      strip.style.clipPath = `polygon(${shape.map(point => `${point.x.toFixed(2)}px ${point.y.toFixed(2)}px`).join(',')})`
      const theta = (index - .5) * Math.PI / layers
      const at = fold + radius * theta
      const slope = first ? 1 : last ? -1 : Math.cos(theta)
      const rise = first || last ? 0 : Math.sin(theta)
      const offset = first ? 0 : last ? fold * 2 + circumference : fold + radius * Math.sin(theta) - slope * at
      const elevation = first ? 0 : last ? radius * 2 : radius * (1 - Math.cos(theta)) - rise * at
      const stretch = slope - 1
      const xx = 1 + stretch * nx * nx
      const xy = stretch * nx * ny
      const yy = 1 + stretch * ny * ny
      const matrix = [
        xx, xy, rise * nx, 0, xy, yy, rise * ny, 0, 0, 0, 1, 0,
        nx * offset + spine * (1 - xx), ny * offset - spine * xy, elevation - spine * rise * nx, 1,
      ]
      strip.style.transform = `matrix3d(${matrix.map(value => value.toFixed(5)).join(',')})`
      light.style.opacity = String(first ? 0 : last ? .055 * Math.sin(Math.PI * progress) : .23 * Math.sin(theta) ** 1.2)
    }
  }
  draw(0)
  host.append(wrap)
  try {
    await new Promise<void>(resolve => {
      let frame = 0
      let start: number | undefined
      const finish = () => {
        cancelAnimationFrame(frame)
        signal.removeEventListener('abort', finish)
        resolve()
      }
      const tick = (now: number) => {
        start ??= now
        const elapsed = Math.min(1, (now - start) / 570)
        draw(elapsed)
        if (elapsed < 1) frame = requestAnimationFrame(tick)
        else finish()
      }
      if (signal.aborted) finish()
      else {
        signal.addEventListener('abort', finish, { once: true })
        frame = requestAnimationFrame(tick)
      }
    })
  } finally {
    wrap.remove()
  }
}

export async function animateBook(source: HTMLElement, destination: DOMRect, reader: HTMLElement, close: boolean) {
  if (reducedMotion.matches) return
  const origin = source.getBoundingClientRect()
  if (!origin.width || !origin.height || !destination.width || !destination.height) return
  const curtain = node('div', 'book-transition')
  curtain.setAttribute('aria-hidden', 'true')
  const backdrop = node('div', 'book-transition-backdrop')
  backdrop.setAttribute('aria-hidden', 'true')
  const book = node('div', 'book-transition-volume')
  Object.assign(book.style, {
    left: `${destination.left}px`, top: `${destination.top}px`,
    width: `${destination.width}px`, height: `${destination.height}px`,
  })
  const leaf = node('div', 'book-transition-leaf')
  const front = source.cloneNode(true) as HTMLElement
  front.classList.add('book-transition-cover')
  const inside = node('div', 'book-transition-inside')
  leaf.append(front, inside)
  book.append(leaf)
  curtain.append(book)
  document.body.append(backdrop, curtain)
  const previousVisibility = source.style.visibility
  source.style.visibility = 'hidden'
  const small = `translate(${origin.left - destination.left}px, ${origin.top - destination.top}px) scale(${origin.width / destination.width}, ${origin.height / destination.height})`
  const signal = new AbortController().signal
  const duration = close ? 390 : 510
  const orient = (open: Keyframe[]) => close
    ? open.slice().reverse().map(frame => ({ ...frame, offset: frame.offset == null ? undefined : 1 - frame.offset }))
    : open
  const options = { duration, fill: 'both' as const, easing: turnEase }
  try {
    await Promise.all([
      play(book, orient([{ transform: small }, { transform: 'translate(0,0) scale(1)' }]), options, signal),
      play(leaf, orient([
        { transform: 'rotateY(0deg)', offset: 0 },
        { transform: 'rotateY(-7deg)', offset: .22 },
        { transform: 'rotateY(-151deg)', offset: .78 },
        { transform: 'rotateY(-179deg)', offset: 1 },
      ]), options, signal),
      play(inside, orient([
        { opacity: 1, offset: 0 }, { opacity: 1, offset: .74 }, { opacity: 0, offset: 1 },
      ]), options, signal),
      play(backdrop, orient([
        { opacity: 0, offset: 0 }, { opacity: 1, offset: .32 }, { opacity: 1, offset: 1 },
      ]), options, signal),
      play(reader, orient([{ opacity: 0, offset: 0 }, { opacity: 0, offset: .32 }, { opacity: 1, offset: .76 }]), options, signal),
    ])
  } finally {
    source.style.visibility = previousVisibility
    backdrop.remove()
    curtain.remove()
  }
}
