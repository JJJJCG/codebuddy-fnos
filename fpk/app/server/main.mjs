import http from 'node:http'
import { readFileSync, chmodSync, unlinkSync, lstatSync, mkdtempSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { binding, available, control } from './identity.mjs'
import { terminal, closeAll } from './terminal.mjs'
import { base, ide, boot, run, status, gateway, shutdown } from './runtime.mjs'

process.umask(0o077)
const app = process.env.TRIM_APPDEST
const owner = process.env.CB_OWNER_UID
if (owner && (!process.getuid() || String(process.getuid()) !== owner || !process.send)) throw Error('绑定身份无效')
const folder = owner && mkdtempSync('/tmp/fncb-')
const socket = owner ? join(folder,'worker.sock') : join(app,'app.sock')
const key = owner && randomBytes(32).toString('hex')
const record = join(process.env.TRIM_PKGVAR,'administrator.json')
const offline = '管理员工作台未连接。请用已绑定的管理员登录 SSH，重新执行 codebuddy --bind-admin 或使用 codebuddy --unbind-admin 解除绑定。'
let lastContact = Date.now(), started = false, exiting = false, active, stopping
function sync() {
  if (owner || exiting) return
  const next = binding(record)
  if (active?.key !== next?.key) {
    closeAll()
    if (started) {
      started = false
      stopping = shutdown().finally(() => { stopping = null })
    }
    active = next
  }
  if (!next && !started && !stopping && !status().busy) {
    boot()
    started = true
  }
  return next
}
const assets = new Map([
  [base+'/', ['index.html','text/html']],
  [base+'/panel.js', ['panel.js','text/javascript']],
  [base+'/panel.css', ['panel.css','text/css']],
  [base+'/terminal', ['terminal.html','text/html']],
  [base+'/terminal.js', ['terminal.js','text/javascript']],
  [base+'/terminal.css', ['terminal.css','text/css']],
  [base+'/xterm.css', ['xterm.css','text/css']],
  [base+'/xterm.js', ['xterm.js','text/javascript']],
  [base+'/addon-fit.js', ['addon-fit.js','text/javascript']],
  [base+'/mark.svg', ['mark.svg','image/svg+xml']]
])

function end(res, code, message) {
  res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(typeof message === 'string' ? {message} : message))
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

// fnOS cookies and user headers must never reach the CLI or its plug-ins.
function proxy(req, res, admin) {
  const target = admin || gateway()
  if (!target) return end(res, 503, '工作台暂不可用，请返回管理页')
  const headers = admin ? {'x-fncb-internal':admin.key, 'x-trim-userid':admin.uid,
    'x-trim-isadmin':'true', 'x-fncb':req.headers['x-fncb'] || ''} : {authorization:'Bearer '+target.token}
  for (const [key, value] of Object.entries(req.headers)) {
    if (['accept','accept-encoding','accept-language','content-type','content-length','user-agent',
      'if-none-match','last-event-id','range','if-range','cache-control'].includes(key) ||
      key.startsWith('x-codebuddy-') || key.startsWith('x-acp-')) headers[key] = value
  }
  const address = admin ? {socketPath:admin.socket, agent:false} : {hostname:'127.0.0.1', port:target.port}
  const upstream = http.request({...address,
    method:req.method, path:req.url, headers}, incoming => {
    const send = {}
    for (const [key, value] of Object.entries(incoming.headers)) {
      if (['content-type','content-length','content-encoding','content-range','content-disposition',
        'accept-ranges','etag','last-modified','location','vary','retry-after'].includes(key) ||
        key.startsWith('x-codebuddy-') || key.startsWith('x-acp-')) send[key] = value
    }
    if (admin && incoming.headers['content-security-policy']) send['content-security-policy'] = incoming.headers['content-security-policy']
    send['x-accel-buffering'] = 'no'
    res.writeHead(incoming.statusCode, send)
    res.flushHeaders()
    incoming.on('error', () => res.destroy())
    incoming.pipe(res)
  })
  upstream.on('error', () => {
    if (!res.headersSent) end(res, 502, admin ? offline : '工作台正在重新连接')
    else res.destroy()
  })
  res.on('close', () => upstream.destroy())
  req.pipe(upstream)
}

async function handle(req, res) {
  const uid = req.headers['x-trim-userid']
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  if (owner) {
    if (req.headers['x-fncb-internal'] !== key) return end(res,403,'无权访问')
    if (req.method === 'POST' && ['/internal/ping','/internal/stop'].includes(req.url)) {
      lastContact = Date.now()
      if (req.url === '/internal/stop') res.once('finish', exit)
      res.writeHead(204)
      res.end()
      return
    }
  }
  if (!/^\d+$/.test(uid || '') || req.headers['x-trim-isadmin'] !== 'true') {
    return end(res, 403, '仅限飞牛管理员通过统一网关访问')
  }
  // On HTTP LAN connections Fetch Metadata can be absent and fnOS can rewrite Host.
  // Use the gateway identity on each request. Never compare the public URL to a socket host.
  const site = req.headers['sec-fetch-site']
  if (site === 'cross-site' || site === 'same-site') {
    return end(res, 403, '请从飞牛桌面打开 CodeBuddy')
  }
  const path = req.url.split('?')[0]
  if (path !== base && !path.startsWith(base+'/')) return end(res,404,'页面不存在')
  const admin = sync()
  if ((owner || admin) && (owner || admin.uid) !== uid) return end(res,403,'仅绑定的飞牛管理员可使用此工作台')
  if (admin && !(req.method === 'GET' && (path === base || assets.has(path)))) {
    if (!available(admin)) return end(res,503,offline)
    return proxy(req,res,admin)
  }
  if (owner && !started) {
    boot()
    started = true
  }
  if ((!started && !admin) || exiting) return end(res,503,'正在切换账号，请稍后刷新')
  if (path === base) {
    res.writeHead(302, {location:base+'/'})
    return res.end()
  }
  if (req.method === 'GET' && assets.has(path)) {
    const [file, mime] = assets.get(path)
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'")
    res.setHeader('Content-Type', mime+'; charset=utf-8')
    return res.end(readFileSync(join(app, 'web', file)))
  }
  if (path.startsWith(ide+'/')) return proxy(req, res)
  if (req.method === 'GET' && path === base+'/status') return end(res,200,status())
  if (req.method === 'POST' && path === base+'/pty') {
    const params = await body(req)
    if (sync() || exiting) return end(res,409,'运行身份已改变')
    try { return end(res,200,terminal(uid,params)) }
    catch (e) { return end(res,400,e.message) }
  }
  if (req.method === 'POST' && path === base+'/action') {
    const params = await body(req)
    if (sync() || exiting) return end(res,409,'运行身份已改变')
    if (!['start','stop','switch','check','settings','directory','rollback','source'].includes(params.action)) {
      return end(res, 400, '未知操作')
    }
    run(params.action,params)
    if (['switch','start','stop','directory','rollback'].includes(params.action)) closeAll()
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

if (lstatSync(socket,{throwIfNoEntry:false})?.isSocket()) unlinkSync(socket)
server.listen(socket, () => {
  if (owner) {
    // Only a gateway request with the per-process key may reach the worker.
    chmodSync(socket, 0o666)
    chmodSync(folder, 0o711)
    process.send({socket,key})
    setInterval(() => {
      if (Date.now() - lastContact > 90000) void exit()
    },10000).unref()
  } else {
    chmodSync(socket, 0o660)
    sync()
    setInterval(() => {
      try { sync() } catch { closeAll() }
    },1000).unref()
    setInterval(() => { if (active) void control(active,'ping') },15000).unref()
  }
})
async function exit() {
  if (exiting) return
  exiting = true
  server.close()
  server.closeAllConnections()
  closeAll()
  await Promise.all([shutdown(),stopping,active && control(active,'stop')])
  if (folder) {
    try { rmdirSync(folder) } catch { /* socket cleanup on exit */ }
  }
  process.exit(0)
}
process.once('SIGTERM', exit)
process.once('SIGINT', exit)
