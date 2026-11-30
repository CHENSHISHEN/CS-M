# CS-M 第二梯队(正确性与诚实度)Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成评测报告第二梯队 7~11 项:指标平台正确性、画图持久化边界、文档口径对齐、前向工程向导、首次上手引导。

**Architecture:** 四个批次,每批一个分支、批内每个 Task 独立可测、独立提交,批次按顺序快进合并回本地 `main`(各批次都会追加 `zh.js`/`en.js` 键,并行会冲突)。优先修 `src/lib` 与 `public/drawing-persistence.js` 这类可用 node 验证的纯逻辑;渲染层只做最小接线;凡改主进程或需要真实窗口的验收一律标 **[GUI]**。

**Tech Stack:** Electron 13.1.7、React 16.8.6、webpack 4、Babel 7;测试为 `node` 直跑脚本,由 `tests/run-all.cjs` 的 `TESTS` 数组驱动(新测试必须同次提交追加进去);`.mjs` 用 `node --import ./tests/esm-loader.mjs`,指标测试共用 `tests/metrics/loader.cjs`。

**Spec:** `/Github/CS-M-评测-v0.5.0/CS-M-v0.5.0-评测报告.md` 第 6 节「第二梯队」及 `详细子报告/`(MET-03/06~14、DRW-02/09~13、DM-01、UX-02/13、ARCH-18/20)。上一份计划 `docs/superpowers/plans/2026-11-23-cs-m-v0.5.1-bugfix.md` 的 Global Constraints 继续有效。

## Global Constraints

- 仓库 `/Github/CS-M`,基线本地 `main`(HEAD `e023ca2`,领先 `origin/main` 25 个提交)。**不 push、不部署**,除非用户明确要求。
- 提交信息用简体中文;**不得带任何 AI 名字/署名**(用户 `CLAUDE.md` 优先于默认的 Co-Authored-By 行)。本机无 git 身份,提交时用 `git -c user.name=… -c user.email=…` 沿用 `git log -1 --format='%an / %ae' e023ca2` 的作者。
- `src/` 内不得新增 `??`(Babel 7 + webpack 4 不识别);`?.` 可用;`src/lib/metrics/*` 沿用 `== null` 写法。`public/drawing-persistence.js` 在主进程 Node 14 下运行:不用 `??`、`?.`(与现有文件风格一致,先读文件确认)。
- 新增键 zh/en 必须同时补(`tests/test-i18n-parity.mjs` 守门);新增错误 code 同时补 `metric.error.*` 或 `forward.err.*` 的 zh/en 文案。
- 已有测试不得变红:基线 `npm test` = 30 pass / 0 fail / 1 skip(无 Java)。每个 Task 结束 `npm test` 必须不退步,批次结束 `npm run build` 必须 `build success`。
- 旧数据兼容:旧指标库(FNV `h` 哈希、重复 `"1.0"` 版本号)、旧画图日志(无 `highWater` 文件)升级后必须仍能打开,不得抛错或被自动改写。
- 不改动 `src/lib/template/`、`public/jar/`、`LICENSE`、`NOTICE`;兼容标识(`.pdma.json`、`.pdmaner-write-lock`、`importPDManer`)不得替换。
- 本机无 Electron:标 **[GUI]** 的项只能写进验收清单,不得宣称已验证。

## Review Focus

1. 旧数据升级:无 `highWater` 文件的旧画图会话、含 `factGrain.uniqueKeyFieldIds` 或 `fork` 的旧指标库,升级后打开/发布/导入不抛错、不被改写。
2. 损坏输入不炸:指标存储里 `revisions='x'`、含 `null` 元素、`definitions={}`;8000 层括号的表达式;空/垃圾内容的 `.pdmaner-write-lock`——都必须返回结构化错误或只读诊断,而不是原生 `TypeError`/`RangeError`/永久 `PROJECT_BUSY`。
3. 并发边界:`open(A)` 之后同一 tick `change()` 不得写进旧工程;两个写者同时回收过期锁只能有一个进入临界区。
4. 只读/幂等:`getMetricRevision`、`readMetricPlatform` 返回对象被调用方修改后,存储与哈希不得变化;`auditMetricStore` 在干净库上报告为空。
5. 文档口径:README/CHANGELOG 中每一条"数量/能力"声明都能在代码里数得出或被测试断言,删除而不是模糊化不成立的声明。

## 需要你确认的决策(不阻塞开工,执行时按"推荐"处理,每条记入账本)

