import { useLayoutEffect, useRef } from 'react'
import { forEachAgentDot } from './agentParticles'
import { canAnimate, motionPreference, seconds } from '../../shell/motion'

// Sample the dashboard font once on a small canvas. The sidebar's dot field
// supplies the points, which settle into the glyphs before normal text takes over.
export function Thinking() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!canAnimate()) return
    const text = label.current!
    const surface = canvas.current!
    const context = surface.getContext('2d')
    if (!context) return
    const style = getComputedStyle(text)
    const duration = seconds(text, '--agent-thinking-ms', style) * 1000
    if (!duration) return
    const scale = 2
    const inset = -surface.offsetLeft
    const accent = getComputedStyle(surface).color
    const width = surface.width = surface.offsetWidth * scale
    const height = surface.height = surface.offsetHeight * scale
    if (!width || !height) return
    context.scale(scale, scale)
    context.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(text.textContent!, width / (2 * scale), height / (2 * scale))
    const pixels = context.getImageData(0, 0, width, height).data
    const points: {x:number; y:number; dx:number; dy:number; delay:number; r:number}[] = []
    forEachAgentDot(width, height, scale, 2, {
      x:0, y:0, radius:width + height + 20, strength:0, time:0, drift:0, impulse:0, trailX:0, trailY:0,
    }, (index, x, y, r) => {
      if (pixels[4 * (Math.floor(y) * width + Math.floor(x)) + 3] < 55) return
      points.push({x:x / scale, y:y / scale, dx:14 * Math.sin(index * 73), dy:10 * Math.cos(index * 37),
        delay:.25 * x / width + .14 * Math.abs(Math.sin(index)), r:r * .85})
    })
    context.resetTransform()
    context.clearRect(0, 0, width, height)
    if (!points.length) return
    context.scale(scale, scale)
    const gradient = context.createLinearGradient(inset, 0, width / scale - inset, 0)
    gradient.addColorStop(0, style.color)
    gradient.addColorStop(1, accent)
    context.fillStyle = gradient
    text.style.opacity = '0'
    const start = performance.now()
    let frame = 0
    const draw = (now: number) => {
      const t = Math.max(0, (now - start) / duration)
      context.clearRect(0, 0, width, height)
      if (t >= 1 || !motionPreference.matches) {
        text.style.removeProperty('opacity')
        text.classList.add('is-formed')
        return
      }
      // Crossfade the accent dots and muted lettering on the same clock. Ease
      // both ends so the final color matches the first frame of the shimmer.
      const progress = Math.max(0, (t - .4) / .6)
      const blend = progress * progress * (3 - 2 * progress)
      if (blend > 0) text.style.opacity = String(blend)
      context.globalAlpha = Math.min(1, t * 5) * (1 - blend)
      context.beginPath()
      for (const point of points) {
        const remaining = Math.max(0, 1 - Math.max(0, t - point.delay) / .54) ** 3
        const x = point.x + point.dx * remaining, y = point.y + point.dy * remaining
        context.moveTo(x + point.r, y)
        context.arc(x, y, point.r, 0, Math.PI * 2)
      }
      context.fill()
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(frame)
      text.style.removeProperty('opacity')
      text.classList.remove('is-formed')
    }
  }, [])

  return <span className="agent-thinking">
    <canvas ref={canvas} aria-hidden="true"/>
    <span ref={label}>Thinking...</span>
  </span>
}
