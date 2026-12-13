import { accessSync, constants, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { publicStamp, stampPath } from './identity.mjs'

const data = join(process.env.HOME,'.local/share/codebuddy-fnos')
function fail(message) {
  console.error(message)
  process.exit(1)
}
let config
try {
  const ticket = readFileSync(join(data,'bound'),'utf8')
  if (!/^[0-9a-f]{64}$/.test(ticket) ||
      publicStamp(process.getuid(),ticket) !== readFileSync(stampPath,'utf8')) throw Error()
} catch { fail('请先通过 SSH 绑定，再由同一管理员从飞牛桌面打开 CodeBuddy。') }
try {
  config = JSON.parse(readFileSync(join(data,'state.json'),'utf8'))
} catch {
  fail('请从飞牛桌面打开 CodeBuddy，等待工作台首次安装并启动成功。')
}
const version = config?.version
if (typeof version !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version)) {
  fail('CLI 尚未安装完成，请查看飞牛管理页的运行记录。')
}
const bin = join(data,'versions',version,'node_modules/.bin')
try { accessSync(join(bin,'codebuddy'),constants.X_OK) }
catch { fail('当前 CLI 文件不可用，请从飞牛管理页安装或切换版本。') }

let root
try {
  if (typeof config.directory !== 'string' || !isAbsolute(config.directory)) throw Error()
  root = realpathSync(config.directory)
  if (root === '/' || !statSync(root).isDirectory()) throw Error()
  accessSync(root,constants.R_OK | constants.X_OK)
} catch {
  fail('当前账号无法进入工作目录，请在飞牛检查文件夹授权并重新选择目录。')
}

// Keep the SSH working directory inside the selected project. Outside it,
// use the same project as the Web UI, even when SSH starts in a private home.
let directory = root
const current = process.argv[2]
const rel = relative(root,current)
if (rel && rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel)) {
  try {
    if (realpathSync(current) !== current || !statSync(current).isDirectory()) throw Error()
    accessSync(current,constants.R_OK | constants.X_OK)
    directory = current
  } catch { fail('当前账号无法进入当前项目子目录，请检查目录权限。') }
}
process.stdout.write([version,bin,directory,''].join('\0'))
