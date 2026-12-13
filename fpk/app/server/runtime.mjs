import { randomBytes } from 'node:crypto'
import { userInfo } from 'node:os'
import { setDefaultResultOrder } from 'node:dns'
import { initialVersion, packageName as name } from './release.mjs'
import { loadPlan, bootstrap, official as registry, mirror } from './bootstrap.mjs'
import { codeFromLog, previousNpmCode, explain } from './diagnostics.mjs'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { accessSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { rm, mkdtemp, readdir } from 'node:fs/promises'
import { dirname, join, isAbsolute, relative, sep } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

export const base = '/app/codebuddy'
export const ide = base + '/ide'
export const data = process.env.TRIM_PKGVAR
setDefaultResultOrder('ipv4first')
const plan = loadPlan()
let download
const sources = ['official','mirror']
const releases = join(data, 'versions')
const account = userInfo()
if (!account.uid || account.username === 'codebuddy' || process.env.CB_OWNER_UID !== String(account.uid)) {
  throw Error('工作台必须由绑定的非 root 管理员运行')
}
const home = account.homedir
const statePath = join(data, 'state.json')
const versionPattern = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
function versionDir(v) {
  if (typeof v !== 'string' || !versionPattern.test(v)) throw Error('请填写正式版本号，例如 ' + initialVersion)
  return join(releases, v)
}
const cli = v => join(versionDir(v), 'node_modules/.bin/codebuddy')
for (const dir of [releases, home]) mkdirSync(dir, {recursive:true, mode:0o700})
const share = process.env.TRIM_DATA_SHARE_PATHS?.split(':')[0] || '/var/apps/codebuddy/share/projects'
const granted = [share, ...(process.env.TRIM_DATA_ACCESSIBLE_PATHS || '').split(':')].filter(isAbsolute)
export function roots() {
  return [...new Set(granted.flatMap(p => {
    try {
      const path = realpathSync(p)
      return path !== '/' && statSync(path).isDirectory() ? [path] : []
    } catch { return [] }
  }))]
}
export function workspace(input) {
  if (typeof input !== 'string' || !isAbsolute(input)) throw Error('请填写项目目录的绝对路径')
  let target
  try { target = realpathSync(input) } catch { throw Error('项目目录不存在或未授权，请检查飞牛应用设置') }
  if (!roots().some(root => {
    const rel = relative(root, target)
    return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel)
  })) throw Error('只能选择已授权目录及其子目录')
  try {
    if (!statSync(target).isDirectory()) throw Error()
    accessSync(target, constants.R_OK | constants.W_OK | constants.X_OK)
  } catch { throw Error('需要可读写的项目目录') }
  return target
}
const defaults = {source:'official', version:null, previous:null, pending:null, automatic:false, directory:share}
const state = existsSync(statePath) ? {...defaults, ...JSON.parse(readFileSync(statePath, 'utf8'))} : defaults
try { workspace(state.directory) } catch { state.directory = share }
function save(changes) {
  const next = {...state, ...changes}
  const tmp = statePath + '.' + randomBytes(8).toString('hex')
  writeFileSync(tmp, JSON.stringify(next), {mode:0o600,flag:'wx'})
  renameSync(tmp, statePath)
  Object.assign(state, next)
}
const events = []
function log(message) {
  const event = {time:new Date().toISOString(), message}
  if (events.unshift(event) > 80) events.pop()
  console.log(event.time, event.message)
}
let worker = null, installer = null, operation = '', error = '', latest = null, closing = false
export const status = () => ({...state, latest, initialVersion, roots:roots(), busy:operation, error,
  identity:{admin:true, name:account.username, uid:account.uid},
  archives:plan?.packages.map(pkg=>registry+pkg.tarball) || [],
  running:Boolean(worker?.ready), node:process.version, arch:process.arch, events})
export const gateway = () => worker?.ready ? worker : null
const safeEnv = {
  HOME:home, USER:account.username, LOGNAME:account.username, LANG:'C.UTF-8',
  PATH:'/var/apps/nodejs_v22/target/bin:' + dirname(process.execPath) + ':/usr/local/bin:/usr/bin:/bin',
  DISABLE_AUTOUPDATER:'1', npm_config_cache:join(data, 'npm-cache'),
  npm_config_registry:registry, npm_config_update_notifier:'false'
}

