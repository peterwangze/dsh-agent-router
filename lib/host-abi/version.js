/**
 * ARCH-004 域 6（设计 §4.3 域 6 / §5.3，EVO-019 B1 批；B4 常量权威迁入）+
 * ARCH-005 R2 扩展（协商域，设计 §2-B 四维-b）：宿主版本遥测 + 宿主约定常量
 * 单点 + 运行面版本协商三态（hostCapabilityProfile + 基线档案表，见下方）。
 *
 * 版本面（完整实现）：hostVersionsOf 经 CJS require 解析宿主包（v0.7.0 起这 3 包
 * 声明在 peerDependencies、由宿主供给，禁入 dependencies——见 host-packages.js 文件头）
 * 子路径 ./package.json 实测放行）；读取失败 → 'unknown'（不阻断任何路径，
 * 只影响遥测完整性，§4.3 域 6 降级行为）。产出进 router/hostFaceDiagnostics
 * RPC（§5.3-3：报障一键导出即含宿主版本组合）。
 *
 * 常量面（EVO-022 B4 ①：P2-2 反向依赖边翻转收口）：HOST_ROUTE_* 四常量
 * 自持单点定义（权威源自 lib/host-route.js 迁入——B1 期 re-export 形态
 * 废除，host-route.js 反向从本域 import，依赖方向按 §4.2 图 消费者 → 桶
 * → 域，无循环 import）。
 *
 * 协商面（ARCH-005 R2）：hostCapabilityProfile 读宿主版本组合 × FaceHealth
 * 快照（faceHealthSnapshot 纯缓存读——本域 → health 边为 §4.2 允许向，同
 * events/client-remotes 等域先例）→ matched / compatible-unknown /
 * incompatible 三态 + unknown 一次性诊断事件；数据源基线档案表见下方单源
 * 声明。
 * @module dsh-agent-router/host-abi/version
 */
import { createRequire } from 'node:module'
import { faceHealthSnapshot, noteHostDiag } from './health.js'

/** 宿主 llm-pi-ai settings namespace（dsh-llm-pi-ai:2490 `name` 一手事实——ARCH-005 R0 实证漂移锚刷新；0.1.5 时代旧位 dsh-llm-pi-ai:2344）。 */
export const HOST_ROUTE_NS = 'llm-pi-ai'
/** 官方目录路由 provider id（pi-ai 内置目录，禁写 api 字段）。 */
export const HOST_ROUTE_PROVIDER = 'openai-codex'
/** 插件维护的宿主凭据 ref（正式命名规范）。 */
export const HOST_ROUTE_REF = 'DSH_ROUTER_OPENAI_CODEX'
/** 后台维护 tick 周期（毫秒；service.hostRouteTickMs 可注入覆盖，测试提速）。 */
export const HOST_ROUTE_TICK_MS = 30_000

// ── ARCH-005 R2：宿主基线档案表 + 运行面协商三态（设计 §2-B 四维-b）──────────

