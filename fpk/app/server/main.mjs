import http from 'node:http'
import { readFileSync, chmodSync, unlinkSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
import { base, ide, boot, run, status, gateway, shutdown } from './runtime.mjs'

process.umask(0o077)
const app = process.env.TRIM_APPDEST
const socket = join(app, 'app.sock')
const assets = new Map([
  [base+'/', ['index.html','text/html']],
  [base+'/panel.js', ['panel.js','text/javascript']],
  [base+'/panel.css', ['panel.css','text/css']],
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
function proxy(req, res) {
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
  upstream.on('error', () => {
    if (!res.headersSent) end(res, 502, '工作台正在重新连接')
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
  if (path.startsWith(ide+'/')) return proxy(req, res)
  if (req.method === 'GET' && path === base+'/status') return end(res,200,status())
  if (req.method === 'POST' && path === base+'/action') {
    const params = await body(req)
    if (!['start','stop','switch','check','settings','directory','rollback','source'].includes(params.action)) {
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

if (lstatSync(socket,{throwIfNoEntry:false})?.isSocket()) unlinkSync(socket)
server.listen(socket, () => {
  // Only the package user/group and the privileged system gateway should reach this socket.
  chmodSync(socket, 0o660)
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