export function terminalOptions() {
  if (closing || !state.version || operation) throw Error('请等待 CLI 安装或切换完成')
  const bin = dirname(cli(state.version))
  const cwd = workspace(state.directory)
  return {cwd, bin, env:{...safeEnv, PATH:bin+':'+safeEnv.PATH, PWD:cwd, SHELL:'/bin/bash', TERM:'xterm-256color'}}
}
function child(command, args, cwd, env, capture=false) {
  if (closing) throw Error('应用正在停止')
  const proc = spawn(command, args, {cwd, env, detached:true, stdio:capture ? ['ignore','ignore','pipe'] : 'ignore'})
  let tail = '', failure = ''
  proc.stderr?.setEncoding('utf8').on('data', part => { tail = (tail + part).slice(-16384) })
  const done = new Promise(resolve => {
    proc.once('error', err => { failure = err.code; resolve(-1) })
    proc.once('close', (code, signal) => { failure ||= signal; resolve(code) })
  })
  return {proc, done, reason:()=>failure || codeFromLog(tail)}
}
async function stopGroup(instance) {
  if (!instance?.proc.pid) return
  const signal = sig => {
    try { process.kill(-instance.proc.pid, sig); return true } catch { return false }
  }
  if (!signal('SIGTERM')) return
  for (let i=0; i<30 && signal(0); i++) await sleep(100)
  signal('SIGKILL')
}
async function stop() {
  const item = worker
  worker = null
  await stopGroup(item)
}
async function checkLatest() {
  const res = await fetch((state.source === 'mirror' ? mirror : registry) + '/@tencent-ai%2fcodebuddy-code/latest', {signal:AbortSignal.timeout(15000)})
  if (!res.ok) throw Error('无法读取 npm 版本，请检查网络')
  const meta = await res.json()
  if (meta.name !== name) throw Error('npm 包信息不匹配')
  versionDir(meta.version)
  latest = meta.version
  log('npm 最新版本为 ' + latest)
  return latest
}
async function installWithNpm(stage,version) {
  const root = '/var/apps/nodejs_v22/target/'
  const script = [root+'lib/node_modules/npm/bin/npm-cli.js',join(dirname(process.execPath),'../lib/node_modules/npm/bin/npm-cli.js')].find(existsSync)
  const command = script ? process.execPath : [root+'bin/npm',join(dirname(process.execPath),'npm')].find(existsSync)
  if (!command) throw Error('这个版本需要飞牛 Node.js 22 自带的 npm，请先使用推荐版本 '+initialVersion)
  const source = state.source==='mirror' ? mirror : registry
  log('使用 '+new URL(source).host+' 安装指定版本 '+version)
  const job = installer = child(command, [
    ...(script ? [script] : []), 'install', '--prefix', stage, '--no-audit', '--no-fund',
    '--ignore-scripts', '--save-exact', '--include=optional','--fetch-retries=1',
    '--registry='+source, name+'@'+version
  ], stage, {...safeEnv, npm_config_registry:source, NODE_OPTIONS:'--dns-result-order=ipv4first'}, true)
  let timedOut = false
  const deadline = setTimeout(() => { timedOut = true; void stopGroup(job) }, 600000)
  const code = await job.done
  clearTimeout(deadline)
  installer = null
  if (code !== 0) {
    const reason = timedOut ? 'ETIMEDOUT' : job.reason()
    throw Error('npm 安装 '+version+' 失败，'+new URL(source).host+' · '+(reason ? explain(reason) : '退出码 '+code))
  }
}
async function install(version) {
  const target = versionDir(version)
  if (existsSync(cli(version))) return
  const stage = await mkdtemp(join(releases, '.install-'))
  const pinned = version === initialVersion && plan
  try {
    writeFileSync(join(stage, 'package.json'), '{"private":true}')
    if (pinned) {
      download = new AbortController()
      await bootstrap({plan,stage,data,share,signal:download.signal,log,source:state.source})
    } else {
      await installWithNpm(stage,version)
    }
    const meta = JSON.parse(readFileSync(join(stage, 'node_modules', name, 'package.json'), 'utf8'))
    if (meta.name !== name || meta.version !== version) throw Error('下载的版本不匹配')
    accessSync(join(stage, 'node_modules/.bin/codebuddy'), constants.X_OK)
    renameSync(stage, target)
    log('已安装 ' + version)
    if (pinned) await rm(join(data,'archive-cache'),{recursive:true,force:true}).catch(()=>{})
  } catch (err) {
    if (err.code) throw Error('安装 '+version+' 时'+explain(err.code))
    throw err
  } finally {
    download = null
    await rm(stage, {recursive:true, force:true})
  }
}
async function getPort() {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const {port} = probe.address()
  await new Promise(resolve => probe.close(resolve))
  return port
}
async function launch(version, path) {
  const port = await getPort()
  const token = randomBytes(32).toString('hex')
  const env = {...safeEnv, PATH:dirname(cli(version)) + ':' + safeEnv.PATH,
    CODEBUDDY_GATEWAY_AUTH:'password', CODEBUDDY_GATEWAY_PASSWORD:token}
  const item = worker = {...child(cli(version), [
    '--serve', '--host', '127.0.0.1', '--port', String(port), '--auth', 'password',
    '--base-path', ide, '--permission-mode', 'default'
  ], workspace(path), env), port, token, ready:false}
  let dead = false
  item.done.then(code => {
    dead = true
    if (worker !== item) return
    worker = null
    if (item.ready) {
      error = 'CodeBuddy 已退出，请重新启动'
      log(error + '（退出码 ' + code + '）')
    }
  })
  const url = 'http://127.0.0.1:' + port + ide + '/api/v1/status'
  for (let i=0; i<120 && !dead && !closing; i++) {
    await sleep(500)
    try {
      const headers = {'X-CodeBuddy-Request':'1'}
      const guest = await fetch(url, {headers, signal:AbortSignal.timeout(1200)})
      await guest.body?.cancel()
      if (guest.status !== 401) continue
      const res = await fetch(url, {headers:{...headers, Authorization:'Bearer '+token}, signal:AbortSignal.timeout(1500)})
      const ok = res.ok && res.headers.get('content-type')?.includes('application/json')
      await res.body?.cancel()
      if (ok && !dead && worker === item && !closing) {
        item.ready = true
        log('CodeBuddy ' + version + ' 已就绪')
        return
      }
    } catch { /* Waiting for the gateway to bind. */ }
  }
  await stop()
  throw Error('工作台未通过启动与身份验证检查，请切换版本或重试')
}
async function activate(version, path) {
  const folder = workspace(path)
  await install(version)
  const previous = state.version
  await stop()
  try {
    await launch(version, folder)
    save({directory:folder, version, previous:previous === version ? state.previous : previous,
      pending:state.pending === version ? null : state.pending})
  } catch (err) {
    await stop()
    if (!closing && previous && (previous !== version || folder !== state.directory)) {
      log('切换失败，正在恢复之前的版本和目录')
      await launch(previous, state.directory)
    }
    throw err
  }
}
async function automatic() {
  const version = await checkLatest()
  if (version.localeCompare(state.version, 'en', {numeric:true}) <= 0) return
  await install(version)
  save({pending:version})
  log('已准备 ' + version + '，下次应用启动时切换')
}
async function prune() {
  const keep = [state.version, state.previous, state.pending]
  for (const dir of await readdir(releases)) {
    if ((versionPattern.test(dir) && !keep.includes(dir)) || /^\.install-[a-zA-Z0-9]{6}$/.test(dir)) {
      await rm(join(releases, dir), {recursive:true, force:true})
    }
  }
}
export function run(action, args={}) {
  if (operation || closing) throw Error('正在处理其他操作，请稍后再试')
  const actions = {
    source: ['保存下载源', () => {
      if (!sources.includes(args.source)) throw Error('下载源无效')
      save({source:args.source})
      log('已选择 '+(args.source==='mirror' ? 'npmmirror 镜像' : 'npm 官方源'))
    }],
    start: ['启动工作台', () => activate(state.version || initialVersion, state.directory)],
    boot: ['启动工作台', async () => {
      if (!state.version) {
        const last = await previousNpmCode(safeEnv.npm_config_cache).catch(()=>null)
        if (last) log('上一次 npm 日志记录了'+explain(last)+'，本次使用预先解析的安装清单')
      }
      const version = state.automatic && state.pending || state.version || initialVersion
      if (state.pending) save({pending:null})
      await activate(version, state.directory)
    }],
    stop: ['停止工作台', async () => { await stop(); log('工作台已停止') }],
    check: ['检查版本', checkLatest],
    switch: ['切换版本', async () => {
      const v = args.version === 'latest' ? await checkLatest() : args.version
      await activate(v, state.directory)
      save({pending:null})
    }],
    rollback: ['回退版本', async () => {
      if (!state.previous) throw Error('没有可回退的版本')
      await activate(state.previous, state.directory)
      save({automatic:false, pending:null})
    }],
    directory: ['切换工作目录', () => activate(state.version || initialVersion, args.directory)],
    settings: ['保存更新偏好', () => {
      if (typeof args.automatic !== 'boolean') throw Error('无效选项')
      save({automatic:args.automatic, pending:args.automatic ? state.pending : null})
      log(args.automatic ? '已启用自动下载' : '已关闭自动下载')
    }],
    auto: ['准备更新', automatic]
  }
  if (!Object.hasOwn(actions, action)) throw Error('未知操作')
  const [label, task] = actions[action]
  operation = label
  error = ''
  Promise.resolve().then(task).then(async () => {
    if (state.version && !closing) await prune().catch(() => log('无法清理旧版本'))
  }).catch(err => {
    error = err.message === 'fetch failed' ? '访问 npm 失败，请检查 NAS 网络' : err.message
    log(label + '失败。' + error)
  }).finally(() => { operation = '' })
}
let updates
export function boot() {
  closing = false
  run('boot')
  updates = setInterval(() => {
    if (state.automatic && state.version && !operation && !closing) run('auto')
  }, 86400000).unref()
}
export async function shutdown() {
  closing = true
  clearInterval(updates)
  download?.abort()
  await Promise.all([stop(), stopGroup(installer)])
}