/**
 * 宿主基线档案表（运行面协商态的数据源，ARCH-005 R2；ARCH-009 起支持**同代多实测构建**）。
 *
 * **单源关系（P5 显式声明）**：权威源 = `tests/host-version-snapshot.mjs` 的
 * `HOST_BASELINE_REGISTRY`（宿主树实读登记处，刷新步骤见该文件头注释）；本表
 * 为其**运行面投影**（同形双表）。产品代码 import 该测试文件不可行——它是
 * 顶层执行套件（import 即全量跑测，断言失败时 process.exit(1) 会击穿宿主进程；
 * 依赖方向亦禁止 lib → tests）⇒ 沿用 F-J「双份常量机器锁定」纪律
 * （host-contract 的 HOST_VERSION_BASELINE 副本同款先例）：两侧值级相等由
 * `tests/host-abi-health.mjs` §R2-a 解析锁定断言机器看护——任一侧漂移
 * （宿主升级漏刷 / 单侧手滑改值）即红，禁静默分叉。
 *
 * 字段：
 * - `id`：代际 id（`major.minor.patch`）；
 * - `status`：`primary`（当前主基线，恰一）/ `frozen`（历史实测）；
 * - `dsh` / `dshPackages`：该代际**代表构建**的 CLI 包版本 / 全系 `dsh-*` 版本
 *   （声明面与 README 矩阵的锚值）；
 * - `cordis` / `schemastery`：平台包版本；
 * - `verified`（ARCH-009）：该代际**已实测的 `dsh-*` 构建集合**（含代表构建）。
 *   协商态 `matched` 按此集合判定——同代际补丁级预发布推进（如 `0.2.2-rc.1`
 *   → `0.2.2-rc.5`）实测兼容后只需追加一项，不必新开代际档案（新开代际会要求
 *   追加声明区间段，语义上把「同代补丁」误升为「新代际」）。缺省（未登记该字段）
 *   = 仅代表构建，向后兼容旧档案形态。
 *
 * ARCH-007（D2，2026-11-07 桌面宿主实读）：新增 0.2.2 代并升 primary——
 * 证据 = 运行中桌面宿主 `D:\app\dsh\resources\app.asar`（FileVersion
 * `0.2.2-rc.1`，2.13 亿字节）内的 `dsh/node_modules/@deepseek-ai` = 331 包、
 * 版本全为 `0.2.2-rc.1`，平台依赖 `cordis` 4.1.0 / `schemastery` 3.19.0；
 * 0.2.1 代（npm 全局树实读，0.2.1-rc.2）随之降档 frozen。0.2.2 桌面分发
 * 形态的客户端包**零 `.d.ts`**（`lib/types` 整目录不存在）——契约锚点不得
 * 依赖该产物（D3 另行处置，勿因本表登记而误判类型面可验）。
 *
 * ARCH-009（2026-11-19 桌面宿主实读）：0.2.2 代追加实测构建 `0.2.2-rc.5`
 * （`app.asar` 209,083,008 B / 338 包 / 全系 `0.2.2-rc.5` / cordis 4.1.0 /
 * schemastery 3.19.0）。核验结论 = **additive-only**（形状锚零 miss、转发事件
 * 宿主 +1、`credentials.describe` +`masked`、包表 9 项同代推进）；证据链见
 * `.governance/arch-009-compatibility-analysis.md` 与 `node scripts/host-doctor.mjs`。
 *
 * ARCH-010（2026-12-15 桌面宿主实读，0.3.0 代）：新增 0.3.0 档案并升 primary，
 * 0.2.2 降档 frozen。证据 = 运行中桌面宿主 `0.3.0-rc.2`（`cordis_inspect`
 * Runtime.getVersion 实测）+ `app.asar` 内 397 个 `@deepseek-ai/*` 包全系
 * `0.3.0-rc.2`、平台依赖 cordis 4.2.0 / schemastery 3.20.0。**本代是真实断代**：
 * `remote.session.modelCatalog` 移除、迁至 `remote.models.catalog`（结果是同形
 * schema）——按 ARCH-005 的分代判定必须新开档案，不能并入 0.2.2 的 `verified`。
 * 证据链见 `.governance/arch-010-host-0.3.0-compatibility.md` 与 `node scripts/host-doctor.mjs`。
 *
 * ARCH-012（2026-12-29 桌面宿主实读，0.4.0 代）：新增 0.4.0 档案并升 primary，
 * 0.3.0 降档 frozen（段上界随之由 frozen 规则收紧为 `<0.3.1-0`）。证据 = 运行中
 * 桌面宿主 `0.4.0-rc.1`（`cordis_inspect` Runtime.getVersion 实测）+ 桌面
 * `app.asar`（248,395,180 B）抽取 392 包全系 `0.4.0-rc.1`、cordis 4.3.0 /
 * schemastery 3.21.0。审计结论 = **minor 级演进、消费面零断点**（客户端远程
 * 能力落点与 wire 字段仍在；服务端 11 ctx-service / 11 dsh-* 包 / 5 import 符号
 * 全在位；跨代移除面本插件未消费）。证据链见
 * `.governance/arch-012-host-0.4.0-compatibility.md` 与 `node scripts/host-doctor.mjs`。
 */
