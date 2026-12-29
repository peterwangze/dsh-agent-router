# ARCH-012｜宿主 0.4.0 兼容适配 + 版本续代（v0.10.0）

> 触发：2026-12-29 用户「又升级了，还是一样要求，兼容适配并发布版本」（DSH 升至 `0.4.0-rc.1`）。
> 定性：**跨 minor 的装载门声明面断代（P0，整层拒载）** —— ARCH-010 已声明的
> 「primary 开放到下一 minor、跨 minor 为硬边界」按预期触发；逐面审计后确认
> **消费面零断点**，无客户端/服务端 ABI 适配代码。
> 治理披露：本会话 skill 目录仍无 `software-project-governance`（AGENTS.md 首步），
> 按降级路径以普通任务执行并在本文件/证据日志如实留痕，**不宣称独立治理审查通过**。

## 1. 结论摘要

| 维度 | 结论 |
|---|---|
| 装载 | 升级后 `cordis_inspect` Runtime.getVersion = `0.4.0-rc.1`；`engines.dsh` 四段并集止于 `<0.4.0-0` → `unmetRequirements` 判 `engines.dsh` 不满足，插件 bundle 被整层跳过（`plugin_manager list_plugins` 281 行中无 `include:router` / `include:tool-router`）。修法 = 第五段 `>=0.4.0-rc.1 <0.5.0-0` + 注册表 0.4.0 档案。 |
| 客户端 ABI | 按两棵 npm 完整树的 `typert.remote-client.d.ts` → `TypertRemoteMap` 统计：远程方法 **326 → 335**（净 +9；集合 diff = 移除 11 / 新增 20）。插件消费的 11 个方法全部在位（`models/catalog`、`llm/listProviders`、`llm/listConfigurableProviders`、`llm/discoverModels`、`settings/describe`、`settings/mutate`、`credentials/describe`、`credentials/set`、`credentials/unset`、`agentPresets/list`、`session/selectModel`）。移除的 11 个均未消费：`session/page`、`session/search`、`execHostOption/{clearSelection,setSelection,state}`、`forgePanel/{cancelWorktree,continueInProject,retryWorktree,stopCreation,worktreeBases,worktreeCleanup}`；新增 20 个（`agentPresets/label`、`session/resumeQueue`、`session/searchStream`、`execHostOption/{connect,createWorkspace,watchHosts}`、`worktreeUi/*` ×10、`userQuestions/{holdTimeout,watchTimeout}`、`workspace/{checkResources,updateEnvironment}`）同样未消费。**无需改码**。 |
| wire schema | 5 个稳定面的顶层字段全部在场；0.4.0 仅 additive：`models.catalog` +`auxiliarySlots` / +`auxiliaryAutomatic`，`credentials.describe` +`masked`。 |
| 服务端 ABI | 11 个 ctx service 提供点在位；11 个 `dsh-*` 包与 5 个 `dsh-*` import 符号（`defineTool` / `BlockAssembler` / `createUserMessage` / `createAssistantMessage` / `TypertRemoteService`）+ schemastery `z` 默认导出在位；插件订阅的 10 个 cordis 事件在位。**无需新增服务端适配代码**。 |
| 跨代移除面（未消费） | 方法面：`session/page`、`session/search`、`execHostOption/{clearSelection,setSelection,state}`、`forgePanel/{cancelWorktree,continueInProject,retryWorktree,stopCreation,worktreeBases,worktreeCleanup}`（`execHostOption` / `forgePanel` 命名空间仍在；前者新增 `connect`/`createWorkspace`/`watchHosts`，后者相关能力迁移到 `worktreeUi` ×10）；事件面：`agent/request-error` → `agent/request-finish`；`dsh-agent`：`AgentFactory.start(ownerCtx, request)` 新增并取代旧的 `createAgent` 服务方法路径（`AgentRegistry` 的 `create` / `resume` / `createFromData` 仍保留）、`agentCarrier` 移除；`dsh-subagent` 结构化输出符号移除；`dsh-tools` 新增 `getRegistration`；`dsh-system-prompt` 内部调整。**以上均不在本插件消费面**（代码级 grep 复核 + 类型签名 diff）。 |
| 既有缺陷（非本批引入） | `subagents` 服务在 0.4.0 仍只有 `startActivation(spec)`、无 `start(backend, spec)`（`dsh-subagent/lib/types/index.d.ts:115/125` 实读）→ **agent 类型路由仍不可用**，ARCH-011 跟踪（需产品决策：同步返回 vs 结果回投）。本批只把错误文案的代际枚举补上 0.4.0。 |

