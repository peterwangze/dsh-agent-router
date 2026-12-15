# ARCH-009 宿主 0.2.2-rc.5 兼容性核验与兼容性设计四轴优化

> 触发：用户 2026-11-19「dsh 又升级了，先检查是否存在兼容性问题，我们需要针对插件的兼容性设计进行系统性的分析并进行优化」
> 四轴 = ① 减少宿主依赖 ② 必需接口/字段依赖解耦、单独维护 ③ 依赖严格校验与看护 ④ 依赖边界可调测性（早发现 + 低代价适配）
> 前置：ARCH-004（host-abi 分层）/ ARCH-005（版本协商）/ ARCH-006（基线刷新）/ ARCH-007（四轴第一轮 + 分发形态维）

## 1. 范围与方法

**范围**：插件 `dsh-agent-router@0.8.2` × 运行宿主 `@deepseek-ai/dsh 0.2.2-rc.5`（桌面 asar 分发）。
**方法**（全部机器取证，零推测）：

| 步 | 手段 | 产物 |
|---|---|---|
| 1 | 读运行宿主 `package.json`（`DSH_INSTALL_DIR` 实读） | 版本 = `0.2.2-rc.5`（基线档案 primary 仍为 `0.2.2-rc.1`） |
| 2 | `scripts/host-asar-extract.mjs` 抽取 `app.asar` 全 scope | 338 包 / 10,155 文件 / 867 unpacked / 321,176,934 B |
| 3 | `scripts/host-radar-probe.mjs --matrix` 四类 diff | 锚 miss 0 / 位置漂移 2 / 事件 +1 / schema 面 1 差异 / 包表 9 代差 |
| 4 | `tests/host-contract.mjs`（`DSH_HOST_SOURCE` 指向 rc.5 树） | 修复前 **7 FAIL**（6 假红 + 1 布局误判）→ 修复后 **156 pass / 0 fail** |
| 5 | `node tests/run-all.mjs`（默认门控） | 修复前 25/25 绿——但靶子是 **0.2.1-rc.2**，非运行宿主（假绿） |
| 6 | `scripts/host-doctor.mjs`（本批新增，一条命令） | 结论 `compatible`（宿主 0.2.2-rc.5） |

**关键前提**：抽取器在第一步就失败——`asar 头长度自相矛盾（payloadSize=5671400 ≠ jsonLen+8=5671397）`。
即「升级 SOP 第①步」在 rc.5 上直接断链（详见 D1），后续所有核验都依赖先修它。

## 2. 运行宿主实测（0.2.2-rc.1 → 0.2.2-rc.5）

### 2.1 分发体形态变化

| 项 | 0.2.2-rc.1（ARCH-007 实测） | 0.2.2-rc.5（本批实测） | 性质 |
|---|---|---|---|
| `app.asar` 大小 | 213,202,918 B | 209,083,008 B | 中性 |
| scope 包数 | 331 | 338 | 中性 |
| asar 头 `payloadSize` | `jsonLen + 8`（pad=0） | `jsonLen + 11`（pad=3） | **构建器对齐变化**（D1） |
| `dsh-api-remotes/lib/client.js` 排版 | 28,329 行（多行，` = `） | **3 行（压缩，`=`）** | **构建产物排版变化**（D2） |
| 整树 `.d.ts` | 0（bundled 形态） | 0（同） | 中性 |

### 2.2 契约面差异（四类）

| 类 | 结论 | 证据 |
|---|---|---|
| 形状锚（包×文件×符号） | **零 miss**；2 处位置漂移（`selectModel` → `commands.js`、`modelSelection` 投影 → `dsh-agent/lib/types/model-selection.js`） | ARCH-007 D4 候选落点组已承接，非位移 |
| 转发事件白名单 | 宿主 **+1**：`web/providers-changed`（第 31 项）；镜像 30 项**全部仍在** | `dsh-api-remotes/lib/types/remote-events.js` 实读 |
| wire schema 顶层字段 | 6 面全部可解析；5 面**逐字相同**；`credentials.describe` **+`masked`**（additive） | 两代树逐面实读对照 |
| 包表版本 | 9 项 `0.2.2-rc.5 ≠ 0.2.2-rc.1`（同代际补丁级预发布推进） | 包表实读 |

### 2.3 运行时面

插件在本会话内**正在运行**（`route_agent` 工具可用 = 宿主装载门放行 + `apply()` 装配成功 + RPC 面可用）。
`engines.dsh` 声明 `>=0.2.2-rc.1 <0.2.3-0` 对 `0.2.2-rc.5` 成立（includePrerelease 语义），装载门无阻断。

