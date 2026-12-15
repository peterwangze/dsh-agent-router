#!/usr/bin/env node
/**
 * ARCH-009 轴④：**一条命令核验运行宿主**（升级后「第一时间发现 + 低代价适配」的入口）。
 *
 * 为什么需要它（本批实测的两个断点）：
 * 1. 升级 SOP 第①步（抽取）在 0.2.2-rc.5 桌面 asar 上直接失败——抽取器把「头部对齐
 *    填充恒为 0」当成契约（实测 pad=3），合法归档被判「头损坏」；
 * 2. 门控 `node tests/run-all.mjs` 的宿主靶子不含**运行宿主**——桌面用户跑门控时
 *    靶子落到机器上恰好存在的旧树（本机实测 0.2.1-rc.2 vs 运行 0.2.2-rc.5），
 *    门控绿而与运行宿主无关。
 *
 * 本脚本把「检测 → 抽取 → 探针 → 契约套件 → 判定」串成一条命令，输出可执行的
 * 适配清单。它**不替代**门控：门控仍是 `node tests/run-all.mjs`（静态守卫不依赖
 * 宿主，BR-03）；本脚本回答的是「用户正在跑的这一份宿主，插件兼容吗」。
 *
 * 用法：
 *   node scripts/host-doctor.mjs                 # 自动检测运行宿主（桌面 asar 会先抽取）
 *   node scripts/host-doctor.mjs --host-source <scope 目录>   # 显式靶子（跳过检测/抽取）
 *   node scripts/host-doctor.mjs --refresh       # 忽略已有抽取产物，重新抽取
 *   node scripts/host-doctor.mjs --json          # 机器可读结论（stdout 单 JSON）
 *
 * 退出码（三态，禁混用）：0 = 兼容（契约套件绿 + 探针零「必须改」）；
 * 1 = 需适配（有必须改项或契约套件红）；2 = 不可判定（检测/抽取/工具自身故障）。
 *
 * 抽取布局（关键）：产物落在 `<out>/node_modules/@deepseek-ai/<包>`——这既是
 * `--host-source` 可直接消费的 scope 目录，又让宿主包之间的**传递依赖可解析**
 * （`dsh-session-format-v3-to-v4 → @deepseek-ai/dsh-session-format-v2-to-v3`），
 * 故 S8/S8b 的运行时导入面在 doctor 下是真跑而不是 skip。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describeLiveHost, resolveLiveHost } from '../lib/host-abi/live-host.js'

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(SCRIPT_DIR, '..')
const EXTRACTOR = join(SCRIPT_DIR, 'host-asar-extract.mjs')
const PROBE = join(SCRIPT_DIR, 'host-radar-probe.mjs')
const CONTRACT = join(REPO_ROOT, 'tests', 'host-contract.mjs')
const INSPECT_ROOT = join(REPO_ROOT, '.inspect-host')

/**
 * 核验所需最小包集（探针抽样 6 包 + 契约套件读取面 + 声明表 13 包 + v4 导入面）。
 * 缺包不静默：探针的 packageTable 会记 `absent`（建议改），契约套件按面记 skip/红。
 */
const REQUIRED_PACKAGES = Object.freeze([
  'dsh',
  'cordis',
  'schemastery',
  'dsh-api-remotes',
  'dsh-api-session-controller',
  'dsh-llm',
  'dsh-tools',
  'dsh-typert-protocol',
  'dsh-agent',
  'dsh-client-ui-model-selection',
  'dsh-client-ui-conversation',
  'dsh-client-ui-settings',
  'dsh-client-locale',
  'dsh-session-format-v3-to-v4',
  'dsh-session-format-v2-to-v3',
  'dsh-session-format',
  'dsh-session-persistence-jsonl',
])

const USAGE = `usage: node scripts/host-doctor.mjs [--host-source <scope 目录>] [--refresh] [--json]

  --host-source  显式靶子（@deepseek-ai scope 目录）；省略则自动检测运行宿主
  --refresh      忽略已有抽取产物，重新抽取
  --json         stdout 输出单 JSON 结论（人读面走 stderr）
  --help         本帮助`

const parseArgs = (argv) => {
  const opts = { hostSource: undefined, refresh: false, json: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === '--host-source') {
      const value = argv[++index]
      if (value === undefined || value.startsWith('--')) die('--host-source 需要一个目录参数')
      opts.hostSource = value
    } else if (arg === '--refresh') opts.refresh = true
    else if (arg === '--json') opts.json = true
    else if (arg === '--help' || arg === '-h') { console.log(USAGE); process.exit(0) } else die(`未知参数 ${arg}\n${USAGE}`)
  }
  return opts
}