export const HOST_BASELINE_REGISTRY = Object.freeze([
  Object.freeze({ id: '0.1.5', status: 'frozen', dsh: '0.1.5-rc.1', dshPackages: '0.1.5-rc.2', cordis: '4.0.2', schemastery: '3.18.2', verified: Object.freeze(['0.1.5-rc.2']) }),
  Object.freeze({ id: '0.2.0', status: 'frozen', dsh: '0.2.0-rc.2', dshPackages: '0.2.0-rc.2', cordis: '4.0.5', schemastery: '3.18.5', verified: Object.freeze(['0.2.0-rc.2']) }),
  Object.freeze({ id: '0.2.1', status: 'frozen', dsh: '0.2.1-rc.2', dshPackages: '0.2.1-rc.2', cordis: '4.0.5', schemastery: '3.18.5', verified: Object.freeze(['0.2.1-rc.2']) }),
  Object.freeze({ id: '0.2.2', status: 'frozen', dsh: '0.2.2-rc.1', dshPackages: '0.2.2-rc.1', cordis: '4.1.0', schemastery: '3.19.0', verified: Object.freeze(['0.2.2-rc.1', '0.2.2-rc.5']) }),
  Object.freeze({ id: '0.3.0', status: 'frozen', dsh: '0.3.0-rc.2', dshPackages: '0.3.0-rc.2', cordis: '4.2.0', schemastery: '3.20.0', verified: Object.freeze(['0.3.0-rc.2']) }),
  Object.freeze({ id: '0.4.0', status: 'primary', dsh: '0.4.0-rc.1', dshPackages: '0.4.0-rc.1', cordis: '4.3.0', schemastery: '3.21.0', verified: Object.freeze(['0.4.0-rc.1']) }),
])

/**
 * 档案项的已实测构建集合（缺省 = 仅代表构建，向后兼容未登记 `verified` 的旧档案）。
 * @param {{ dshPackages?: string, verified?: string[] }} entry
 * @returns {string[]}
 */
export function verifiedBuildsOf(entry) {
  const list = Array.isArray(entry?.verified) ? entry.verified.filter((version) => typeof version === 'string' && version !== '') : []
  if (list.length > 0) return list
  return typeof entry?.dshPackages === 'string' && entry.dshPackages !== '' ? [entry.dshPackages] : []
}

/** 协商三态合法词汇（§2-B 四维-b：matched / compatible-unknown / incompatible）。 */
export const HOST_CAPABILITY_STATES = ['matched', 'compatible-unknown', 'incompatible']

/** unknown 态已记一次性诊断事件的版本组合键集合（§7.1 去重：同组合只记一次）。
 *  作用域限定（返工 F-4）：模块级 Set 为**进程作用域**——宿主/插件重启后同一
 *  组合会各再记一条（每进程恰一条）；诊断环形 64 上限内无害，无跨进程去重
 *  语义，「只记一次」指单进程生命周期内。 */
const notedUnknownVersions = new Set()

/** 版本组合是否命中某档案项（三键全等 = 该项 `verified` 已实测构建集合内的同一构建；
 *  ARCH-009 起按集合判定——同代际补丁级推进实测后追加一项即可命中，不必新开代际）。 */
function baselineEntryOf(versions) {
  try {
    return HOST_BASELINE_REGISTRY.find((entry) => {
      const builds = verifiedBuildsOf(entry)
      return builds.includes(versions.llm) && builds.includes(versions.tools) && builds.includes(versions.typertProtocol)
    }) ?? null
  } catch { /* 版本对象形状异常 → 视为 ∉ 档案（fail-safe，不阻断） */ }
  return null
}