| # | 决策 | 推荐 | 若错的代价 |
|---|---|---|---|
| D1 | 文档口径:"业务域/KPI 卡片、9 大图种/24 模板、职责矩阵、流式 SSE、本地安全代理、98+ 端到端测试"是**实现**还是**改口径** | 全部改口径(以实际 5 图种/27 模板/无职责矩阵/无 SSE 为准) | 少宣传了未来功能;可随时再加回 |
| D2 | MET-07 废弃后的恢复路径 | 允许"基于已废弃版本新建修订草案",并在修订发布后自动解除定义级废弃;不新增 `reactivate` API | 不够直观;可在 UI 再补显式按钮 |
| D3 | DRW-09 多实例防护 | 仅用 `app.requestSingleInstanceLock()`(第二实例聚焦第一窗口后退出),不再加会话目录 PID 锁 | 第三方进程直接用引擎仍可双开;当前无此调用方 |
| D4 | DRW-12(每次编辑追加整份文档、图片外置) | 本计划**不做**:报告归第三梯队 #15,需要日志格式变更与迁移 | 大图工程日志增长快的现状保留 |
| D5 | 动态就绪 `getMetricReadiness` 的口径 | 仅"来源端点在场 + 已 confirmed 的 COMPUTES_FROM 绑定存在 + 必需 mapping 齐备";不做上游传递(派生/复合)就绪 | 复合指标就绪仍按发布快照,留 Phase 4 |

---

# 批次 A — 指标平台(分支 `fix/t2-metrics`)

文件结构:`src/lib/metrics/{ast.js,dependencies.js,store.js,registry.js,governance.js,binding.js,lineage.js,deleteImpact.js,index.js}`、`src/app/metrics/{VersionsPage.js,DefinitionPage.js,MetricsWorkbench.js}`、`src/lang/{zh,en}.js`;测试放 `tests/metrics/*-test.cjs`,用 `tests/metrics/loader.cjs` 的 `loadMetricApi`。

### Task A.1: 只读 API 返回冻结拷贝 + 存储 normalize(MET-03 余项、MET-09)

**Files:**
- Modify: `src/lib/metrics/store.js:22-74`、`registry.js`(`getMetricRevision`/`listMetricRevisions`)
- Test: `tests/metrics/store-test.cjs`(新建,并入 `run-all.cjs`)

**Interfaces:**
- Produces: `normalizeMetricPlatform(raw): {value, diagnostics: [{code:'STORE_CORRUPT', path, reason}]}`——非数组集合→`[]`、过滤 `null`/非对象元素、缺字段补默认;`readMetricPlatform` 内部使用它并在 diagnostics 非空时把诊断挂在返回值的不可枚举属性 `__diagnostics`;`writeMetricPlatform` 在 `previous` 不是对象(含字符串/数组)时返回 `{ok:false, errors:[{code:'STORE_CORRUPT'}]}`,不写入。
- `getMetricRevision`/`listMetricRevisions` 返回 `deepFreeze(structuredClone 等价深拷贝)`;`deepFreeze` 放 `src/lib/metrics/hash.js` 旁新增的 `freeze.js` 导出。

- [ ] **Step 1: 失败测试** `store-test.cjs`:(a) `revisions='x'`、`definitions={}`、`revisions:[null,{…}]`、`dictionary.units:[null]` 时 `listMetricDefinitions`/`listMetricRevisions`/`publishMetricRevision` 不抛 `TypeError`,损坏集合按空处理,`__diagnostics` 含对应 path;(b) `profile.metricPlatform='str'` 后任意写入返回 `ok:false`,且 `JSON.stringify(profile)` 与写前相同;(c) `getMetricRevision(...).spec.x = 1` 抛 `TypeError`(严格模式下)或无效,且之后 `verifyRevisionHash` 仍为 ok;`schemaVersion` 为未来版本时行为保持(只读 + `SCHEMA_VERSION_UNSUPPORTED`)。
- [ ] **Step 2: 确认失败** `node tests/metrics/store-test.cjs`。
- [ ] **Step 3: 实现** 上述签名;现有 19 个入口通过 `readMetricPlatform` 统一受益,不逐个改。
- [ ] **Step 4: 确认通过 + 回归** `node tests/metrics/store-test.cjs && npm test`(`test-metric-platform.cjs` 98 项不得变红;若某些测试依赖拿到活引用修改再写回,改测试走 API,并在账本记 Ruling)。
- [ ] **Step 5: 提交** `fix(指标): 存储读取做 normalize,只读 API 返回冻结拷贝`

### Task A.2: 表达式长度/深度上限与错误结构化(MET-08,含 MET-21 常量除零之外的边界)

**Files:** Modify `src/lib/metrics/ast.js:107-163`、`registry.js:251-257`;Test `tests/metrics/expression-limits-test.cjs`(新建,并入 run-all)。

