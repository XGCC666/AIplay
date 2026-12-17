const fs = require('node:fs')
const path = require('node:path')
const { after } = require('node:test')
const base = path.resolve('.tmp')
const owned = new Set()
exports.fixtureDir = (prefix) => {
  if (!/^[a-z0-9-]+-$/.test(prefix)) throw Error('invalid test prefix')
  fs.mkdirSync(base, {recursive:true})
  const dir = fs.mkdtempSync(path.join(base, prefix))
  owned.add(dir)
  return dir
}
after(async () => {
  for (const dir of owned) {
    if (path.dirname(dir) !== base) throw Error('unexpected fixture location')
    await fs.promises.rm(dir, {recursive:true, force:true, maxRetries:5})
    if(fs.existsSync(dir)) throw Error('test fixture cleanup failed')
  }
})
