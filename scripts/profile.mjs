// Run from the repository root. Never pass arbitrary caller text as Go tags.
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { build } from 'vite'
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

const args = values.test ? ['test','-count=1'] : ['build']
if (tags.length) args.push('-tags',tags.join(','))
execFileSync('go', ['-C','apps/api', ...args, './...'], {stdio:'inherit'})
if (!values.test) await build()