**Interfaces:** Produces 常量 `MAX_EXPRESSION_LENGTH = 2000`、`MAX_EXPRESSION_DEPTH = 64`(从 `ast.js` 导出);超限返回 `INVALID_VALUE`,`path: 'spec.expression'`,params 含 `{limit}`;`registry.js` 的 `catch(parseError)` 在非结构化错误(无 `code`)时包装为 `INVALID_VALUE`,不再把原生异常塞进 `errors[]`。

- [ ] **Step 1: 失败测试**:括号深度 8000、3000(>64)、20000 项平铺 `1+1+…`、400 位数字字面量(`Infinity`)均返回 `errors.length===1` 且 `errors[0].code==='INVALID_VALUE'`、含 `messageKey`;深度 64 恰好通过、65 拒绝;`astToText`/`evaluateExpression` 对解析通过的最大表达式不抛。
- [ ] **Step 2~4: 确认失败 → 实现(tokenizer 阶段先量长度,递归下降带深度计数,数字字面量非有限则拒绝) → 通过** `node tests/metrics/expression-limits-test.cjs && npm test`
- [ ] **Step 5: 补 zh/en 文案**(复用 `INVALID_VALUE` 现有 messageKey,新增 `metric.error.expressionTooComplex` 仅当现有文案无法表达上限时)。
- [ ] **Step 6: 提交** `fix(指标): 表达式增加长度与嵌套深度上限,解析异常统一结构化`

### Task A.3: 乘法可再聚合判定(MET-06)

**Files:** Modify `src/lib/metrics/dependencies.js:99-113`;Test 追加到 `tests/metrics/core-test.cjs`。

**Interfaces:** `compoundReAggregable(ast)`:任一 `*` 节点两侧都含指标引用 → `{reAggregable:false, reason:'PRODUCT_NOT_SUMMABLE'}`;`ref * 常量` 保持可再聚合;减法两侧同量纲沿用现状。

- [ ] **Step 1: 失败测试**:`{{a}}*{{b}}` → `reAggregable===false`、reason `PRODUCT_NOT_SUMMABLE`;`{{a}}*2` → `true`;`{{a}}/{{b}}` 仍为 `false`(原有 reason 不变);`({{a}}*{{b}})/{{c}}` → `false`。
- [ ] **Step 2~4: 确认失败 → 实现 → 通过** `node tests/metrics/core-test.cjs && npm test`
- [ ] **Step 5: 提交** `fix(指标): 两个指标相乘不再判定为可再聚合`

### Task A.4: 草案丢弃与废弃语义(MET-14、MET-07,决策 D2)

**Files:** Modify `registry.js`(新增 `discardMetricDraft`)、`governance.js`(废弃依赖按整定义汇总、基于已废弃版本允许建修订)、`src/app/metrics/VersionsPage.js:80-92`、`DefinitionPage.js`(草案丢弃按钮)、`zh.js`/`en.js`;Test `tests/metrics/discard-deprecate-test.cjs`(新建,并入 run-all)。

**Interfaces:**
- `discardMetricDraft(source, definitionId, {expectedRevision}) → {ok, source?, errors?}`:仅当定义存在草案时删除该草案;若该定义**从未发布过**则连同定义一起删除(释放 `code`);已发布过的定义只删草案;`expectedRevision` 不符返回既有的并发冲突错误。
- `listDefinitionDependents(source, definitionId) → Revision[]`:汇总该定义**所有**版本的下游依赖;`VersionsPage.deprecate` 的确认框用它,而不是只传当前行 `revisionId`。
- `createRevisionDraft` 允许 `baseRevisionId` 指向已废弃版本;修订发布成功后该定义的定义级废弃标记解除(其余版本状态不变)。

- [ ] **Step 1: 失败测试**:(a) 写错 code 的从未发布草案 `discardMetricDraft` 后可用同 code 再建;(b) 已发布定义的草案被丢弃后可 `createRevisionDraft`;(c) 废弃含 2 个版本、下游各依赖其中一个的定义,`listDefinitionDependents` 返回两条;(d) 废弃后基于旧版本建修订并发布,`isDefinitionDeprecated` 为 false 且新版本号为 max+1;(e) 有活动草案时仍受 `ACTIVE_DRAFT_EXISTS` 保护。
- [ ] **Step 2~4: 确认失败 → 实现 → 通过** `node tests/metrics/discard-deprecate-test.cjs && npm test`
- [ ] **Step 5: UI 接线**(最小):DefinitionPage 草案状态显示"丢弃草案"按钮(`Modal.confirm`),VersionsPage 废弃确认列出整定义依赖;文案 zh/en 同补。
- [ ] **Step 6: 提交** `feat(指标): 增加草案丢弃,废弃按整定义汇总依赖并允许基于已废弃版本修订`
- [ ] **Step 7: [GUI]** 丢弃草案、废弃确认框列出多版本依赖、废弃后修订并发布。

