/**
 * ARCH-009 轴②③④：宿主 wire schema 读取单点（`lib/host-abi/wire-schema.js`）的回归网。
 *
 * 为什么需要独立套件：该模块是**依赖边界的判据本体**——契约套件 S7 7b 与雷达探针
 * schema 维共用它。它一旦退化（例如有人把「符号后缀 + 可选空白 + `=`」改回「行内含
 * `<符号>$schema = `」），两侧会同时静默失明：契约套件把不可读面判成「字段全缺」
 * 或（更糟）判成空集绿，探针把合法宿主判成「必须改」。故本套件锁三件事：
 *
 * 1. **排版无关**：同一 schema 在「多行 + ` = `」「压缩单行 + `=`」「带包路径前缀」
 *    三种宿主构建形态下解析结果逐字相同（0.2.2-rc.1 桌面 asar 是多行，0.2.2-rc.5
 *    是 3 行压缩且赋值号前无空格——同一契约、两种排版）。
 * 2. **不误命中**：`let X$schema$value;` 前置声明行（无赋值号）不得被当成定义块；
 *    符号缺席必须返回 null（调用方据此判「不可读面」，不得退化成空字段集）。
 * 3. **三向判定**：字段收缩 = 红、宿主新增 = additive 绿、全等 = 绿；顺序变化不算差异。
 *
 * 判别力（P10-④ 同源纪律）：夹具按**宿主真实产物形态**构造（`zod.z.object({...})`
 * 字面量 + `$value` 惰性声明 + 包路径前缀），不按心智模型简化；真实树交叉核验在
 * 本机 `.inspect-host/**` 存在时执行，缺席记**可见 skip**（不静默通过）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyWireSchemaFields, resolveWireSchemaBlock, resolveWireSchemaFace, topLevelFieldsOf, WIRE_SCHEMA_BLOCK_WINDOW } from '../lib/host-abi/wire-schema.js'

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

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

// ── 夹具：三种宿主构建排版（同一契约面）────────────────────────────────────
const FIELDS = ['provider', 'displayName', 'settingsNs', 'declared', 'error']
const objectLiteral = (fields) => `zod.z.object({${fields.map((field) => `"${field}":zod.z.string()`).join(',')}})`

/** 多行 + ` = `（0.2.2-rc.1 桌面 asar 形态：`const X = () => …`）。 */
const prettySource = [
  'const unrelated = 1',
  'let _deepseek_ai_dsh_llm_llm_listProviders_result$schema$value;',
  'const _deepseek_ai_dsh_llm_llm_listProviders_result$schema = () => _deepseek_ai_dsh_llm_llm_listProviders_result$schema$value ??= ' + objectLiteral(FIELDS),
  'const after = 2',
].join('\n')

/** 压缩单行 + 赋值号前无空格（0.2.2-rc.5 桌面 asar 形态）。 */
const minifiedSource = `let _deepseek_ai_dsh_llm_llm_listProviders_result$schema$value;const _deepseek_ai_dsh_llm_llm_listProviders_result$schema=()=>_deepseek_ai_dsh_llm_llm_listProviders_result$schema$value??=${objectLiteral(FIELDS)};const after=2`

console.log('ARCH-009 wire-schema：宿主 wire schema 读取单点（排版无关 × 不误命中 × 三向判定）:')

// ── ① 排版无关 ──────────────────────────────────────────────────────────────
{
  const pretty = topLevelFieldsOf(resolveWireSchemaBlock(prettySource, 'llm_listProviders_result'))
  const minified = topLevelFieldsOf(resolveWireSchemaBlock(minifiedSource, 'llm_listProviders_result'))
  check('resolve: 多行 + ` = `（rc.1 形态）解析出顶层字段', JSON.stringify(pretty) === JSON.stringify(FIELDS), pretty)
  check('resolve: 压缩单行 + `=`（rc.5 形态）解析出同一字段集（排版无关）', JSON.stringify(minified) === JSON.stringify(FIELDS), minified)
  check('resolve: 两种排版结果逐字相同（同一契约面）', JSON.stringify(pretty) === JSON.stringify(minified))
  check('resolve: 只认符号后缀——包路径前缀（_deepseek_ai_dsh_llm_）不参与匹配', resolveWireSchemaBlock(minifiedSource, 'llm_listProviders_result') !== null)
}

