# CS-M 阶段 1:边界与格式 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 落地产品架构方案的阶段 1:统一元数据格式与全局 ID、数据项目发布元数据、指标库独立成项目、数据建模工作台菜单重组、画图/业务工作区与其他模块解耦。

**Architecture:** 新增纯逻辑层 `src/lib/metadata/`(全局 ID、模型元数据导出、校验)。数据项目每次保存时在工程文件旁写出一份元数据旁路文件(sidecar),指标库项目通过"关联模型"读取 sidecar 并在自身文件里保存快照,由快照拼出指标库已有 API 需要的 `source` 视图,指标库只写回自己的 `profile.metricPlatform`。数据建模工作台去掉指标入口与模型侧指标联动;画图/业务项目只保留自己的导航,并用依赖边界测试守住解耦。

**Tech Stack:** Electron 13.1.7、React 16.8.6、webpack 4、Babel 7;测试为 `node` 直跑脚本,由 `tests/run-all.cjs` 的 `TESTS` 数组驱动。

**Spec:** 产品架构方案 https://claude.ai/artifact/7rFreYL7fofH9aKyrx1Uyw(章节"各平台边界与用户""统一元数据模型草案""分阶段路线图""已确认的决定与风险")。已确认:目标用户为个人与小组(路线 A,本地,不建服务端);没有存量指标数据,不做迁移;先不做调度;画图/业务先作为附属工作区但要解耦。

## Global Constraints

- 仓库 `/Github/CS-M`,基线分支 `fix/v0.5.1-tier1-tier2`(HEAD `376d189`,已推送,未合并远程 `main`)。本计划在其上新建分支;**不 push、不合并 main**,除非用户明确要求。
- 提交信息简体中文,**不得带任何 AI 名字/署名**(用户 `CLAUDE.md`)。本机无 git 身份:`git -c user.name="Chen Chenchen" -c user.email="chenchenchen.worker@gmail.com" commit …`。
- `src/` 内不得新增 `??`;`src/lib/metrics/*` 与新的 `src/lib/metadata/*` 沿用 `== null` 写法;主进程文件(`src/main.js`、`public/*.js`)不改。
- 新增文案 zh/en 同时补(`tests/test-i18n-parity.mjs` 守门);新测试同次提交追加进 `tests/run-all.cjs`。
- 已有测试不得变红(基线 `npm test` 39 pass / 0 fail / 1 skip);每批结束 `npm run build` 成功。
- 兼容:旧数据项目(无 `metadataId`、含或不含 `profile.metricPlatform`)照常打开;本阶段**不改写**旧项目里的 `profile.metricPlatform`(不迁移、不删除,只是不再在数据工作台展示)。兼容标识 `.pdma.json`、`.pdmaner-write-lock`、`importPDManer` 不得替换。
- 元数据旁路文件写入失败**不得**让保存失败;只记日志并给出一次可读提示。
- 本机无 Electron:标 **[GUI]** 的项只进验收清单(`docs/UAT.md` 当前节),不得宣称已验证。

## Review Focus

1. 被关联的数据项目被移动、改名或删除:指标库照常打开,用快照工作,"同步模型"给出可读错误,已有绑定不丢。
2. 复制出来的工程文件带着同一个 `metadataId`:关联第二个同 ID 项目时必须拒绝并说明,不能静默把两份模型混在一起。
3. 同步后模型里字段被删或指纹变化:命中的绑定标记 `unresolved`,快照更新,指标定义与已发布版本哈希不变;同一快照重复同步是空操作。
4. 指标库里保存:只写指标库文件;拼出来的模型视图(`entities` 等)绝不落进指标库文件。
5. 旧数据项目里残留的 `profile.metricPlatform`:打开、编辑、保存后原样保留,不报错、不展示。

## 需要你确认的决定(不阻塞开工,执行时按"推荐"处理)

| # | 决定 | 推荐 | 若错的代价 |
|---|---|---|---|
| P1 | 指标库如何引用模型 | 关联数据项目的 sidecar(`<工程名>.metadata.json`),快照存进指标库文件,手动"同步模型" | 模型改了要手动同步才看到失效 |
| P2 | 数据工作台里的指标联动(字段面板的"指标"页签、删字段前的指标影响提示) | 本阶段移除;影响在指标库同步时以"失效"呈现 | 删字段前不再提示有指标在用 |
| P3 | 项目全局 ID | 顶层新增 `metadataId`(UUID),旧项目在下次保存时补上,其余内容不动 | 复制文件会带同一 ID(由 Review Focus 2 拦截) |
| P4 | 画图/业务项目的导航 | 只保留各自入口(画图 7 / 业务 8),去掉模型、标准、交付、版本 | 画图项目里看不到版本页 |
| P5 | 从指标库"打开模型" | 本阶段只提示模型所在的数据项目名与路径,不跨项目跳转 | 需要用户自己去打开数据项目 |

