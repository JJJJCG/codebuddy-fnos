import { randomBytes, scryptSync } from 'node:crypto'
import { renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const env = process.env
const password = process.argv[2] === 'reset' ? env.wizard_cb_reset : env.wizard_cb_password
if (!password || password.length < 12 || password.length > 128 || !password.trim()) {
  const msg = '请设置 12 至 128 位管理密码，不能全为空格'
  if (env.TRIM_TEMP_LOGFILE) writeFileSync(env.TRIM_TEMP_LOGFILE, msg)
  console.error(msg)
  process.exit(1)
}
const salt = randomBytes(24).toString('hex')
const hash = scryptSync(password, salt, 64).toString('hex')
const dest = join(env.TRIM_PKGVAR, 'password.json')
const temp = dest + '.' + randomBytes(12).toString('hex')
writeFileSync(temp, JSON.stringify({ salt, hash }), { mode: 0o600, flag: 'wx' })
renameSync(temp, dest)