### Task A.5: 删除影响与端点失效落盘(MET-11、MET-12)

**Files:** Modify `lineage.js:668-690`(声明来源命中扫描 `factGrain.uniqueKeyFieldIds`)、`deleteImpact.js:96-115`、`binding.js:884,934`(已存在的 `markMetricBindingsUnresolved`)、调用方 `src/app/…/EntityFields.js:51`、`NewLogicEntity.js:155`;Test `tests/metrics/delete-impact-test.cjs`(新建,并入 run-all)。

**Interfaces:** Produces `applyDeleteImpact(source, {fieldIds, entityIds}) → source`:在**同一次** `updateMetricPlatform` 里调用 `markMetricBindingsUnresolved`;`getLineageImpact` 对 `uniqueKeyFieldIds` 命中返回 `declared` 直接影响。

- [ ] **Step 1: 失败测试**:(a) 两个原子指标均以 `field-order-id` 作 `uniqueKeyFieldIds`,`getLineageImpact(field)` 的 direct ≥ 2;(b) 删除字段后 `listMetricBindings` 对应绑定状态为 `unresolved`,且 `navCounts.bindings` 不再计入;(c) 同号字段重建不自动复活(`restore` 才复活,`fingerprint=match`);(d) 无指标引用时 `applyDeleteImpact` 不改 source(引用相等)。
- [ ] **Step 2~4: 确认失败 → 实现 → 通过** `node tests/metrics/delete-impact-test.cjs && npm test`
- [ ] **Step 5: 接线** 两个删除入口在确认删除后调用 `applyDeleteImpact`;不改"只提示不阻止"的现有策略(阻止与否留 Phase 4,记账本)。
- [ ] **Step 6: 提交** `fix(指标): 字段删除影响覆盖事实唯一键,确认删除后同事务标记绑定失效`
- [ ] **Step 7: [GUI]** 删除被指标引用的字段:确认框列出影响 → 删除后绑定页显示"未解析"。

### Task A.6: 动态就绪判定(MET-10,决策 D5)

**Files:** Create `src/lib/metrics/readiness.js`;Modify `index.js`(导出)、`DefinitionPage.js:1526-1531`、`MetricsWorkbench.js` 的就绪展示;Test `tests/metrics/readiness-test.cjs`(新建,并入 run-all)。

**Interfaces:** Produces `getMetricReadiness(source, revisionId) → {ready: boolean, reasons: Array<{code:'SOURCE_MISSING'|'NO_CONFIRMED_BINDING'|'MAPPING_INCOMPLETE'|'SOURCE_NOT_PHYSICAL', path}>}`;`resolvedSpec.computeReady` 保留为发布快照,UI 展示以动态值为准并在两者不一致时标注"发布时快照:就绪"。

- [ ] **Step 1: 失败测试**:(a) 物理来源 + confirmed 绑定 + mapping 齐备 → ready;(b) 删除来源字段后 → `SOURCE_MISSING`,而 `resolvedSpec.computeReady` 仍为 true;(c) 无绑定 → `NO_CONFIRMED_BINDING`;(d) 逻辑层来源 → `SOURCE_NOT_PHYSICAL`;(e) 已发布版本的 hash 不因读取就绪而变。
- [ ] **Step 2~4: 确认失败 → 实现 → 通过** `node tests/metrics/readiness-test.cjs && npm test`
- [ ] **Step 5: UI 接线 + zh/en 文案**,**提交** `feat(指标): 计算就绪改为按来源与绑定动态判定`

### Task A.7: 审计入口与分叉升级状态接线(上一轮遗留)

**Files:** Modify `governance.js:228`(`departmentUpgradeStatus` 对 fork 版本返回 `upgradeAvailable:false` 并给出 `reason:'FORK'`)、`src/app/metrics/VersionsPage.js`(在页头增加"完整性检查"按钮,调用 `auditMetricStore`,结果以只读列表展示 `HASH_MISMATCH`/`LEGACY_HASH`/`DUPLICATE_VERSION`/`DANGLING_REFERENCE`);Test 追加到 `tests/metrics/audit-test.cjs`、`fork-test.cjs`。

- [ ] **Step 1: 失败测试**:fork 版本 `departmentUpgradeStatus(...).upgradeAvailable === false` 且 reason 为 `FORK`;干净库审计为空;篡改后审计含 `HASH_MISMATCH`。
- [ ] **Step 2~4: 确认失败 → 实现 → 通过**;UI 文案 zh/en 同补。
- [ ] **Step 5: 提交** `feat(指标): 版本页接入完整性检查,分叉口径不再提示无效升级`
- [ ] **Step 6: [GUI]** 点击"完整性检查",篡改后的导入包显示 `HASH_MISMATCH`;分叉口径不显示升级面板。

