const goldenAngle = Math.PI * (3 - Math.sqrt(5))
const blobCount = 37
const loopFrames = 180
const blobFrames: string[] = []
const orbFrames: string[] = []

// A golden-angle spiral spreads the dots evenly over the sphere, including its poles.
const shellSize = 184
const shell = Array.from({length: shellSize}, (_, i) => {
  const y = 1 - (2 * i + 1) / shellSize
  const width = Math.sqrt(1 - y * y)
  const angle = i * goldenAngle
  return {x: width * Math.cos(angle), y, z: width * Math.sin(angle)}
})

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
  const tilt = .37 + .22 * Math.sin(phase)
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
      // Scatter the original dots over the sphere as the finer grid appears.
      const point = shell[(i * blobCount) % shell.length]
      // Swell the surface before rotation. The two terms repeat twice and once
      // per turn, so different regions breathe at different rates without a seam.
      const radius = 60
        + 10.5 * Math.sin(3.5 * point.x + phase) * Math.cos(3.5 * point.y + point.z - phase)
        + 7.5 * Math.cos(4 * point.z + point.y - phase) * Math.sin(3 * point.y)
      const side = (point.x * cos - point.z * sin) * radius
      const front = (point.x * sin + point.z * cos) * radius
      const vertical = point.y * radius
      const depth = vertical * forward + front * up
      const perspective = 1 / (1 - depth / 480)
      const travel = i < blobCount ? blend : 1
      x += (side * perspective - x) * travel
      y += ((vertical * up - front * forward) * perspective - y) * travel
      // Taper around the silhouette so the back grid never obscures the front.
      const visibility = Math.max(0, Math.min(1, (depth + 17) / 30))
      r += ((4.25 + depth * .025) * visibility - r) * blend
    }
    path += dot(x, y, r)
  }
  if (cache) cache[index] = path
  return path
}
