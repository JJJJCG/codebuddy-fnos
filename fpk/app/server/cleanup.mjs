import { lstatSync, realpathSync, readdirSync, rmSync, rmdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join, dirname, isAbsolute } from 'node:path'
import { randomBytes } from 'node:crypto'
import { adminData, bindingPath } from './identity.mjs'

const stat = path => lstatSync(path,{throwIfNoEntry:false})
const account = userInfo()
const mounts = () => readFileSync('/proc/self/mountinfo','utf8').trim().split('\n').map(line =>
  line.split(' ')[4].replace(/\\([0-7]{3})/g,(_,oct)=>String.fromCharCode(parseInt(oct,8))))
function erase(path) {
  if (!stat(path)) return
  if (mounts().some(p => p === path || p.startsWith(path+'/'))) throw Error('目录包含其他挂载，已停止清理 '+path)
  // rmSync unlinks symlinks without traversing their destinations.
  rmSync(path,{recursive:true,force:true})
}
function empty(path) {
  try { rmdirSync(path) }
  catch (e) { if (!['ENOENT','ENOTEMPTY','EACCES','EPERM','EBUSY'].includes(e.code)) throw e }
}
const personal = adminData(account.homedir)
const defaultPath = join(account.homedir,'CodeBuddy')
function personalRoot() {
  const st = stat(personal)
  if (!account.uid || account.username === 'codebuddy' || account.homedir === '/' ||
      !st?.isDirectory() || st.uid !== account.uid || (st.mode & 0o077) ||
      realpathSync(personal) !== adminData(realpathSync(account.homedir))) {
    throw Error('管理员数据路径或归属异常，已停止清理')
  }
  return realpathSync(personal)
}
export function writePersonal(name,value) {
  const root = personalRoot()
  const tmp = join(root,'.write-'+randomBytes(8).toString('hex'))
  writeFileSync(tmp,value,{mode:0o600,flag:'wx'})
  renameSync(tmp,join(root,name))
}
function defaultId() {
  const st = stat(defaultPath)
  if (!st?.isDirectory() || st.uid !== account.uid) return null
  return [st.dev,st.ino,st.birthtimeMs].join('-')
}
export function rememberDefault() {
  const id = defaultId()
  if (id) writePersonal('default-project.id',id)
}
function cleanFiles(root,personalMode) {
  const managed = new Set(['versions','npm-cache','archive-cache','state.json','manager.log','manager.log.1'])
  for (const name of personalMode ? ['bound','default-project.id'] :
    ['home','manager.pid','administrator.json','password.json']) managed.add(name)
  for (const name of readdirSync(root)) {
    if (managed.has(name) || /^(state\.json\.|\.write-)[a-f0-9]{16}$/.test(name) ||
        (!personalMode && /^administrator\.json\.[a-f0-9]{20}$/.test(name))) erase(join(root,name))
  }
}
export function purgePersonal(projects) {
  if (!stat(personal)) return
  const root = personalRoot()
  const id = defaultId()
  const file = join(root,'default-project.id')
  if (projects && id && stat(file)?.isFile() && readFileSync(file,'utf8') === id) {
    erase(join(realpathSync(account.homedir),'CodeBuddy'))
  }
  cleanFiles(root,true)
  empty(root)
}
export function packageRoot() {
  const path = process.env.TRIM_PKGVAR
  if (account.username !== 'codebuddy' || !account.uid || !path || !isAbsolute(path) ||
      realpathSync(path) !== realpathSync(dirname(bindingPath)) || realpathSync(path) === '/') {
    throw Error('应用目录或运行账号异常，已停止清理')
  }
  return realpathSync(path)
}
export function retireLegacyCLI() {
  const root = packageRoot()
  for (const name of ['versions','npm-cache','archive-cache']) erase(join(root,name))
}
export function purgePackage(projects) {
  const root = packageRoot()
  const share = process.env.TRIM_DATA_SHARE_PATHS?.split(':')[0]
  if (projects && share && isAbsolute(share) && stat(share)?.isDirectory()) {
    const path = realpathSync(share)
    if (path.endsWith('/codebuddy/projects') && path === share.replace(/\/+$/,'') &&
        !root.startsWith(path+'/') && !path.startsWith(root+'/')) {
      // fnOS may keep ownership of the container directory itself.
      if (mounts().some(p => p === path || p.startsWith(path+'/'))) throw Error('共享目录包含挂载点，已停止清理')
      for (const name of readdirSync(path)) erase(join(path,name))
      empty(path)
      empty(dirname(path))
    } else throw Error('共享目录与声明不符，拒绝删除')
  }
  cleanFiles(root,false)
}