---

# 批次 E — 统一元数据格式与全局 ID(分支 `feat/p1-metadata`)

### Task E.1: 全局 ID 与项目 `metadataId`

**Files:** Create `src/lib/metadata/globalId.js`;Test `tests/metadata/global-id-test.cjs`(新建 `tests/metadata/`,并入 run-all;加载方式参照 `tests/metrics/loader.cjs`)。

**Interfaces (Produces):**
- `makeGlobalId(type: string, projectId: string, objectId: string): string` → `` `${type}:${projectId}:${objectId}` ``;任一参数为空或含 `:` 时抛 `Error`。
- `parseGlobalId(gid: string): {type, projectId, objectId} | null`(格式不符返回 `null`)。
- `ensureProjectMetadataId(dataSource: object, newId: () => string): {dataSource: object, created: boolean}` — 已有非空字符串 `metadataId` 原样返回(引用相等、`created:false`);否则返回浅拷贝并加上 `metadataId`。`newId` 由调用方注入(生产用 `src/lib/Math.js` 的 `Math.uuid`)。

- [ ] **Step 1: 失败测试**:`makeGlobalId('Field','p1','f1') === 'Field:p1:f1'`;空参数和含 `:` 的参数抛错;`parseGlobalId` 往返一致,`'a:b'`、`''`、`null` 返回 `null`;`ensureProjectMetadataId` 对已有 ID 返回同一引用,对缺失 ID 返回新对象且不修改入参(深冻结入参后调用不抛)。
- [ ] **Step 2: 确认失败 → 实现 → 通过** `node tests/metadata/global-id-test.cjs`
- [ ] **Step 3: 提交** `feat(元数据): 新增全局 ID 与项目 metadataId`

### Task E.2: 模型元数据导出与校验

**Files:** Create `src/lib/metadata/format.js`、`src/lib/metadata/index.js`;Test `tests/metadata/format-test.cjs`。

**Interfaces:**
- Consumes: E.1 的 `makeGlobalId`;`src/lib/metrics/hash.js` 的 `contentHash`(复用,不另写哈希)。
- Produces:
  - `METADATA_FORMAT_VERSION = 1`
  - `exportModelMetadata(dataSource, {generatedAt: string}): MetadataDoc`
  - `MetadataDoc = {meta: {formatVersion, projectId, projectName, module: 'data', generatedAt, contentHash}, objects: MetaObject[], relations: MetaRelation[]}`
  - `MetaObject = {gid, type: 'Entity'|'Field', objectId, layer?: 'concept'|'logic'|'physical', name, label, parentGid?, dataType?, fingerprint}`(Entity 来自 `conceptEntities`/`logicEntities`/`entities`,`name`=defKey,`label`=defName;Field 带 `dataType` 与 `parentGid`)
  - `MetaRelation = {type: 'contains'|'derivedFrom', from: gid, to: gid}`(`contains`:实体→字段;`derivedFrom`:物理表→逻辑实体(`logicalEntityId`)、逻辑实体→概念实体(读取现有概念-逻辑关联,先读 `src/lib/concept_logical_links.js`))
  - `validateMetadataDoc(doc): {ok: boolean, errors: Array<{code, path}>}` — 检查版本号、gid 格式、gid 唯一、关系两端存在。
  - `fingerprint` = `contentHash` 作用于对象自身的语义字段(Entity:name、label、layer、字段 ID 列表;Field:name、label、dataType),不含时间戳;`meta.contentHash` 作用于 `objects`+`relations`。
- 输入要求:`dataSource.metadataId` 必须存在(缺失抛 `Error('METADATA_ID_REQUIRED')`,由调用方先调 `ensureProjectMetadataId`);`null` 元素与缺字段的实体跳过不抛。

