// Personal mode runs as the caller throughout. Never load the manager's private
// state, credentials, or executable tree into a more privileged SSH account.
import { setDefaultResultOrder } from 'node:dns'
import { userInfo } from 'node:os'
import { constants } from 'node:fs'
import { access, lstat, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { bootstrap, loadPlan } from './bootstrap.mjs'
import { initialVersion, packageName } from './release.mjs'

setDefaultResultOrder('ipv4first')
process.umask(0o077)
const user = userInfo()
const home = process.env.HOME
const info = process.argv[2] === '--fnos-info'

async function prepare() {
  if (user.uid === 0) throw Error('请从普通 SSH 会话使用个人模式，不要用 sudo 或 root 启动。')
  if (!home || !isAbsolute(home) || home === '/' || (await stat(home)).uid !== user.uid) {
    throw Error('当前 SSH 账号需要一个属于自己的主目录，请检查 HOME。')
  }
  const data = join(home,'.local','share','codebuddy-fnos')
  const dir = join(data,initialVersion+'-linux-'+process.arch)
  const bin = join(dir,'node_modules','.bin')
  const ready = async () => {
    try {
      await access(join(bin,'codebuddy'),constants.X_OK)
      const meta = JSON.parse(await readFile(join(dir,'node_modules',packageName,'package.json'),'utf8'))
      return meta.name === packageName && meta.version === initialVersion
    } catch { return false }
  }
  if (info) {
    console.log('运行模式 SSH 个人模式')
    console.log('运行账号 '+user.username+' (UID '+user.uid+')')
    console.log('工作目录 '+process.cwd())
    console.log('配置目录 '+(process.env.CODEBUDDY_CONFIG_DIR || join(home,'.codebuddy')))
    console.log('CodeBuddy '+initialVersion+(await ready() ? '（已安装）' : '（首次运行时安装）'))
    console.log('Node.js '+process.version)
    return
  }

  await mkdir(data,{recursive:true, mode:0o700})
  const folder = await lstat(data)
  if (!folder.isDirectory() || folder.uid !== user.uid || (folder.mode & 0o022)) {
    throw Error('个人安装目录必须属于当前账号且其他用户不可写。请检查 '+data)
  }
  if (!await ready()) {
    const plan = loadPlan()
    if (!plan) throw Error('此 FPK 缺少当前设备的依赖清单。')
    const stage = await mkdtemp(join(data,'.install-'))
    try {
      console.error('首次为 '+user.username+' 准备 CodeBuddy '+initialVersion+'，仅写入个人目录。')
      await bootstrap({
        plan, stage, data:stage, share:'/var/apps/codebuddy/share/projects',
        signal:new AbortController().signal, log:msg=>console.error(msg), source:'official'
      })
      await rm(join(stage,'archive-cache'), {recursive:true,force:true})
      try { await rename(stage,dir) }
      catch (err) {
        if (!['EEXIST','ENOTEMPTY'].includes(err.code) || !await ready()) throw err
      }
      if (!await ready()) throw Error('个人 CLI 安装校验失败，请检查 '+dir)
    } finally {
      await rm(stage,{recursive:true,force:true})
    }
  }
  // The parent shell needs just the bin path. All progress goes to stderr.
  process.stdout.write(bin)
}

prepare().catch(err => {
  console.error('CodeBuddy 个人模式启动失败。'+err.message)
  process.exitCode=1
})