## 3. 兼容性结论

**分级：additive-only（无 breaking）**。

| 面 | 判定 | 动作 |
|---|---|---|
| 宿主装载 / 插件装配 / RPC / 工具注册 | 兼容 | 无 |
| 形状锚（6 类宿主符号） | 兼容（2 处内部布局漂移已由候选组承接） | 无 |
| 转发事件镜像 | additive（宿主 +1，插件未消费） | 无需改码；如后续消费须登记镜像 |
| wire schema | additive（`credentials.describe.masked`，插件 `frozen.consumed` 仅 `configured`） | 无需改码 |
| 包表版本 | 同代际补丁推进 | 已登记为 0.2.2 代**实测构建**（`verified` 集合），协商态 `matched` |

**结论一句话**：rc.5 对插件**无破坏性变更**；本批暴露的 7 个红灯**全部是插件自身判据层的缺陷**（D1–D5），不是宿主契约断裂。

## 4. 缺陷清单（本批判据层缺陷）

### D1 asar 头部契约过度拟合（P1，阻断升级 SOP 第①步）

- **现象**：`host-asar-extract.mjs` 对 rc.5 归档直接 `exit 1`：`payloadSize=5671400 ≠ jsonLen+8=5671397`。
- **根因**：判据 `payloadSize === jsonLen + 8` 把「写入器对齐填充恒为 0」当成契约。asar 头真实契约是
  `payloadSize = 8 + jsonLen + pad`（pad = 对齐填充 0..7）；rc.5 实测 `jsonLen=5,671,389`、`payloadSize=5,671,400` ⇒ pad=3。
- **性质**：**过度拟合单一构建器输出**——合法归档被判「头损坏」，且失败点在整条升级链的最上游（抽取），
  后续探针/契约套件全部无靶子可打。
- **修复**：判据改为「区间 `pad ∈ [0,7]` + 填充区字节全零」——区间拦长度篡改（`-1` 即越界），零填充拦真实损坏；
  新增 `pad=3` 正向用例 + 「声明填充但填充区非零」负向用例（判别力双向）。

### D2 wire schema 锚点依赖构建排版（P1，6 面假红）

- **现象**：契约套件对 rc.5 报 6 条 `FAIL … 顶层字段 === 白名单（）`（字段集为空）；探针同时报 6 面
  `schema symbol not found` → 矩阵「必须改 7」。
- **根因**：两侧各有一份手抄实现，判据都是「**行内**含 `<符号>$schema = `」——依赖宿主构建产物的
  **排版**（换行 + 赋值号前恰一个空格）。rc.5 的 `client.js` 被压缩为 3 行且赋值号前无空格
  （`const _deepseek_ai_dsh_llm_llm_listProviders_result$schema=()=>…`），6 面全部解析为空块。
- **实测反证**：两代树逐面实读字段集**逐字相同**（仅 `credentials.describe` +`masked`）——契约面零变化，
  红灯纯属判据脆弱。
- **修复**：定位判据改为「符号**后缀** `<方法名>_result$schema` + 可选空白 + `=`」（后缀由方法名派生 = 稳定契约；
  包路径前缀与排版 = 构建内部细节），并抽成单点 `lib/host-abi/wire-schema.js`，契约套件与探针共用
  （此前两份实现，同一处宿主变化同时打穿两侧）。

### D3 门控靶子不含运行宿主（P1，假绿）

- **现象**：`node tests/run-all.mjs` 全绿（25/25），但靶子解析落到 `npm-global` 的 **0.2.1-rc.2**，
  而运行宿主是 **0.2.2-rc.5**——门控绿与「用户实际在跑的那份宿主」无关。
- **根因**：靶子候选序 = `DSH_HOST_SOURCE > DSH_HOST_PACKAGES > npm 全局树 > _npx 缓存`，**不含运行宿主**；
  桌面 asar 不可遍历时无任何提示（只有一行 `版本一致性告警` 藏在 skip 里）。
- **性质**：RISK-003「宿主演进静默」的**观测盲区**——最需要预警的场景恰好是门控看不见的场景。
- **修复**：① 新增 `lib/host-abi/live-host.js`（运行宿主解析单点：directory / asar / unknown 三态）；
  ② 运行宿主进入候选序（仅次于显式覆盖，可读时优先于 npm 全局树）；
  ③ asar 不可遍历时**显式 note**「靶子 ≠ 运行宿主」+ 点名 doctor 命令（P8：不静默降级）。

### D4 探针与契约套件事件分桶语义相反（P2，人读面不可信）

