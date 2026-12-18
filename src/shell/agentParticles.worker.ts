import { createField, type Draw, type FieldFrame } from './agentParticles'

const vertexSource = `#version 300 es
uniform vec4 bounds; // button width, height, corner radius, transparent padding
uniform vec4 pointer;
uniform vec2 trail;
uniform vec3 motion; // seconds, drift, pointer movement
uniform float scale;
out float opacity;

uint randomPair(uint n) {
  n = (n ^ (n >> 16u)) * 0x7feb352du;
  n = (n ^ (n >> 15u)) * 0x846ca68bu;
  return n ^ (n >> 16u);
}

vec2 unpackPoint(uint pair) {
  return vec2(pair & 65535u, pair >> 16u) / 65535.0 - .5;
}

void main() {
  // Generate one point per cell, without uploading or sorting a particle list.
  float i = float(gl_VertexID);
  vec2 size = bounds.xy;
  float corner = bounds.z;
  vec2 grid = ceil(size / 3.0);
  vec2 cell = vec2(mod(i, grid.x), floor(i / grid.x));
  uint seed = randomPair(uint(gl_VertexID) + 1u);
  vec2 jitter = unpackPoint(seed);
  vec2 pos = (cell + .5) * size / grid + jitter * .82;
  vec2 delta = pos - pointer.xy;
  float distance = length(delta);
  // Avoid stacking transparent points at the cursor before their turn to move.
  vec2 edge = max(vec2(0), corner - min(pos, size - pos));
  if (distance >= pointer.z || dot(edge, edge) > corner * corner) {
    gl_Position = vec4(2, 2, 0, 1);
    gl_PointSize = 1.0;
    opacity = 0.0;
    return;
  }
  // Ease from the pointer into each cell as the field fills.
  float travel = 6.0 + distance * (.27 + .14 * jitter.x);
  float remaining = clamp(1.0 - (pointer.z - distance) / travel, 0.0, 1.0);
  opacity = 1.0 - remaining;
  if (motion.y > 0.0) {
    // Quadratic B-spline with a separate clock and random path for each cell.
    float t = motion.x * (1.3 + .9 * jitter.x) + jitter.y + .5;
    uint key = seed + uint(floor(t));
    float f = fract(t);
    float a = .5 * (1.0 - f) * (1.0 - f), c = .5 * f * f;
    vec2 drift = a * unpackPoint(randomPair(key))
      + (1.0 - a - c) * unpackPoint(randomPair(key + 1u))
      + c * unpackPoint(randomPair(key + 2u));
    vec2 margin = min(min(pos, size - pos) * .4, vec2(1.0));
    pos += motion.y * 4.7 * drift * margin;
  }
  // Repel nearby dots radially, with a soft falloff away from the pointer.
  delta = pos - pointer.xy;
  float d2 = dot(delta, delta);
  // Extend the falloff only for dots the pointer has just passed.
  float behind = max(0.0, dot(delta, trail));
  float push = pointer.w * (6.0 + 2.0 * motion.z) * exp((behind * behind - d2) / 160.0);
  pos += delta * (push / max(.01, sqrt(d2)) - remaining * remaining);

  // Constrain idle drift to the rounded outline, including the dot's antialiased edge.
  vec2 normal = pos - clamp(pos, vec2(corner), size - corner);
  float limit = corner - .8 - .5 / scale + motion.z * push * .8;
  float excess = max(0.0, length(normal) - limit);
  pos -= normal * (excess / max(.01, length(normal)));
  opacity *= max(0.0, 1.0 - excess / 3.0);
  vec2 uv = (pos + bounds.w) / (size + 2.0 * bounds.w);
  gl_Position = vec4((uv * 2.0 - 1.0) * vec2(1, -1), 0, 1);
  gl_PointSize = 1.6 * scale + 1.0;
}`

const fragmentSource = `#version 300 es
precision highp float;
uniform vec3 tint;
uniform float scale;
in float opacity;
out vec4 color;

void main() {
  float edge = length(gl_PointCoord - .5) * (1.6 * scale + 1.0);
  float alpha = opacity * clamp(.8 * scale + .5 - edge, 0.0, 1.0);
  color = vec4(tint * alpha, alpha);
}`

function pointProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    const shader = gl.createShader(type)
    if (!shader) continue
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  return program
}

// One worker handles all visible controls. Each canvas composites directly
// into its button, without copying frames or reading pixels on the UI thread.
self.onmessage = ({data}: MessageEvent<{canvas: OffscreenCanvas, port: MessagePort}>) => {
  const {canvas, port} = data
  const gl = canvas.getContext('webgl2', {antialias:false, depth:false, powerPreference:'low-power'})
  let field = createField(canvas, gl, gl && pointProgram(gl))
  type Size = Parameters<typeof field.prepare>
  let size: Size | undefined
  let frame: FieldFrame | null = null
  let draw: Draw | undefined

  // A restored context needs a fresh program and uniforms. Replay only the
  // latest size and frame, including a clear issued while the tab was hidden.
  function lost(event: Event) {
    event.preventDefault()
    draw = undefined
  }
  function restored() {
    if (!gl) return
    field = createField(canvas, gl, pointProgram(gl))
    if (size) {
      draw = field.prepare(...size)
      draw(frame)
    }
  }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', restored)

  port.onmessage = ({data}: MessageEvent<{size: Size} | FieldFrame | null | 'dispose'>) => {
    if (data === 'dispose') {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
      field.dispose()
      // Layout changes can replace controls faster than garbage collection.
      // Release this slot immediately so the browser doesn't evict a live tab.
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      port.close()
    } else if (data && 'size' in data) {
      size = data.size
      if (!gl?.isContextLost()) draw = field.prepare(...size)
    } else {
      frame = data
      draw?.(frame)
    }
  }
}
