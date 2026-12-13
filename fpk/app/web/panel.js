const $ = id => document.getElementById(id)
let state, timer, fingerprint = ''
function notice(msg) {
  $('notice').textContent = msg
  $('notice').hidden = !msg
}
function signedIn(on) {
  $('login').hidden = on
  $('panel').hidden = $('logout').hidden = !on
  if (!on) { clearTimeout(timer); state = undefined; fingerprint = '' }
}
async function request(path, payload) {
  const res = await fetch('./'+path, payload ? {
    method:'POST', headers:{'Content-Type':'application/json','X-Fncb':'1'}, body:JSON.stringify(payload)
  } : {cache:'no-store'})
  if (res.status === 401 && path !== 'login') {
    signedIn(false)
    return null
  }
  const result = await res.json()
  if (!res.ok) throw Error(result.message || '操作失败')
  return result
}
function render(s) {
  signedIn(true)
  notice(s.error)
  $('state').textContent = s.busy || (s.running ? '运行中' : '已停止')
  $('state').dataset.ready = s.running && !s.busy
  $('system').textContent = 'Node.js '+s.node+' · '+s.arch
  $('here').textContent = s.directory
  $('open').hidden = $('restart').hidden = !s.running
  $('toggle').textContent = s.running ? '停止' : s.version ? '启动' : '安装并启动'
  $('toggle').classList.toggle('primary', !s.running)
  $('version').textContent = '当前 '+(s.version || '未安装')+(s.latest ? '  ·  最新 '+s.latest : '')
  $('target').placeholder = '例如 '+s.initialVersion
  $('rollback').hidden = !s.previous
  $('rollback').textContent = '回退至 '+(s.previous || '')
  $('auto').checked = s.automatic
  $('pending').textContent = s.pending ? '下次应用启动时启用 '+s.pending : '下载完成后，下次启动飞牛应用时再切换。'
  $('hint').textContent = s.running ? '首次打开后，按工作台提示完成腾讯账号授权。' :
    s.busy ? '首次安装需从 npm 下载依赖，关闭本页不会中断安装。' : '启动后即可使用官方 Web 界面与终端。'
  if (s.directory !== state?.directory) $('directory').value = s.directory
  if (JSON.stringify(s.roots) !== JSON.stringify(state?.roots)) {
    $('roots').replaceChildren(...s.roots.map(p => new Option(p,p)))
  }
  document.querySelectorAll('[data-op]').forEach(el => { el.disabled = !!s.busy })
  const stamp = JSON.stringify(s.events)
  if (fingerprint !== stamp) {
    $('log').replaceChildren(...s.events.map(entry => {
      const row = document.createElement('li'), t = document.createElement('time')
      t.textContent = new Date(entry.time).toLocaleTimeString('zh-CN',{hour12:false})
      row.append(t,entry.message)
      return row
    }))
    fingerprint = stamp
  }
  state = s
}
let sequence = 0
async function refresh() {
  clearTimeout(timer)
  const turn = ++sequence
  try {
    const status = await request('status')
    if (turn !== sequence || !status) return
    render(status)
  } catch (e) { notice(e.message) }
  if (turn === sequence) timer = setTimeout(refresh,state?.busy ? 1600 : 6500)
}
async function act(action, params={}) {
  if (state?.running && ['switch','directory','start','stop','rollback'].includes(action) &&
     !confirm('此操作会中断正在运行的工作台任务。确认继续？')) return
  try {
    await request('action',{action, ...params})
    if (action === 'logout') { signedIn(false); notice(''); return }
    await refresh()
  } catch (e) { notice(e.message) }
}
$('login').onsubmit = async e => {
  e.preventDefault()
  try {
    await request('login',{password:$('password').value})
    $('password').value = ''
    await refresh()
  } catch (err) { notice(err.message) }
}
$('toggle').onclick = () => act(state?.running ? 'stop':'start')
$('restart').onclick = () => act('start')
$('check').onclick = () => act('check')
$('latest').onclick = () => act('switch',{version:'latest'})
$('rollback').onclick = () => act('rollback')
$('auto').onchange = e => act('settings',{automatic:e.target.checked})
$('default').onclick = () => { $('directory').value = state.roots[0] || '' }
$('change').onsubmit = e => { e.preventDefault(); act('directory',{directory:$('directory').value}) }
$('install').onsubmit = e => { e.preventDefault(); act('switch',{version:$('target').value.trim()}) }
$('logout').onclick = () => act('logout')
refresh()
