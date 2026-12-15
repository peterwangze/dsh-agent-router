/**
 * ARCH-009 轴②③：宿主 wire schema 声明面的**唯一读取实现**（纯函数域，零宿主 import）。
 *
 * 为什么需要单点（P5）：同一段「在宿主 `dsh-api-remotes/lib/client.js` 里定位
 * `<方法名>_result$schema` 定义块并取顶层字段」的算法此前有**两份手抄实现**——
 * `tests/host-contract.mjs` 的 S7 7b 与 `scripts/host-radar-probe.mjs` 的 schema 维。
 * 两份都按「行内含 `<符号>$schema = `」定位，于是同一处宿主构建变化（0.2.2-rc.5
 * 桌面 asar 的 client.js 被压缩为 3 行、赋值号前无空格）同时打穿两个通道：契约套件
 * 6 面假红 + 探针 6 面误报「必须改」。单点化后两侧共用同一判据，结论不可能再分叉。
 *
 * 依赖纪律（与 host-abi 其余域一致）：本域**不 import 任何宿主包**、不 import 其它
 * 域、无模块级可变状态——探测在任何宿主代际下都不会自身崩栈。
 *
 * 判据边界（关键，勿"简化"回行匹配）：
 * - 符号**后缀** `<方法名>_result$schema` 由 RPC 方法名派生 = 稳定契约面；
 * - 包路径前缀（`_deepseek_ai_dsh_llm_` 等）与源码排版（换行/空格/压缩）是宿主
 *   构建内部细节 = 不稳定，不得作为定位依据；
 * - `let X$schema$value;` 声明行无赋值号，故 `\$schema\s*=\s*` 不会误命中它。
 * @module dsh-agent-router/host-abi/wire-schema
 */

/** 定义块窗口上限（字符）：覆盖 `() => X ??= zod.z.object({…})` 的完整字面量。 */
export const WIRE_SCHEMA_BLOCK_WINDOW = 8000

/**
 * 在宿主源码原文中定位一个 wire schema 定义块。
 *
 * @param {string} source 宿主 `lib/client.js` 原文（可为压缩单行）。
 * @param {string} schemaName 形如 `llm_listProviders_result`（面键去点 + `_result`）。
 * @param {{ window?: number }} [options] 窗口上限覆盖（缺省 {@link WIRE_SCHEMA_BLOCK_WINDOW}）。
 * @returns {string|null} 从符号命中处起、定长窗口内的源码片段；符号缺席 → null
 *   （调用方据此判「不可读面」，不得当成空字段集静默通过）。
 */
export function resolveWireSchemaBlock(source, schemaName, options = {}) {
  if (typeof source !== 'string' || source === '' || typeof schemaName !== 'string' || schemaName === '') return null
  const window = Number.isInteger(options?.window) && options.window > 0 ? options.window : WIRE_SCHEMA_BLOCK_WINDOW
  const escaped = schemaName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = new RegExp(`${escaped}\\$schema\\s*=\\s*`).exec(source)
  if (match === null) return null
  return source.slice(match.index, match.index + window)
}

/**
 * 面 → **命中的**宿主声明符号（ARCH-010 轴②：换落点能力面的候选组解析单点）。
 *
 * 为什么需要它：0.3.0 把模型目录从 `session.modelCatalog` 迁到 `models.catalog`，
 * 结果 schema 逐字段不变、只有**符号名变了**。若调用方按「面键去点 + `_result`」
 * 单点派生符号，同一份面在两代宿主上会得出相反结论（一侧「必须改」、一侧绿）——
 * 探针与契约套件此前各写一份派生逻辑，正是 D2 型假红的复发面。
 *
 * 约定：`spec.expectSymbol` 是**候选组**（面键派生的单符号仅在其缺省时兜底）；
 * 候选序 = 优先级，首个可解析者胜。全 miss 时返回 `block: null` + `tried`，由
 * 调用方判「不可读面 = 必须改」（P8：不得退化成空字段集静默通过）。
 *
 * @param {string} source 宿主 `lib/client.js` 原文。
 * @param {string} face 面键（如 `models.catalog`）。
 * @param {{expectSymbol?: string[]}} [spec] WIRE_SCHEMA_WHITELIST 条目（取 expectSymbol）。
 * @returns {{ symbol: string, block: string|null, tried: string[] }} `symbol` = 命中符号；
 *   全 miss 时为首个候选（用于错误信息定位）。
 */
export function resolveWireSchemaFace(source, face, spec = {}) {
  const declared = Array.isArray(spec?.expectSymbol) && spec.expectSymbol.length > 0
    ? spec.expectSymbol.map((name) => `${name}_result`)
    : [`${String(face).replace('.', '_')}_result`]
  for (const symbol of declared) {
    const block = resolveWireSchemaBlock(source, symbol)
    if (block !== null) return { symbol, block, tried: declared }
  }
  return { symbol: declared[0], block: null, tried: declared }
}

/**
 * 取定义块里**第一层**对象的顶层字段名（序按宿主声明序，去重）。
 *
 * 只认 `depth === 1` 的 `"key":`——嵌套对象/数组里的键不计入（顶层字段面判据）。
 * 括号配平遇到首个 `{` 起算，`depth` 归零即止（不吞后续 schema）。字符串按
 * **任意深度**整体跳过（含 `\"` 转义）——否则 `"pattern": "^\\{"` 这类值里的
 * 花括号会把深度算歪（旧实现只在 depth 1 跳字符串，属同族隐患）。
 *
 * @param {string} block {@link resolveWireSchemaBlock} 的产物。
 * @returns {string[]} 顶层字段名；无对象字面量 → 空数组。
 */
export function topLevelFieldsOf(block) {
  if (typeof block !== 'string' || block === '') return []
  const start = block.indexOf('{')
  if (start < 0) return []
  const out = []
  let depth = 0
  for (let index = start; index < block.length; index++) {
    const char = block[index]
    if (char === '"') {
      let end = index + 1
      while (end < block.length && block[end] !== '"') end += block[end] === '\\' ? 2 : 1
      if (end >= block.length) break
      if (depth === 1 && end > index + 1 && /^\s*:/.test(block.slice(end + 1))) out.push(block.slice(index + 1, end))
      index = end
      continue
    }
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) break
    }
  }
  return [...new Set(out)]
}

/**
 * 白名单字段集 × 宿主实读字段集的**三向判定**（消费面契约语义）。
 *
 * - `removed`：白名单要求、宿主已无 → 消费面断裂（调用方判红）；
 * - `added`：宿主新增、白名单未登记 → additive（调用方判绿 + 可见 note，
 *   与转发事件「镜像 ⊆ 宿主 + 打印增量」同构）；
 * - 两者皆空 = 零差异。
 *
 * 为什么不是 `deepEqual`：宿主纯增量时（0.2.2-rc.5 实例 = `credentials.describe`
 * 新增 `masked`）逐字相等判据恒红，每次都要改白名单才能恢复门控——与「低代价
 * 适配」互斥；而字段**收缩**才是真断裂，必须红。
 *
 * @param {string[]} expected 白名单字段（契约要求）。
 * @param {string[]} actual 宿主实读顶层字段。
 * @returns {{ removed: string[], added: string[], ok: boolean }}
 */
export function classifyWireSchemaFields(expected, actual) {
  const want = Array.isArray(expected) ? expected : []
  const have = Array.isArray(actual) ? actual : []
  const removed = want.filter((field) => !have.includes(field))
  const added = have.filter((field) => !want.includes(field))
  return { removed, added, ok: removed.length === 0 }
}
