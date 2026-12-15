import { useEffect, useRef } from 'react'
import { animate } from 'motion/mini'
import { canAnimate } from '../shell/motion'

// Clockwise from sourcing. Positions share the drawing's 780 × 600 coordinate space.
const stages = [
  {name:'Suppliers', detail:'Aluminum plate', x:180, y:176},
  {name:'Operations', detail:'REQ-1044', x:600, y:176},
  {name:'Finance', detail:'$3,120 approved', x:600, y:412},
  {name:'Receiving', detail:'1,000 lb received', x:180, y:412},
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
  const pulse = useRef<SVGGElement>(null)
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: no-preference)')
    let track: ReturnType<typeof animate> | undefined
    function update() {
      track?.cancel()
      const packet = pulse.current
      if (!packet || !canAnimate() || document.hidden) return

      // Trace one round trip per stage. Fade behind the center and each raised pad.
      const transform: string[] = []
      const opacity: number[] = []
      for (const {x, y} of stages) {
        for (const distance of [.31, .40, .50, .60, .70, .79, .70, .60, .50, .40, .31]) {
          transform.push(`translate(${(x - 390) * distance}px, ${(y - 294) * distance}px)`)
          opacity.push(distance === .31 || distance === .79 ? 0 : 1)
        }
      }
      track = animate(packet, {transform, opacity}, {
        duration: 7, repeat: Infinity, ease: 'linear',
      })
    }
    update()
    motion.addEventListener('change', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      motion.removeEventListener('change', update)
      document.removeEventListener('visibilitychange', update)
      track?.cancel()
    }
  }, [])

  return <div className="assembly" role="img"
    aria-label="Codename connects a supplier’s aluminum plate quote to purchase request REQ-1044, finance approval for $3,120 and receipt of 1,000 pounds.">
    <img src="./assembly.svg" alt=""/>
    <svg viewBox="0 0 780 600" aria-hidden="true" fill="none">
      <defs>
        <radialGradient id="pulse">
          <stop stopColor="#62ffbc"/>
          <stop offset="1" stopColor="#37f5ab" stopOpacity="0"/>
        </radialGradient>
      </defs>
      <path d={dust} stroke="#fff" strokeLinecap="round" strokeWidth="1.2" opacity=".22"/>
      <g transform="translate(390 294)">
        <g ref={pulse} opacity="0">
          <circle r="19" fill="url(#pulse)"/>
          <circle r="3.5" fill="#e2fff2"/>
        </g>
      </g>
      {stages.map(({name, detail, x, y}) =>
        <text key={name} x={x} y={y < 294 ? 43 : 496} textAnchor="middle" fill="#f0f1f2">
          {name}
          <tspan x={x} dy="1.4em" fill="#b6babb">{detail}</tspan>
        </text>)}
    </svg>
  </div>
}