**批次 A 验收:** `npm test` 全绿且新增 6 个测试文件已在 `run-all.cjs`;`npm run build` 成功;**[GUI]** 清单(A.4、A.5、A.7)。合并:`git checkout main && git merge --ff-only fix/t2-metrics`。

---

# 批次 B — 画图持久化(分支 `fix/t2-persistence`)

文件结构:`src/lib/drawing_persistence.js`(渲染端)、`public/drawing-persistence.js`(主进程引擎)、`src/lib/project_file_guard.js`、`src/main.js`;测试 `tests/test-drawing-persistence.cjs`(新建,把评测里 `drw/race.cjs`、`pers1.cjs`、`pers2.cjs`、`toctou.cjs` 的场景沉淀为断言,并入 run-all)。**先读** `tests/test-drawing-platform.cjs`、`tests/test-file-guard.cjs`,避免重复用例。

### Task B.1: 把复现脚本沉淀为回归测试

**Files:** Create `tests/test-drawing-persistence.cjs`;Modify `tests/run-all.cjs`。

- [ ] **Step 1: 写以下场景为测试,现状下预期标注为"已知失败"(用 `knownFailing(name, fn)` 辅助:失败时打印 `KNOWN` 且进程仍通过,通过时报错提醒移除标记)**:`open(A)` 后同 tick `change()` 不污染 B(DRW-02);空文件/垃圾内容/目录/负 PID 的写锁可被回收(DRW-10);两个写者并发回收同一过期锁仅一个进入临界区(DRW-10);工程文件被删后 `command/flush/recovery/close` 不抛原始 `ENOENT` 且 `recovery` 可导出(DRW-11);日志被清空后重开状态为 `damaged`(DRW-13)。
- [ ] **Step 2: 运行确认** `node tests/test-drawing-persistence.cjs` 输出 5 条 `KNOWN`、退出码 0。
- [ ] **Step 3: 提交** `test(持久化): 沉淀评测复现场景为回归测试`(后续每个修复任务把对应 `knownFailing` 改为 `ok`)。

### Task B.2: `open()` 会话栅栏(DRW-02)

**Files:** Modify `src/lib/drawing_persistence.js:47-67`、`public/drawing-persistence.js`(`command` 校验 `sessionId`)、`src/main.js`(IPC 透传,如有包装)。

**Interfaces:** `open()` 同步(在第一个 `await` 之前)创建 `readyPromise`,把 `flush()` 放进 `serial` 内;渲染端每条命令携带 `sessionId`(取自最近一次 `open` 返回的 `state.sessionId`);引擎 `command(file, command, owner)` 在 `command.sessionId` 存在且不等于 `s.sessionId` 时抛 `codeError('SESSION_STALE')`;渲染端 `isSessionError` 把 `SESSION_STALE` 当作需重开的会话错误(与 `SESSION_REQUIRED` 同处理)。无 `sessionId` 的旧调用方保持兼容。

- [ ] **Step 1~2:** 把 B.1 中 DRW-02 的 `knownFailing` 改为 `ok`,确认失败;并加断言"携带过期 `sessionId` 的命令被拒绝且日志不变"。
- [ ] **Step 3~4: 实现 → 通过** `node tests/test-drawing-persistence.cjs && npm test`
- [ ] **Step 5: 提交** `fix(持久化): open 同步建立就绪栅栏,命令携带 sessionId 防止跨工程写入`

### Task B.3: 写锁内容、过期与原子回收(DRW-10)

**Files:** Modify `public/drawing-persistence.js:guardedWrite`、`src/lib/project_file_guard.js:9-19`。

**Interfaces:** 锁内容 `{pid, startTime, host, createdAt}`;统一 PID 解析(接受数字或数字字符串)为 `parseLockInfo(text) → {pid}|null`,两处共用,导出自 `project_file_guard.js`;过期判定 `isLockStale(info, stat, now)`:进程不存在(`ESRCH`)、或内容无法解析/为空且 `now - stat.mtimeMs > 60_000`(写成 `60000`);回收一律 `rename(lock, lock + '.reclaim-' + pid + '-' + random)` 后 `unlink`,`rename` 报 `ENOENT` 表示已被他人回收→重试一次,仍失败返回 `PROJECT_BUSY`;`open('wx')` 落败的 `ENOENT` 同样映射为 `PROJECT_BUSY`,不得抛原始错误。

