# ARCH-010｜宿主 0.3.0 兼容修复 + 依赖四轴收口（v0.9.0）

> 触发：2026-12-15 用户报障「DSH 升级到 `0.3.0-rc.2` 后本插件在 GUI 显示未运行 + 红色不兼容」。
> 定性：**装载门声明面断代（P0，整层拒载）** + **一处客户端远程面落点迁移（P1，能力面）**；
> 其余 36 条宿主依赖齐备，无契约断裂。
> 治理披露：本会话 `software-project-governance` skill 不可加载（会话 skill 目录无此项），
> 按 AGENTS.md 降级为普通任务执行；仓内阶段/决策记录仍按既有习惯留痕，**不宣称独立治理审查通过**。

## 1. 结论摘要

| 维度 | 结论 |
|---|---|
| 装载 | 修复前 `engines.dsh` 三段并集止于 `<0.2.3-0` → 宿主编译门 `evaluatePluginCompatibility` 整层拒载（stderr `skipping profile bundle`）。修复后四段并集把 `>=0.3.0-rc.1 <0.4.0-0` 纳入并提交。
| 客户端 ABI | 0.3.0 把模型目录从 `remote.session.modelCatalog()` 迁到 `remote.models.catalog()`；`remote.session` 同时移除 5 个方法（`modelCatalog` / `initializeDefaultModel` / `canOpenWorkspacePath` / `openWorkspacePath` / `workspacePathApplications`）。本插件**只消费 `modelCatalog`**，且旧调用点在 0.3.0 会静默拿不到 `remote.session` 面（方法缺失 → 形状漂移）。修复 = 能力候选绑定（首选 `models.catalog`，兜底 `session.modelCatalog`）。
| 服务端 ABI | 36 条宿主依赖账本（13 package / 11 ctx-service / 9 fiber-face / 3 client-package）**逐条实测在位**；5 个 import 符号（`defineTool` / `BlockAssembler` / `createUserMessage` / `createAssistantMessage` / `TypertRemoteService` / schemastery default）两代同形；`cordis.patch.yml` 零宿主模块引用。**无需新增服务端适配代码**。
| 新增能力面（additive） | `remote.agentPresets` +`composed`；宿主 `modelDirectories` 自身 inject +`remote.models`/`remote.subagents`；转发事件 +`web/providers-changed`；`credentials.describe` +`masked`（0.2.2-rc.5 已吸收）。均**不消费**，按最小依赖轴不入镜像。
| 发现的既有缺陷 | `subagents.start('spawn', …)` 在 **0.2.2 与 0.3.0 均不存在**（宿主只有激活模型 `startActivation`）。即 agent 类型路由在两代宿主都不可用，**非本次升级引入**；本次仅把「服务不可用」误报改为精确成因 + 诊断事件，功能重写单独立项（ARCH-011）。

## 2. 事实基线（机器实读，2026-12-15）

- 运行宿主：`cordis_inspect` Runtime.getVersion = `0.3.0-rc.2`；桌面 asar 分发，抽取树 `.inspect-host/live-host`（397 个 `@deepseek-ai/*`）。
- 版本：`dsh` / `dsh-llm` / `dsh-tools` / `dsh-typert-protocol` / `dsh-agent` / `dsh-session` / `dsh-attachment` / `dsh-credentials` / `dsh-agent-default-model` / `dsh-subagent` / `dsh-settings` / `dsh-api-remotes` / `dsh-api-settings-controller` = `0.3.0-rc.2`；`cordis 4.2.0`；`schemastery 3.20.0`。
- 旧树：`.inspect-host/host-asar-0.2.2-rc.5`（338 包，`0.2.2-rc.5`）。
- 客户端面实读（`dsh-api-remotes/lib/types/remote-events.js` + 各 provider）：`remote.session` 方法 25→20；`remote.agentPresets` 3→4；转发事件 30→31（+`web/providers-changed`）。

## 3. 断点矩阵与修法

