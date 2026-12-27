// Start only private test infrastructure. Use the production migration and the
// same authzed bootstrap as the read-only demo, with writes confined to memory.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes, randomInt } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { goTest, serviceFreeCases } from './test-go.mjs'
import { authzedTool } from './test-tools.mjs'

const mode = process.argv[2] ?? 'integration'
if (!['integration', 'fast', 'stress'].includes(mode)) throw new Error('Unknown service test mode')
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(PG|SPICEDB|ZED_|MODEL_TEST_DATABASE|DATABASE_URL|CODENAME_TEST_SERVICES|GOFLAGS)/i.test(key)))
const windows = process.platform === 'win32'
const bin = process.env.PG_BINDIR || execFileSync('pg_config', ['--bindir'], {encoding:'utf8', env}).trim()
const work = mkdtempSync(join(windows ? tmpdir() : '/tmp', 'codename-test-'))
const cluster = join(work, 'pg')
const secret = () => randomBytes(32).toString('hex')
const run = (exe, args, extraEnv) => execFileSync(exe, args, {
  env:{...env,...extraEnv}, encoding:'utf8', stdio:['ignore','pipe','inherit'],
})
const pg = (tool, ...args) => run(join(bin, tool), args)
const interrupt = new AbortController()
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => interrupt.abort())

async function loopbackPorts(count) {
  const reservations = Array.from({length:count}, () => createServer())
  try {
    await Promise.all(reservations.map(s => once(s.listen(0, '127.0.0.1'), 'listening')))
    return reservations.map(s => s.address().port)
  } finally {
    for (const s of reservations) s.close()
  }
}

function postgres(port) {
  // POSIX uses a mode-0700 private socket directory with TCP disabled.
  // Windows uses loopback only and independent random SCRAM passwords.
  const host = windows ? '127.0.0.1' : work
  const owner = secret(), password = secret()
  const pwfile = join(work, 'password')
  const auth = windows ? ['--auth=scram-sha-256', '--pwfile=' + pwfile] : ['--auth-local=trust','--auth-host=reject']
  if (windows) writeFileSync(pwfile, owner, {mode:0o600})
  console.time('PostgreSQL init and startup')
  pg('initdb', '-D', cluster, '-U', 'codename_owner', '--no-locale', '-E', 'UTF8', ...auth)
  const options = windows ? '-h 127.0.0.1 -p ' + port : "-h '' -k " + work + ' -p 5432'
  pg('pg_ctl', '-D', cluster, '-l', join(work, 'postgres.log'), '-o', options + ' -c max_connections=32', '-w', 'start')
  console.timeEnd('PostgreSQL init and startup')
  console.time('Database, migration and grants')
  const sql = (...args) => run(join(bin,'psql'), ['-X','-v','ON_ERROR_STOP=1',...args],
    {PGHOST:host, PGPORT:String(port), PGUSER:'codename_owner', PGPASSWORD:owner})
  sql('-d','postgres','-c','CREATE DATABASE codename_test')
  const grants = join(work, 'grants.sql')
  writeFileSync(grants, [
    'CREATE ROLE codename_test NOSUPERUSER NOBYPASSRLS LOGIN' + (windows ? " PASSWORD '" + password + "'" : '') + ';',
    'REVOKE CREATE ON SCHEMA public FROM PUBLIC;',
    'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO codename_test;',
  ].join('\n'), {mode:0o600})
  sql('-d','codename_test','-f','apps/api/internal/models/schema.sql','-f',grants)
  console.timeEnd('Database, migration and grants')
  return 'host=' + host + ' port=' + port + ' user=codename_test dbname=codename_test sslmode=disable pool_max_conns=4' +
    (windows ? ' password=' + password : '')
}

async function ready(url, service) {
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    interrupt.signal.throwIfAborted()
    if (service.exitCode !== null || service.signalCode !== null) throw new Error('SpiceDB exited during startup')
    const res = await fetch(url + '/healthz', {redirect:'error', signal:AbortSignal.timeout(500)}).catch(() => null)
    await res?.body?.cancel()
    if (res?.ok) return
    await delay(50)
  }
  throw new Error('SpiceDB failed its loopback readiness check')
}

