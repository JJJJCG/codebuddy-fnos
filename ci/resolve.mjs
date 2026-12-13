// Resolve on the matching Linux runner. Ship checksums and paths, never vendor the CLI.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { initialVersion, packageName } from '../fpk/app/server/release.mjs'

const pinned = 'sha512-l9BV5l7VRKwQPI/n5v2GggQbtDmOACNmSe1xTe4uF1P5qXeZwD5bSiSBbiG4K+aG9btS1GOnizg7pgxhe2H9og=='
const cwd = mkdtempSync(join(tmpdir(), 'cb-resolve-'))
const json = path => JSON.parse(readFileSync(join(cwd, path), 'utf8'))
writeFileSync(join(cwd, 'package.json'), JSON.stringify({name:'fnos-bootstrap',private:true}))
execFileSync('npm', ['install','--ignore-scripts','--include=optional','--save-exact',
  '--no-fund','--no-audit','--registry=https://registry.npmjs.org',packageName+'@'+initialVersion],
  {cwd, stdio:'inherit'})
const lock = json('package-lock.json').packages
assert.equal(lock['node_modules/'+packageName].integrity, pinned)
const packages = []
const bins = new Set()
for (const [path, entry] of Object.entries(lock)) {
  if (!path || !existsSync(join(cwd,path,'package.json'))) continue
  const meta = json(join(path,'package.json'))
  assert.equal(meta.version, entry.version)
  assert.ok(path.endsWith('node_modules/'+meta.name))
  assert.match(entry.integrity, /^sha512-[\w+/]{86}==$/)
  const url = new URL(entry.resolved)
  assert.equal(url.origin,'https://registry.npmjs.org')
  const bin = path.slice(0,path.lastIndexOf('node_modules/'))+'node_modules/.bin'
  if (existsSync(join(cwd,bin))) bins.add(bin)
  packages.push({path, tarball:url.pathname, integrity:entry.integrity})
}
const links = []
for (const bin of bins) {
  for (const file of readdirSync(join(cwd,bin))) {
    const path = join(bin,file)
    const dest = relative(cwd,realpathSync(join(cwd,path)))
    assert.ok(dest.startsWith('node_modules/'))
    links.push({path, dest})
  }
}
assert.ok(links.some(l=>l.path==='node_modules/.bin/codebuddy'))
const arch = process.arch
const output = 'fpk/app/server/linux-'+arch+'.json'
writeFileSync(output,JSON.stringify({version:initialVersion, arch, packages, links}))
console.log(output, packages.length, 'packages and',links.length,'commands')
