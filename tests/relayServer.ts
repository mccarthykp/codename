import {expect, test as base} from '@playwright/test'
import {execFileSync, spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdir, mkdtemp, rm} from 'node:fs/promises'
import {createServer, type AddressInfo} from 'node:net'
import {basename, join, resolve} from 'node:path'

const binary = process.platform === 'win32' ? 'relay-local.exe' : 'relay-local'

// Only the immutable Vite assets and executable are shared across workers.
export default async function buildRelay() {
  const cwd = resolve(import.meta.dirname,'..')
  const results = join(cwd,'test-results')
  await mkdir(results,{recursive:true})
  const build = await mkdtemp(join(results,'relay-build-'))
  const cleanup = () => rm(build,{recursive:true,force:true})
  try {
    execFileSync(process.execPath,['scripts/test-build.mjs','relay',basename(build)],{cwd,stdio:'inherit'})
    execFileSync('go',['-C','apps/api','build','-o',join(build,binary),'./cmd/relay-local'],{cwd})
    process.env.RELAY_TEST_BUILD = build
    return cleanup
  } catch (error) {
    await cleanup()
    throw error
  }
}

// The demo pins both Host and Origin, so it needs the actual port at startup.
async function loopbackPort() {
  const listener = createServer().listen(0,'127.0.0.1')
  await once(listener,'listening')
  const {port} = listener.address() as AddressInfo
  await listener[Symbol.asyncDispose]()
  return port
}

export const test = base.extend({
  baseURL: async ({browserName},run,info) => {
    const build = process.env.RELAY_TEST_BUILD
    if (!build) throw new Error('Run Relay with playwright.relay.config.ts')
    const data = await mkdtemp(join(build,'db-' + browserName + '-'))
    const port = await loopbackPort()
    const url = 'http://127.0.0.1:' + port + '/'
    const server = spawn(join(build,binary),[
      '-port',String(port),'-extra-member','jordan','-assets',join(build,'web'),'-data',data,
    ],{stdio:['ignore','ignore','pipe']})
    let log = ''
    server.stderr.setEncoding('utf8').on('data',line => { log += line })
    const closed = new Promise<void>(resolve => server.once('close',() => resolve()))
    const stop = () => server.kill()
    process.once('exit',stop)
    const checkRunning = () => {
      if (server.exitCode !== null || server.signalCode !== null) throw new Error('Relay stopped unexpectedly: ' + log)
    }
    try {
      await once(server,'spawn')
      await expect.poll(async () => {
        checkRunning()
        const response = await fetch(url,{redirect:'error',signal:AbortSignal.timeout(1000)}).catch(error => {
          if (error.cause?.code !== 'ECONNREFUSED') throw error
        })
        return response?.ok && (await response.text()).includes('<title>Local Relay demo</title>')
      },{message:'Waiting for Relay at ' + url,intervals:[20,50,100,250]}).toBe(true)
      checkRunning()
      await run(url)
      checkRunning()
    } finally {
      process.off('exit',stop)
      stop()
      await closed
      await rm(data,{recursive:true,force:true})
      if (info.status !== info.expectedStatus) await info.attach('relay.log',{body:log,contentType:'text/plain'})
    }
  },
})