- [ ] **Step 1: 失败测试**:用 `tests/fixtures` 下一个现有数据项目夹具(或在测试内构造含概念、逻辑、物理各一张表的小工程):对象数与关系数精确断言;同一输入两次导出(`generatedAt` 不同)的 `objects`、`relations`、`meta.contentHash` 相同;改一个字段的 `type` 只改变该字段与所在实体的 `fingerprint`;`validateMetadataDoc` 对导出结果 `ok:true`,对重复 gid、悬挂关系、错误版本号分别给出对应 `code`;含 `null` 实体、无 `fields` 的实体不抛。
- [ ] **Step 2: 确认失败 → 实现 → 通过** `node tests/metadata/format-test.cjs && npm test`
- [ ] **Step 3: 提交** `feat(元数据): 新增模型元数据导出与格式校验`

### Task E.3: 数据项目保存时写出元数据 sidecar

**Files:** Create `src/lib/metadata/sidecar.js`;Modify `src/actions/core/index.js:144-200`(`saveProject` 成功分支,另存为与普通保存都要);Test `tests/metadata/sidecar-test.cjs`。

**Interfaces:**
- `sidecarPathFor(projectPath: string): string` — `/a/b/订单.pdma.json` → `/a/b/订单.metadata.json`;仅以 `.json` 结尾时去掉 `.pdma.json` 或 `.json`。
- `writeModelSidecar(projectPath, dataSource, {fs, now}): Promise<{ok: boolean, path?: string, error?: string}>` — 只处理 `module` 为 `data` 或缺失的项目(画图、业务、指标库返回 `{ok:true, skipped:true}`);原子写(临时文件 + rename),`fs` 注入便于测试;任何异常转成 `{ok:false, error}`,**不抛**。
- `saveProject` 在调用保存前用 `ensureProjectMetadataId` 补 ID(补上的 ID 进入本次保存的数据),保存成功后调用 `writeModelSidecar`;返回 `ok:false` 时 `console.warn` 一次,并通过现有 `Message` 给出一条可读提示(新文案 `metadata.sidecarWriteFailed`,zh/en)。

- [ ] **Step 1: 失败测试**:路径换算(含 Windows 风格路径与无 `.pdma` 的 `.json`);用内存假 fs:成功写出且内容通过 `validateMetadataDoc`;`writeFile` 抛错时返回 `ok:false` 且无残留临时文件;画图项目被跳过;源码断言 `saveProject` 两个分支都调用了 `writeModelSidecar`,且调用位于保存成功之后。
- [ ] **Step 2: 确认失败 → 实现 → 通过**;`npm test && npm run build`
- [ ] **Step 3: 提交** `feat(元数据): 数据项目保存时写出元数据旁路文件`
- [ ] **Step 4: [GUI]** 保存数据项目后工程旁出现 `<工程名>.metadata.json`;把目录设为只读后保存仍成功并出现一次提示。

**批次 E 验收:** `npm test`、`npm run build` 通过;快进合并回本地 `fix/v0.5.1-tier1-tier2` 后开下一批次(下同)。

---

# 批次 F — 指标库独立成项目(分支 `feat/p1-metrics-project`)

### Task F.1: 指标库项目结构与模型视图

**Files:** Create `src/lib/metrics/project.js`;Modify `src/lib/metrics/index.js`(导出);Test `tests/metrics/project-test.cjs`。

**Interfaces:**
- Consumes: E.2 的 `MetadataDoc`、`validateMetadataDoc`;`markMetricBindingsUnresolved`(`src/lib/metrics/binding.js`)。
- Produces:
  - 指标库文件形状:`{module: 'metrics', name, metadataId, version, profile: {metricPlatform: {...}}, modelLinks: ModelLink[]}`,`ModelLink = {projectId, path, projectName, snapshot: MetadataDoc, syncedAt}`(`path` 为相对指标库文件的相对路径)。
  - `createMetricsProject({name, metadataId}): object` — 空指标库(`metricPlatform` 用 `src/lib/metrics/store.js` 现有的初始结构)。
  - `buildMetricsModelView(project): object` — 返回现有指标 API 可直接使用的 `source`:`{...project, entities, logicEntities, conceptEntities}`,三个集合由所有 `modelLinks[].snapshot` 的 Entity/Field 还原(`id`=objectId,`defKey`=name,`defName`=label,`type`=dataType,`fields:[{id, defKey, defName, type}]`);物理表的 `logicalEntityId` 由 `derivedFrom` 还原。
  - `mergeMetricsView(project, nextView): object` — 只取 `nextView.profile.metricPlatform` 写回 project,`entities` 等拼出的集合一律丢弃;`profile.metricPlatform` 未变时返回原 `project`(引用相等)。
  - `linkModel(project, doc, path): {ok, project?, errors?}` — `validateMetadataDoc` 不通过、`doc.meta.projectId` 已关联(返回 `MODEL_ALREADY_LINKED`)、与已关联快照的 objectId 冲突(`MODEL_ID_CONFLICT`)、`doc.meta.projectId === project.metadataId` 时拒绝。
  - `syncModel(project, projectId, newDoc, {now}): {ok, project?, report: {removed: string[], changed: string[]}}` — 比较新旧快照:旧快照有、新快照无的 Field/Entity → `removed`;`fingerprint` 不同 → `changed`;对 `removed` 命中的绑定调用 `markMetricBindingsUnresolved`(失效原因沿用现有 code),再替换快照;新快照与旧快照 `meta.contentHash` 相同时原样返回 project(空操作)。
  - `unlinkModel(project, projectId): project` — 移除关联;引用该模型的绑定全部标记 `unresolved`。

