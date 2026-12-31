import { build } from 'esbuild'
import { Resvg } from '@resvg/resvg-js'
import fs from 'node:fs/promises'
await build({
  entryPoints: ['desktop/main.ts', 'desktop/preload.ts'],
  outdir: 'build',
  platform: 'node',
  target: 'node22',
  external: ['electron'],
  bundle: true,
  format: 'cjs',
  outExtension: { '.js': '.cjs' },
})
const logo = await fs.readFile('assets/logo.svg')
const png = new Resvg(logo, { fitTo: { mode: 'width', value: 256 } }).render().asPng()
await fs.writeFile('build/icon.png', png)
const header = Buffer.from([0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0, 0, 0, 0, 0, 22, 0, 0, 0])
header.writeUInt32LE(png.length, 14)
await fs.writeFile('build/icon.ico', Buffer.concat([header, png]))