- **现象**：同一份 rc.5 树，探针把「宿主新增事件」判 **必须改**、把「宿主除名事件」判 **建议改**；
  契约套件恰好相反（7a 断言 `镜像 ⊆ 宿主`，除名即红；新增只打印增量 note）。
- **根因**：两处独立维护的**分类策略**（数据已单点，策略未单点）。
- **修复**：按消费面风险统一——宿主新增 = additive → 建议改；宿主除名 = 镜像死项（若插件订阅则静默失效）→ 必须改。
  探针 `policy` 串同步声明「与契约套件 7a 同语义」。

### D5 additive schema 字段恒红（P2，维护成本）

- **现象**：`credentials.describe` 新增 `masked` 后，逐字相等判据（`deepEqual(fields, expected)`）恒红；
  ARCH-006 已为同类变更（`llm.listConfigurableProviders` 6→9）扩张过一次白名单。
- **根因**：判据语义是「宿主 schema 快照 == 冻结白名单」，把**宿主纯增量**当破坏。
- **修复**：三向判定（`classifyWireSchemaFields`）——白名单字段**全部在场**为绿（收缩即红），
  宿主新增字段为 additive + 可见 note（与 7a 事件「镜像 ⊆ 宿主 + 打印增量」同构）。
  消费面契约语义由 `frozen.consumed` / S5 动态扫描继续锁定（未放宽）。

## 5. 四轴差距分析

| 轴 | 本批前状态（ARCH-004/005/007 成果） | rc.5 暴露的差距 | 本批动作 |
|---|---|---|---|
| ① 减少宿主依赖 | 36 条依赖账本（package/ctx-service/fiber-face/client-package）+ 13 peer 声明 + 8 optional | 判据层把**宿主构建排版**当成依赖（D2）；把**宿主纯增量**当成破坏（D5）——依赖面比真实消费面宽 | 判据改后缀/区间/三向；依赖面回到「消费什么才要求什么」 |
| ② 必需依赖解耦、单独维护 | `lib/host-abi/` 11 域 + 桶聚合；事件镜像/基线档案/声明表各有单点 | **同一算法两份手抄**（wire schema 读取：契约套件 + 探针）；**同一策略两套语义**（事件分桶：D4） | 新增 `wire-schema.js`（算法单点，两侧共用）；事件分桶语义对齐；`live-host.js`（运行宿主解析单点） |
| ③ 严格校验与看护 | host-contract 169 断言 + 雷达四类 diff + 账本机器锁 + 锚点候选组 | 校验**不含「靶子是不是运行宿主」**（D3）；锚点仍依赖排版（D2）；抽取器头部判据过度拟合（D1） | 运行宿主进候选序 + 显式 note；后缀锚 + 区间判据；新增 2 套件（`host-wire-schema` 27 断言 / `host-doctor` 21 断言） |
| ④ 依赖边界可调测性 | 雷达 `--matrix` 升级成本矩阵 + 四类 diff + 3 个 gate 脚本 | 无「一条命令从『宿主升级了』到『结论 + 适配清单』」的入口；抽取→探针→契约三步靠人记（SOP 文档） | 新增 `scripts/host-doctor.mjs`：检测 → 抽取（可解析布局 + 指纹复用）→ 探针 → 契约 → 三态判定 + 适配清单 |

## 6. 本批落地

| 件 | 类型 | 说明 |
|---|---|---|
| `scripts/host-asar-extract.mjs` | 修 | 头部判据改区间 + 填充零校验（D1） |
| `lib/host-abi/wire-schema.js` | 新 | wire schema 读取单点：`resolveWireSchemaBlock` / `topLevelFieldsOf` / `classifyWireSchemaFields`（D2/D5） |
| `lib/host-abi/live-host.js` | 新 | 运行宿主解析单点：`resolveLiveHost` / `describeLiveHost`（D3） |
| `lib/host-abi/index.js` | 改 | 桶聚合收录两新域 |
| `scripts/host-radar-probe.mjs` | 改 | schema 维改用单点算法；事件分桶语义对齐（D4） |
| `scripts/host-doctor.mjs` | 新 | 一条命令核验运行宿主（轴④） |
| `tests/host-contract.mjs` | 改 | 7b 改用单点 + 三向判定；运行宿主进候选序 + 「靶子 ≠ 运行宿主」note；S8/S8b 传递依赖不可解析的**布局/取证范围**判据（精确到「scope 内存在 = 布局」「scope 外 = 取证范围」「scope 内缺失 = 红」） |
| `tests/host-distribution.mjs` | 改 | 抽取器新判据的正/负用例（pad=3 正向、填充非零负向） |
| `tests/host-wire-schema.mjs` | 新 | 27 断言：排版无关 × 不误命中 × 三向判定 × 判别力变异 × 真实树交叉核验 |
| `tests/host-doctor.mjs` | 新 | 21 断言：live-host 纯函数面 × doctor CLI 三态退出码 × 端到端（本机真实树，缺席可见 skip） |
| `lib/host-abi/version.js` | 改 | 档案项新增 `verified` 实测构建集合 + `verifiedBuildsOf`；`baselineEntryOf` 改按集合判定（同代补丁实测后只追加一项，不新开代际） |
| `tests/host-version-snapshot.mjs` | 改 | 权威档案镜像 `verified`；新增 4 条断言（形态 / 声明并集覆盖 / 代际段接纳 / README 末列） |
| `tests/host-abi-health.mjs` | 改 | §R2-a 双表锁解析器支持数组字段；新增 4 条判别断言（非代表构建 matched / 集合外同代 unknown / 旧形态回落 / 空档案） |
| `README.md` | 改 | 兼容矩阵新增「已实测构建（`verified`）」末列 + 协商态语义说明 + 维护规则（同代补丁只追加 `verified`，不新开代际） |

