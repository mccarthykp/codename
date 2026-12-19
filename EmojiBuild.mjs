import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const moduleId = 'virtual:relay-emoji'
const toneCodes = ['1F3FB', '1F3FC', '1F3FD', '1F3FE', '1F3FF']
const glyph = hex => String.fromCodePoint(...hex.split('-').map(code => parseInt(code, 16)))

// Keep the source sheets, legacy encodings and platform metadata out of the
// client. The picker loads this small Unicode index when a conversation opens.
export default function relayEmoji() {
  return {
    name: 'relay-emoji',
    resolveId(id) {
      if (id === moduleId) return '\0' + id
    },
    load(id) {
      if (id !== '\0' + moduleId) return
      const groups = {}
      const entries = JSON.parse(readFileSync(require.resolve('emoji-datasource'), 'utf8'))
      for (const entry of entries.sort((a,b) => a.sort_order - b.sort_order)) {
        if (entry.category === 'Component') continue
        const forms = [glyph(entry.unified)]
        const variants = entry.skin_variations
        if (variants) for (const tone of toneCodes) {
          const variant = variants[tone] ?? variants[tone + '-' + tone]
          forms.push(glyph(variant.unified))
        }
        const group = groups[entry.category] ??= []
        group.push([entry.short_names, entry.name.toLowerCase(), forms])
      }
      return 'export default ' + JSON.stringify(groups)
    },
    generateBundle() {
      const source = ['emoji-datasource', '@infolektuell/noto-color-emoji']
        .map(pkg => pkg + '\n' + readFileSync(require.resolve(pkg + '/LICENSE'), 'utf8')).join('\n\n')
      this.emitFile({type:'asset', fileName:'assets/emoji-licenses.txt', source})
    },
  }
}
