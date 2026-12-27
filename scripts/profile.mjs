// Run from the repository root. Never pass arbitrary caller text as Go tags.
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { goTest } from './test-go.mjs'
import { selectProfile } from '../config/profiles.ts'

const {values} = parseArgs({options:{
  profile: {type:'string', default:process.env.CODENAME_PROFILE ?? 'full'},
  omit: {type:'string', default:process.env.CODENAME_OMIT ?? ''},
  test: {type:'boolean'},
}})
const {features, tags} = selectProfile(values.profile, values.omit)
process.env.CODENAME_PROFILE = values.profile
process.env.CODENAME_OMIT = values.omit
console.log('Enabled features', Object.keys(features).filter(name => features[name]).join(', ') || 'shell only')

const flags = tags.length ? ['-tags',tags.join(','), './...'] : ['./...']
if (values.test) {
  await goTest(flags, {required:['workspace.TestDenyMismatches']})
} else {
  const { build } = await import('vite')
  execFileSync('go', ['-C','apps/api','build', ...flags], {stdio:'inherit'})
  await build()
}
