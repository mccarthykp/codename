// Keep authored interface styles on the shared scale. Geometry (e.g. icon
// paths and chart tracks), the palette, and the actual font faces are separate.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import postcss from 'postcss'

// Keep the redistribution notice in sync with the bundled font families.
const notices = await readFile('apps/web/public/THIRD-PARTY-NOTICES.txt','utf8')
for (const family of ['@fontsource-variable/geist','@fontsource-variable/geist-mono']) {
  const license = await readFile(join('node_modules',family,'LICENSE'),'utf8')
  for (const line of [family, ...license.split(/\r?\n/).filter(Boolean)]) {
    assert(notices.includes(line), 'Check the third-party notice for ' + family)
  }
}

const problems = []
const role = /^(?:font(?:-family|-size|-weight)?|line-height)$/
const space = /^(?:(?:padding|margin)(?:-[a-z-]+)?|(?:row-|column-)?gap|border(?:-[a-z-]+)?-radius)$/
const literal = /(?:^|[^\w.])(?!0(?:px|rem)\b)(?:\d*\.)?\d+(?:px|rem)\b/
const unscaled = /^(?:text-(?:xs|sm|base|lg|xl|\d+xl)|(?:p[xytrbl]?|m[xytrbl]?|gap|space-[xy])-(?:[1-9]\d*|px)|rounded-(?:sm|md|lg|xl))$/
const classes = value => value.split(/\s+/).filter(item => unscaled.test(item))
const files = []
for (const dir of ['apps/web/src','apps/web/design-system']) {
  for (const path of await readdir(dir, {recursive:true})) {
    if (/\.(css|tsx)$/.test(path) && path !== join('design','tokens.css')) files.push(join(dir, path))
  }
}
for (const file of files) {
  const input = await readFile(file,'utf8')
  if (file.endsWith('.tsx')) {
    for (const match of input.matchAll(/\bclassName="([^"]*)"/g)) {
      for (const hit of classes(match[1])) problems.push(file + ' · use a semantic utility for ' + hit)
    }
    continue
  }
  const root = postcss.parse(input,{from:file})
  const report = (node,what) => problems.push(file + ':' + node.source.start.line + ' · ' + what)
  // Radius-only shapes include scrollbars and switch tracks. Padded labels
  // must use the pill utility so density changes preserve the inset ratio.
  root.walkRules(rule => {
    const padded = rule.nodes.some(node => node.type === 'decl' && /^padding(?:-|$)/.test(node.prop) && node.value !== '0')
    if (!padded) return
    const pill = rule.nodes.some(node => node.type === 'decl'
      ? node.prop === 'border-radius' && node.value === 'var(--pill-radius)'
      : node.type === 'atrule' && node.name === 'apply' && /(?:^|\s)(?:rounded-)?pill(?:\s|$)/.test(node.params))
    if (pill) report(rule, 'Use @apply pill and set only --pill-padding-y for pill insets')
  })
  root.walkDecls(node => {
    const {prop, value} = node
    if (node.parent.name === 'font-face' || prop.startsWith('--')) return
    if (role.test(prop) && (!/var\(|^(?:0|initial|inherit|normal|unset)$/.test(value) || literal.test(value))) {
      report(node, 'Use a shared type role for ' + node)
    }
    if (space.test(prop) && literal.test(value)) report(node,'Use spacing or corner tokens for ' + node)
    if (/(?:^|[^\w])#[\da-f]{3,8}\b/i.test(value) && !value.includes('url(')) report(node,'Use a color role for ' + node)
  })
  root.walkAtRules('apply', node => {
    for (const hit of classes(node.params)) report(node,'Use a semantic utility for ' + hit)
  })
}
assert.equal(problems.length,0,problems.join('\n'))

const colors = JSON.parse(await readFile('apps/web/design-system/palette.tokens.json', 'utf8'))
const luminance = ({$value:{components}}) => components.map(c =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
).reduce((sum,linear,i) => sum + linear * [0.2126,0.7152,0.0722][i],0)

let checked = 0
for (const mode of ['light','dark']) {
  const palette = colors[mode]
  const check = (foreground, surfaces, target = 4.5) => {
    const ink = luminance(palette[foreground])
    for (const background of surfaces) {
      const bg = luminance(palette[background])
      const ratio = (Math.max(ink,bg) + 0.05) / (Math.min(ink,bg) + 0.05)
      assert(ratio >= target, mode + ' · ' + foreground + ' on ' + background + ' is ' + ratio.toFixed(2) + ':1')
      checked++
    }
  }
  const cards = ['bg','surface','raised','subtle']
  for (const ink of ['ink','emphasis','muted','money','money-loss','brand-blue']) {
    check(ink, [...cards,'hover','surface-hover'])
  }
  for (const tone of ['success','warning','danger','info']) check(tone,['surface','bg',tone + '-area'])
  check('on-danger-action',['danger-action','danger-action-hover'])
  check('on-inverse',['inverse','inverse-hover'])
  for (const ink of ['ink','emphasis','muted']) {
    check(ink,['dropdown-control-bg','dropdown-control-hover-bg','dropdown-hover-bg'])
  }
  check('shortcut-key-ink',['raised','subtle'])
  check('session-dot',['bg','surface'])
  for (const marker of ['indicator','notification-dot','field-line']) check(marker,cards,3)
}
console.log('Checked ' + files.length + ' interface files and ' + checked + ' contrast pairs')
