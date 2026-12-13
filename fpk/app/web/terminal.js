const screenEl = document.getElementById('screen')
const label = document.getElementById('status')
const button = document.getElementById('exit')
const term = new Terminal({cursorBlink:true, fontSize:innerWidth < 640 ? 13 : 15,
  theme:{background:'#0e1827', foreground:'#edf5ff', cursor:'#8deacb'},scrollback:4000})
const fit = new FitAddon.FitAddon()
term.loadAddon(fit)
term.open(screenEl)
fit.fit()
new ResizeObserver(() => fit.fit()).observe(screenEl)
let id, timer, pending = '', busy = false, finished = false
async function send(action, input='') {
  const res = await fetch('./pty', {method:'POST',headers:{'X-Fncb':'1','Content-Type':'application/json'},
    body:JSON.stringify({action,id,cols:term.cols,rows:term.rows,input}), keepalive:action === 'close'})
  if (res.redirected || res.status === 403) throw Error('请重新登录飞牛并确认管理员身份')
  const data = await res.json()
  if (!res.ok) throw Error(data.message || '终端连接失败')
  return data
}
function finish(reason) {
  if (finished) return
  finished = true
  clearTimeout(timer)
  if (id) void send('close').catch(()=>{})
  id = null
  term.options.disableStdin = true
  label.textContent = reason
  button.disabled = false
  button.textContent = '重新连接'
  button.onclick = () => location.reload()
}
async function poll() {
  if (!id || busy || finished) return
  clearTimeout(timer)
  busy = true
  try {
    const part = pending.slice(0,1000)
    pending = pending.slice(part.length)
    const result = await send('poll',part)
    if (result.output) await new Promise(resolve => term.write(result.output,resolve))
    if (result.done) return finish('会话已结束')
    if (!finished) timer = setTimeout(poll,pending ? 0 : result.output || part ? 45 : 350)
  } catch (err) {
    finish(err.message)
  } finally { busy = false }
}
function input(value) {
  if (!id || finished) return
  pending += value
  void poll()
}
term.onData(input)
term.onResize(() => { void poll() })
document.querySelectorAll('[data-key]').forEach(key => {
  key.onmousedown = event => event.preventDefault()
  key.onclick = () => {
    const value = key.dataset.key
    input(Number(value) ? String.fromCharCode(Number(value)) : '\x1b['+value)
    term.focus()
  }
})
window.addEventListener('pagehide',() => finish('会话已关闭'))
send('open').then(session => {
  id = session.id
  if (finished) return send('close')
  label.textContent = session.name+' · '+session.cwd
  button.disabled = false
  button.onclick = () => finish('会话已断开')
  term.focus()
  void poll()
}).catch(err => finish(err.message))
