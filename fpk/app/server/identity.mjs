import { readFileSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import http from 'node:http'

export const adminData = home => join(home, '.local/share/codebuddy-fnos')
export const bindingPath = '/var/apps/codebuddy/var/administrator.json'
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
    request.setTimeout(5000, () => request.destroy())
    request.on('error', () => resolve(false))
    request.end()
  })
}
