import http from 'node:http'
import { readFileSync, chmodSync, unlinkSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { base, ide, data, boot, run, status, gateway, shutdown } from './runtime.mjs'

process.umask(0o077)
const derive = promisify(scrypt)
const app = process.env.TRIM_APPDEST
const socket = join(app, 'app.sock')
const passwordFile = join(data, 'password.json')
const sessions = new Map()
const attempts = new Map()
const lifetime = 12 * 3600 * 1000
const cookieName = 'fncb_sid'
const clients = new Map()
const assets = new Map([
  [base+'/', ['index.html','text/html']],
  [base+'/panel.js', ['panel.js','text/javascript']],
  [base+'/panel.css', ['panel.css','text/css']],
  [base+'/mark.svg', ['mark.svg','image/svg+xml']]
])
const credential = () => JSON.parse(readFileSync(passwordFile, 'utf8'))
function end(res, code, message) {
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(typeof message === 'string' ? {message} : message))
}
function expire(id) {
  sessions.delete(id)
  for (const req of clients.get(id) || []) req.destroy()
  clients.delete(id)
}
function sessionId(req) {
  return req.headers.cookie?.split(/;\s*/).find(value => value.startsWith(cookieName+'='))?.slice(cookieName.length+1)
}
function valid(id, uid) {
  const session = sessions.get(id)
  if (!session) return false
  if (session.expires < Date.now() || session.hash !== credential().hash) {
    expire(id)
    return false
  }
  return uid === session.uid
}
async function body(req) {
  if (req.headers['x-fncb'] !== '1' || !/^application\/json\b/i.test(req.headers['content-type'] || '')) {
    throw Error('请从管理页提交操作')
  }
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    if ((length += chunk.length) > 8192) throw Error('请求过长')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
async function login(req, res, uid) {
  const {password} = await body(req)
  if (typeof password !== 'string' || password.length > 128) return end(res, 400, '密码格式无效')
  const now = Date.now()
  const recent = (attempts.get(uid) || []).filter(t => t > now - 60000)
  if (recent.length >= 6) return end(res, 429, '尝试过于频繁，请稍后再试')
  attempts.set(uid, [...recent, now])
  const {salt, hash} = credential()
  const key = await derive(password, salt, 64)
  if (!timingSafeEqual(key, Buffer.from(hash, 'hex'))) return end(res, 401, '管理密码不正确')
  attempts.delete(uid)
  const id = randomBytes(32).toString('hex')
  if (sessions.size >= 32) expire(sessions.keys().next().value)
  sessions.set(id, {uid, hash, expires:now+lifetime})
  const secure = req.headers.origin?.startsWith('https://') ? '; Secure' : ''
  res.setHeader('Set-Cookie', cookieName+'='+id+'; Path='+base+'; HttpOnly; SameSite=Strict; Max-Age=43200'+secure)
  end(res, 200, {ok:true})
}

// fnOS cookies and user headers must never reach the CLI or its plug-ins.
function proxy(req, res, id) {
  const target = gateway()
  if (!target) return end(res, 503, '工作台暂不可用，请返回管理页')
  const headers = {authorization:'Bearer '+target.token}
  for (const [key, value] of Object.entries(req.headers)) {
    if (['accept','accept-encoding','accept-language','content-type','content-length','user-agent',
      'if-none-match','last-event-id','range','if-range','cache-control'].includes(key) ||
      key.startsWith('x-codebuddy-') || key.startsWith('x-acp-')) headers[key] = value
  }
  const upstream = http.request({hostname:'127.0.0.1', port:target.port,
    method:req.method, path:req.url, headers}, incoming => {
    const send = {}
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (['content-type','content-length','content-encoding','content-range','content-disposition',
        'accept-ranges','etag','last-modified','location','vary','retry-after'].includes(key) ||
        key.startsWith('x-codebuddy-') || key.startsWith('x-acp-')) send[key] = value
    }
    send['x-accel-buffering'] = 'no'
    res.writeHead(incoming.statusCode, send)
    res.flushHeaders()
    incoming.on('error', () => res.destroy())
    incoming.pipe(res)
  })
  if (!clients.has(id)) clients.set(id,new Set())
  clients.get(id).add(upstream)
  upstream.on('error', () => {
    if (!res.headersSent) end(res, 502, '工作台正在重新连接')
    else res.destroy()
  })
  res.on('close', () => {
    clients.get(id)?.delete(upstream)
    upstream.destroy()
  })
  req.pipe(upstream)
}

async function handle(req, res) {
  const uid = req.headers['x-trim-userid']
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  if (!/^\d+$/.test(uid || '') || req.headers['x-trim-isadmin'] !== 'true') {
    return end(res, 403, '仅限飞牛管理员通过统一网关访问')
  }
  const site = req.headers['sec-fetch-site']
  if ((site && !['same-origin','none'].includes(site)) || req.headers.origin === 'null') {
    return end(res, 403, '不接受跨站请求')
  }
  if (!site && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
    return end(res, 403, '请使用同一地址访问')
  }
  const path = req.url.split('?')[0]
  if (path === base) {
    res.writeHead(302, {location:base+'/'})
    return res.end()
  }
  if (req.method === 'GET' && assets.has(path)) {
    const [file, mime] = assets.get(path)
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'")
    res.setHeader('Content-Type', mime+'; charset=utf-8')
    return res.end(readFileSync(join(app, 'web', file)))
  }
  if (req.method === 'POST' && path === base+'/login') return login(req,res,uid)
  const id = sessionId(req)
  if (!valid(id, uid)) {
    if (req.method === 'GET' && path === ide+'/') {
      res.writeHead(302, {location:base+'/'})
      return res.end()
    }
    return end(res, 401, '请登录管理页')
  }
  if (path.startsWith(ide+'/')) return proxy(req, res, id)
  if (req.method === 'GET' && path === base+'/status') return end(res,200,status())
  if (req.method === 'POST' && path === base+'/action') {
    const params = await body(req)
    if (params.action === 'logout') {
      expire(id)
      res.setHeader('Set-Cookie', cookieName+'=; Path='+base+'; Max-Age=0; HttpOnly; SameSite=Strict')
      return end(res, 200, {ok:true})
    }
    if (!['start','stop','switch','check','settings','directory','rollback'].includes(params.action)) {
      return end(res, 400, '未知操作')
    }
    run(params.action,params)
    return end(res, 202, {ok:true})
  }
  end(res,404,'页面不存在')
}

const server = http.createServer((req, res) => {
  handle(req,res).catch(() => {
    if (res.headersSent) res.destroy()
    else end(res,400,'请求未完成，请刷新后重试')
  })
})
setInterval(() => {
  for (const [id,session] of sessions) valid(id,session.uid)
}, 30000).unref()

if (lstatSync(socket,{throwIfNoEntry:false})?.isSocket()) unlinkSync(socket)
server.listen(socket, () => {
  chmodSync(socket, 0o666) // fnOS gateway connects as a system service. Admin + app password are both required.
  boot()
})
async function exit() {
  server.close()
  server.closeAllConnections()
  await shutdown()
  process.exit(0)
}
process.once('SIGTERM', exit)
process.once('SIGINT', exit)
