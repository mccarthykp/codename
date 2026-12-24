const goldenAngle = Math.PI * (3 - Math.sqrt(5))
const loopFrames = 180
const orbFrames: string[] = []

// A golden-angle spiral spreads the dots evenly over the sphere, including its poles.
const shellSize = 184
const shell = Array.from({length: shellSize}, (_, index) => {
  // Preserve the original path order where antialiased edges overlap.
  const i = (index * 37) % shellSize
  const y = 1 - (2 * i + 1) / shellSize
  const width = Math.sqrt(1 - y * y)
  const angle = i * goldenAngle
  return {x: width * Math.cos(angle), y, z: width * Math.sin(angle), swell: 7.5 * Math.sin(3 * y)}
})

// Two semicircles per dot let a single gradient-filled path carry varying radii.
function dot(x: number, y: number, radius: number) {
  const r = Math.round(radius * 10) / 10
  if (!r) return ''
  const arc = 'a' + r + ' ' + r + ' 0 1 0 '
  return 'M' + Math.round(80 + x - r) + ' ' + Math.round(80 + y) + arc + (2 * r) + ' 0' + arc + (-2 * r) + ' 0z'
}

// One six-second loop, generated on demand and shared by every visible icon.
export function agentShape(frame: number) {
  const index = frame % loopFrames
  if (orbFrames[index]) return orbFrames[index]
  const phase = index * 2 * Math.PI / loopFrames
  const cos = Math.cos(phase), sin = Math.sin(phase)
  const tilt = .37 + .22 * sin
  const up = Math.cos(tilt), forward = Math.sin(tilt)
  let path = ''
  for (const {x, y, z, swell} of shell) {
    // Swell the surface before rotation. The terms repeat twice and once per turn.
    const radius = 60 + 10.5 * Math.sin(3.5 * x + phase) * Math.cos(3.5 * y + z - phase)
      + swell * Math.cos(4 * z + y - phase)
    const side = (x * cos - z * sin) * radius
    const front = (x * sin + z * cos) * radius
    const vertical = y * radius
    const depth = vertical * forward + front * up
    if (depth <= -17) continue
    const perspective = 1 / (1 - depth / 480)
    // Taper around the silhouette so the back grid never obscures the front.
    const visibility = Math.min(1, (depth + 17) / 30)
    path += dot(side * perspective, (vertical * up - front * forward) * perspective, (4.25 + depth * .025) * visibility)
  }
  orbFrames[index] = path
  return path
}