function die(message) {
  console.error(`host-doctor: FAIL  ${message}`)
  process.exit(2)
}

const opts = parseArgs(process.argv.slice(2))
/** 人读面（--json 时走 stderr，保持 stdout 单 JSON）。 */
const say = (message) => { (opts.json ? console.error : console.log)(message) }

const run = (command, args, extraEnv = {}) => {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 10 * 60 * 1000,
    env: { ...process.env, ...extraEnv },
    windowsHide: true,
  })
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error ?? null,
  }
}

const readVersionOf = (scopeRoot) => {
  try {
    return JSON.parse(readFileSync(join(scopeRoot, 'dsh', 'package.json'), 'utf8')).version ?? 'unknown'
  } catch { return 'unknown' }
}

// ── ① 靶子解析（显式 > 运行宿主；asar 需抽取）───────────────────────────────
const live = resolveLiveHost()
say(`host-doctor: ${describeLiveHost(live)}`)

let scopeRoot = null
let targetOrigin = ''
let extracted = false
if (opts.hostSource !== undefined) {
  scopeRoot = resolve(opts.hostSource)
  targetOrigin = '--host-source'
  if (!existsSync(join(scopeRoot, 'dsh-api-remotes', 'lib', 'client.js'))) {
    die(`--host-source 指向的目录不是可用的 @deepseek-ai scope 目录（缺 dsh-api-remotes/lib/client.js）：${scopeRoot}`)
  }
} else if (live.kind === 'directory' && live.readable) {
  scopeRoot = live.scopeRoot
  targetOrigin = `live-host(${live.version})`
} else if (live.kind === 'asar') {
  // 抽取到「可解析布局」：<out>/node_modules/@deepseek-ai/<包>。目录名固定 + 归档指纹
  // 标记（size+mtime）——同一份归档复用同一产物，宿主升级后指纹变化自动重抽。
  const archive = live.installDir.slice(0, live.installDir.search(/[\\/]app\.asar(?:[\\/]|$)/i))
  const archivePath = join(archive, 'app.asar')
  if (!existsSync(archivePath)) die(`asar 归档不存在：${archivePath}（DSH_INSTALL_DIR=${live.installDir}）`)
  const outRoot = join(INSPECT_ROOT, 'live-host')
  scopeRoot = join(outRoot, 'node_modules', '@deepseek-ai')
  targetOrigin = 'live-host(asar)'
  const markerPath = join(outRoot, '.doctor.json')
  const archiveStat = statSync(archivePath)
  const fingerprint = `${archiveStat.size}:${Math.round(archiveStat.mtimeMs)}`
  let marker = null
  try { marker = JSON.parse(readFileSync(markerPath, 'utf8')) } catch { /* 无标记 → 视为需抽取 */ }
  const reusable = !opts.refresh && marker?.fingerprint === fingerprint && existsSync(join(scopeRoot, 'dsh-api-remotes', 'lib', 'client.js'))
  if (opts.refresh && existsSync(outRoot)) {
    rmSync(outRoot, { recursive: true, force: true })
    say(`host-doctor: --refresh → 已清理旧抽取产物 ${outRoot}`)
  }
  if (reusable) {
    say(`host-doctor: 复用已有抽取产物 ${scopeRoot}（归档指纹未变；--refresh 可强制重抽）`)
  } else {
    // 包清单从归档头实读（--list），只排除体积巨大的二进制套件——**不维护手写包表**
    // （手写表会随宿主演进腐烂：v4 迁移链 v3-to-v4 → v2-to-v3 → v1-to-v2 缺一环，
    //  S8/S8b 的运行时导入面就退化成 skip）。
    const listing = run(process.execPath, [EXTRACTOR, '--archive', archivePath, '--prefix', 'dsh/node_modules/@deepseek-ai', '--list'])
    let packages = null
    if (listing.status === 0) {
      try {
        packages = JSON.parse(listing.stdout).packages
          .map((entry) => entry.package)
          .filter((name) => !/^libreoffice/i.test(name))
      } catch { /* 落到下面的兜底清单 */ }
    }
    const selected = Array.isArray(packages) && packages.length > 0 ? packages : [...REQUIRED_PACKAGES]
    say(`host-doctor: 运行宿主在 asar 归档内 → 抽取 ${selected.length} 包到 ${scopeRoot}`)
    const extraction = run(process.execPath, [
      EXTRACTOR,
      '--archive', archivePath,
      '--prefix', 'dsh/node_modules/@deepseek-ai',
      '--out', scopeRoot,
      '--packages', selected.join(','),
    ])
    if (extraction.status !== 0) {
      die(`抽取失败（exit ${extraction.status}）——抽取器自身故障，不是兼容性结论：\n${(extraction.stderr || extraction.stdout).trim().slice(-2000)}`)
    }
    extracted = true
    writeFileSync(markerPath, JSON.stringify({ archive: archivePath, fingerprint, extractedAt: new Date().toISOString(), packages: selected.length }, null, 2))
    say(`host-doctor: 抽取完成（${scopeRoot}）`)
  }
} else {
  die(`无法确定运行宿主（${live.reason}）——请显式给 --host-source <@deepseek-ai scope 目录>`)
}

