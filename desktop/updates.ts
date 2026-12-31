import path from 'node:path'
import fs from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createHash, randomUUID, verify } from 'node:crypto'
import type { UpdateRequest, UpdateStatus, Release } from '../src/update-types'
import { replaceFile } from './library'

export const DEFAULT_UPDATE_REPO = 'https://github.com/mrguangyong-arch/ink-markdown'
export const DEFAULT_UPDATE_SOURCE =
  DEFAULT_UPDATE_REPO + '/releases/latest/download/inky-update.json'

const maxBytes = 512 * 1024 * 1024
const stable = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/
const validTransport = (url: URL, test: boolean) =>
  !url.username &&
  !url.password &&
  (url.protocol === 'https:' || (test && url.protocol === 'http:' && url.hostname === '127.0.0.1'))
export function manifestUrl(input: string, test = false) {
  const url = new URL(input.trim())
  if (input.length > 2048 || !validTransport(url, test) || url.search || url.hash) throw Error('invalid')
  if (url.host === 'github.com' && /^\/[\w.-]+\/[\w.-]+\/?$/.test(url.pathname)) {
    url.pathname =
      url.pathname.replace(/\/$/, '').replace(/\.git$/, '') +
      '/releases/latest/download/inky-update.json'
  }
  if (!url.pathname.endsWith('/inky-update.json')) throw Error('invalid')
  return url.href
}
export function isNewer(next: string, current: string) {
  if (!stable.test(next) || !stable.test(current)) return false
  const a = next.split('.').map(Number),
    b = current.split('.').map(Number)
  return (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0
}
export function readManifest(raw: string, key: string): Release {
  const { data, signature } = JSON.parse(raw)
  if (
    typeof data !== 'string' ||
    typeof signature !== 'string' ||
    !verify(null, Buffer.from(data), key, Buffer.from(signature, 'base64'))
  )
    throw Error('untrusted')
  const r = JSON.parse(data)
  if (
    r.product !== 'Inky' ||
    r.platform !== 'win32-x64' ||
    typeof r.version !== 'string' ||
    !stable.test(r.version) ||
    !Number.isSafeInteger(r.size) ||
    r.size < 1 ||
    r.size > maxBytes ||
    typeof r.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(r.sha256) ||
    !['zh-CN', 'en'].every((l) => typeof r.notes?.[l] === 'string' && r.notes[l].length <= 4000)
  )
    throw Error('untrusted')
  return r
}

type Options = {
  profile: string
  version: string
  key: string
  portable: boolean
  localTest: boolean
  defaultSource?: string
  defaultAuto?: boolean
  launch: (file: string) => Promise<string>
}
class Fault extends Error {
  constructor(readonly reason: NonNullable<UpdateStatus['error']>) {
    super(reason)
  }
}
export class Updater {
  readonly status: UpdateStatus
  private file = ''
  private prefs: string
  private cache: string
  private attempt = 0
  private controller?: AbortController
  private busy = false
  constructor(private options: Options) {
    this.prefs = path.join(options.profile, 'updates.json')
    this.cache = path.join(options.profile, 'updates')
    const initialSource = options.defaultSource
      ? manifestUrl(options.defaultSource, options.localTest)
      : ''
    this.status = {
      version: options.version,
      portable: options.portable,
      source: initialSource,
      auto: !!initialSource && options.defaultAuto === true,
      last: 0,
      skipped: '',
      phase: 'idle',
      received: 0,
    }
  }
  async load() {
    try {
      const p = JSON.parse(await fs.readFile(this.prefs, 'utf8'))
      if (typeof p.source === 'string') {
        if (p.source) {
          this.status.source = manifestUrl(p.source, this.options.localTest)
          this.status.auto = p.auto === true
          this.status.skipped = typeof p.skipped === 'string' ? p.skipped : ''
          this.status.last = Number(p.last) || 0
          this.attempt = Number(p.attempt) || 0
        } else {
          this.status.source = ''
          this.status.auto = false
          this.status.skipped = ''
          this.status.last = 0
          this.attempt = 0
        }
      }
    } catch {
      /* A missing or invalid configuration keeps the initial defaults. */
    }
    const files = await fs.readdir(this.cache, { withFileTypes: true }).catch(() => [])
    for (const f of files) {
      if (!f.isFile() || !/^Inky-[a-f0-9-]{36}\.(part|exe)$/.test(f.name)) continue
      const name = path.join(this.cache, f.name)
      try {
        if (Date.now() - (await fs.stat(name)).mtimeMs > 86400000) await fs.unlink(name)
      } catch {}
    }
  }
  private async persist() {
    const { source, auto, skipped, last } = this.status
    await replaceFile(
      this.prefs,
      JSON.stringify({ source, auto, skipped, last, attempt: this.attempt }, null, 2),
    ).catch(() => {
      throw new Fault('disk')
    })
  }
  async automatic() {
    const s = this.status
    if (this.busy || !s.source || !s.auto || Date.now() - this.attempt < 86400000) return false
    await this.run({ op: 'check' })
    return s.phase === 'available' && s.release?.version !== s.skipped
  }
  private async fetchBytes(
    url: URL,
    max: number,
    receive: (bytes: Uint8Array) => Promise<void>,
    timeout: number,
  ) {
    const ctrl = this.controller!
    const timer = setTimeout(() => ctrl.abort('timeout'), timeout)
    try {
      for (let n = 0; n <= 5; n++) {
        if (!validTransport(url, this.options.localTest)) throw new Fault('untrusted')
        const res = await fetch(url, {
          signal: ctrl.signal,
          redirect: 'manual',
          credentials: 'omit',
          headers: { 'accept-encoding': 'identity', 'cache-control': 'no-cache' },
        })
        const redirect = res.headers.get('location')
        if (res.status >= 300 && res.status < 400 && redirect) {
          await res.body?.cancel()
          url = new URL(redirect, url)
          continue
        }
        if (res.status !== 200 || !res.body) {
          await res.body?.cancel()
          throw new Fault('network')
        }
        let size = 0
        const reader = res.body.getReader()
        try {
          if (Number(res.headers.get('content-length')) > max) throw new Fault('corrupt')
          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            size += value.byteLength
            if (size > max) throw new Fault('corrupt')
            await receive(value)
          }
          ctrl.signal.throwIfAborted()
        } finally {
          await reader.cancel().catch(() => {})
        }
        return
      }
      throw new Fault('network')
    } finally {
      clearTimeout(timer)
    }
  }
  private async check() {
    const s = this.status
    if (!s.source) throw new Fault('invalid')
    s.phase = 'checking'
    s.release = undefined
    s.received = 0
    this.attempt = Date.now()
    await this.persist()
    const parts: Buffer[] = []
    await this.fetchBytes(
      new URL(s.source),
      65536,
      async (b) => {
        parts.push(Buffer.from(b))
      },
      20000,
    )
    let release: Release
    try {
      release = readManifest(Buffer.concat(parts).toString('utf8'), this.options.key)
    } catch {
      throw new Fault('untrusted')
    }
    s.last = Date.now()
    await this.persist()
    if (isNewer(release.version, s.version)) {
      s.release = release
      s.phase = 'available'
    } else s.phase = 'current'
  }
  private async download(r: Release) {
    const s = this.status
    s.phase = 'downloading'
    s.received = 0
    const out = path.join(this.cache, 'Inky-' + randomUUID())
    const temp = out + '.part'
    const hash = createHash('sha256')
    await fs.mkdir(this.cache, { recursive: true }).catch(() => {
      throw new Fault('disk')
    })
    const handle = await fs.open(temp, 'wx').catch(() => {
      throw new Fault('disk')
    })
    try {
      try {
        const url = new URL('Inky-Setup-' + r.version + '-x64.exe', s.source)
        await this.fetchBytes(
          url,
          r.size,
          async (bytes) => {
            await handle.writeFile(bytes).catch(() => {
              throw new Fault('disk')
            })
            s.received += bytes.byteLength
            hash.update(bytes)
          },
          15 * 60 * 1000,
        )
        if (s.received !== r.size || hash.digest('hex') !== r.sha256) throw new Fault('corrupt')
        await handle.sync()
      } finally {
        await handle.close()
      }
      this.controller!.signal.throwIfAborted()
      this.file = out + '.exe'
      await fs.rename(temp, this.file).catch(() => {
        throw new Fault('disk')
      })
      s.phase = 'ready'
    } finally {
      await fs.unlink(temp).catch(() => {})
    }
  }
  private async install(r: Release) {
    this.status.phase = 'installing'
    const hash = createHash('sha256')
    try {
      const info = await fs.lstat(this.file)
      if (!info.isFile() || info.size !== r.size) throw Error()
      for await (const chunk of createReadStream(this.file)) hash.update(chunk)
      if (hash.digest('hex') !== r.sha256) throw Error()
    } catch {
      throw new Fault('corrupt')
    }
    if (await this.options.launch(this.file).catch(() => 'failed')) throw new Fault('launch')
  }
  async run(req: UpdateRequest): Promise<UpdateStatus> {
    const s = this.status
    if (req.op === 'cancel' && ['checking', 'downloading'].includes(s.phase))
      this.controller?.abort('cancel')
    if (this.busy || req.op === 'status' || req.op === 'cancel' || s.phase === 'installing')
      return { ...s }
    this.busy = true
    this.controller = new AbortController()
    try {
      if (req.op === 'configure') {
        const old = { ...s },
          prev = this.attempt
        let source = ''
        try {
          source = req.source.trim() ? manifestUrl(req.source, this.options.localTest) : ''
        } catch {
          throw new Fault('invalid')
        }
        if (s.source !== source) {
          this.attempt = 0
          Object.assign(s, {
            source,
            skipped: '',
            last: 0,
            release: undefined,
            phase: 'idle',
            received: 0,
          })
        }
        s.auto = !!source && req.auto === true
        if (s.phase === 'error') s.phase = 'idle'
        s.error = undefined
        try {
          await this.persist()
        } catch (e) {
          Object.assign(s, old)
          this.attempt = prev
          throw e
        }
      } else if (req.op === 'check') {
        s.error = undefined
        await this.check()
      } else if (req.op === 'skip' && s.release) {
        s.skipped = s.release.version
        await this.persist()
        s.phase = 'idle'
        s.release = undefined
      } else if (req.op === 'download' && s.phase === 'available' && s.release) {
        await this.download(s.release)
      } else if (req.op === 'install' && s.phase === 'ready' && s.release) {
        await this.install(s.release)
      }
    } catch (e) {
      if (this.controller.signal.reason === 'cancel') s.phase = s.release ? 'available' : 'idle'
      else {
        s.error = e instanceof Fault ? e.reason : 'network'
        s.phase = 'error'
      }
    } finally {
      this.controller = undefined
      this.busy = false
    }
    return { ...s }
  }
}
