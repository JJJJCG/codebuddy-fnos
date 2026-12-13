import { spawn, spawnSync } from 'node:child_process'
import { userInfo } from 'node:os'
import { accessSync, constants, mkdirSync, lstatSync, realpathSync, openSync, closeSync, rmSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { once } from 'node:events'
import { adminData } from './identity.mjs'
import { purgePersonal, rememberDefault, writePersonal } from './cleanup.mjs'

process.umask(0o077)
const {username,uid,homedir} = userInfo()
const app = '/var/apps/codebuddy/target'
const data = adminData(homedir)
const marker = join(data, 'bound')
const [command, directory] = process.argv.slice(2)
function register(record) {
  // sudo reads authentication from the SSH tty. Only the private handshake uses stdin.
  const result = spawnSync('sudo', ['-u','codebuddy','--', process.execPath,
    join(app,'server/register.mjs'), command], {cwd:'/', input:JSON.stringify(record),
    stdio:['pipe','inherit','inherit']})
  if (result.status !== 0) throw Error('无法写入绑定，请检查 sudo 权限和应用状态。')
}
let worker
try {
  if (uid === 0 || username === 'codebuddy' || !homedir.startsWith('/') || homedir === '/') {
    throw Error('请用本人的非 root 飞牛管理员账号登录 SSH。')
  }
  if (command === '--unbind-admin' || command === '--purge-admin') {
    if (command === '--unbind-admin' || lstatSync(marker,{throwIfNoEntry:false})) register(null)
    if (command === '--purge-admin') {
      purgePersonal(false)
      console.log('已清理本人 FPK 运行数据，保留项目和 ~/.codebuddy。')
    } else {
      rmSync(marker, {force:true})
      console.log('已解除绑定。工作台将等待管理员绑定，个人安装和项目已保留。')
    }
  } else {
    mkdirSync(data, {recursive:true,mode:0o700})
    const st = lstatSync(data)
    if (!st.isDirectory() || st.uid !== uid || (st.mode & 0o077)) throw Error('请检查个人数据目录归属和权限，要求 0700。')
    const path = directory ? resolve(directory) : join(homedir,'CodeBuddy')
    if (!directory) {
      mkdirSync(path, {recursive:true, mode:0o700})
      rememberDefault()
    }
    const project = realpathSync(path)
    if (project === '/' || project.includes(':') || !lstatSync(project).isDirectory()) throw Error('项目目录无效。')
    accessSync(project,constants.R_OK | constants.W_OK | constants.X_OK)
    const log = openSync(join(data,'manager.log'),'a',0o600)
    worker = spawn(process.execPath, [join(app,'server/main.mjs')], {
      cwd:data, detached:true, stdio:['ignore',log,log,'ipc'], env:{
        HOME:homedir, USER:username, LOGNAME:username, PATH:dirname(process.execPath)+':/usr/bin:/bin',
        LANG:'C.UTF-8', TRIM_APPDEST:app, TRIM_PKGVAR:data, TRIM_USERNAME:username,
        TRIM_DATA_SHARE_PATHS:project, CB_OWNER_UID:String(uid)
      }
    })
    closeSync(log)
    const [record] = await Promise.race([
      once(worker,'message', {signal:AbortSignal.timeout(15000)}),
      once(worker,'exit').then(() => { throw Error('启动失败，请查看 '+join(data,'manager.log')) })
    ])
    register(record)
    worker.disconnect()
    worker.unref()
    worker = null
    if (!lstatSync(marker,{throwIfNoEntry:false})) writePersonal('bound','pending')
    console.log('已绑定 '+username+'（UID '+uid+'）。用同一管理员打开飞牛桌面的 CodeBuddy，等待个人 CLI 就绪。')
    console.log('工作目录范围 '+project+'。应用或 NAS 重启后，请再次执行绑定命令。')
  }
} catch (e) {
  worker?.kill()
  console.error(e.message)
  process.exitCode = 1
}
