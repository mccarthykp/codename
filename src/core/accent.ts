import { workspaceAccents, type HexColor, type WorkspaceAccent } from './types.js'

// Store one opaque sRGB seed. Do not accept arbitrary CSS or alpha channels.
export function normalizeHex(value: unknown): HexColor | undefined {
  if (typeof value !== 'string') return
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1]
  if (!digits) return
  const full = digits.length === 3 ? digits.replace(/./g, '$&$&') : digits
  return `#${full.toUpperCase()}`
}

export function normalizeAccent(value: unknown): WorkspaceAccent | undefined {
  return workspaceAccents.find(name => name === value) ?? normalizeHex(value)
}