// ── ② 不误命中 / 缺席语义 ───────────────────────────────────────────────────
{
  const valueOnly = 'let _deepseek_ai_dsh_llm_llm_listProviders_result$schema$value;'
  check('resolve: 只有 `$value` 前置声明（无赋值号）→ null（不得当定义块）', resolveWireSchemaBlock(valueOnly, 'llm_listProviders_result') === null)
  check('resolve: 符号缺席 → null（调用方据此判不可读面，不得退化成空字段集）', resolveWireSchemaBlock(minifiedSource, 'session_modelCatalog_result') === null)
  check('resolve: 空源码 / 空符号名 → null（防御调用面）',
    resolveWireSchemaBlock('', 'x') === null && resolveWireSchemaBlock(minifiedSource, '') === null && resolveWireSchemaBlock(null, 'x') === null)
  const block = resolveWireSchemaBlock(minifiedSource, 'llm_listProviders_result')
  check(`resolve: 块长不超过窗口上限 ${WIRE_SCHEMA_BLOCK_WINDOW} 字符`, block !== null && block.length <= WIRE_SCHEMA_BLOCK_WINDOW)
  // 长源码截断：schema 之后接 9000 字符填充 + 哨兵，窗口外内容不得进入块（否则
  // topLevelFieldsOf 会扫到后续声明，把别的 schema 的字段算进来）。
  const padded = `${minifiedSource}${'x'.repeat(9000)}SENTINEL_TAIL`
  const paddedBlock = resolveWireSchemaBlock(padded, 'llm_listProviders_result')
  check('resolve: 窗口截断生效（9000 字符填充后的哨兵不进入块）',
    paddedBlock !== null && paddedBlock.length === WIRE_SCHEMA_BLOCK_WINDOW && !paddedBlock.includes('SENTINEL_TAIL'))
  check('resolve: 自定义窗口生效（window=32 → 截断到 32 字符）', resolveWireSchemaBlock(minifiedSource, 'llm_listProviders_result', { window: 32 })?.length === 32)
}

// ── ③ 顶层字段面（嵌套不计 / 字符串内花括号不歪深度 / 去重）────────────────
{
  const nested = 'const x_result$schema=()=>zod.z.object({"id":zod.z.string(),"meta":zod.z.object({"inner":zod.z.string()}),"list":zod.z.array(zod.z.object({"item":zod.z.string()})),"pattern":zod.z.string().regex("^\\\\{"),"id":zod.z.string()})'
  const fields = topLevelFieldsOf(resolveWireSchemaBlock(nested, 'x_result'))
  check('fields: 嵌套对象/数组元素的键不计入顶层（只认 depth 1）', JSON.stringify(fields) === JSON.stringify(['id', 'meta', 'list', 'pattern']), fields)
  check('fields: 字符串值里的 `{`（regex "^\\\\{"）不歪深度（嵌套键仍被排除）', !fields.includes('inner') && !fields.includes('item'), fields)
  check('fields: 重复键去重（id 出现两次只记一次）', fields.filter((field) => field === 'id').length === 1)
  check('fields: 无对象字面量 → 空数组（不抛）', JSON.stringify(topLevelFieldsOf('const x = 1')) === '[]' && JSON.stringify(topLevelFieldsOf('')) === '[]')
}

// ── ④ 三向判定（消费面契约语义）─────────────────────────────────────────────
{
  const equal = classifyWireSchemaFields(FIELDS, FIELDS)
  check('classify: 全等 → ok 且零差异', equal.ok === true && equal.removed.length === 0 && equal.added.length === 0, equal)
  const reordered = classifyWireSchemaFields(FIELDS, [...FIELDS].reverse())
  check('classify: 顺序变化不算差异（字段序非契约）', reordered.ok === true && reordered.removed.length === 0 && reordered.added.length === 0, reordered)
  const additive = classifyWireSchemaFields(FIELDS, [...FIELDS, 'masked'])
  check('classify: 宿主新增字段 → ok（additive）+ added 点名（0.2.2-rc.5 credentials.describe 实例）',
    additive.ok === true && JSON.stringify(additive.added) === JSON.stringify(['masked']) && additive.removed.length === 0, additive)
  const shrunk = classifyWireSchemaFields(FIELDS, FIELDS.filter((field) => field !== 'error'))
  check('classify: 白名单字段被宿主删除 → NOT ok + removed 点名（消费面断裂）',
    shrunk.ok === false && JSON.stringify(shrunk.removed) === JSON.stringify(['error']), shrunk)
  const unreadable = classifyWireSchemaFields(FIELDS, [])
  check('classify: 面不可读（空字段集）→ NOT ok 且全量 removed（fail-closed，不退化成绿）',
    unreadable.ok === false && unreadable.removed.length === FIELDS.length, unreadable)
  const defensive = classifyWireSchemaFields(null, undefined)
  check('classify: 非数组入参 → 空差异且 ok（防御调用面，不抛）', defensive.ok === true && defensive.removed.length === 0 && defensive.added.length === 0, defensive)
}

