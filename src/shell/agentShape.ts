const goldenAngle = Math.PI * (3 - Math.sqrt(5))
const blobCount = 37
const loopFrames = 180
const blobFrames: string[] = []
const orbFrames: string[] = []

// Sample just the shell. A fourth-power surface rounds the cube's edges
// while leaving enough flat face to read the turning grid at icon size.
const shell: {x: number, y: number, z: number}[] = []
const edge = 2.5 // Six samples along each edge, centered on the origin.
for (let x = -edge; x <= edge; x++) {
  for (let y = -edge; y <= edge; y++) {
    for (let z = -edge; z <= edge; z++) {
      if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) !== edge) continue
      const scale = 55 / (x ** 4 + y ** 4 + z ** 4) ** .25
      const twist = y * scale * .0025
      const cos = Math.cos(twist), sin = Math.sin(twist)
      shell.push({x: (x * cos - z * sin) * scale, y: y * scale, z: (x * sin + z * cos) * scale})
    }
  }
}

// Two semicircles per dot let a single gradient-filled path carry varying radii.
function dot(x: number, y: number, radius: number) {
  const r = Math.round(radius * 10) / 10
  if (!r) return ''
  const arc = 'a' + r + ' ' + r + ' 0 1 0 '
  return 'M' + Math.round(80 + x - r) + ' ' + Math.round(80 + y) + arc + (2 * r) + ' 0' + arc + (-2 * r) + ' 0z'
}

// Both six-second loops are shared by all buttons. Only the short morph
// between them needs uncached paths.
export function agentShape(frame: number, blend: number) {
  const index = frame % loopFrames
  const cache = blend === 0 ? blobFrames : blend === 1 ? orbFrames : null
  if (cache?.[index]) return cache[index]
  const phase = index * 2 * Math.PI / loopFrames
  const tilt = .42 + .16 * Math.sin(phase)
  const cos = Math.cos(phase), sin = Math.sin(phase)
  const up = Math.cos(tilt), forward = Math.sin(tilt)
  let path = ''
  for (let i = 0; i < (blend ? shell.length : blobCount); i++) {
    let x = 0, y = 0, r = 0
    if (blend < 1 && i < blobCount) {
      const angle = i * goldenAngle + phase
      const wave = Math.sin(3 * angle + phase) * .17 + Math.cos(2 * angle - phase) * .12
      const radius = 62 * Math.sqrt((i + .5) / blobCount) * (1 + wave)
      x = radius * Math.cos(angle)
      y = radius * Math.sin(angle)
      r = 8
    }
    if (blend) {
      // Scatter the original dots over all six faces as the finer grid appears.
      const point = shell[(i * blobCount) % shell.length]
      const side = point.x * cos - point.z * sin
      const front = point.x * sin + point.z * cos
      const depth = point.y * forward + front * up
      const perspective = 1 / (1 - depth / 480)
      const travel = i < blobCount ? blend : 1
      x += (side * perspective - x) * travel
      y += ((point.y * up - front * forward) * perspective - y) * travel
      // Taper around the silhouette so the back grid never obscures the front.
      const visibility = Math.max(0, Math.min(1, (depth + 13) / 25))
      r += ((4.8 + depth * .023) * visibility - r) * blend
    }
    path += dot(x, y, r)
  }
  if (cache) cache[index] = path
  return path
}
