import type { HexColor } from '../core/types'

// Relative luminance bands for each light/dark pair. Solid navigation uses
// white text in both modes. Actions switch from white to dark labels.
const tones = {
  'accent':         [0.073, 0.51],
  'accent-area':    [0.85,  0.029],
  'nav-selected':   [0.10,  0.13],
  'action':         [0.125, 0.48],
  'action-hover':   [0.085, 0.62],
  'action-pressed': [0.055, 0.37],
  'focus':          [0.12,  0.53],
} as const

function luminance(channels: number[]) {
  const [r, g, b] = channels.map(channel => {
    const n = channel / 255
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function accentPalette(hex: HexColor) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
  const source = luminance(rgb)

  // Mixing toward black or white keeps the hue and orders tones by measured
  // luminance, even for pure yellow, deep blue and achromatic input.
  function tone(target: number) {
    let low = target < source ? 0 : 1
    let high = low + 1
    const mix = (position: number) => rgb.map(c =>
      position < 1 ? c * position : c + (255 - c) * (position - 1))
    for (let i = 0; i < 10; i++) {
      const mid = (low + high) / 2
      if (luminance(mix(mid)) < target) low = mid
      else high = mid
    }
    return `rgb(${mix((low + high) / 2).map(Math.round).join(' ')})`
  }

  return Object.fromEntries(Object.entries(tones).map(([role, [light, dark]]) =>
    [`--${role}`, `light-dark(${tone(light)}, ${tone(dark)})`]))
}