- [ ] **Step 1~2:** 把 B.1 中两条 DRW-10 场景改为 `ok`,并补:未过期的空锁仍为 `PROJECT_BUSY`(避免误回收刚创建尚未写入的锁);确认失败。
- [ ] **Step 3~4: 实现 → 通过** `node tests/test-drawing-persistence.cjs && node tests/test-file-guard.cjs && npm test`
- [ ] **Step 5: 提交** `fix(持久化): 写锁增加过期判定与原子回收,垃圾锁不再永久占用`

### Task B.4: 工程文件缺失时的容错(DRW-11)

**Files:** Modify `public/drawing-persistence.js:canonical`、`recovery`、`flush`。

**Interfaces:** `canonical(file)` 对 `ENOENT` 回退 `path.resolve(file)`(保持同一 session key);`flush` 在源文件缺失时不抛,返回状态 `status:'error'`、`error:'PROJECT_FILE_MISSING'`,会话与日志保持;`recovery()` 在文件缺失时仍能基于日志回放导出 `{…meta, drawings}`。

- [ ] **Step 1~2:** DRW-11 场景改为 `ok`,确认失败。
- [ ] **Step 3~4: 实现 → 通过**;
- [ ] **Step 5: 提交** `fix(持久化): 工程文件被删除或移动后不再抛原始 ENOENT,恢复副本仍可导出`

### Task B.5: 日志高水位(DRW-13)

**Files:** Modify `public/drawing-persistence.js`(`append`/`open`)。

**Interfaces:** 会话目录新增 `highwater.json`,内容 `{seq}`;每次 `append` 成功 fsync 后用 `atomic()` 更新(`seq` 单调不减);`open()` 回放后若 `seq < highWater.seq` 则置 `corrupt=true`、状态 `damaged`,并在目录内保留诊断 `JOURNAL_TRUNCATED`;**无 `highwater.json`(旧会话)视为 0,不报错**;`repair()` 重建日志后重置高水位为新 `seq`。

- [ ] **Step 1~2:** DRW-13 场景改为 `ok`;并补:旧会话(无 `highwater.json`)正常打开;`repair` 后重开为 `saved`;确认失败。
- [ ] **Step 3~4: 实现 → 通过**
- [ ] **Step 5: 提交** `fix(持久化): 增加日志高水位,日志被清空时判定为 damaged 而不是静默丢失`

### Task B.6: 单实例锁(DRW-09,决策 D3)

**Files:** Modify `src/main.js`(启动处)。

- [ ] **Step 1: 实现** 在 `app.whenReady` 之前:`if (!app.requestSingleInstanceLock()) { app.quit(); return; }`;`app.on('second-instance', …)` 恢复并聚焦已有主窗口(`win.isMinimized() && win.restore(); win.focus()`)。注意 `main.js` 未经打包、Node 14:不用 `??`/`?.`。
- [ ] **Step 2: 静态确认** 增加断言到 `tests/baseline-source.cjs`:`main.js` 含 `requestSingleInstanceLock` 与 `second-instance`。
- [ ] **Step 3: 提交** `fix(持久化): 主进程启用单实例锁,避免多开共用自动保存目录`
- [ ] **Step 4: [GUI]** 连续启动两次应用,第二次只聚焦第一个窗口;开发态(`CHINER_NODE_ENV=development`)行为不变。

**批次 B 验收:** `tests/test-drawing-persistence.cjs` 无 `KNOWN` 项;`npm test`、`npm run build` 通过;**[GUI]**(B.6)。合并:快进回 `main`。

---

# 批次 C — 前向工程向导与首次上手引导(分支 `feat/t2-forward-onboarding`)

文件结构:`src/lib/model_forward_engineering.js`、`src/app/workbench/{ForwardEngineering.js,ModelCatalog.js,WorkbenchShell.js}`、`src/app/container/main/index.js`(向导挂载 `:1791-1810`)、`src/lang/{zh,en}.js`;测试 `tests/test-forward-errors.mjs`(新建,并入 run-all)。

### Task C.1: 错误 code 文案全覆盖并渲染全部阻断错误(DM-01)

**Interfaces:** Produces `collectForwardErrorCodes(source: string): string[]`(测试内工具:从 `model_forward_engineering.js` 源码用正则收集 `code: '…'` 字面量)。向导新增 `renderBlockingErrors(blockingErrors, t)`:按 `level`(`name`/`target`/`entity`/`field`/`relation`/`index`)分组,每条显示 `t('err.'+code)`,带 `defKey`/`refEntity` 等占位参数,取代现有只处理 `emptyDefKey/duplicateDefKey` 的分支(`ForwardEngineering.js:339-342`)。

