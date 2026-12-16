import { useEffect, useRef } from 'react'
import { animate } from 'motion/mini'
import { canAnimate } from '../shell/motion'

// Clockwise from sourcing. Positions share the drawing's 780 × 600 coordinate space.
const stages = [
  {name:'Suppliers', x:180, y:176, duration:1.7, offset:.23},
  {name:'Operations', x:600, y:176, duration:1.9, offset:1.26},
  {name:'Finance', x:600, y:412, duration:1.8, offset:.63},
  {name:'Receiving', x:180, y:412, duration:2, offset:1.76},
]

// Seed the background once so navigating to sign-in never reshuffles the particles.
function dustField() {
  let seed = 51
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  let path = ''
  for (let i = 0; i < 1450; i++) {
    const angle = random() * Math.PI * 2
    const radius = .4 + random() * .59
    const x = Math.round(390 + Math.cos(angle) * 390 * radius)
    const y = Math.round(300 + Math.sin(angle) * 300 * radius)
    path += `M${x} ${y}h.2`
  }
  return path
}

const dust = dustField()

export function Assembly() {
  const pulses = useRef<SVGGElement>(null)
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: no-preference)')
    const packets = pulses.current!.querySelectorAll('g')
    let tracks: ReturnType<typeof animate>[] = []

    function stop() {
      tracks.forEach(track => track.cancel())
      tracks = []
    }

    function update() {
      stop()
      if (!canAnimate() || document.hidden) return

      // Start each round trip in progress so all four links are active immediately.
      tracks = stages.map(({x, y, duration, offset}, i) => {
        const transform = [.31, .39, .71, .79, .71, .39, .31].map(distance =>
          `translate(${(x - 390) * distance}px, ${(y - 294) * distance}px)`)
        return animate(packets[i], {transform, opacity:[0, 1, 1, 0, 1, 1, 0]}, {
          duration, delay: -offset, times:[0, .08, .42, .5, .58, .92, 1], repeat: Infinity, ease: 'linear',
        })
      })
    }
    update()
    motion.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      motion.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', update)
      stop()
    }
  }, [])

  return <div className="assembly" role="img"
    aria-label="Codename connects suppliers, operations, finance, and receiving.">
    <img src="./assembly.svg" alt=""/>
    <svg viewBox="0 0 780 600" aria-hidden="true" fill="none">
      <defs>
        <radialGradient id="pulse">
          <stop stopColor="#62ffbc"/>
          <stop offset="1" stopColor="#37f5ab" stopOpacity="0"/>
        </radialGradient>
      </defs>
      <path d={dust} stroke="#fff" strokeLinecap="round" strokeWidth="1.2" opacity=".22"/>
      <g ref={pulses} transform="translate(390 294)">
        {stages.map(({name}) =>
          <g key={name} opacity="0">
            <circle r="19" fill="url(#pulse)"/>
            <circle r="3.5" fill="#e2fff2"/>
          </g>)}
      </g>
      {stages.map(({name, x, y}) =>
        <text key={name} x={x} y={y < 294 ? 60 : 496} dy={y < 294 ? "0.5em" : 0}
          textAnchor="middle" fill="#f0f1f2">
          {name}
        </text>)}
    </svg>
  </div>
}
