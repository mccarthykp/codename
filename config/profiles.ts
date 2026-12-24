import type { Feature, Features } from '../apps/web/src/core/features'

// The web build and Go tooling consume the same selection. A missing Go tag
// means the feature has no server implementation yet.
const modules = {
  agent: 'noagent',
  relay: 'norelay',
  procurement: null,
  finance: null,
  people: 'nopeople',
  orgChart: 'noorgchart',
} satisfies Record<Feature, string | null>

const profiles = {
  full: [],
  mvp: ['agent'],
} satisfies Record<string, Feature[]>

export function selectProfile(name = 'full', omit = '') {
  if (!Object.hasOwn(profiles, name)) throw new Error('Unknown release profile ' + name)
  const excluded = new Set<string>(profiles[name as keyof typeof profiles])
  for (const entry of omit ? omit.split(',') : []) {
    const key = entry.trim()
    if (!Object.hasOwn(modules, key)) throw new Error('Unknown feature ' + key)
    excluded.add(key)
  }
  if (excluded.has('people')) excluded.add('orgChart')
  const keys = Object.keys(modules) as Feature[]
  const features = Object.fromEntries(keys.map(key => [key, !excluded.has(key)])) as Features
  const tags = keys.flatMap(key => !features[key] && modules[key] ? [modules[key]] : [])
  return {features, tags}
}
