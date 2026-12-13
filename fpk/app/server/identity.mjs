import { readFileSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import http from 'node:http'
import { createHash } from 'node:crypto'

export const adminData = home => join(home, '.local/share/codebuddy-fnos')
export const bindingPath = '/var/apps/codebuddy/var/administrator.json'
export const stampPath = '/var/apps/codebuddy/target/.fncb-owner'
export const stamp = key => createHash('sha256').update('fncb-login:'+key).digest('hex')
export const publicStamp = (uid,value) => createHash('sha256').update(uid+':'+value).digest('hex')
export function binding(path=bindingPath) {
  let record
  try { record = JSON.parse(readFileSync(path,'utf8')) }
  catch (err) { if (err.code === 'ENOENT') return null; throw err }
  const {uid, socket, key} = record
  if (!/^[1-9]\d*$/.test(uid) || !/^\/tmp\/fncb-[a-zA-Z0-9]{6}\/worker\.sock$/.test(socket) ||
      !/^[a-f0-9]{64}$/.test(key)) throw Error('管理员绑定记录无效')
  return record
}
export function available(record) {
  try {
    const st = lstatSync(record.socket)
    return st.isSocket() && String(st.uid) === record.uid
  } catch { return false }
}
export function control(record, command) {
  if (!available(record)) return Promise.resolve(false)
  return new Promise(resolve => {
    const request = http.request({socketPath:record.socket, method:'POST', path:'/internal/'+command,
      agent:false, headers:{'x-fncb-internal':record.key}}, response => {
      response.resume()
      resolve(response.statusCode === 204)
    })
    request.setTimeout(command.startsWith('purge') ? 60000 : 10000, () => request.destroy())
    request.on('error', () => resolve(false))
    request.end()
  })
}
