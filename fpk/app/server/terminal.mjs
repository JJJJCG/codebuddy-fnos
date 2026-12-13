import { createRequire } from 'node:module'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { terminalOptions } from './runtime.mjs'

const sessions = new Map()
const size = (value, max) => Math.max(2,Math.min(max,Number.isInteger(value) ? value : 80))
function close(id) {
  const session = sessions.get(id)
  if (!session) return
  sessions.delete(id)
  if (!session.done) {
    try { session.pty.kill('SIGHUP') } catch { /* already gone */ }
  }
}
export function closeAll() {
  for (const id of sessions.keys()) close(id)
}
setInterval(() => {
  for (const [id,s] of sessions) {
    if (Date.now()-s.seen > 120000) close(id)
  }
},15000).unref()

export function terminal(uid,{action,id,input,cols,rows}) {
  const w = size(cols,500), h = size(rows,200)
  if (action === 'open') {
    if (!process.getuid() || sessions.size >= 8) throw Error('无法新建会话，请关闭其他终端后重试')
    const {cwd,bin,env} = terminalOptions()
    const require = createRequire(join(bin,'codebuddy'))
    let pty
    try {
      const {spawn} = require('@lydell/node-pty')
      pty = spawn('/bin/bash',['--noprofile','--norc','-i'], {cwd,env,cols:w,rows:h,name:env.TERM})
    } catch (e) {
      console.error('PTY:', e.message)
      throw Error('此版本无法启动终端，请检查 Bash 和推荐版 CLI 的 PTY 依赖')
    }
    id = randomBytes(24).toString('hex')
    const s = {uid,pty,seen:Date.now(),output:'',done:false,w,h}
    sessions.set(id,s)
    pty.onData(chunk => {
      s.output += chunk
      if (s.output.length > 262144) s.output = '\r\n[已截断较早的输出]\r\n'+s.output.slice(-196608)
    })
    pty.onExit(() => { s.done = true })
    return {id,cwd,name:env.USER}
  }
  const s = sessions.get(id)
  if (!s || s.uid !== uid) throw Error('会话已关闭，请重新打开终端')
  if (action === 'close') {
    close(id)
    return {done:true}
  }
  if (action !== 'poll' || typeof input !== 'string') throw Error('终端请求无效')
  s.seen = Date.now()
  if (!s.done) {
    if (s.w !== w || s.h !== h) {
      s.pty.resize(w,h)
      Object.assign(s,{w,h})
    }
    if (input) s.pty.write(input)
  }
  const output = s.output
  s.output = ''
  if (s.done) close(id)
  return {output,done:s.done}
}