## 2. 事实基线（机器实读，2026-12-29）

- 运行宿主：`cordis_inspect` Runtime.getVersion = `0.4.0-rc.1`（HTTP GUI `http://127.0.0.1:59045` 的这份会话）。
- 桌面 asar：`D:\app\dsh\resources\app.asar` = 248,395,180 B，2026-12-27；抽取到 `.inspect-host/live-host-0.4.0-rc.1/node_modules/@deepseek-ai`：392 个包（`dsh-*` 全系 `0.4.0-rc.1`；`cordis 4.3.0` / `schemastery 3.21.0`）。
- 完整 npm 树（用于 `.d.ts` 类型锚核验）：`.inspect-host/npm-full-0.4.0-rc.1/node_modules/@deepseek-ai`（`npm install --prefix ... @deepseek-ai/dsh@0.4.0-rc.1`，391 包，含 `.d.ts`）；0.3.0 对照树 `.inspect-host/npm-full-0.3.0-rc.2`（388 包）。
- npm dist-tags：`latest = 0.4.0-rc.1`，`next = 0.4.0-rc.1`，`alpha = 0.4.0-alpha.3`。
- 修复前 `plugin_manager list_plugins`：281 行、无 router / tool-router 行（bundle skipped）；`list_bundles` 中 profile 的 bundles 仍含 `dsh-agent-router`（`link:` 工作树）但被装载门跳过。

## 3. 断点矩阵与修法

| 面 | 0.3.0 声明/实现 | 0.4.0-rc.1 | 影响 | 修法 | 守卫 |
|---|---|---|---|---|---|
| `engines.dsh` / 11 peer | 四段并集（0.3 primary → `<0.4.0-0`） | runtime `0.4.0-rc.1` 不在并集 | **整层拒载（P0）** | 追加第五段 `>=0.4.0-rc.1 <0.5.0-0`；注册表加 0.4.0、0.3.0 降 frozen（段收紧 `<0.3.1-0`） | 快照结构锁（118 断言）/ 正负例（0.4.0-rc.1 正例；0.3.1-rc.1、0.5.0* 负例）/ `host-contract` S3 / doctor |
| 客户端远程面 | 能力绑定表 `models.catalog`（0.3.0+）/ `session.modelCatalog`（≤0.2.2） | 11 个消费方法全在；新增 4 类方法未消费 | 无 | 不改码 | `host-contract` 175（npm 0.4.0）/ 162（asar 0.4.0）/ `host-wire-schema` 39 / doctor 0 must |
| wire schema | 候选符号组（`models_catalog_result` / `session_modelCatalog_result`） | 同符号；+3 additive 字段 | 无（`auxiliary*` 未消费即不登记） | 不改码；真树交叉核验加 0.4.0 两棵树 | `host-wire-schema` 39 / doctor suggest 5（npm）|
| 服务端 ctx/import/事件 | 11 ctx-service、11 包、5 符号、10 事件 | 全部仍在位 | 无 | 不改码（`lib/service.js` 仅文案补 `0.4.0`） | `host-abi-health` 257 / doctor `anchorMisses 0` |
| 锚点位置 | `selectModel` 锚 `agent.js:selectionFor(` 等 | `selectionFor` 移到 `commands.js`；`stateOf` 投影移到 `dsh-agent/lib/types/model-selection.js`；S9b 两锚注释行号后移 | 仅可见漂移 note（内容符号 fallback 命中） | 既有候选组/fallbackSymbol 覆盖，不改判据 | `host-contract` 位置漂移 note + 全绿 |
| subagents 委派 | 只有 `startActivation`（既有缺陷） | 仍只有 `startActivation` | agent 类型仍不可用 | 文案补 `0.4.0`；重写归 ARCH-011 | `routing-paths` C12a ×3 / `host-abi-health` |

## 4. 四轴落地（本批无新增宿主依赖）