- [ ] **Step 1: 失败测试** `test-forward-errors.mjs`:源码中每个 `code` 字面量(含映射状态 `invalidDomain/invalidBaseType/noType/cannotIdentify/ambiguous/missingTargetType/invalidSupport/templateMissing/templateEmpty`、目标 `emptyDatabaseName/invalidDbType/databaseCreateFailed/targetDatabaseMissing/targetRequired`、实体/字段/关系/索引 `logicalEntityMissing/noSourceSelected/emptyFieldKey/duplicateField/refFieldMissing/relationFieldMissing/indexFieldMissing/indexFieldDropped`)在 `zh.js` 与 `en.js` 的 `forward.err.<code>` 均存在且非空;en 值不含汉字。当前缺 13 个应失败。
- [ ] **Step 2~3: 确认失败 → 补文案(带 `{defKey}`/`{refEntity}`/`{type}` 占位,占位符两端一致)→ 通过** `node --import ./tests/esm-loader.mjs tests/test-forward-errors.mjs`
- [ ] **Step 4: 渲染** 实现 `renderBlockingErrors` 并在步骤 2 的错误区调用;`goStep(3)` 的泛化 toast 保留但同时展开错误列表。
- [ ] **Step 5: 提交** `fix(前向工程): 补全阻断错误文案并在向导中展示全部明细`
- [ ] **Step 6: [GUI]** 构造重名表、缺目标库、空字段名,步骤 2 列出对应明细。

### Task C.2: 完成后定位新表、DDL 方言、一级入口(UX-13)

**Files:** Modify `ForwardEngineering.js`(完成回调 `:245`)、`main/index.js:1791-1810`(接收新表 id 并选中打开)、`ModelCatalog.js:622-636`、逻辑实体编辑器顶部栏、`WorkbenchShell.js` 顶栏"建模"菜单。

**Interfaces:** 向导 `onFinish({createdEntityIds: string[]})`;宿主在回调中打开第一张新表并给出"查看 DDL"提示;DDL 预览按目标库 `dbTypeId` 选高亮语言(映射表 `{mysql:'mysql', postgresql:'pgsql', oracle:'plsql', sqlserver:'sql', default:'sql'}`,放 `src/lib/model_forward_engineering.js` 并导出 `ddlLanguageFor(dbTypeId)`);入口三处(右键/"⋯"保留 + 逻辑实体编辑器顶部按钮"生成物理模型" + 顶栏"建模"菜单项)共用同一打开函数。

- [ ] **Step 1: 失败测试** 追加到 `test-forward-errors.mjs`:`ddlLanguageFor('mysql')==='mysql'`、未知类型回退 `'sql'`;源码断言三个入口文件均引用同一打开函数名(`openForwardEngineering`)。
- [ ] **Step 2~4: 确认失败 → 实现 → 通过**
- [ ] **Step 5: 提交** `feat(前向工程): 生成物理模型升为一级入口,完成后定位新表并按目标库高亮 DDL`
- [ ] **Step 6: [GUI]** 三个入口都能打开向导;完成后自动打开新表;切换 PG/Oracle 目标库时 DDL 高亮不再固定 mysql。

### Task C.3: 空项目引导与 root 总菜单(UX-02)

**Files:** Modify `src/app/container/main/` 的空编辑区组件(当前仅"打开首页封面"+3 条快捷键,`MessageHelp.js:7-12`)、`ModelCatalog.js:578-584`(root 选中时"+"菜单)。

**Interfaces:** `EmptyStateGuide`(新建 `src/app/container/main/EmptyStateGuide.js`):三步卡片"① 新建概念实体 ② 生成逻辑/物理模型 ③ 导出文档",按钮直接调用既有创建函数;`getRootCreateMenu(): MenuItem[]` 纯函数(放 `src/lib/model_catalog_menu.js`):root 选中时返回 `[新建 概念实体, 新建 数仓分层, 新建 数据库]` 三项,与选中"企业概念模型"时的概念实体项同源。

- [ ] **Step 1: 失败测试** `test-forward-errors.mjs` 同类文件 `tests/test-onboarding.mjs`(新建,并入 run-all):`getRootCreateMenu()` 含三项且 key 稳定;`zh/en` 对应键存在(parity 测试覆盖)。
- [ ] **Step 2~4: 确认失败 → 实现 → 通过**
- [ ] **Step 5: 提交** `feat(体验): 空项目增加三步引导,资源树根节点可直接新建概念实体`
- [ ] **Step 6: [GUI]** 新建项目后编辑区出现引导卡;默认选中 root 时点"+"能直接新建概念实体。

**批次 C 验收:** 测试全绿、构建成功;**[GUI]** 清单(C.1~C.3)。合并:快进回 `main`。

---

# 批次 D — 文档对齐实现(分支 `docs/t2-align`)

### Task D.1: README/CHANGELOG 改口径(决策 D1)

