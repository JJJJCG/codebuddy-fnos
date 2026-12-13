import { writeFileSync } from 'node:fs'
import { binding, control } from './identity.mjs'
import { packageRoot, purgePackage } from './cleanup.mjs'

try {
  packageRoot()
  // A single selected checkbox can be serialized as a string or JSON array.
  // Missing, empty or unrecognized input must never authorize project deletion.
  const selected = process.env.wizard_cb_projects
  const projects = selected === 'delete_defaults' || selected === '["delete_defaults"]'
  const owner = binding()
  const check = process.argv[2] === '--check'
  if (owner && !await control(owner, check ? 'available' : projects ? 'purge-projects' : 'purge')) {
    throw Error('无法清理管理员的个人安装。请用原管理员执行 codebuddy --bind-admin 后重新卸载，或在卸载前执行 codebuddy --purge-admin 保留项目。')
  }
  if (!check) purgePackage(projects)
} catch (error) {
  console.error(error.message)
  if (process.env.TRIM_TEMP_LOGFILE) writeFileSync(process.env.TRIM_TEMP_LOGFILE,error.message)
  process.exitCode = 1
}
