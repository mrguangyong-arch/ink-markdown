export type UpdateRequest =
  | { op: 'configure'; source: string; auto: boolean }
  | { op: 'status' | 'check' | 'download' | 'cancel' | 'install' | 'skip' }
export type Release = {
  product: 'Inky'
  platform: 'win32-x64'
  version: string
  size: number
  sha256: string
  notes: Record<'en' | 'zh-CN', string>
}
export type UpdateStatus = {
  version: string
  portable: boolean
  source: string
  auto: boolean
  last: number
  skipped: string
  phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'
  release?: Release
  received: number
  error?: 'invalid' | 'network' | 'untrusted' | 'corrupt' | 'disk' | 'launch'
}