**Files:** Modify `README.md`、`CHANGELOG.md`、`docs/` 中引用这些声明处;Test `tests/test-docs-claims.cjs`(新建,并入 run-all)。

- [ ] **Step 1: 失败测试**:读取 README/CHANGELOG,断言**不含**不成立的声明——`9 大图种`、`24 个模板`/`24 模板`、`职责矩阵`、`流式 SSE`/`SSE`(在"已实现"语境)、`本地安全代理`、`98+`/`98 项端到端`、`哈希校验`(除非限定为"完整性校验,非防篡改");并断言**含**以代码为准的数字:图种数 = `drawing_platform.js` 里注册的图种数、模板数 = 21+3+3(测试内由代码计算后与文档数字比对,不写死)。
- [ ] **Step 2: 确认失败 → 改文档**:每条不成立声明删除或改写为实际能力;测试数量改为 `npm test` 的真实口径(文件数,标注"含单元/契约测试");保留"待实现"清单到 `docs/ROADMAP.md`(新建,仅列未来项,不夸大)。
- [ ] **Step 3: 提交** `docs: README 与 CHANGELOG 对齐实际能力与测试口径`

### Task D.2: 重写 BASELINE/UAT/ACCEPTANCE 与第三方声明

**Files:** Modify `docs/BASELINE.md`、`docs/UAT*.md`、`docs/ACCEPTANCE*.md`(先 `ls docs` 确认文件名)、`THIRD_PARTY_NOTICES*`(缺 `node-sql-parser`、`ace-builds`、`luckysheet`;`public/jar` 内嵌 jar 另列"见 jar 内 META-INF,未逐一声明"一条,不编造许可证)。

- [ ] **Step 1: 失败测试** 追加到 `test-docs-claims.cjs`:BASELINE/UAT/ACCEPTANCE 文首版本号与 `package.json` 的 `version` 一致;THIRD_PARTY_NOTICES 含上述三个包名,且各自许可证文本与 `node_modules/<pkg>/package.json` 的 `license` 字段一致(读取时若包缺失则跳过并打印 SKIP)。
- [ ] **Step 2: 确认失败 → 重写**:以 `main` 当前 `npm test` 清单、已知限制(本计划各 [GUI] 项、ARCH-02/05 未修)为验收依据;不写没有验证过的"100% 通过"。
- [ ] **Step 3: 提交** `docs: 重写基线与验收文档,补齐第三方声明`

**批次 D 验收:** `npm test` 通过;文档中的每个数字可由测试复算。合并:快进回 `main`。

---

## 执行顺序与风险

1. 顺序 **A → B → C → D**:A、B 是"正确性",C 是体验,D 依赖前三批落地后的真实能力口径(D 最后写,避免文档再次漂移)。
2. 风险最高的是 **B.3(锁回收)与 B.6(单实例锁)**:B.3 的回收逻辑有并发竞态,必须用 B.1 的并发用例压测(循环 50 次);B.6 改了未打包的 `main.js`,Node 14 语法错误会让应用启动即崩溃——测试里加 `node --check src/main.js`。
3. 本计划**不修**:ARCH-02/05(Phase 3)、CSP、DRW-12(D4)、业务建模 DRW-06/07/08/20(留下一份计划)、AI-03~10(留下一份计划)。
4. 每个批次结束按上一轮流程做一次整批终审 + 一轮修复,再合并;账本放 `.superpowers/sdd/2026-11-24-cs-m-tier2-correctness/`。

## Self-Review

- **覆盖:** 报告第二梯队 7(A.1~A.7,含 hash 读取拷贝、版本号/分叉在上一轮已完成、字典校验已完成、就绪动态=A.6、删除同事务=A.5)、8(B.1~B.6,DRW-12 按 D4 排除)、9(D.1/D.2)、10(C.1/C.2)、11(C.3)均有任务。上一轮遗留的"审计未接 UI、分叉升级提示"在 A.7。
- **类型一致:** `discardMetricDraft`、`listDefinitionDependents`、`getMetricReadiness`、`normalizeMetricPlatform`、`parseLockInfo`/`isLockStale`、`ddlLanguageFor`、`getRootCreateMenu`、`SESSION_STALE` 在定义与使用处名称一致。
- **执行时需先读代码再定的点(不是遗漏):** A.1 中哪些现有测试依赖活引用;A.4 `governance.js` 里"废弃"标记的实际存储形式;A.5 两个删除入口外是否还有其他删字段路径;B.2 `isSessionError` 的匹配方式与 IPC 包装位置;C.2 逻辑实体编辑器顶部栏的具体组件;D.2 `docs/` 下的真实文件名。
- **无法本机验证:** 所有 [GUI] 项;B.6 与 `main.js` 相关改动只能做语法与源码断言。