async function testGo(services) {
  const args = ['-tags=integration']
  let report
  if (mode === 'integration') {
    args.push('-run=^Test(Postgres|SpiceDB)', './internal/models', './internal/authz')
  } else if (mode === 'fast') {
    report = 'test-results/go.jsonl'
    args.push('-race','-coverprofile=' + resolve('test-results/go.cover'), './...')
  } else {
    // Go's -shuffle=on chooses a different seed per package. Print one
    // replayable seed in the command for the entire stress run.
    const requested = process.argv[3] ?? 'on'
    const seed = requested === 'on' ? String(randomInt(2 ** 31)) : requested
    if (!/^[0-9]+$/.test(seed)) throw new Error('Expected a numeric shuffle seed')
    report = 'test-results/go-stress.jsonl'
    args.push('-race','-shuffle=' + seed,'./...')
  }
  if (report) mkdirSync('test-results', {recursive:true})
  const required = ['models.TestPostgres','models.TestPostgresTransactions','models.TestPostgresRevisionRace',
    'models.TestPostgresHTTPContract','models.TestPostgresFailureRecovery',
    'authz.TestSpiceDBDemo','authz.TestSpiceDBGrantBoundaries','authz.TestSpiceDBPeopleGrantRevocation']
  if (mode !== 'integration') required.push(...serviceFreeCases)
  await goTest(args, {
    required, count:mode === 'stress' ? 3 : 1, env:{...env,...services}, signal:interrupt.signal, report,
  })
}

let spice
try {
  console.time('Authzed tools and schema')
  const downloads = await Promise.allSettled(['spicedb','zed'].map(name => authzedTool(name, work, interrupt.signal)))
  for (const download of downloads) if (download.status === 'rejected') throw download.reason
  const [spicedb, zed] = downloads.map(download => download.value)
  const result = run(zed, ['validate','--skip-version-check','--fail-on-warn','infra/spicedb/demo.yaml'])
  if (!/\b[1-9]\d* assertions run/.test(result)) throw new Error('No SpiceDB assertions executed')
  process.stdout.write(result)
  console.timeEnd('Authzed tools and schema')
  interrupt.signal.throwIfAborted()
  const [grpc, http, pgPort = 5432] = await loopbackPorts(windows ? 3 : 2)
  const token = secret()
  const url = 'http://127.0.0.1:' + http
  console.time('Both services ready')
  spice = spawn(spicedb, [
    'serve','--datastore-engine=memory','--datastore-bootstrap-files=infra/spicedb/demo.yaml',
    '--grpc-addr=127.0.0.1:' + grpc, '--http-enabled','--http-addr=127.0.0.1:' + http,
    '--metrics-enabled=false','--telemetry-endpoint=','--skip-release-check','--log-level=warn',
  ], {env:{...env, SPICEDB_GRPC_PRESHARED_KEY:token}, stdio:'inherit'})
  await once(spice, 'spawn')
  // PostgreSQL can initialize while SpiceDB loads its in-memory relationships.
  const dsn = postgres(pgPort)
  await ready(url, spice)
  console.timeEnd('Both services ready')
  await testGo({CODENAME_TEST_SERVICES:'ephemeral', MODEL_TEST_DATABASE:dsn, SPICEDB_TEST_URL:url, SPICEDB_DEMO_TOKEN:token})
  if (spice.exitCode !== null || spice.signalCode !== null) throw new Error('SpiceDB exited during testing')
} finally {
  try {
    if (spice?.pid && spice.exitCode === null && spice.signalCode === null) {
      const closed = once(spice, 'close')
      spice.kill()
      await closed
    }
  } finally {
    if (existsSync(join(cluster, 'postmaster.pid'))) pg('pg_ctl', '-D', cluster, '-m','fast','-w','stop')
    rmSync(work, {recursive:true, force:true})
  }
}