| 轴 | 要求 | 本次落地 | 证据 |
|---|---|---|---|
| ① 尽量减少宿主依赖 | 不消费即不入镜像 | 0.4.0 新增的远程方法（`agentPresets/label`、`session/resumeQueue`、`session/searchStream`、`models/initializeDefaultModel` 等）、转发事件 `auxiliary-model/changed`、3 个 additive schema 字段一律不登记；依赖账本仍 36 条（13 package / 11 ctx-service / 9 fiber-face / 3 client-package） | `host-abi-health` 257；`host-contract` S3/S10 |
| ② 必需接口解耦单点 | 版本面单源 | 注册表唯一权威（`tests/host-version-snapshot.mjs`）+ `lib/host-abi/version.js` 运行面投影值级锁定；声明面 12 处（engines + 11 peer）、`host-packages.js` 11 条范围、锁文件 8 个 specifier 逐字同串 | 快照 118；`host-abi-health` R2-a；frozen install exit 0 |
| ③ 严格校验与看护 | 版本漂移必红、差异可观测 | 结构锁（段数 === 支持代际数、上下界按 status 推导）；正例覆盖每个 verified 构建、负例锁 `0.3.1-rc.1` / `0.5.0*`；契约/探针/雷达按靶子实读判代；doctor 两形态均 compatible | 快照 118；doctor npm 0/5、asar 0/7；契约 175/162 |
| ④ 边界可调测 | 新旧形态本地可造 | `DSH_BASELINE` 可选 0.4.0 / 0.3.0 / 0.2.x；本地两棵 0.4.0 树（打包态 bundled 无 `.d.ts` / npm 完整树含 `.d.ts`）+ 两棵 0.3.0 对照树；`DSH_HOST_SOURCE` 逐树实跑 | 契约 175（npm 0.4.0）/ 162（asar 0.4.0）/ 175（npm 0.3.0，`DSH_BASELINE=0.3.0`） |

## 5. 门宽策略：沿用 ARCH-010 决议，无新决议

本批**不改变** ARCH-010 的四条否决方案与分代上界策略，只是把它按既定规则再走一代：

- 0.4.0 primary 段开放到 `<0.5.0-0`（同 minor 后续 `0.4.x-rc` 可装载，协商态 `compatible-unknown` 黄徽章 + 一次性诊断）。
- 0.3.0 降 frozen 后段收紧到 `<0.3.1-0`（历史线不再演进）。**自觉代价**：若 0.3.1-rc.x 出现，0.3 代将被拒载——处置 = 升级插件；这是「frozen 封闭到下一 patch」策略的必然结果，已在 README/CHANGELOG 披露。
- 0.5.0* 成为新的跨 minor 负例（拒载）；0.4.0-rc.1 由负例转正例。

## 6. 零回退证据（本批实跑）

| 套件 | 结果 |
|---|---|
| `node tests/run-all.mjs` | **ALL 27 SUITES + 4 RUNNER MODULES PASSED**（`#SKIP 8`：host-contract×6 + smoke×2，均为既有环境性 skip） |
| `tests/host-version-snapshot.mjs` | 118 assertions 全绿（含 0.4.0-rc.1 正例、0.3.1-rc.1 / 0.5.0* 负例；段数 5/5 由注册表推导） |
| `tests/host-contract.mjs`（npm 完整 0.4.0 树） | 175 assertions / 2 skipped / 0 FAILURE |
| `tests/host-contract.mjs`（asar 抽取 0.4.0 树） | 162 assertions / 10 skipped / 0 FAILURE（bundled 无 `.d.ts`，类型锚记不可验） |
| `tests/host-contract.mjs`（npm 完整 0.3.0 树，`DSH_BASELINE=0.3.0`） | 175 assertions / 2 skipped / 0 FAILURE |
| `tests/host-abi-health.mjs` | 257 assertions |
| `tests/host-wire-schema.mjs` | 39 assertions（含 npm 0.2.2 / asar 0.2.2 / asar 0.3.0 / asar 0.4.0 / npm 0.4.0 五棵真树交叉核验） |
| `tests/host-radar.mjs` | 66 assertions |
| `tests/routing-paths.mjs` | 120/120 |
| `node scripts/host-doctor.mjs --host-source <npm 完整 0.4.0 树>` | **compatible**：必须改 0 / 建议改 5（2 additive 事件 + 3 additive 字段）/ 无需改 5；契约 exit 0；类型锚可验 |
| `node scripts/host-doctor.mjs --host-source <asar 抽取 0.4.0 树>` | **compatible**：必须改 0 / 建议改 7（= distribution 1 条「8 项类型锚不可验」+ anchor.unavailable 1 条「InputState 4 面不可验」+ event 2 + schema 3）/ 无需改 3；契约 exit 0 |

### 运行宿主重载验证（本批实跑）

发布前把工作树 manifest 就位后调用 `plugin_manager set_bundle(dsh-agent-router, enabled=true)`，返回 `changed: true / application: applied / warnings: []`；随后 `plugin_manager list_plugins` 总行数 **281 → 283**（新增 `include:router` / `include:tool-router`，后者 `enabled:true, fiberPhase:active`），且 `cordis_inspect` host `Tool.listTools` 输出中可见 `route_agent`（工具在运行宿主 `0.4.0-rc.1` 上注册）。**这是 0.4.0 下插件确实装载并运行的宿主侧证据**（P10-③ 的机器面）。