| 面 | 0.2.2-rc.5 | 0.3.0-rc.2 | 插件影响 | 修法 | 守卫 |
|---|---|---|---|---|---|
| `engines.dsh` / 11 peer | 三段并集 | — | **整层拒载（P0）** | 四段并集 + primary 代际开放到下一 minor | `host-version-snapshot` 结构锁/正负例；`host-contract` S3；`host-doctor` |
| 模型目录远程面 | `remote.session.modelCatalog` | `remote.models.catalog` | 目录读取降级为 `host-face-shape` | `CLIENT_REMOTE_CAPABILITIES` 候选绑定 + `resolveRemoteBinding`/`probeRemoteCapability` 单点 | `host-contract` S1c（双形状 + 双缺 tried）；`host-abi-health` B2（0.3.0 臂 + 双缺信封）；`client-render`（浏览器镜像 0.3.0 臂） |
| wire schema 符号 | `session_modelCatalog_result` | `models_catalog_result` | 探针/契约按旧符号判「不可读面」 | `resolveWireSchemaFace(source, face, spec)` 候选符号组单点 | `host-wire-schema` ⑥ 解析单点 6 例 + ⑦ 真树交叉核验（含 0.3.0 树） |
| 雷达合成夹具 | 旧符号 | — | 夹具与当前宿主形态脱节（不失败但是假形态） | 夹具改 `models_catalog_result` | `host-radar`（S7 7a 高代冻结靶子筛选逻辑随 0.2.2 降档 frozen 同步修正） |
| subagents 委派 | 无 `start` | 无 `start` | agent 类型抛「服务不可用」（成因误导） | `subagentSpawnApiOf` 能力判别 + 精确错误 + `capability-missing` 诊断 | `routing-paths` C12a（三用例）+ `host-abi-health` 单元三态 |

## 4. 四轴落地

| 轴 | 要求 | 本次落地 | 证据 |
|---|---|---|---|
| ① 尽量减少宿主依赖 | 不消费即不入镜像 | 新增 `remote.agentPresets.composed`、`web/providers-changed`、`credentials.describe.masked` 一律不登记；`remote.models` **不进** `inject`/`FIBER_INJECT`（0.2.x 无该命名空间，静态声明 = 装载期缺面） | `client-render` ARCH-010 静态 inject 断言；`host-contract` S3/S10 |
| ② 必需接口解耦、单点维护 | 落点变化只改一张表 | `CLIENT_REMOTE_CAPABILITIES`（能力 → 候选落点表）+ `resolveRemoteBinding`/`probeRemoteCapability`；wire schema 走 `resolveWireSchemaFace`；健康快照把能力面并入同一列表 | `host-abi-health`（表基线 equality + 绑定三态 + 健康 detail）；`host-contract` S1c/S5/S7 |
| ③ 严格校验与看护 | 缺面/缺方法/落点漂移都必须可判 | `tried` 失败清单进错误消息与诊断；`host-face-missing` 不再吞「方法不存在」；`subagentSpawnApiOf` 区分「服务缺失」与「方法缺失」 | `host-abi-health` 254→257；`routing-paths` 120/120 |
| ④ 边界可调测 | 两代形状都能在本地造 | 合成树/桩 ctx 同时提供 0.3.0 与 0.2.x 形状；注册表 `verified` 集合 + `DSH_BASELINE` 参数化；`host-doctor` 一条命令核验运行宿主 | `host-doctor` = compatible；契约两代树 175 / 162 断言；快照 111 |

## 5. 门宽策略决议（本轮实质决策）

**决议**：段宽按档案项 `status` 分代——**frozen 封闭到下一 patch**（`<M.m.(p+1)-0`），**primary 开放到下一 minor**（`<M.(m+1).0-0`，0.3 段 = `>=0.3.0-rc.1 <0.4.0-0`）。

**为什么**：0.2.x 时代每遇宿主 `-rc.N` 就必须发版续段，是「升级即失效」的直接来源（本批故障亦然）。同 minor 内的既有证据表明宿主补丁/预发布**可能**改契约（`0.2.2-rc.5`），因此安全网不能是「拒载」而应是**运行期能力判定**：同 minor 未实测构建照常装载，但协商态落 `compatible-unknown`（黄徽章 + 一次性 `host-version-unknown` 诊断），面级降级精确到面。

**否决的替代方案**：
1. **单区间 `>=0.3.0-rc.1 <0.4.0-0`** —— stock semver 下预发布门控只接纳同 `major.minor.patch` 的 `-rc`，会把 0.2.x 用户全部拒装；且丢失「哪一代实测过」的档案语义。
2. **上界全开 `<1.0.0-0`** —— 跨 minor 断契约（本次即 minor 级断点）会静默放行，违背 P9。
3. **只信 `peerDependencies`** —— 宿主装载门在 `engines.dsh` 存在时**忽略 peer**，两套范围分叉必然失配（D5 先例）。
4. **按 `verified` 集合放行（等于冻结到实测构建）** —— 每次宿主 `-rc` 都要发版，正是要消除的痛点；且用户无法自行升级插件前就先失效。

**代价与兜底**：同 minor 未实测构建会装载并运行（未验证组合），兜底 = 协商三态黄态 + 面级降级 + `hostFaceDiagnostics` + doctor/雷达双通道。

## 6. 零回退证据（本批实跑）

