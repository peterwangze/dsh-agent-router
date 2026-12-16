/**
 * ARCH-009 轴④：**运行宿主**（正在跑的这份 DSH）的解析单点。
 *
 * 为什么需要它（本批实测的假绿）：门控 `node tests/run-all.mjs` 的宿主靶子解析
 * 优先级是 `DSH_HOST_SOURCE > DSH_HOST_PACKAGES > npm 全局树 > _npx 缓存`——
 * **不含运行宿主**。桌面用户跑门控时，靶子落到机器上恰好存在的某份旧树
 * （本机实测 = `node_modules` 里 0.2.1-rc.2），而真正在跑的是 0.2.2-rc.5：
 * 门控全绿，结论却与运行宿主无关（RISK-003「静默更新」的观测盲区）。
 *
 * 解析口径（只读、零写入、零子进程）：
 * - `DSH_INSTALL_DIR` = 宿主 CLI 包目录（`<…>/node_modules/@deepseek-ai/dsh`），
 *   scope 目录 = 其父目录；
 * - 路径落在 `app.asar` 内（桌面分发）→ 原生 fs 不可遍历：`kind='asar'`、
 *   `readable=false`，**不猜版本**（版本读取留给抽取器/doctor，禁拿基线顶替）；
 * - 真实目录 → 以 `dsh-api-remotes/lib/client.js` 在场判可读，并读
 *   `<installDir>/package.json` 的 version（读不到 → 'unknown'，不抛）。
 *
 * 依赖纪律：不 import 宿主包、不 import 其它域、无模块级状态（与 host-abi 同规）。
 * @module dsh-agent-router/host-abi/live-host
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** 运行宿主形态词汇（`unknown` = 非 DSH 进程内 / 环境变量缺失）。 */
export const LIVE_HOST_KINDS = Object.freeze(['directory', 'asar', 'unknown'])

/** 判定「路径在 asar 归档内」——Windows/POSIX 分隔符同判，大小写不敏感。 */
const ASAR_MARKER = /[\\/]app\.asar(?:[\\/]|$)/i

/**
 * 分隔符无关的父目录（CI 实测教训：`node:path` 的 `dirname` 按**本机**分隔符
 * 解析，POSIX 上对 `D:\…\@deepseek-ai\dsh` 返回 `.`——测试断言 Windows/ POSIX
 * 两种安装路径同判时，在 ubuntu 上整条判据假红）。这里按两种分隔符取最后一段。
 */
const dirnamePortable = (input) => {
  const trimmed = String(input).replace(/[\\/]+$/, '')
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (cut > 0) return trimmed.slice(0, cut)
  if (cut === 0) return trimmed.slice(0, 1)
  return '.'
}

const readVersion = (packageJsonPath) => {
  try {
    const parsed = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
    return typeof parsed?.version === 'string' && parsed.version ? parsed.version : 'unknown'
  } catch { /* 缺文件/坏 JSON → unknown（不阻断，也不拿基线顶替） */ }
  return 'unknown'
}

/**
 * 解析运行宿主。
 *
 * @param {Record<string, string|undefined>} [env] 环境变量源（缺省 process.env；测试可注入）。
 * @returns {{ kind: 'directory'|'asar'|'unknown', installDir: string, scopeRoot: string,
 *   version: string, readable: boolean, reason: string }}
 *   `readable` 仅表示「原生 fs 能遍历该 scope 目录」，不代表内容完整。
 */
export function resolveLiveHost(env = process.env) {
  const installDir = String(env?.DSH_INSTALL_DIR ?? '').trim()
  if (installDir === '') {
    return { kind: 'unknown', installDir: '', scopeRoot: '', version: 'unknown', readable: false, reason: 'DSH_INSTALL_DIR 未设置（非 DSH 进程内运行，或环境被剥离）' }
  }
  const scopeRoot = dirnamePortable(installDir)
  if (ASAR_MARKER.test(installDir)) {
    return {
      kind: 'asar',
      installDir,
      scopeRoot,
      version: 'unknown',
      readable: false,
      reason: '桌面分发：宿主树在 app.asar 归档内，原生 fs 不可遍历（需先抽取成真实目录）',
    }
  }
  const readable = existsSync(join(scopeRoot, 'dsh-api-remotes', 'lib', 'client.js'))
  return {
    kind: 'directory',
    installDir,
    scopeRoot,
    version: readVersion(join(installDir, 'package.json')),
    readable,
    reason: readable ? '' : 'scope 目录缺 dsh-api-remotes/lib/client.js（安装树不完整或路径非宿主 CLI 包目录）',
  }
}

/**
 * 人读摘要（单行，供门控/doctor 打印；不含路径以外的判断）。
 * @param {ReturnType<typeof resolveLiveHost>} live
 * @returns {string}
 */
export function describeLiveHost(live) {
  if (!live || live.kind === 'unknown') return '运行宿主: 不可判定（DSH_INSTALL_DIR 未设置）'
  if (live.kind === 'asar') return `运行宿主: 桌面 asar 分发 @ ${live.installDir}（原生 fs 不可遍历——需抽取后核验）`
  return `运行宿主: ${live.version} @ ${live.scopeRoot}（${live.readable ? '可读' : `不可读：${live.reason}`}）`
}
