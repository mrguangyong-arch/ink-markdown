import path from 'node:path'
import fs from 'node:fs/promises'
import electronPkg from 'electron'
import * as ResEdit from 'resedit'

const electronPath =
  typeof electronPkg === 'string'
    ? electronPkg
    : path.resolve('node_modules/electron/dist/electron.exe')

if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('请使用 Windows x64 打包。')
const destination = path.resolve(process.argv.includes('--stage') ? '.test-output/stage' : 'release')
await fs.mkdir(destination, { recursive: true })
if ((await fs.realpath(destination)) !== destination) throw Error('Refusing a linked output directory')
const targetDir = path.join(destination, 'Inky')
const root = await fs.mkdtemp(path.join(destination, '.pack-'))
const runtime = path.dirname(electronPath)
const app = path.join(root, 'resources', 'app')
const meta = JSON.parse(await fs.readFile('package.json', 'utf8'))
const [major, minor, patch] = meta.version.split('.').map(Number)
await fs.mkdir(root, { recursive: true })
await fs.cp(runtime, root, {
  recursive: true,
  filter: (file) => {
    const name = path.relative(runtime, file).replaceAll('\\', '/')
    return (
      name !== 'electron.exe' &&
      name !== 'resources/default_app.asar' &&
      (!name.startsWith('locales/') || /^locales\/(zh-CN|en-US|zh-TW)\.pak$/.test(name))
    )
  },
})
const exe = ResEdit.NtExecutable.from(await fs.readFile(electronPath), { ignoreCert: true })
const res = ResEdit.NtExecutableResource.from(exe)
const group = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)[0]
const icons = ResEdit.Data.IconFile.from(await fs.readFile('build/icon.ico'))
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  group.id,
  group.lang,
  icons.icons.map((i) => i.data),
)
for (const info of ResEdit.Resource.VersionInfo.fromEntries(res.entries)) {
  for (const lang of info.getAllLanguagesForStringValues()) {
    info.setFileVersion(major, minor, patch, 0, lang.lang)
    info.setProductVersion(major, minor, patch, 0, lang.lang)
    info.setStringValues(lang, {
      FileDescription: 'Inky Markdown Reader',
      ProductName: 'Inky',
      InternalName: 'Inky',
      CompanyName: 'Inky',
      OriginalFilename: 'Inky.exe',
      LegalCopyright: 'Inky — see THIRD-PARTY-NOTICES.txt for open source licenses.',
    })
  }
  info.outputToResourceEntries(res.entries)
}
res.outputResource(exe)
await fs.writeFile(path.join(root, 'Inky.exe'), Buffer.from(exe.generate()))
await fs.mkdir(app, { recursive: true })
for (const dir of ['dist', 'build', 'samples', 'samples-en']) {
  const target = path.join(app, dir)
  if (dir === 'build') {
    await fs.mkdir(target, { recursive: true })
    for (const name of ['icon.ico', 'icon.png', 'main.cjs', 'preload.cjs']) {
      await fs.copyFile(path.join(dir, name), path.join(target, name))
    }
  } else await fs.cp(dir, target, { recursive: true })
}
const { name, productName, version, main } = meta
await fs.writeFile(path.join(app, 'package.json'), JSON.stringify({ name, productName, version, main }))
const notices = [],
  seen = new Set()
async function collect(dir) {
  const base = await fs.realpath(dir)
  const info = JSON.parse(await fs.readFile(path.join(base, 'package.json'), 'utf8'))
  const id = info.name + ' ' + info.version
  if (seen.has(id)) return
  seen.add(id)
  const licenses = (await fs.readdir(base)).filter((s) =>
    /^(?:licen[cs]e|third_party_notices)(\.(md|txt))?$/i.test(s),
  )
  notices.push(
    id +
      ' (' +
      info.license +
      ')\n' +
      (await Promise.all(licenses.map((file) => fs.readFile(path.join(base, file), 'utf8')))).join('\n'),
  )
  for (const key of Object.keys(info.dependencies || {})) {
    const child = path.join(path.dirname(base), info.name.startsWith('@') ? '..' : '.', key)
    await collect(child)
  }
}
for (const key of Object.keys(meta.dependencies)) await collect(path.join('node_modules', key))
await fs.writeFile(
  path.join(root, 'THIRD-PARTY-NOTICES.txt'),
  notices.sort().join('\n\n----------------\n\n'),
)
await fs.copyFile('使用说明.md', path.join(root, '使用说明.md'))
await fs.copyFile('User Guide.md', path.join(root, 'User Guide.md'))
await fs.copyFile('LICENSE', path.join(root, 'LICENSE-INKY.txt'))
// Never merge files from a previously used portable copy into the next release.
let archived
const previous = await fs.lstat(targetDir).catch((err) => {
  if (err.code !== 'ENOENT') throw err
})
if (previous) {
  if (
    !previous.isDirectory() ||
    previous.isSymbolicLink() ||
    (await fs.realpath(targetDir)) !== targetDir
  )
    throw Error('Unexpected portable directory')
  archived = path.join(destination, 'previous-Inky-' + Date.now())
  await fs.rename(targetDir, archived)
}
if ((await fs.realpath(root)) !== root || path.dirname(root) !== destination)
  throw Error('Invalid staging location')
try {
  await fs.rename(root, targetDir)
} catch (e) {
  if (archived) await fs.rename(archived, targetDir)
  throw e
}
console.log('Windows x64 免安装程序已生成：', path.join(targetDir, 'Inky.exe'))