- [ ] **Step 1: 失败测试**(覆盖 Review Focus 2/3/4):`buildMetricsModelView` 还原出的实体能被现有 `publishMetricRevision`、`getMetricReadiness`、`getLineageImpact` 使用(用 E.2 导出的夹具快照建一条原子指标并发布);`mergeMetricsView` 产物 `JSON.stringify` 后不含 `entities`/`logicEntities`/`conceptEntities` 键;同 projectId 重复关联、objectId 冲突、关联自身三种拒绝;同步删除一个被绑定字段后绑定为 `unresolved`、已发布版本 hash 不变、`report.removed` 含该字段 gid;同一快照再同步返回同一引用;`unlinkModel` 后绑定全部 `unresolved`。
- [ ] **Step 2: 确认失败 → 实现 → 通过** `node tests/metrics/project-test.cjs && npm test`
- [ ] **Step 3: 提交** `feat(指标): 新增独立指标库项目结构与模型快照视图`

### Task F.2: 指标库项目的创建、打开与工作台

**Files:** Modify `src/lib/moduleRegistry.js`(指标平台去掉 `sharedProject`,`kind:'metrics'` 可独立创建)、`src/app/home/Home.js:220-260`(指标卡片改为新建/打开指标库)、`src/app/home/CreateProjectModal.js:18-71`(新增指标库类型,`module:'metrics'`,初始数据用 `createMetricsProject`)、`src/app/home/index.js:20-40`(删除 `metricsEntry`/`_openMetricsProject` 意图通道)、`src/app/main/index.js`(`module==='metrics'` 时初始 `menuType='11'`,整页渲染 `MetricsWorkbench`,`source=buildMetricsModelView(dataSource)`,`updateDataSource=v => update(mergeMetricsView(dataSource, v))`,不挂模型资源树/属性栏)、`src/app/workbench/navigation.js`(`module==='metrics'` 只有指标一个入口);Create `src/app/metrics/ModelLinksPage.js`(指标工作台内新导航项"模型来源":列出关联、关联数据项目(系统文件选择 `.metadata.json`)、同步、取消关联;同步结果显示 `report` 计数);zh/en 文案;Test 追加到 `tests/test-ux-p1.mjs`(更新 `getProjectCreatableModules` 期望为四项)与新建 `tests/test-metrics-project-ui.mjs`(纯函数部分)。

**Interfaces:** Consumes F.1 全部导出。从指标库"打开模型"(`onOpenModel`)只弹提示,内容为该模型所在的数据项目名与 `path`(决定 P5)。关联文件缺失或无法读取时,同步给出可读错误(`metrics.links.fileMissing`),快照与绑定不动(Review Focus 1)。

- [ ] **Step 1: 失败测试**:`getProjectCreatableModules()` 的 id 为 `data-modeling`、`business-modeling`、`drawing-platform`、`metric-platform`;`getWorkbenchPrimaryNavs('metrics')` 只有 `metrics`;抽出的纯函数 `resolveLinkPath(projectPath, linkPath)`(相对 ↔ 绝对)往返正确;同步时文件读取失败返回 `{ok:false, code:'LINK_FILE_MISSING'}` 且 project 引用不变。
- [ ] **Step 2: 确认失败 → 实现 → 通过**;`npm test && npm run build`
- [ ] **Step 3: 提交** `feat(指标): 指标库成为独立项目,通过模型来源关联数据项目`
- [ ] **Step 4: [GUI]** 新建指标库 → 关联一个数据项目的 `.metadata.json` → 建原子指标并绑定字段 → 保存后指标库文件里没有模型集合;在数据项目里删掉该字段并保存 → 指标库"同步模型"后绑定显示失效;把数据项目文件挪走 → 指标库照常打开,同步给出可读错误。

