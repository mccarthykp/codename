// go test exits successfully for some empty selections. Verify named cases
// from its event stream and keep package timings and failure diagnostics.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

// Keep a named entry point for every tested package, including the cases that
// verify the alternate People build and the parser seed corpus.
export const serviceFreeCases = [
  'agent.TestRequestByteLimits', 'agent.FuzzParseRequest', 'authz.TestFailClosed',
  'composition.TestConcurrentTenantIsolation', 'delivery.TestHubIsolationAndBackpressure',
  'host.TestWithoutOrgChart', 'models.TestChangeContract', 'people.TestSeparateViews',
  'relay.TestOrderingAcrossSessions', 'relay.TestSendRechecksLoginBeforeCommit',
  'resourceid.TestNew', 'workspace.TestDenyMismatches',
]

export async function goTest(flags, {required, count = 1, parallel = 8, env = process.env, signal, report}) {
  const args = ['-C','apps/api','test','-json','-count=' + count,'-parallel=' + parallel, ...flags]
  console.log('go', ...args)
  signal?.throwIfAborted()
  // An empty GOFLAGS would reload persisted -run or -skip filters from GOENV.
  // Give nested invocations an uncached default. The explicit count above wins.
  const go = spawn('go', args, {env:{...env,GOFLAGS:'-count=1'}, stdio:['ignore','pipe','inherit']})
  signal?.addEventListener('abort', () => go.kill('SIGINT'), {once:true})
  const passed = new Map()
  const skipped = []
  const results = []
  async function consume() {
    for await (const line of createInterface({input:go.stdout})) {
      const event = JSON.parse(line)
      if (event.Output && (event.OutputType !== 'frame' || event.Output.includes('FAIL'))) process.stdout.write(event.Output)
      if (report && ['pass','fail','skip'].includes(event.Action)) results.push(line)
      if (event.Test && event.Action === 'skip') skipped.push(event.Test)
      // Go emits a measurement, but no per-benchmark pass event.
      const measured = event.Test?.startsWith('Benchmark') && event.Action === 'output' && /\bns\/op\b/.test(event.Output)
      if ((event.Action === 'pass' || measured) && event.Test && !event.Test.includes('/')) {
        const key = event.Package.split('/').at(-1) + '.' + event.Test
        passed.set(key, (passed.get(key) ?? 0) + 1)
      }
    }
  }
  const [[code,reason]] = await Promise.all([once(go, 'close'), consume()]).finally(() => {
    if (go.pid && go.exitCode === null && go.signalCode === null) go.kill()
  })
  if (report) writeFileSync(report, results.join('\n') + '\n')
  signal?.throwIfAborted()
  if (code !== 0) throw new Error('Go tests failed (' + (reason ?? code) + ')')
  if (skipped.length) throw new Error('Unexpected skips: ' + skipped.join(', '))
  for (const name of required) {
    if (!passed.has(name)) throw new Error('Missing required test: ' + name)
  }
  for (const [name, runs] of passed) {
    if (runs !== count) throw new Error(name + ' passed ' + runs + ' times, expected ' + count)
  }
  const kind = flags.some(flag => flag.startsWith('-bench=')) ? 'benchmark' : 'test'
  console.log(passed.size, 'Go ' + kind + (passed.size === 1 ? '' : 's') + ' passed' + (count > 1 ? ' × ' + count : ''))
}

if (import.meta.main && process.argv[2] === 'unit') {
  await goTest(['-cover','./...'], {required:serviceFreeCases})
} else if (import.meta.main && process.argv[2] === 'extended') {
  await goTest(['-run=^$', '-fuzz=^FuzzParseRequest$', '-fuzztime=1m', './internal/agent'], {
    required:['agent.FuzzParseRequest'], parallel:2,
  })
  await goTest(['-run=^$', '-bench=.', '-benchmem', './internal/composition', './internal/relay'], {
    required:['composition.BenchmarkPreview', 'relay.BenchmarkCommit'],
  })
} else if (import.meta.main) {
  throw new Error('Use npm run test:server or npm run test:extended:go')
}