/**
 * 运行面版本协商三态（ARCH-005 R2，设计 §2-B 四维-b）。
 *
 * 判定序（精确语义）：① 任一关键面 state ≠ 'ok'（degraded/missing）→
 * `incompatible`——面先于版本，不把故障伪装成「只是没测过」（§7.2 unknown
 * 判据收紧；面级降级继续运行不自杀，ARCH-004 D2 语义延续）；② 版本组合 ∈
 * 基线档案表某档案项的 **`verified` 实测构建集合**（含 frozen 历史实测项；
 * 同代际补丁级推进实测后只需追加一项——ARCH-009）→ `matched`；③ ∉ 档案但面全绿 →
 * `compatible-unknown`——继续运行 + 健康徽章黄态「未实测宿主版本」提示 +
 * **一次性** `host-version-unknown` 诊断事件（noteHostDiag；同版本组合只记
 * 一次〔进程内——见 notedUnknownVersions 作用域限定〕，与既有诊断环形去重
 * 纪律一致——P8 可观测，禁无观测降级）。
 *
 * 两 regime 边界（§2-B）：本三态仅在 **gate-pass-unknown** regime 可达
 * （宿主版本落在声明范围内过装载门——ARCH-007 声明面为显式代际并集
 * `>=0.2.0-rc.2 <0.2.1-0 || >=0.2.1-rc.1 <0.2.2-0 || >=0.2.2-rc.1 <0.2.3-0
 * || >=0.3.0-rc.1 <0.3.1-0 || >=0.4.0-rc.1 <0.5.0-0`〔ARCH-010 起 frozen 代际
 * 封闭到下一 patch、primary 代际开放到下一 minor〕下的 0.4.1-rc.1 / 0.2.2 等）；
 * **gate-block** regime（跨 minor →
 * app-boot 装载门整层拒载）下插件零运行机会，三态/徽章/诊断事件均不可达——
 * 该 regime 的失效可观测性由宿主 skip 警告（stderr）+ 雷达/靶子告警（插件外
 * 通道，R4 批）承载。
 *
 * 纯读纪律（§7.1 探针三时机）：versions = hostVersionsOf()（静态 require 包
 * 表，零探测）；faces = faceHealthSnapshot()（纯缓存读，零 probe 调用）——
 * render/RPC 消费同一纯函数，绝不触发探测。测试可注入 { versions, faces }
 * 桩做判别（P10-④ 判别夹具同源）。
 *
 * @param {{ versions?: object, faces?: Array }} [options] - 可选桩注入（缺省实读）。
 * @returns {{ state: string, baselineId: string, versions: object, faces: Array }}
 *   state ∈ HOST_CAPABILITY_STATES；baselineId = 命中档案项 id（未命中为 ''）。
 */
export function hostCapabilityProfile(options = {}) {
  const versions = options && typeof options.versions === 'object' && options.versions !== null ? options.versions : hostVersionsOf()
  const faces = Array.isArray(options?.faces) ? options.faces : faceHealthSnapshot()
  const hasDegradedFace = faces.some((face) => face && face.state !== 'ok')
  const entry = baselineEntryOf(versions)
  let state
  if (hasDegradedFace) state = 'incompatible'
  else if (entry !== null) state = 'matched'
  else state = 'compatible-unknown'
  if (state === 'compatible-unknown') {
    const key = `${versions.llm}|${versions.tools}|${versions.typertProtocol}`
    if (!notedUnknownVersions.has(key)) {
      notedUnknownVersions.add(key)
      noteHostDiag({
        kind: 'host-version-unknown',
        code: 'versions-not-in-baseline-registry',
        detail: `llm=${versions.llm} tools=${versions.tools} typertProtocol=${versions.typertProtocol} faces-green`,
      })
    }
  }
  return { state, baselineId: entry !== null ? entry.id : '', versions, faces }
}

/** 经 createRequire 解析依赖包（host-abi 为 Node 侧模块，不经浏览器包）。 */
const requirePackage = createRequire(import.meta.url)

/**
 * 单包版本读取（降级单点）：require('<name>/package.json').version；任何
 * 失败（包缺失/exports 封锁/形状异常）→ 'unknown'。
 * @returns {string} 版本号或 'unknown'。
 */
export function packageVersionOf(name) {
  try {
    const pkg = requirePackage(`${String(name)}/package.json`)
    const version = pkg && typeof pkg.version === 'string' && pkg.version ? pkg.version : ''
    return version || 'unknown'
  } catch { /* 版本读取失败 → 'unknown'（不阻断，遥测完整性降级） */ }
  return 'unknown'
}

/**
 * 宿主版本组合（RPC router/hostFaceDiagnostics 的 hostVersions 面）。
 * 三键 = 插件直接 import 的宿主协议包（D1-6 保留面；v0.7.0 起为 peerDependencies）。
 */
export function hostVersionsOf() {
  return {
    llm: packageVersionOf('@deepseek-ai/dsh-llm'),
    tools: packageVersionOf('@deepseek-ai/dsh-tools'),
    typertProtocol: packageVersionOf('@deepseek-ai/dsh-typert-protocol'),
  }
}