---

# 批次 G — 数据建模工作台菜单重组与指标解耦(分支 `feat/p1-data-workbench`)

### Task G.1: 去掉数据工作台里的指标入口与联动(决定 P2)

**Files:** Modify `src/app/workbench/navigation.js`(数据项目左轨去掉 `metrics`)、`src/app/main/index.js`(数据项目不再挂 `MetricsWorkbench`、`metricsKeepAlive`、`metricsOpenRequest`、`openModelFromMetrics` 与指标定位事件)、`src/app/container/entity/index.js:15,172`、`src/app/container/logicentity/index.js:16,159`、`src/app/container/conceptentity/index.js:5,68`(去掉 `ModelMetricPanel` 页签)、`src/app/container/entity/EntityFields.js:5,53`、`src/app/container/logicentity/NewLogicEntity.js:11,158`(去掉 `makeFieldsDeleteCheck`,删除恢复为原有直接删除);Test 新建 `tests/test-module-boundaries.cjs`(本任务先写"数据侧"规则)。

- [ ] **Step 1: 失败测试** `test-module-boundaries.cjs`:扫描 `src/app/container/**`、`src/app/workbench/**` 的 import,断言不引用 `src/app/metrics/**`(`src/app/main/index.js` 作为宿主除外,但它也不得再引用 `MetricsWorkbench` 以外的指标 UI);`getWorkbenchPrimaryNavs('data')` 不含 `metrics`;旧数据项目夹具(含 `profile.metricPlatform`)经数据侧任意写操作(建表、删字段)后 `profile.metricPlatform` 深相等(Review Focus 5)。
- [ ] **Step 2: 确认失败 → 实现 → 通过**;删除因此失去调用方的代码(`deleteImpact.js` 若只服务于数据侧则一并删除,其测试随之调整;判断依据写进报告)。`npm test && npm run build`
- [ ] **Step 3: 提交** `refactor(工作台): 数据建模工作台移除指标入口与模型侧指标联动`

### Task G.2: 左轨重组为 模型 / 总览 / 标准 / 质量 / 交付 / 数据库 / 版本

**Files:** Modify `src/app/workbench/navigation.js`(`DATA_WORKBENCH_PRIMARY_NAVS`:新增 `{id:'quality', menuType:'5', icon:'fa-check-square-o', activeMenuTypes:['5']}`,顺序 model、overview、standard、quality、delivery、database、versions)、`src/app/workbench/WorkbenchShell.js`(`WB_RAIL_ICONS` 与图标、规则检查原有的其他入口保持可用)、zh/en(`workbench.nav.quality` 等);Test 追加到 `tests/test-module-boundaries.cjs` 或现有工作台导航测试(先 grep `getWorkbenchPrimaryNavs` 的现有测试)。

- [ ] **Step 1: 失败测试**:`getWorkbenchPrimaryNavs('data').map(n => n.id)` 精确等于 `['model','overview','standard','quality','delivery','database','versions']`;只读模式下 `standard`、`versions` 仍按 `readOnlyHidden` 隐藏;每个 `id` 在 zh/en 都有标签。
- [ ] **Step 2: 确认失败 → 实现 → 通过**;`npm test && npm run build`
- [ ] **Step 3: 提交** `feat(工作台): 数据建模左轨重组,规则检查作为质量入口`
- [ ] **Step 4: [GUI]** 数据项目左轨顺序与图标;点"质量"进入规则检查;只读时标准、版本隐藏。

---

# 批次 H — 画图/业务工作区解耦(分支 `feat/p1-drawing-decouple`)

### Task H.1: 画图/业务项目只保留自己的导航(决定 P4)

**Files:** Modify `src/app/workbench/navigation.js`(`LEGACY_WORKBENCH_PRIMARY_NAVS` 拆为 `module==='drawing'` → `[drawing]`、`module==='business'` → `[business]`)、`src/app/main/index.js`(这两类项目不渲染模型资源树、属性栏和数据侧弹窗入口;`navigatePlatform` 在非数据项目里遇到 `module:'data'` 请求时不跳转,改为提示"该引用位于数据建模项目",新文案 zh/en);Test 追加到 `tests/test-module-boundaries.cjs`。

