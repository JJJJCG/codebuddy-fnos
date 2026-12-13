const $ = id => document.getElementById(id)
let state, timer, fingerprint = ''
function notice(msg) {
  $('notice').textContent = msg
  $('notice').hidden = !msg
}
async function request(path, payload) {
  const res = await fetch('./'+path, payload ? {
    method:'POST', headers:{'Content-Type':'application/json','X-Fncb':'1'}, body:JSON.stringify(payload)
  } : {cache:'no-store'})
  if (res.status === 401 || res.status === 403 || res.redirected) {
    $('panel').hidden = true
    state = undefined
    throw Error('请用有权访问的飞牛管理员账号重新打开应用。如已绑定，仅限该管理员。')
  }
  const result = await res.json()
  if (!res.ok) throw Error(result.message || '操作失败')
  return result
}
function render(s) {
  $('panel').hidden = false
  notice(s.error)
  $('state').textContent = s.busy || (s.running ? '运行中' : '已停止')
  $('state').dataset.ready = s.running && !s.busy
  $('system').textContent = 'Node.js '+s.node+' · '+s.arch
  $('here').textContent = s.directory
  const {admin,name,uid} = s.identity
  $('identity').textContent = (admin ? '指定管理员 ' : '应用账号 ')+name+' · UID '+uid
  $('who').textContent = admin ? '工作台、终端与该管理员的 SSH 命令共用个人配置。其他管理员不能通过网关进入。' :
    '当前所有飞牛管理员共享应用账号、腾讯登录与工作台。如需使用本人 SSH 账号的权限，请按下方说明绑定。'
  $('default').textContent = admin ? '使用绑定目录' : '使用共享目录'
  $('directoryHelp').textContent = admin ? '如需更换范围，请在 SSH 中再次绑定并指定项目路径。' : '需要其他路径时，请在飞牛应用设置中授予读写权限，再重启应用。'
  $('offlinePath').textContent = (s.roots[0] || 'codebuddy/projects')+'/codebuddy-offline/'
  $('open').hidden = $('restart').hidden = !s.running
  $('toggle').textContent = s.running ? '停止' : s.version ? '启动' : '安装并启动'
  $('toggle').classList.toggle('primary', !s.running)
  $('version').textContent = '当前 '+(s.version || '未安装')+(s.latest ? '  ·  最新 '+s.latest : '')
  $('target').placeholder = '例如 '+s.initialVersion
  if (state?.source !== s.source) $('source').value = s.source
  $('recommended').textContent = '安装推荐版本 '+s.initialVersion
  $('recommended').hidden = s.version === s.initialVersion
  $('sourceInfo').textContent = '推荐版本 '+s.initialVersion+' 使用已校验的依赖清单。下载失败时会尝试另一下载源。切换到其他版本时使用飞牛的 npm。'
  $('offlineInfo').textContent = '当前设备 '+s.arch+'，推荐版本共 '+s.archives.length+' 个文件。离线安装后，使用云端模型仍需联网。'
  $('exportList').disabled = !s.archives.length
  $('rollback').hidden = !s.previous
  $('rollback').textContent = '回退至 '+(s.previous || '')
  $('auto').checked = s.automatic
  $('pending').textContent = s.pending ? '下次应用启动时启用 '+s.pending : '下载完成后，下次启动飞牛应用时再切换。'
  $('hint').textContent = s.running ? '首次打开后，按工作台提示完成腾讯账号授权。' :
    s.busy ? (s.events[0]?.message || '准备安装，关闭本页不会中断安装。') : '可在下方选择下载源或查看运行记录。'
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
  if (turn === sequence) {
    $('loading').hidden = true
    timer = setTimeout(refresh,state?.busy ? 1600 : 6500)
  }
}
async function act(action, params={}) {
  if (state?.running && ['switch','directory','start','stop','rollback'].includes(action) &&
     !confirm('此操作会中断正在运行的工作台任务。确认继续？')) return
  try {
    await request('action',{action, ...params})
    await refresh()
  } catch (e) { notice(e.message) }
}
$('toggle').onclick = () => act(state?.running ? 'stop':'start')
$('restart').onclick = () => act('start')
$('check').onclick = () => act('check')
$('latest').onclick = () => act('switch',{version:'latest'})
$('source').onchange = e => act('source',{source:e.target.value})
$('recommended').onclick = () => act('switch',{version:state.initialVersion})
$('exportList').onclick = () => {
  const urls = state.archives.map(url => state.source === 'mirror'
    ? url.replace('https://registry.npmjs.org/', 'https://registry.npmmirror.com/') : url)
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([urls.join('\n')+'\n'],{type:'text/plain'}))
  link.download = 'codebuddy-'+state.initialVersion+'-linux-'+state.arch+'.txt'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
$('rollback').onclick = () => act('rollback')
$('auto').onchange = e => act('settings',{automatic:e.target.checked})
$('default').onclick = () => { $('directory').value = state.roots[0] || '' }
$('change').onsubmit = e => { e.preventDefault(); act('directory',{directory:$('directory').value}) }
$('install').onsubmit = e => { e.preventDefault(); act('switch',{version:$('target').value.trim()}) }
refresh()