| 套件 | 结果 |
|---|---|
| `node tests/run-all.mjs` | **ALL 27 SUITES + 4 RUNNER MODULES PASSED**（40.3s，`#SKIP 8`：host-contract×6 + smoke×2，均为既有环境性 skip） |
| `tests/host-version-snapshot.mjs` | 111 assertions 全绿（含 `0.3.0` 正例、`0.4.0*` 三类负例、段数与上下界由档案项/status 推导） |
| `tests/host-contract.mjs`（0.3.0 树） | 175 assertions（5 skip） |
| `tests/host-contract.mjs`（0.2.2-rc.5 树） | 162 assertions（11 skip：扁平 scope 布局所致，可见 skip） |
| `tests/host-abi-health.mjs` | 257 assertions |
| `tests/host-wire-schema.mjs` / `host-radar.mjs` | 35 / 66 assertions |
| `node scripts/host-doctor.mjs`（0.3.0 树） | **compatible**（必须改 0 · 建议改 4 = 类型锚不可验 + additive 增量） |

### 真机显示证据（P10-③）

2026-12-16 07:5x 桌面端实拍（运行宿主 `0.3.0-rc.2`，插件为 `link:` 工作树，版本 `0.9.0`）：
`设置 → Agent 路由` 页正常渲染，健康行绿字「宿主面正常 · 宿主版本: dsh-llm 0.3.0-rc.2 ·
dsh-tools 0.3.0-rc.2 · typert-protocol 0.3.0-rc.2 · 实测基线 0.3.0」，总开关勾选，
四张分类卡（预设 Agent 6 / 专业 Agent 2 / 多模态账号 9·0 / 统计 2014 调用·11 失败）齐全。
截图：[`evidence-arch-010-agent-router-0.3.0.png`](evidence-arch-010-agent-router-0.3.0.png)。
宿主侧交叉证据：`plugin_manager list_plugins` 中 `include:router`（`dsh-agent-router`）与
`include:tool-router`（`dsh-agent-router/tool`）均 `enabled: true` / `fiberPhase: active`；
本会话工具集含 `route_agent`。

## 7. 残余风险与跟进

| 风险 | 等级 | 处置 |
|---|---|---|
| 0.4.x 跨 minor 仍需重验（门宽硬边界） | 中 | 升级 SOP 第 4 步 + 雷达 dist-tags 告警；`host-version-snapshot` 负例已锁 `0.4.0*` |
| 同 minor 未实测构建（如 `0.3.0-rc.3`）会装载运行 | 中 | 协商三态 `compatible-unknown` 黄态 + 面级降级；README 已如实披露 |
| `devDependencies` 仍锁 `@deepseek-ai/dsh-{llm,tools,typert-protocol}@^0.2.0-rc.2` | 低 | 仅本地测试树（不随包分发）；运行宿主实读走 `DSH_HOST_SOURCE`/doctor。升级需联网改锁文件，独立批次 |
| **agent 类型路由不可用**（两代宿主均无 `subagents.start`） | **高（既有缺陷）** | 本批已改精确成因 + 诊断；功能按宿主激活模型（`startActivation` + `delivery`）重写另立 ARCH-011（需产品决策：同步返回 vs 结果回投） |
| `web/providers-changed` 未消费 | 低 | 按最小依赖轴不登记；doctor 报 additive |

## 8. 变更清单（按提交边界）

- **门（gate）**：`package.json`（engines + 11 peer 四段并集）、`lib/host-abi/version.js`（0.3.0 档案 + 上界策略注释）、`tests/host-version-snapshot.mjs`（注册表 + 代际上界推导 + 正负例）、`lib/host-abi/host-packages.js`（范围并集 + 头注释）。
- **目录（catalog/ABI）**：`lib/host-abi/client-remotes.js`（能力表 + 绑定解析 + 健康面）、`lib/client.js` + `tests/served-client.js`（镜像同源）、`lib/host-abi/wire-schema.js`（`resolveWireSchemaFace`）、`scripts/host-radar-probe.mjs`。
- **看护（guards）**：`tests/host-contract.mjs`、`tests/host-abi-health.mjs`、`tests/host-wire-schema.mjs`、`tests/host-radar.mjs`、`tests/client-render.mjs`、`tests/routing-paths.mjs`、`lib/host-abi/ctx-services.js`（`subagentSpawnApiOf`）、`lib/service.js`（精确成因）、`lib/host-abi/dependency-ledger.js`（证据文本与真实宿主面一致）。
- **文档（docs）**：`README.md`（§5 矩阵 + 声明面/漂移形态/维护规则）、`docs/cold-install-gate.md`（并集与负例）、本文件、`CHANGELOG.md`（v0.9.0）、`.governance/plan-tracker.md`。