const hostVersion = readVersionOf(scopeRoot)
say(`host-doctor: 靶子 = ${scopeRoot}（来源 ${targetOrigin}；宿主版本 ${hostVersion}）`)

// ── ② 探针（四类 diff + 升级代价矩阵）───────────────────────────────────────
const reportPath = join(INSPECT_ROOT, 'host-doctor-report.json')
const probe = run(process.execPath, [PROBE, '--host-source', scopeRoot, '--distribution', 'auto', '--matrix', '--out', reportPath])
if (probe.status !== 0) {
  die(`探针执行失败（exit ${probe.status}）——工具自身故障，不是兼容性结论：\n${(probe.stderr || probe.stdout).trim().slice(-2000)}`)
}
let report = null
try { report = JSON.parse(readFileSync(reportPath, 'utf8')) } catch (error) {
  die(`探针报告不可解析（${reportPath}）：${error.message}`)
}
const must = report.matrix?.must ?? []
const suggest = report.matrix?.suggest ?? []
const none = report.matrix?.none ?? []
say(`host-doctor: 探针 → 必须改 ${must.length} · 建议改 ${suggest.length} · 无需改 ${none.length}（分发形态 ${report.distribution?.detected ?? '?'} / 类型锚 ${report.distribution?.typeAnchors ?? '?'}）`)

// ── ③ 契约套件（宿主面判据；靶子显式指向本次核验树）────────────────────────
const contract = run(process.execPath, [CONTRACT], { DSH_HOST_SOURCE: scopeRoot })
const contractLines = `${contract.stdout}\n${contract.stderr}`.split(/\r?\n/)
const contractFails = contractLines.filter((line) => line.startsWith('FAIL'))
const contractSummary = contractLines.filter((line) => /ALL HOST CONTRACT|FAILURE\(S\)/.test(line)).pop() ?? ''
say(`host-doctor: 契约套件 → exit ${contract.status}${contractSummary ? ` · ${contractSummary.trim()}` : ''}`)
for (const line of contractFails) say(`      ${line}`)

// ── ④ 判定（三态；退出码禁混用）─────────────────────────────────────────────
const compatible = contract.status === 0 && must.length === 0
const verdict = compatible ? 'compatible' : 'needs-adaptation'
const nextActions = []
if (must.length > 0) {
  nextActions.push(`按探针「必须改」清单逐项适配（${must.length} 项）：node scripts/host-radar-probe.mjs --host-source "${scopeRoot}" --matrix`)
}
if (contract.status !== 0) {
  nextActions.push(`按契约套件 FAIL 行逐项适配（${contractFails.length} 项）：DSH_HOST_SOURCE="${scopeRoot}" node tests/host-contract.mjs`)
}
if (compatible && suggest.length > 0) {
  nextActions.push(`建议改 ${suggest.length} 项属 additive / 分发形态不可验，不阻断（逐项见报告 matrix.suggest；如需冻结快照随基线登记）`)
}
if (compatible) nextActions.push('回归门控：node tests/run-all.mjs（静态守卫不依赖宿主）')

say('')
say(`host-doctor: 结论 = ${verdict}（宿主 ${hostVersion} / 靶子来源 ${targetOrigin}${extracted ? ' / 本次新抽取' : ''}）`)
for (const action of nextActions) say(`  → ${action}`)

if (opts.json) {
  console.log(JSON.stringify({
    verdict,
    hostVersion,
    targetOrigin,
    scopeRoot,
    extracted,
    distribution: report.distribution ?? null,
    counts: { must: must.length, suggest: suggest.length, none: none.length },
    must,
    suggest,
    contract: { exitCode: contract.status, failures: contractFails, summary: contractSummary.trim() },
    nextActions,
  }, null, 2))
}
process.exit(compatible ? 0 : 1)