// ── ⑤ 判别力实证：变异夹具必须翻红（非恒真谓词）────────────────────────────
{
  const mutated = minifiedSource.replace('"error":zod.z.string()', '"errorCode":zod.z.string()')
  const fields = topLevelFieldsOf(resolveWireSchemaBlock(mutated, 'llm_listProviders_result'))
  const verdict = classifyWireSchemaFields(FIELDS, fields)
  check('判别力: 宿主把 error 改名 errorCode → removed=[error]（守卫对该变异真判别）',
    verdict.ok === false && JSON.stringify(verdict.removed) === JSON.stringify(['error']), verdict)
  const dropped = minifiedSource.replace(',"error":zod.z.string()', '')
  const droppedVerdict = classifyWireSchemaFields(FIELDS, topLevelFieldsOf(resolveWireSchemaBlock(dropped, 'llm_listProviders_result')))
  check('判别力: 宿主删掉 error 字段 → removed=[error]', droppedVerdict.ok === false && JSON.stringify(droppedVerdict.removed) === JSON.stringify(['error']), droppedVerdict)
  const renamedSymbol = minifiedSource.replace('llm_listProviders_result$schema=', 'llm_listProvidersV2_result$schema=')
  check('判别力: 宿主把 schema 符号改名 → 后缀不命中 → null（不可读面，不静默绿）',
    resolveWireSchemaBlock(renamedSymbol, 'llm_listProviders_result') === null)
}

// ── ⑥ 面 → 命中符号（ARCH-010 换落点能力面）─────────────────────────────────
{
  const spec = { expectSymbol: ['models_catalog', 'session_modelCatalog'], schema: ['default', 'routableProviders', 'groups', 'failures'] }
  const both = `const models_catalog_result$schema=()=>({}) ; const session_modelCatalog_result$schema=()=>({})`
  const onlyNew = 'const models_catalog_result$schema=()=>zod.z.object({"default":zod.z.string()})'
  const onlyOld = 'const session_modelCatalog_result$schema=()=>zod.z.object({"default":zod.z.string()})'
  const none = 'const unrelated=1'
  const picked = resolveWireSchemaFace(both, 'models.catalog', spec)
  check('face: 两个候选都在场 → 取候选序首个（models_catalog_result，优先级即代际优先级）',
    picked.symbol === 'models_catalog_result' && picked.block !== null && picked.tried.length === 2)
  check('face: 0.2.x 形状（只有旧落点）→ 兜底命中 session_modelCatalog_result（同码两代）',
    resolveWireSchemaFace(onlyOld, 'models.catalog', spec).symbol === 'session_modelCatalog_result'
    && resolveWireSchemaFace(onlyOld, 'models.catalog', spec).block !== null)
  check('face: 0.3.x 形状（只有新落点）→ 首选命中 models_catalog_result',
    resolveWireSchemaFace(onlyNew, 'models.catalog', spec).symbol === 'models_catalog_result')
  const missed = resolveWireSchemaFace(none, 'models.catalog', spec)
  check('face: 候选全 miss → block=null + tried 完整（调用方据此判「不可读面」，不得静默绿）',
    missed.block === null && JSON.stringify(missed.tried) === JSON.stringify(['models_catalog_result', 'session_modelCatalog_result']))
  check('face: 无 expectSymbol 的普通面回落「面键去点 + _result」派生（旧行为不回归）',
    resolveWireSchemaFace('const settings_describe_result$schema=()=>({})', 'settings.describe', {}).symbol === 'settings_describe_result'
    && resolveWireSchemaFace('const settings_describe_result$schema=()=>({})', 'settings.describe', { schema: ['x'] }).block !== null)
  check('face: 空源码/非字符串 → block=null 且不抛（防御调用面）',
    resolveWireSchemaFace('', 'models.catalog', spec).block === null && resolveWireSchemaFace(null, 'models.catalog', spec).block === null)
}

