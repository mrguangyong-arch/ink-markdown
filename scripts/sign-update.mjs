import { generateKeyPairSync, createPublicKey, createHash, sign, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
const publicFile = 'desktop/update-key.json'
const privateFile = path.join(os.homedir(), '.inky-release', 'release-ed25519.pem')
const json = async (file) => JSON.parse(await fs.readFile(file, 'utf8'))
if (process.argv.includes('--init')) {
  for (const file of [publicFile, privateFile]) {
    try {
      await fs.access(file)
      throw Error('Key already exists. Keep the existing key pair.')
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
  }
  const pair = generateKeyPairSync('ed25519')
  await fs.mkdir(path.dirname(privateFile), { recursive: true, mode: 0o700 })
  await fs.writeFile(privateFile, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), {
    mode: 0o600,
    flag: 'wx',
  })
  await fs.writeFile(
    publicFile,
    JSON.stringify({ publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }) }, null, 2) +
      '\n',
    { flag: 'wx' },
  )
  console.log('Created local release key. Back up privately:', privateFile)
} else {
  const { version } = await json('package.json')
  const { publicKey } = await json(publicFile)
  const file = 'release/Inky-Setup-' + version + '-x64.exe'
  const { size } = await fs.stat(file)
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(file)) digest.update(chunk)
  const sha256 = digest.digest('hex')
  const release = await json('release-notes.json')
  if (
    release.version !== version ||
    !['en', 'zh-CN'].every((l) => release.notes[l]?.trim() && release.notes[l].length <= 4000)
  )
    throw Error('Check release-notes.json version and translations.')
  const data = JSON.stringify({
    product: 'Inky',
    platform: 'win32-x64',
    version,
    size,
    sha256,
    notes: release.notes,
  })
  const output = 'release/inky-update.json'
  if (!process.argv.includes('--verify')) {
    const pem = await fs.readFile(privateFile, 'utf8')
    if (createPublicKey(pem).export({ type: 'spki', format: 'pem' }) !== publicKey)
      throw Error('Wrong signing key')
    const signature = sign(null, Buffer.from(data), pem).toString('base64')
    await fs.writeFile(output, JSON.stringify({ data, signature }, null, 2) + '\n')
  }
  const saved = await json(output)
  if (
    saved.data !== data ||
    !verify(null, Buffer.from(data), publicKey, Buffer.from(saved.signature, 'base64'))
  )
    throw Error('Update verification failed')
  console.log('Verified signed manifest, Inky ' + version, sha256)
}
