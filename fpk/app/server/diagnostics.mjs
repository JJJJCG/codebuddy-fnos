import { open, readdir } from 'node:fs/promises'
import { join } from 'node:path'

const hints = {
  ENOSPC:'应用存储空间或文件节点不足', EDQUOT:'应用存储配额不足',
  ENOMEM:'系统可用内存不足', EACCES:'应用账号缺少读写或执行权限',
  EPERM:'系统拒绝了文件操作', EROFS:'应用存储是只读的',
  EAI_AGAIN:'NAS 的 DNS 解析超时', ENOTFOUND:'NAS 无法解析下载域名',
  ETIMEDOUT:'连接或下载超时', ECONNREFUSED:'连接被拒绝',
  ECONNRESET:'下载连接中断', EHOSTUNREACH:'无法连接下载主机',
  ENETUNREACH:'网络不可达，请检查 NAS 的默认网关',
  UND_ERR_CONNECT_TIMEOUT:'连接下载源超时', UND_ERR_SOCKET:'下载中断',
  UND_ERR_BODY_TIMEOUT:'下载等待超时', EPIPE:'连接提前关闭',
  E404:'下载源未提供这个包或版本', ETARGET:'找不到指定版本',
  E401:'下载源要求身份验证', E403:'下载源拒绝访问', E429:'下载请求过多，请稍后重试',
  E500:'下载服务异常', E502:'下载网关异常', E503:'下载服务暂时不可用', E504:'下载网关超时',
  EINTEGRITY:'文件校验不符，已拒绝安装', ERESOLVE:'npm 依赖解析失败',
  ENOENT:'未找到所需的程序或文件', EBADENGINE:'Node.js 版本不兼容',
  UNABLE_TO_VERIFY_LEAF_SIGNATURE:'无法验证下载源证书，请检查证书链',
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY:'系统不信任下载源证书',
  CERT_HAS_EXPIRED:'证书已过期，请检查 NAS 时间',
  SELF_SIGNED_CERT_IN_CHAIN:'下载源证书链不受信任',
  EEXIST:'目标文件已存在', ENOTEMPTY:'安装目录已存在且非空',
  EBADPLATFORM:'依赖与设备架构不匹配', ECONNABORTED:'连接已中断'
}
export function codeFromLog(lines) {
  // Never return npm output: it may contain credentials, paths or proxy URLs.
  const codes = [...lines.matchAll(/\b(?:error|err!)\s+code\s+([A-Z][A-Z0-9_]{1,48})\b/gi)]
  return codes.at(-1)?.[1].toUpperCase() || ''
}
export function explain(code) {
  return (Object.hasOwn(hints,code) ? hints[code] : '操作失败') + '（' + code + '）'
}
export function causeCode(err) {
  return err.cause?.errors?.find(e => e.code)?.code || err.cause?.code || err.code || 'DOWNLOAD_FAILED'
}
export async function previousNpmCode(cache) {
  const dir = join(cache, '_logs')
  const files = await readdir(dir,{withFileTypes:true}).catch(()=>[])
  const file = files.filter(e=>e.isFile() && /^[\dT_.Z-]+-debug-\d+\.log$/.test(e.name))
    .map(e=>e.name).sort().at(-1)
  if (!file) return ''
  const fd = await open(join(dir,file),'r')
  try {
    const {size} = await fd.stat()
    const buf = Buffer.alloc(Math.min(32768,size))
    await fd.read(buf,0,buf.length,size-buf.length)
    return codeFromLog(buf.toString())
  } finally { await fd.close() }
}
