import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { acquire, official, mirror } from '../fpk/app/server/bootstrap.mjs'
import { codeFromLog } from '../fpk/app/server/diagnostics.mjs'

test('only structured npm error codes are surfaced',()=>{
  assert.equal(codeFromLog('ignored\n67 error code EAI_AGAIN\nnpm error token=ABC'), 'EAI_AGAIN')
  assert.equal(codeFromLog('npm ERR! code ENOSPC'), 'ENOSPC')
  assert.equal(codeFromLog('password secret'), '')
})
test('verified fallback, offline copy, failed integrity and retry cache',async t=>{
  const dir = await mkdtemp(join(tmpdir(),'cb-download-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const good = 'archive with pinned digest'
  const pkg = {tarball:'/demo/-/demo.tgz',integrity:'sha512-'+createHash('sha512').update(good).digest('base64')}
  const ctx = {cache:dir,offline:join(dir,'offline'),sources:[official,mirror],signal:new AbortController().signal,
    log:()=>{},request:async url=>{
      if (url.startsWith(official)) throw Object.assign(Error('private'), {code:'ENOTFOUND'})
      assert.equal(url, mirror+pkg.tarball)
      return new Response(good)
    }}
  const path = await acquire(pkg,ctx)
  assert.equal(ctx.sources[0],mirror)
  assert.equal(await readFile(path,'utf8'),good)
  ctx.request = async ()=>{ throw Error('network must not be used') }
  await acquire(pkg,ctx)
  await rm(path)
  await mkdir(ctx.offline)
  await writeFile(join(ctx.offline,'demo.tgz'),good)
  await acquire(pkg,ctx)
  assert.equal(await readFile(path,'utf8'),good)
  await writeFile(join(ctx.offline,'demo.tgz'),'tampered')
  await writeFile(path,'tampered')
  ctx.request = async ()=>new Response('tampered')
  await assert.rejects(acquire(pkg,ctx),/EINTEGRITY/)
})
