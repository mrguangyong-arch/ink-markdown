import path from 'node:path'
import fs from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw new Error('Build the installer on Windows x64.')
const run = (file, args) => {
  const result = spawnSync(file, args, { stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(file + ' exited with ' + result.status)
}
const nsis = path.resolve('.tools/nsis-3.11/makensis.exe')
try {
  await fs.access(nsis)
} catch {
  await fs.mkdir('.tools', { recursive: true })
  const zip = '.tools/nsis-3.11.zip'
  run('curl.exe', [
    '--fail',
    '-sSL',
    '--retry',
    '2',
    'https://downloads.sourceforge.net/project/nsis/NSIS%203/3.11/nsis-3.11.zip',
    '-o',
    zip,
  ])
  if (
    createHash('sha256')
      .update(await fs.readFile(zip))
      .digest('hex') !== 'c7d27f780ddb6cffb4730138cd1591e841f4b7edb155856901cdf5f214394fa1'
  )
    throw new Error('Unexpected NSIS archive checksum.')
  run('tar.exe', ['-xf', zip, '-C', '.tools'])
}
const destination = path.resolve('release')
const root = path.join(destination, 'Inky')
const files = [],
  directories = []
let bytes = 0
async function inventory(dir) {
  for (const entry of await fs.readdir(path.join(root, dir), { withFileTypes: true })) {
    const name = path.join(dir, entry.name)
    if (entry.isSymbolicLink() || name.includes('$')) throw new Error('Unexpected entry: ' + name)
    if (entry.isDirectory()) {
      await inventory(name)
      directories.push(name)
    } else {
      const { size } = await fs.stat(path.join(root, name))
      bytes += size
      files.push({ name, size })
    }
  }
}
await inventory('')
const executable = files.find((file) => file.name === 'Inky.exe')
if (!executable?.size) throw new Error('Missing Inky.exe')
// Compile the same allowlist into setup, rollback and uninstall.
await fs.writeFile(
  'build/installed-files.nsh',
  '\ufeff' +
    [
      '!macro InkyFiles op',
      ...files
        .filter((file) => file !== executable)
        .map(({ name, size }) => '!insertmacro ${op} "' + name + '" ' + size),
      '!insertmacro ${op} "Inky.language" 0',
      '!insertmacro ${op} "Uninstall.exe" 0',
      '!macroend',
      '!macro InkyDirs op',
      ...directories.map((name) => '!insertmacro ${op} "' + name + '"'),
      '!macroend',
      '',
    ].join('\r\n'),
)
const { version } = JSON.parse(await fs.readFile('package.json', 'utf8'))
run(nsis, [
  '/V3',
  '/INPUTCHARSET',
  'UTF8',
  '/DVERSION=' + version,
  '/DEXEBYTES=' + executable.size,
  '/DSIZEKB=' + Math.ceil(bytes / 1024),
  'scripts/inky.nsi',
])