// ── ⑦ 真实树交叉核验（本机 .inspect-host 存在才跑；缺席 = 可见 skip）───────
{
  const trees = [
    { label: 'npm 0.2.2-rc.1（多行排版）', path: join(ROOT_DIR, '.inspect-host', 'npm-0.2.2-rc.1', 'node_modules', '@deepseek-ai', 'dsh-api-remotes', 'lib', 'client.js') },
    { label: 'desktop asar 0.2.2-rc.5（压缩排版）', path: join(ROOT_DIR, '.inspect-host', 'host-asar-0.2.2-rc.5', 'dsh-api-remotes', 'lib', 'client.js') },
    // ARCH-010：现网运行宿主（0.3.0-rc.2）——模型目录换落点，候选组解析必须仍能读到同一字段面。
    { label: 'desktop asar 0.3.0-rc.2（换落点）', path: join(ROOT_DIR, '.inspect-host', 'live-host', 'node_modules', '@deepseek-ai', 'dsh-api-remotes', 'lib', 'client.js') },
    // ARCH-012：现网运行宿主（0.4.0-rc.1）——同一能力落点与 wire 字段面须继续可解析（additive 字段不判红）。
    { label: 'desktop asar 0.4.0-rc.1（当前运行宿主）', path: join(ROOT_DIR, '.inspect-host', 'live-host-0.4.0-rc.1', 'node_modules', '@deepseek-ai', 'dsh-api-remotes', 'lib', 'client.js') },
    { label: 'npm 0.4.0-rc.1（完整 npm 树）', path: join(ROOT_DIR, '.inspect-host', 'npm-full-0.4.0-rc.1', 'node_modules', '@deepseek-ai', 'dsh-api-remotes', 'lib', 'client.js') },
  ]
  for (const tree of trees) {
    if (!existsSync(tree.path)) {
      skip(`真实树交叉核验（${tree.label}）: 本机无 ${tree.path}（.inspect-host 为本地取证产物，不入仓）`)
      continue
    }
    const source = readFileSync(tree.path, 'utf8')
    // 面键 + 候选符号组（ARCH-010：能力面跨代换落点——候选任一命中即用其声明块）。
    const faces = {
      'llm.listConfigurableProviders': { expectSymbol: ['llm_listConfigurableProviders'], schema: ['provider', 'displayName', 'settingsNs', 'settingsPath', 'declared', 'defaultBaseURL', 'baseURLEnv', 'nativeAuth', 'error'] },
      'llm.listProviders': { expectSymbol: ['llm_listProviders'], schema: ['id', 'name'] },
      'models.catalog': { expectSymbol: ['models_catalog', 'session_modelCatalog'], schema: ['default', 'routableProviders', 'groups', 'failures'] },
      'settings.describe': { expectSymbol: ['settings_describe'], schema: ['writable', 'hasDocument', 'namespaces'] },
      'agentPresets.list': { expectSymbol: ['agentPresets_list'], schema: ['presets'] },
    }
    const unresolved = []
    const mismatched = []
    for (const [face, spec] of Object.entries(faces)) {
      const resolved = resolveWireSchemaFace(source, face, spec)
      if (resolved.block === null) { unresolved.push(`${face}(${resolved.tried.join('|')})`); continue }
      const verdict = classifyWireSchemaFields(spec.schema, topLevelFieldsOf(resolved.block))
      if (!verdict.ok) mismatched.push(`${face}: 缺 ${verdict.removed.join(',')}`)
    }
    check(`真实树（${tree.label}）: 5 个稳定 wire schema 面全部可解析且白名单字段在场`, unresolved.length === 0 && mismatched.length === 0,
      { unresolved, mismatched })
    // credentials.describe 是已知 additive 面（rc.5 新增 masked）——两代都必须「白名单字段在场」。
    const credentials = resolveWireSchemaBlock(source, 'credentials_describe_result')
    const credentialsVerdict = credentials === null
      ? { ok: false, removed: ['<symbol>'], added: [] }
      : classifyWireSchemaFields(['configured', 'source', 'writable'], topLevelFieldsOf(credentials))
    check(`真实树（${tree.label}）: credentials.describe 白名单三字段在场（masked 属 additive，不参与判红）`, credentialsVerdict.ok === true, credentialsVerdict)
  }
}

const summary = `ALL WIRE SCHEMA TESTS ${failures === 0 ? 'PASSED' : 'FAILED'} (${passed} assertions${skipped > 0 ? `, ${skipped} skipped` : ''})`
if (failures === 0) { console.log(`\n${summary}`); process.exit(0) }
console.error(`\n${failures} FAILURE(S) (${passed} passed${skipped > 0 ? `, ${skipped} skipped` : ''})`)
process.exit(1)
