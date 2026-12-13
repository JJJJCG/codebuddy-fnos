// Called only through sudo as the package account. The owner comes from sudo,
// never from a browser, a caller-supplied account name, or the request body.
import { userInfo } from 'node:os'
import { readFileSync, writeFileSync, renameSync, unlinkSync, linkSync, chmodSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { bindingPath, binding, control, available, stampPath, stamp, publicStamp } from './identity.mjs'

process.umask(0o077)
const uid = process.env.SUDO_UID
const account = userInfo()
if (!/^[1-9]\d*$/.test(uid || '') || account.username !== 'codebuddy' ||
    String(account.uid) === uid || !account.uid) throw Error('请以非 root 管理员身份执行')
const previous = binding()
if (previous && previous.uid !== uid) {
  console.error('请原管理员先通过 SSH 解除绑定。')
  process.exit(1)
}
if (['--unbind-admin','--purge-admin'].includes(process.argv[2])) {
  if (previous) {
    await control(previous,'stop')
    if (binding()?.key !== previous.key) throw Error('绑定已变化，请重试')
    rmSync(stampPath,{force:true})
    unlinkSync(bindingPath)
  }
} else {
  const {socket,key} = JSON.parse(readFileSync(0,'utf8'))
  const tmp = bindingPath + '.' + randomBytes(10).toString('hex')
  writeFileSync(tmp, JSON.stringify({uid,socket,key}), {mode:0o600,flag:'wx'})
  try {
    const next = binding(tmp)
    if (!available(next) || !await control(next,'ping')) throw Error('无法连接本人进程')
    if (!previous) {
      linkSync(tmp, bindingPath)
    } else {
      if (binding()?.key !== previous.key) throw Error('绑定已变化，请重试')
      await control(previous,'stop')
      if (binding()?.key !== previous.key) throw Error('绑定已变化，请重试')
      renameSync(tmp, bindingPath)
    }
    // This public generation number cannot authenticate a worker request.
    const token = stampPath+'.'+randomBytes(8).toString('hex')
    writeFileSync(token,publicStamp(uid,stamp(key)),{flag:'wx'})
    chmodSync(token,0o644)
    renameSync(token,stampPath)
  } finally {
    try { unlinkSync(tmp) } catch (e) { if (e.code !== 'ENOENT') throw e }
  }
}