- [ ] **Step 1: 失败测试**:`getWorkbenchPrimaryNavs('drawing')` 的 id 为 `['drawing']`,`'business'` 为 `['business']`;抽出纯函数 `canNavigateToDataAsset(module)`:`data` 或缺失为 `true`,`drawing`/`business`/`metrics` 为 `false`。
- [ ] **Step 2: 确认失败 → 实现 → 通过**;`npm test && npm run build`
- [ ] **Step 3: 提交** `refactor(画图): 画图与业务项目只保留各自导航`

### Task H.2: 代码依赖边界

**Files:** Modify `tests/test-module-boundaries.cjs`;按测试结果修改违规文件(预计 `src/app/drawing/platform/*` 引用了 `src/app/ai/integration/*`——AI 面板属于共享能力,列入白名单并写明原因)。

- [ ] **Step 1: 失败测试**:`src/app/drawing/**`、`src/app/business/**`、`src/lib/drawing_platform.js`、`src/lib/businessStorage.js` 不得 import `src/app/container/**`、`src/app/workbench/**`、`src/app/metrics/**`、`src/lib/metrics/**`、`src/lib/metadata/**`;反向 `src/app/container/**`、`src/app/workbench/**`、`src/app/metrics/**` 不得 import `src/app/drawing/**`、`src/app/business/**`;只允许宿主 `src/app/main/index.js` 同时引用两侧;白名单写在测试文件顶部,每条带原因。
- [ ] **Step 2: 确认失败 → 消除违规或列白名单 → 通过**;`npm test && npm run build`
- [ ] **Step 3: 提交** `test(架构): 增加画图业务与数据指标之间的依赖边界测试`
- [ ] **Step 4: [GUI]** 打开画图项目只看到画图入口;业务项目只看到业务入口;业务里引用数据资产时给出提示,不报错。

---

# 批次 I — 文档与收尾(分支 `docs/p1-boundaries`)

### Task I.1: 文档同步

**Files:** Modify `README.md`(产品结构:数据建模工作台 / 指标库 / 设计画图三类项目)、`CHANGELOG.md`("未发布"节补阶段 1 变化与行为变化:数据工作台不再有指标入口和字段指标页签;删字段前不再提示指标影响;画图/业务项目导航精简;新增 `.metadata.json` 旁路文件)、`docs/UAT.md` 与 `docs/ACCEPTANCE.md` 当前节(补本计划全部 [GUI] 项);`tests/test-docs-claims.cjs` 如有断言需同步。

- [ ] **Step 1:** 改文档;`node tests/test-docs-claims.cjs && npm test`
- [ ] **Step 2: 提交** `docs: 同步阶段 1 的项目结构与行为变化`

---

## 执行顺序与风险

1. 顺序 E → F → G → H → I。G 必须在 F 之后:先有独立指标库,再从数据工作台移除指标入口,中间不能出现"指标无处可用"的提交。
2. 风险最高的是 F.2 和 G.1:都要改 `src/app/main/index.js` 这个约 3000 行的宿主文件。改动只做"按 module 分流挂载",不顺手重构;每个任务结束都跑 `npm run build`。
3. 本计划不做:代码层与 SQL 血缘(阶段 2)、指标血缘视图与一致性报告(阶段 3)、指标与标签的元数据导出(阶段 3 用到时再加)、安全底座(阶段 2 门槛)。

## Self-Review

- **覆盖:** 方案阶段 1 的四项——统一元数据格式与全局 ID(E.1、E.2)、工作区索引(以 sidecar + 指标库快照落地,E.3、F.1)、指标库独立成项目(F.1、F.2)、菜单重组(G.2)、画图解耦(H.1、H.2)——都有任务;"已确认的决定"四条分别体现在路线 A(无服务端)、无迁移(Global Constraints、Review Focus 5)、不做调度(范围外)、画图附属但解耦(H)。
- **类型一致:** `metadataId`、`makeGlobalId`、`MetadataDoc`、`exportModelMetadata`、`validateMetadataDoc`、`writeModelSidecar`、`buildMetricsModelView`、`mergeMetricsView`、`linkModel`、`syncModel`、`unlinkModel`、`getWorkbenchPrimaryNavs`、`canNavigateToDataAsset` 在定义与使用处一致。
- **执行时先读代码再定的点:** E.2 概念-逻辑关联的存储位置;F.2 `MetricsWorkbench` 里 `onOpenModel` 的调用点与导航项注册方式;G.1 `deleteImpact.js` 是否还有其他调用方;H.2 现有依赖违规的真实清单。
