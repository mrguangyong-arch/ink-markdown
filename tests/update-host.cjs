// Exercise the current client with an older version number. Never start an installation from this test.
const { app, shell } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
app.getVersion = () => '1.1.99'
shell.openPath = async (file) => {
  const folder = process.env.INKY_PROFILE
  const note = path.join(folder, 'Inky 笔记', '旅行手记', '山野漫游笔记.md')
  const saved = fs.readFileSync(note, 'utf8').includes('save-before-update')
  fs.writeFileSync(path.join(folder, 'handoff.json'), JSON.stringify({ file, saved }))
  return ''
}
require('../build/main.cjs')
