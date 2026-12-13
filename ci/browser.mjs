import http from 'node:http'
import { userInfo } from 'node:os'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const require = createRequire(process.env.RUNNER_TEMP+'/fncb-web/package.json')
const { chromium } = require('playwright-core')
const account = userInfo()
const server = http.createServer((req,res) => {
  const upstream = http.request({
    socketPath:'/var/apps/codebuddy/target/app.sock',method:req.method,path:req.url,
    headers:{...req.headers,'x-trim-userid':String(account.uid),'x-trim-isadmin':'true'}
  },back => {
    res.writeHead(back.statusCode,back.headers)
    back.pipe(res)
  })
  upstream.on('error',() => res.destroy())
  req.pipe(upstream)
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const browser = await chromium.launch({executablePath:execFileSync('which',['google-chrome'],{encoding:'utf8'}).trim(),headless:true})
try {
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:'+server.address().port+'/app/codebuddy/')
  await page.locator('#identity').filter({hasText:account.username}).waitFor()
  const [shell] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link',{name:/终端/}).click()])
  shell.on('pageerror',error=>console.error(error.message))
  await shell.locator('#status').filter({hasText:account.username}).waitFor()
  await shell.locator('.xterm-helper-textarea').focus()
  let text = ''
  const output = shell.waitForResponse(async res => {
    if (!res.url().endsWith('/pty') || !res.ok()) return false
    const body = await res.json()
    text += body.output || ''
    return text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g,'').split(/\r?\n/).includes(account.username)
  }, {timeout:12000})
  await shell.keyboard.type('whoami')
  await shell.keyboard.press('Enter')
  await output
  console.log('Chrome opened 终端 and whoami returned',account.username)
  await shell.setViewportSize({width:390,height:810})
  assert.ok(await shell.getByText('Ctrl+C').isVisible())
  await shell.getByRole('button',{name:'断开'}).click()
  await shell.getByRole('button',{name:'重新连接'}).waitFor()
} finally {
  await browser.close()
  server.close()
}
