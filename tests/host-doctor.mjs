/**
 * ARCH-009 轴④：运行宿主解析（`lib/host-abi/live-host.js`）+ 核验入口
 * （`scripts/host-doctor.mjs`）的回归网。
 *
 * 为什么需要它：这两个件是「升级后第一时间发现」的入口——解析错会把门控靶子
 * 指到别的副本（假绿），doctor 判定错会把「需适配」报成「兼容」（假绿）或反之
 * （假红）。两者都属于**判据本体**，必须有判别力实证，不能只靠人工跑一次。
 *
 * 三段：
 * A. `resolveLiveHost` 纯函数面（环境注入，不依赖本机真机环境）；
 * B. doctor CLI 契约（帮助/未知参数/坏靶子——三态退出码不得混用）；
 * C. doctor 端到端（本机存在 `.inspect-host/npm-*` 真实树时实跑；缺席 = 可见 skip）。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeLiveHost, LIVE_HOST_KINDS, resolveLiveHost } from '../lib/host-abi/live-host.js'

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
const DOCTOR = join(ROOT_DIR, 'scripts', 'host-doctor.mjs')

let failures = 0
let passed = 0
let skipped = 0
const check = (label, condition, detail) => {
  if (condition) { passed++; console.log(`  ok  ${label}`) }
  else {
    failures++
    console.error(`FAIL  ${label}${detail === undefined ? '' : ` :: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`)
  }
}
const skip = (label) => { skipped++; console.log(`  skip ${label}`) }

const runDoctor = (args, extraEnv = {}) => {
  const result = spawnSync(process.execPath, [DOCTOR, ...args], {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    timeout: 10 * 60 * 1000,
    env: { ...process.env, ...extraEnv },
    windowsHide: true,
  })
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
}

console.log('ARCH-009 live-host + host-doctor（运行宿主解析 × 三态退出码 × 端到端判定）:')

// ── A. resolveLiveHost 纯函数面 ─────────────────────────────────────────────
{
  check('live-host: 形态词汇 = directory/asar/unknown（三态封闭集）', JSON.stringify(LIVE_HOST_KINDS) === JSON.stringify(['directory', 'asar', 'unknown']))
  const unknown = resolveLiveHost({})
  check('live-host: DSH_INSTALL_DIR 未设置 → unknown + readable=false + 原因可读',
    unknown.kind === 'unknown' && unknown.readable === false && unknown.reason.includes('DSH_INSTALL_DIR'), unknown)

  const winAsar = resolveLiveHost({ DSH_INSTALL_DIR: 'D:\\app\\dsh\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh' })
  check('live-host: Windows 桌面 asar 路径 → kind=asar + 不可遍历（不猜版本）',
    winAsar.kind === 'asar' && winAsar.readable === false && winAsar.version === 'unknown', winAsar)
  const posixAsar = resolveLiveHost({ DSH_INSTALL_DIR: '/opt/dsh/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh' })
  check('live-host: POSIX 桌面 asar 路径 → kind=asar（分隔符无关）', posixAsar.kind === 'asar', posixAsar)
  check('live-host: scope 目录 = installDir 的父目录（asar 形态同样成立）',
    winAsar.scopeRoot === 'D:\\app\\dsh\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai', winAsar.scopeRoot)
  // ARCH-010 CI 首跑实测：跨格式路径必须同判（POSIX 上 `path.dirname` 对 Windows 路径
  // 返回 `.` → 断言假红）。两个方向都锁：POSIX 路径在 Windows 上、Windows 路径在 POSIX 上。
  check('live-host: scope 解析分隔符无关（POSIX 形态 asar 路径的父目录）',
    posixAsar.scopeRoot === '/opt/dsh/resources/app.asar/dsh/node_modules/@deepseek-ai', posixAsar.scopeRoot)
  check('live-host: scope 解析分隔符无关（Windows 形态 asar 路径的父目录，任意平台同值）',
    resolveLiveHost({ DSH_INSTALL_DIR: 'D:\\app\\dsh\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh' }).scopeRoot
      === 'D:\\app\\dsh\\resources\\app.asar\\dsh\\node_modules\\@deepseek-ai')

  // 合成真实目录树（不依赖本机安装）：可读 / 不可读两形态。
  const sandbox = mkdtempSync(join(tmpdir(), 'dsh-live-host-'))
  try {
    const readableRoot = join(sandbox, 'readable', 'node_modules', '@deepseek-ai')
    mkdirSync(join(readableRoot, 'dsh-api-remotes', 'lib'), { recursive: true })
    writeFileSync(join(readableRoot, 'dsh-api-remotes', 'lib', 'client.js'), '// fixture\n')
    mkdirSync(join(readableRoot, 'dsh'), { recursive: true })
    writeFileSync(join(readableRoot, 'dsh', 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '9.9.9-rc.1' }))
    const readable = resolveLiveHost({ DSH_INSTALL_DIR: join(readableRoot, 'dsh') })
    check('live-host: 真实目录 + dsh-api-remotes 在位 → directory/readable=true + 版本实读',
      readable.kind === 'directory' && readable.readable === true && readable.version === '9.9.9-rc.1', readable)

    const bareRoot = join(sandbox, 'bare', 'node_modules', '@deepseek-ai')
    mkdirSync(join(bareRoot, 'dsh'), { recursive: true })
    writeFileSync(join(bareRoot, 'dsh', 'package.json'), '{not json')
    const bare = resolveLiveHost({ DSH_INSTALL_DIR: join(bareRoot, 'dsh') })
    check('live-host: scope 缺 dsh-api-remotes → readable=false + 原因点名（不抛）',
      bare.kind === 'directory' && bare.readable === false && bare.reason.includes('dsh-api-remotes'), bare)
    check('live-host: package.json 坏 JSON → version=unknown（降级不抛，不拿基线顶替）', bare.version === 'unknown', bare.version)
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }

  check('live-host: describeLiveHost 三态各给可读摘要',
    describeLiveHost(unknown).includes('不可判定')
    && describeLiveHost(winAsar).includes('asar')
    && describeLiveHost({ kind: 'directory', version: '1.2.3', scopeRoot: '/x', readable: true }).includes('1.2.3'))
}

// ── B. doctor CLI 契约（三态退出码：0 兼容 / 1 需适配 / 2 不可判定）───────────
{
  const help = runDoctor(['--help'])
  check('doctor CLI: --help → exit 0 + usage（含三种退出码语义）',
    help.status === 0 && help.stdout.includes('usage:') && help.stdout.includes('--host-source'), { status: help.status })
  const unknownFlag = runDoctor(['--nope'])
  check('doctor CLI: 未知参数 → exit 2（不可判定，不静默忽略）', unknownFlag.status === 2 && unknownFlag.stderr.includes('未知参数'), { status: unknownFlag.status })
  const missingValue = runDoctor(['--host-source'])
  check('doctor CLI: --host-source 缺值 → exit 2', missingValue.status === 2 && missingValue.stderr.includes('需要一个目录参数'), { status: missingValue.status })

  const sandbox = mkdtempSync(join(tmpdir(), 'dsh-doctor-bad-'))
  try {
    const badSource = runDoctor(['--host-source', sandbox])
    check('doctor CLI: --host-source 指向非 scope 目录 → exit 2 + 点名缺 dsh-api-remotes（不产出假结论）',
      badSource.status === 2 && badSource.stderr.includes('dsh-api-remotes'), { status: badSource.status, stderr: badSource.stderr.slice(0, 200) })
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
}

// ── C. 端到端（本机真实树；缺席 = 可见 skip）────────────────────────────────
{
  const candidates = [
    { label: 'npm 0.2.2-rc.1', root: join(ROOT_DIR, '.inspect-host', 'npm-0.2.2-rc.1', 'node_modules', '@deepseek-ai') },
    // ARCH-012 更正标签：`.inspect-host/live-host` 自 ARCH-010 起是 0.3.0-rc.2 的抽取产物
    // （旧标签「desktop asar 0.2.2-rc.5」是过期文案，路径与断言本身不受影响）。
    { label: 'desktop asar 0.3.0-rc.2（抽取布局）', root: join(ROOT_DIR, '.inspect-host', 'live-host', 'node_modules', '@deepseek-ai') },
    // ARCH-012：现网运行宿主 0.4.0-rc.1 的抽取树 + 完整 npm 树（含 .d.ts；bundled 树类型锚不可验）。
    { label: 'desktop asar 0.4.0-rc.1（抽取布局，当前运行宿主）', root: join(ROOT_DIR, '.inspect-host', 'live-host-0.4.0-rc.1', 'node_modules', '@deepseek-ai') },
    { label: 'npm 0.4.0-rc.1（完整树）', root: join(ROOT_DIR, '.inspect-host', 'npm-full-0.4.0-rc.1', 'node_modules', '@deepseek-ai') },
  ]
  const available = candidates.filter((candidate) => existsSync(join(candidate.root, 'dsh-api-remotes', 'lib', 'client.js')))
  if (available.length === 0) {
    skip('doctor 端到端: 本机无 .inspect-host 真实宿主树（本地取证产物，不入仓）→ 仅 CLI 契约面覆盖')
  }
  for (const candidate of available) {
    const run = runDoctor(['--host-source', candidate.root, '--json'])
    let payload = null
    try { payload = JSON.parse(run.stdout) } catch { /* 下方断言点名 */ }
    check(`doctor 端到端（${candidate.label}）: --json 输出单 JSON 且字段完备`,
      payload !== null && typeof payload.verdict === 'string' && typeof payload.hostVersion === 'string'
      && payload.counts !== undefined && payload.contract !== undefined && Array.isArray(payload.nextActions),
      payload === null ? run.stdout.slice(0, 200) : Object.keys(payload))
    check(`doctor 端到端（${candidate.label}）: 退出码与 verdict 一致（0↔compatible / 1↔needs-adaptation）`,
      payload !== null && ((payload.verdict === 'compatible' && run.status === 0) || (payload.verdict === 'needs-adaptation' && run.status === 1)),
      { status: run.status, verdict: payload?.verdict })
    check(`doctor 端到端（${candidate.label}）: verdict 与探针/契约双证据一致（compatible ⇔ must=0 且契约 exit 0）`,
      payload !== null && (payload.verdict === 'compatible') === (payload.counts.must === 0 && payload.contract.exitCode === 0),
      payload === null ? null : { must: payload.counts.must, contract: payload.contract.exitCode, verdict: payload.verdict })
    check(`doctor 端到端（${candidate.label}）: 宿主版本实读（非 unknown）`, payload !== null && payload.hostVersion !== 'unknown', payload?.hostVersion)
  }
}

const summary = `ALL HOST DOCTOR TESTS ${failures === 0 ? 'PASSED' : 'FAILED'} (${passed} assertions${skipped > 0 ? `, ${skipped} skipped` : ''})`
if (failures === 0) { console.log(`\n${summary}`); process.exit(0) }
console.error(`\n${failures} FAILURE(S) (${passed} passed${skipped > 0 ? `, ${skipped} skipped` : ''})`)
process.exit(1)
