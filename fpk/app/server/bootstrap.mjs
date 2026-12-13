import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, readFileSync, existsSync } from 'node:fs'
import { chmod, lstat, mkdir, rename, rm, symlink } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { initialVersion } from './release.mjs'
import { causeCode, explain } from './diagnostics.mjs'

const run = promisify(execFile)
export const official = 'https://registry.npmjs.org'
export const mirror = 'https://registry.npmmirror.com'
const localErrors = new Set(['EACCES','ENOSPC','EDQUOT','ENOMEM','EPERM','EROFS','ENOENT'])
const isSafe = path => path.startsWith('node_modules/') && !path.split('/').some(p => !p || p==='..' || p==='.')
export function loadPlan() {
  const file = new URL('./linux-'+process.arch+'.json', import.meta.url)
  if (!existsSync(file)) return null
  const plan = JSON.parse(readFileSync(file,'utf8'))
  if (plan.arch !== process.arch || plan.version !== initialVersion ||
    !plan.packages.every(p=>isSafe(p.path) && /^sha512-[\w+/]{86}==$/.test(p.integrity) &&
      /^\/[@a-zA-Z0-9_.+%/-]+\.tgz$/.test(p.tarball) && !p.tarball.includes('..')) ||
    !plan.links.every(l=>isSafe(l.path) && isSafe(l.dest))) throw Error('安装清单无效，请重新安装 FPK')
  return plan
}

function bad(code) { return Object.assign(Error(code),{code}) }
async function verifiedCopy(stream, destination, integrity, signal, onChunk) {
  const tmp = destination + '.' + randomUUID()
  const hash = createHash('sha512')
  let size = 0
  try {
    await pipeline(stream, async function* (source) {
      for await (const chunk of source) {
        onChunk?.()
        size += chunk.length
        if (size > 512*1024*1024) throw bad('EINTEGRITY')
        hash.update(chunk)
        yield chunk
      }
    }, createWriteStream(tmp,{mode:0o600,flags:'wx'}), {signal})
    if ('sha512-'+hash.digest('base64') !== integrity) throw bad('EINTEGRITY')
    await rename(tmp,destination)
  } finally { await rm(tmp,{force:true}) }
}

async function isFile(path) {
  try { return (await lstat(path)).isFile() } catch { return false }
}

// Only the plan packed by CI identifies trusted archives. Verify every source,
// including removable storage and retry cache, before running tar.
export async function acquire(pkg, context) {
  const {cache, offline, signal, log, sources, request=fetch} = context
  const file = basename(pkg.tarball)
  const dest = join(cache,createHash('sha256').update(pkg.integrity).digest('hex')+'.tgz')
  for (const path of [dest, join(offline,file)]) {
    if (!await isFile(path)) continue
    try {
      await verifiedCopy(createReadStream(path),dest,pkg.integrity,signal)
      return dest
    } catch (err) {
      if (signal.aborted || localErrors.has(err.code)) throw err
      log(file+' 本地归档无效，改用在线下载')
    }
  }
  const failures = []
  for (const source of [...sources]) {
    signal.throwIfAborted()
    const timeout = AbortSignal.timeout(900000)
    const controller = new AbortController()
    let timer = setTimeout(()=>controller.abort(), 15000)
    const scope = AbortSignal.any([signal, controller.signal, timeout])
    try {
      const response = await request(source+pkg.tarball, {signal:scope})
      clearTimeout(timer)
      if (!response.ok) {
        await response.body?.cancel()
        throw bad('E'+response.status)
      }
      timer = setTimeout(()=>controller.abort(), 45000)
      await verifiedCopy(response.body,dest,pkg.integrity,scope,()=>timer.refresh())
      return dest
    } catch (err) {
      if (signal.aborted) throw err
      const code = timeout.aborted || controller.signal.aborted ? 'ETIMEDOUT' : causeCode(err)
      if (localErrors.has(code)) throw Error(explain(code))
      const msg = new URL(source).host+' '+explain(code)
      failures.push(msg)
      if (sources[0] === source && failures.length===1 && sources.length>1) {
        sources.push(sources.shift())
        log(file+' · '+msg+'，切换到 '+new URL(sources[0]).host)
      }
    } finally { clearTimeout(timer) }
  }
  throw Error(file+' 下载失败。'+failures.join('，'))
}

export async function bootstrap({plan, stage, data, share, signal, log, source}) {
  const tar = ['/usr/bin/tar','/bin/tar'].find(existsSync)
  if (!tar) throw Error('系统缺少 tar，无法解压安装文件')
  const cache = join(data,'archive-cache')
  const offline = join(share,'codebuddy-offline')
  await mkdir(cache,{recursive:true,mode:0o700})
  const sources = source==='mirror' ? [mirror,official] : [official,mirror]
  const context = {cache,offline,signal,log,sources}
  const count = plan.packages.length
  log('按 '+process.arch+' 清单安装 '+initialVersion+'，优先使用本地文件和 '+new URL(sources[0]).host)
  // Extract parent packages first so nested dependencies never get overwritten.
  const packages = [...plan.packages].sort((a,b)=>a.path.length-b.path.length)
  for (const [index, pkg] of packages.entries()) {
    signal.throwIfAborted()
    const label = (index+1)+'/'+count+' '+basename(pkg.tarball)
    log('获取并校验 '+label)
    const archive = await acquire(pkg, context)
    const dir = join(stage,pkg.path)
    await mkdir(dir, {recursive:true})
    try {
      await run(tar, ['--no-same-owner','--strip-components=1','-xzf',archive,'-C',dir], {
        cwd:stage, signal, env:{PATH:'/usr/bin:/bin',LANG:'C'}, timeout:180000
      })
    } catch (err) {
      const why = /No space left/.test(err.stderr) ? explain('ENOSPC') :
        /Permission denied/.test(err.stderr) ? explain('EACCES') : 'tar 退出码 '+(err.signal || err.code)
      throw Error('解压失败 '+label+'，'+why)
    }
  }
  for (const item of plan.links) {
    const path = join(stage,item.path)
    const dest = join(stage,item.dest)
    await mkdir(dirname(path),{recursive:true})
    await chmod(dest,0o755)
    await symlink(relative(dirname(path),dest),path)
  }
}