## 7. 零回退基线

| 靶 | 结果 |
|---|---|
| `node tests/run-all.mjs`（默认靶 = npm-global 0.2.1-rc.2） | **ALL 27 SUITES + 4 RUNNER MODULES PASSED (48.2s) #SKIP 6** |
| `DSH_HOST_SOURCE=.inspect-host/host-asar-0.2.2-rc.5 node tests/host-contract.mjs` | **156 passed / 0 failed / 9 skipped**（修复前 7 FAIL） |
| `DSH_HOST_SOURCE=.inspect-host/npm-0.2.2-rc.1/... node tests/host-contract.mjs` | **169 passed / 0 failed / 3 skipped**（零回退） |
| `DSH_BASELINE=0.2.0 node tests/host-contract.mjs` | **154 passed / 0 failed / 7 skipped**（分代矩阵零回退） |
| `node scripts/host-doctor.mjs`（运行宿主 rc.5） | **compatible**（必须改 0 / 建议改 13 / 无需改 2） |
| `node scripts/host-doctor.mjs --host-source .inspect-host/npm-0.2.2-rc.1/...` | **compatible**（必须改 0 / 建议改 0 / 无需改 7） |
| `node tests/host-version-snapshot.mjs`（`verified` 登记后） | **104 断言全绿**（新增 4 条：形态 / 声明并集覆盖 / 代际段接纳 / README 末列） |
| `node tests/host-abi-health.mjs`（`verified` 登记后） | **247 断言全绿**（新增 4 条判别：非代表构建 matched / 集合外同代 unknown / 旧形态回落 / 空档案） |
| `hostCapabilityProfile`（rc.5 版本组合 + 面全绿） | **matched**（baselineId `0.2.2`）——登记前为 `compatible-unknown` |

## 8. 残余风险与后续

- **R-1（已闭环，用户裁决「登记新的版本兼容范围」）**：运行宿主 `0.2.2-rc.5` 已实测兼容并登记——
  `HOST_BASELINE_REGISTRY` 的 0.2.2 代新增 `verified: ['0.2.2-rc.1', '0.2.2-rc.5']`，协商态
  `hostCapabilityProfile` 对 rc.5 返回 `matched`（此前为 `compatible-unknown` 黄态）。登记形态
  刻意选「同代追加实测构建」而非「新开代际」：新开代际会要求追加声明区间段，把同代补丁误升为
  新代际；同时**不按 `major.minor` 放行**——集合外同代构建（如 `0.2.2-rc.999`）仍为
  `compatible-unknown`，因为同代补丁也可能断契约（本批 rc.5 正是「同代但判据层被打穿」的样本）。
- **R-2（观察）**：`web/providers-changed` 为宿主新增转发事件，插件未消费 ⇒ 无需动作；
  若后续要做「provider 变更即刷新目录」，必须先登记镜像（运行时 `$on` 白名单外即拒绝）。
- **R-3（观察）**：`credentials.describe.masked` 目前未被消费；若要做「凭据脱敏展示」，
  消费面须同步 `frozen.consumed` 与 S5 动态扫描。
- **R-4（工具面）**：doctor 的抽取产物落 `.inspect-host/live-host/`（gitignore），按归档 `size+mtime` 指纹复用；
  宿主升级后指纹变化自动重抽，无需人工清理。
- **R-5（口径）**：`host-doctor` 的「compatible」= 契约套件绿 + 探针零「必须改」；
  它**不替代**门控 `node tests/run-all.mjs`（静态守卫不依赖宿主，BR-03），两者回答不同问题。
