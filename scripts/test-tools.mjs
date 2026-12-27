// Authzed release archives. Never execute a download before checking its digest.
import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'

const versions = {spicedb:'1.58.0', zed:'1.2.1'}
const digests = {
  linux_amd64: {
    spicedb:'24727b385ebc67242f8aa04a47143737eb2480d84a504b7088712a8496f2783b',
    zed:'600dbe497ddabb26372aeb69b7a15ff8624a41925f1e47146177132635f4b752',
  },
  linux_arm64: {
    spicedb:'a70154e6c5d23bb6951d535bc261b836aee4de784804d33dfc179beeef7db992',
    zed:'01a592fa465149a7c55e63bb8d456dfe072d124f12e9b34cdf76a931dda4ceb6',
  },
  darwin_amd64: {
    spicedb:'cab7f85caec4935ee03af9a298c6ad9a12db295d489988316a1b0ada1fc8ff10',
    zed:'d3b0cf952d02a6bf74ed409f3a4cb6d4a2430414e7cf09db46632e6be0cd72c5',
  },
  darwin_arm64: {
    spicedb:'c317ea530624dd982cfcd36d3d2ef37b0ed04eabf09c679fc943a794f42334b3',
    zed:'b169570ed11707f24c439e99ed2917df90b8af642236fb935c5d23892dcf5f62',
  },
  windows_amd64: {
    spicedb:'1cbf74cdc9407fee886c2cf9cc30d658d69593fb6f7b41e1a1381d85019b0630',
    zed:'0da10d7e15633f5a4034da20a6575c498fc41ef31b611795b2c47e11ed272b7b',
  },
}

const windows = process.platform === 'win32'
const target = (windows ? 'windows' : process.platform) + '_' + (process.arch === 'x64' ? 'amd64' : process.arch)

export async function authzedTool(name, directory, signal) {
  const version = versions[name]
  const hash = digests[target]?.[name]
  if (!hash) throw new Error('No pinned Authzed build for ' + target)
  const bin = name + (windows ? '.exe' : '')
  const folder = resolve('test-results', 'tools', target)
  const archive = join(folder, name + '-' + version + '.archive')
  // Cache archives rather than executables. Revalidate a cache hit before extraction.
  mkdirSync(folder, {recursive:true})
  const cached = existsSync(archive)
  let bytes
  if (cached) {
    bytes = readFileSync(archive)
  } else {
    const variant = target.startsWith('linux') && name === 'zed' ? '_gnu' : ''
    const filename = name + '_' + version + '_' + target + variant + (windows ? '.zip' : '.tar.gz')
    console.log('Fetching', filename)
    const res = await fetch('https://github.com/authzed/' + name + '/releases/download/v' + version + '/' + filename,
      {signal:AbortSignal.any([signal, AbortSignal.timeout(120_000)])})
    if (!res.ok) throw new Error('Could not fetch ' + filename + ' (HTTP ' + res.status + ')')
    bytes = await res.bytes()
  }
  if (createHash('sha256').update(bytes).digest('hex') !== hash) throw new Error('Invalid archive: ' + archive)
  if (!cached) {
    const partial = archive + '.' + randomUUID()
    writeFileSync(partial, bytes)
    renameSync(partial, archive)
  }
  // GNU tar needs the gzip flag when reading a pipe. Windows bsdtar reads ZIP.
  execFileSync('tar', [windows ? '-xf' : '-xzf', '-', '-C', directory, bin], {input:bytes})
  return join(directory, bin)
}