桌面 GUI 截图：窗口被用户最小化；用 CUA `window.show()`（Level 3，后台恢复）后 `getScreenshot()` 连续返回空白帧（sha 不变），尝试 `app.activate()` 被 Windows 拒绝（`FOREGROUND_DENIED`，未获得前台焦点），按 CUA 规范停止并已把窗口恢复最小化。故本轮 **GUI 显示层截图未取到**；如需该证据，请在窗口前台时复核 `设置 → Agent 路由` 健康行（应显示宿主版本 `0.4.0-rc.1` 与「实测基线 0.4.0」）。

> doctor 建议改项明细：npm 树 = `auxiliary-model/changed`、`web/providers-changed`（宿主转发事件、镜像未收录——未消费即不登记）、`models.catalog.auxiliarySlots`、`models.catalog.auxiliaryAutomatic`、`credentials.describe.masked`；asar 树另加「整树 0 个 `.d.ts` → 8 项类型锚不可验」与 InputState 4 面不可验两条分布形态项（报告 `summary`：`anchorMisses 0 / anchorPositionDrifts 2 / eventHostOnly 2 / eventMirrorOnly 0 / schemaFacesWithDiff 2 / packageMismatches 0 / packageAbsent 0`，`totalDiffs 4`（npm）/ `totalDiffs 4`（asar，未计不可验项））。

## 7. 残余风险与跟进

| 风险 | 等级 | 处置 |
|---|---|---|
| 0.5.x 跨 minor 仍需重验（门宽硬边界） | 中 | 升级 SOP + 雷达 dist-tags 告警；快照负例已锁 `0.5.0*` |
| 同 minor 未实测构建（如 `0.4.0-rc.2` / `0.4.1-rc.1`）会装载运行 | 中 | 协商三态 `compatible-unknown` 黄态 + 面级降级；README/CHANGELOG 已披露 |
| 0.3.0 降 frozen 后 `0.3.1-rc.x` 被拒载 | 低 | 策略必然结果；已在 CHANGELOG「破坏性变更」披露；升级插件即可 |
| **agent 类型路由仍不可用**（0.4.0 也只有 `startActivation`） | **高（既有缺陷）** | ARCH-010 已改精确成因 + 诊断；功能重写按 ARCH-011（需产品决策：同步返回 vs 结果回投） |
| `devDependencies` 仍锁 `^0.2.0-rc.2` 系 | 低 | 仅本地测试树（不随包分发）；运行宿主实读走 `DSH_HOST_SOURCE` / doctor；本批已用 0.4.0 npm 树实跑类型锚 |
| 未消费的 additive 面（`auxiliary-model/changed`、`web/providers-changed`、`masked`、`auxiliary*`） | 低 | 按最小依赖轴不登记；doctor 报 additive，不阻断 |
| 真机显示证据（P10-③） | 部分 | 宿主侧重载已实证（见 §8）：`plugin_manager set_bundle dsh-agent-router` 后 281→283 行、`route_agent` 在宿主 Tool.listTools 中；**GUI 截图未取到**：桌面窗口被最小化、CUA `window.show()` 恢复后 `getScreenshot()` 返回空白帧且 `app.activate()` 被 Windows 以 FOREGROUND_DENIED 拒绝（未获得前台焦点），窗口已恢复最小化。GUI 设置页渲染待用户在前台时复核（上一代 0.3.0 的截图仍可作为 UI 不回归参考） |

## 8. 变更清单（按提交边界）

- **声明面/注册表**：`package.json`（0.9.0→0.10.0；engines + 11 peer 第五段）、`pnpm-lock.yaml`（8 个 specifier）、`lib/host-abi/version.js`（0.4.0 primary / 0.3.0 frozen + 注释）、`lib/host-abi/host-packages.js`（11 条范围）。
- **看护**：`tests/host-version-snapshot.mjs`（注册表 + 范围 + 正负例）、`tests/host-wire-schema.mjs`（+2 真树）、`tests/host-doctor.mjs`（+2 候选 + 过期标签更正）。
- **文案/文档**：`lib/service.js`（agent 委派错误文案代际枚举）、`README.md`（矩阵/声明面/漂移形态/版本面/门控基线段）、`docs/cold-install-gate.md`、`CHANGELOG.md`（v0.10.0）、本文件、`.governance/plan-tracker.md`（ARCH-012 + REL-019）、`.governance/evidence-log.md`（EVD-29/30）。
