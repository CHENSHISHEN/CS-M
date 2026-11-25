// 指标库独立项目结构与模型快照视图（Task F.1）：
// - createMetricsProject 空指标库形状；
// - buildMetricsModelView 由关联快照还原 entities/logicEntities/conceptEntities，可直接供现有指标 API 使用；
// - mergeMetricsView 只写回 profile.metricPlatform，模型集合绝不落进指标库文件；
// - linkModel / syncModel / unlinkModel 的拒绝条件、失效标记与空操作。
// 复跑：node tests/metrics/project-test.cjs（仓库根目录）。合成数据，真实加载 src/lib/metric_platform 与 src/lib/metadata。
const assert = require('assert/strict');
const path = require('path');
const {loadMetricApi, loadEsModule, PROJECT_ROOT} = require('./loader.cjs');

const api = loadMetricApi();
const metadata = loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metadata', 'index.js')).exports;
const fixtures = require('./core-fixtures.cjs');

let passed = 0;
let failed = 0;
const failures = [];
const test = (name, fn) => {
  try {
    fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    failures.push({name, error});
    console.log(`FAIL ${name}`);
    console.log(`     ${error && error.message ? error.message.split('\n')[0] : error}`);
  }
};

const ok = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  return result;
};
const codesOf = result => (result.errors || []).map(item => item.code);

// ---- 夹具：内联数据项目 → E.2 导出的元数据快照 ----
const ORDER_FIELDS = [
  {id: 'field-order-id', defKey: 'order_id', defName: '订单号', type: 'VARCHAR'},
  {id: 'field-paid-amount', defKey: 'paid_amount', defName: '支付金额', type: 'DECIMAL'},
  {id: 'field-paid-at', defKey: 'paid_at', defName: '支付时间', type: 'DATETIME'},
  {id: 'field-channel', defKey: 'channel', defName: '渠道', type: 'VARCHAR'},
  {id: 'field-status', defKey: 'status', defName: '订单状态', type: 'VARCHAR'},
  {id: 'field-is-test', defKey: 'is_test', defName: '测试单', type: 'BOOLEAN'},
  {id: 'field-is-void', defKey: 'is_void', defName: '作废单', type: 'BOOLEAN'},
];

// id 顺序（entity-a-refund 在前）与 defKey 顺序（trade_order 在前）相反，用于验证实体不按 gid 排序
const dataProject = () => ({
  name: '交易数据',
  metadataId: 'dp-trade',
  entities: [
    {id: 'entity-trade-order', defKey: 'trade_order', defName: '交易订单', type: 'P',
      logicalEntityId: 'logic-order', fields: ORDER_FIELDS.slice()},
    {id: 'entity-a-refund', defKey: 'zz_refund', defName: '退款', type: 'P',
      fields: [{id: 'field-refund-id', defKey: 'refund_id', defName: '退款单号', type: 'VARCHAR'}]},
  ],
  logicEntities: [{id: 'logic-order', defKey: 'order_l', defName: '订单逻辑',
    fields: [{id: 'logic-field-amount', defKey: 'amount', defName: '金额', type: 'DECIMAL'}]}],
  conceptEntities: [{id: 'concept-trade', defKey: 'trade', defName: '交易', fields: []}],
});

const exportDoc = (source, projectFile) => metadata.exportModelMetadata(source, {
  generatedAt: '2026-11-25 10:00:00',
  projectFile: projectFile === undefined ? '交易数据.pdma.json' : projectFile,
});

const otherProject = () => ({
  name: '用户数据',
  metadataId: 'dp-user',
  entities: [{id: 'entity-user', defKey: 'user', defName: '用户', type: 'P',
    fields: [{id: 'field-user-id', defKey: 'user_id', defName: '用户号', type: 'VARCHAR'}]}],
  logicEntities: [],
  conceptEntities: [],
});

const REV = 'mrev-proj-amount';
const ENTITY = 'entity-trade-order';
const AMOUNT = 'field-paid-amount';

const linkedLibrary = () => {
  const project = api.createMetricsProject({name: '指标库', metadataId: 'ml-1'});
  return ok(api.linkModel(project, exportDoc(dataProject()), '../data/交易数据.metadata.json',
    {now: '2026-11-25 10:01:00'})).project;
};

// 在模型视图上建原子指标、发布、确认计算绑定，再合并回指标库
const publishedLibrary = () => {
  const project = linkedLibrary();
  let view = api.buildMetricsModelView(project);
  view = ok(api.createMetricDraft(view, {
    ...fixtures.paidAmountAtomic('metric-proj-amount'), revisionId: REV,
  })).source;
  view = ok(api.publishMetricRevision(view, REV, {})).source;
  view = ok(api.createMetricBinding(view, {
    id: 'bind-proj-amount',
    role: 'COMPUTES_FROM', revisionId: REV, state: 'confirmed',
    modelRef: {collection: 'entities', objectId: ENTITY, fieldId: AMOUNT},
    mapping: {aggregate: 'SUM', timeFieldId: 'field-paid-at'},
    evidence: {kind: 'manual', confirmedBy: 'user-owner'},
  })).source;
  view = ok(api.createMetricBinding(view, {
    id: 'bind-proj-refund',
    role: 'CONSUMED_BY', revisionId: REV, state: 'confirmed',
    modelRef: {collection: 'entities', objectId: 'entity-a-refund'},
    evidence: {kind: 'manual', confirmedBy: 'user-owner'},
  })).source;
  return api.mergeMetricsView(project, view);
};

const bindingOf = (project, id) =>
  project.profile.metricPlatform.bindings.filter(item => item.id === id)[0];
const revisionHash = project =>
  project.profile.metricPlatform.revisions.filter(item => item.id === REV)[0].hash;

const withoutField = (source, entityId, fieldId) => ({
  ...source,
  entities: source.entities.map(entity => (entity.id === entityId
    ? {...entity, fields: entity.fields.filter(field => field.id !== fieldId)} : entity)),
});

// ---- createMetricsProject ----
test('createMetricsProject：空指标库形状，metricPlatform 用 store 初始结构', () => {
  const project = api.createMetricsProject({name: '指标库', metadataId: 'ml-1'});
  assert.equal(project.module, 'metrics');
  assert.equal(project.name, '指标库');
  assert.equal(project.metadataId, 'ml-1');
  assert.ok(Object.prototype.hasOwnProperty.call(project, 'version'));
  assert.deepEqual(project.profile.metricPlatform, api.emptyMetricPlatform());
  assert.deepEqual(project.modelLinks, []);
  const keys = Object.keys(JSON.parse(JSON.stringify(project)));
  ['entities', 'logicEntities', 'conceptEntities'].forEach(key => assert.ok(keys.indexOf(key) < 0, key));
  assert.equal(api.createMetricsProject({name: 'x', metadataId: 'y', version: '0.5.0'}).version, '0.5.0');
});

// ---- linkModel ----
test('linkModel：保存 projectId/projectName/projectFile/path/snapshot/syncedAt', () => {
  const project = linkedLibrary();
  assert.equal(project.modelLinks.length, 1);
  const link = project.modelLinks[0];
  assert.equal(link.projectId, 'dp-trade');
  assert.equal(link.projectName, '交易数据');
  assert.equal(link.projectFile, '交易数据.pdma.json');
  assert.equal(link.path, '../data/交易数据.metadata.json');
  assert.equal(link.syncedAt, '2026-11-25 10:01:00');
  assert.deepEqual(link.snapshot, exportDoc(dataProject()));
});

test('linkModel：同 projectId 重复关联 → MODEL_ALREADY_LINKED，project 不变', () => {
  const project = linkedLibrary();
  const result = api.linkModel(project, exportDoc(dataProject()), 'copy.metadata.json');
  assert.equal(result.ok, false);
  assert.deepEqual(codesOf(result), ['MODEL_ALREADY_LINKED']);
  assert.equal(project.modelLinks.length, 1);
});

test('linkModel：objectId 与已关联快照冲突 → MODEL_ID_CONFLICT', () => {
  const project = linkedLibrary();
  // 复制工程后换了 metadataId，但对象 ID 仍相同
  const copied = {...dataProject(), metadataId: 'dp-copy'};
  const result = api.linkModel(project, exportDoc(copied), 'copy.metadata.json');
  assert.equal(result.ok, false);
  assert.equal(codesOf(result)[0], 'MODEL_ID_CONFLICT');
});

test('linkModel：关联自身 → MODEL_SELF_LINK', () => {
  const project = api.createMetricsProject({name: '指标库', metadataId: 'dp-trade'});
  const result = api.linkModel(project, exportDoc(dataProject()), 'self.metadata.json');
  assert.equal(result.ok, false);
  assert.deepEqual(codesOf(result), ['MODEL_SELF_LINK']);
});

test('linkModel：格式校验不通过 → 沿用校验 code', () => {
  const project = api.createMetricsProject({name: '指标库', metadataId: 'ml-1'});
  const result = api.linkModel(project, {meta: {formatVersion: 99}}, 'bad.metadata.json');
  assert.equal(result.ok, false);
  assert.equal(codesOf(result)[0], 'UNSUPPORTED_FORMAT_VERSION');
  assert.equal(api.linkModel(project, null, 'x').errors[0].code, 'INVALID_DOC');
});

test('linkModel：两个不同项目可同时关联', () => {
  const project = ok(api.linkModel(linkedLibrary(), exportDoc(otherProject(), null), 'user.metadata.json')).project;
  assert.deepEqual(project.modelLinks.map(link => link.projectId), ['dp-trade', 'dp-user']);
  const view = api.buildMetricsModelView(project);
  assert.ok(view.entities.some(entity => entity.id === 'entity-user'));
});

// ---- buildMetricsModelView ----
test('buildMetricsModelView：还原三层集合、字段按 position、实体按 defKey、logicalEntityId 由 derivedFrom 还原', () => {
  const project = linkedLibrary();
  const view = api.buildMetricsModelView(project);
  assert.deepEqual(view.entities.map(entity => entity.defKey), ['trade_order', 'zz_refund']);
  const order = view.entities[0];
  assert.equal(order.id, ENTITY);
  assert.equal(order.defName, '交易订单');
  assert.equal(order.logicalEntityId, 'logic-order');
  assert.deepEqual(order.fields, ORDER_FIELDS);
  assert.equal(view.entities[1].logicalEntityId, undefined);
  assert.deepEqual(view.logicEntities.map(entity => entity.id), ['logic-order']);
  assert.deepEqual(view.logicEntities[0].fields,
    [{id: 'logic-field-amount', defKey: 'amount', defName: '金额', type: 'DECIMAL'}]);
  assert.deepEqual(view.conceptEntities, [{id: 'concept-trade', defKey: 'trade', defName: '交易', fields: []}]);
  // 视图不修改入参、保留指标库其余键
  assert.equal(project.entities, undefined);
  assert.equal(view.metadataId, 'ml-1');
  assert.equal(view.profile, project.profile);
});

test('buildMetricsModelView：无关联或损坏的 modelLinks 不抛错，集合为空', () => {
  const view = api.buildMetricsModelView(api.createMetricsProject({name: 'x', metadataId: 'y'}));
  assert.deepEqual([view.entities, view.logicEntities, view.conceptEntities], [[], [], []]);
  const broken = api.buildMetricsModelView({module: 'metrics', modelLinks: [null, {snapshot: 'bad'}, {}]});
  assert.deepEqual(broken.entities, []);
});

test('视图供现有指标 API 使用：发布、动态就绪、影响分析', () => {
  const project = publishedLibrary();
  const view = api.buildMetricsModelView(project);
  const revision = api.getMetricRevision(view, REV);
  assert.equal(revision.status, 'published');
  const readiness = api.getMetricReadiness(view, REV);
  assert.equal(readiness.ready, true, JSON.stringify(readiness.reasons));
  const impact = api.getLineageImpact(view, {revisionId: REV});
  assert.equal(impact.ok, true);
  const endpoint = impact.direct.endpoints.filter(item => item.fieldId === AMOUNT)[0];
  assert.equal(endpoint.present, true);
  assert.equal(endpoint.objectName, '交易订单');
  const fieldImpact = api.getLineageImpact(view, {collection: 'entities', objectId: ENTITY, fieldId: AMOUNT});
  assert.equal(fieldImpact.ok, true);
  assert.ok(fieldImpact.direct.metrics.some(item => item.revisionId === REV));
});

// ---- mergeMetricsView ----
test('mergeMetricsView：只写回 metricPlatform，产物不含模型集合键', () => {
  const project = publishedLibrary();
  const text = JSON.stringify(project);
  // 只查键（绑定 modelRef.collection 的取值 "entities" 不算）
  ['"entities":', '"logicEntities":', '"conceptEntities":'].forEach(key => assert.ok(text.indexOf(key) < 0, key));
  assert.equal(project.module, 'metrics');
  assert.equal(project.modelLinks.length, 1);
  assert.equal(project.profile.metricPlatform.revisions.length, 1);
});

test('mergeMetricsView：metricPlatform 未变时返回原 project（引用相等）', () => {
  const project = publishedLibrary();
  const view = api.buildMetricsModelView(project);
  assert.equal(api.mergeMetricsView(project, view), project);
  assert.equal(api.mergeMetricsView(project, null), project);
});

test('mergeMetricsView：指标库残留的模型集合在写回时被丢弃', () => {
  const project = {...api.createMetricsProject({name: 'x', metadataId: 'y'}), entities: [], logicEntities: []};
  const view = ok(api.createMetricDraft(api.buildMetricsModelView(project),
    {...fixtures.paidAmountAtomic('metric-x'), revisionId: 'mrev-x'})).source;
  const merged = api.mergeMetricsView(project, view);
  assert.equal(merged.entities, undefined);
  assert.equal(merged.logicEntities, undefined);
  assert.equal(merged.profile.metricPlatform.revisions.length, 1);
});

// ---- syncModel ----
test('syncModel：同一快照再同步 → 空操作，返回同一引用', () => {
  const project = publishedLibrary();
  const result = ok(api.syncModel(project, 'dp-trade', exportDoc(dataProject()), {now: 'later'}));
  assert.equal(result.project, project);
  assert.deepEqual(result.report, {removed: [], changed: []});
});

test('syncModel：删除被绑定字段 → 绑定 unresolved、已发布 hash 不变、report 含字段 gid', () => {
  const project = publishedLibrary();
  const hashBefore = revisionHash(project);
  const next = withoutField(dataProject(), ENTITY, AMOUNT);
  const result = ok(api.syncModel(project, 'dp-trade', exportDoc(next), {now: '2026-11-26 09:00:00'}));
  assert.deepEqual(result.report.removed, [`Field:dp-trade:${AMOUNT}`]);
  assert.deepEqual(result.report.changed, [`Entity:dp-trade:${ENTITY}`]);
  const binding = bindingOf(result.project, 'bind-proj-amount');
  assert.equal(binding.state, 'unresolved');
  assert.equal(binding.unresolved.reason, 'ENDPOINT_MISSING');
  assert.equal(binding.unresolved.at, '2026-11-26 09:00:00');
  assert.equal(bindingOf(result.project, 'bind-proj-refund').state, 'confirmed');
  assert.equal(revisionHash(result.project), hashBefore);
  const link = result.project.modelLinks[0];
  assert.equal(link.syncedAt, '2026-11-26 09:00:00');
  assert.equal(link.snapshot.meta.contentHash, exportDoc(next).meta.contentHash);
  // 原 project 不变；新视图里字段已不在
  assert.equal(bindingOf(project, 'bind-proj-amount').state, 'confirmed');
  const view = api.buildMetricsModelView(result.project);
  assert.ok(view.entities[0].fields.every(field => field.id !== AMOUNT));
  assert.equal(JSON.stringify(result.project).indexOf('"entities":'), -1);
});

test('syncModel：删除被映射字段（mapping.timeFieldId）同样失效', () => {
  const project = publishedLibrary();
  const result = ok(api.syncModel(project, 'dp-trade',
    exportDoc(withoutField(dataProject(), ENTITY, 'field-paid-at')), {now: 't'}));
  assert.equal(bindingOf(result.project, 'bind-proj-amount').state, 'unresolved');
});

test('syncModel：删除实体 → 该实体上的绑定 unresolved，report 含实体与字段 gid', () => {
  const project = publishedLibrary();
  const next = {...dataProject(), entities: dataProject().entities.filter(entity => entity.id !== 'entity-a-refund')};
  const result = ok(api.syncModel(project, 'dp-trade', exportDoc(next), {now: 't'}));
  assert.deepEqual(result.report.removed.slice().sort(),
    ['Entity:dp-trade:entity-a-refund', 'Field:dp-trade:field-refund-id']);
  assert.deepEqual(result.report.changed, []);
  assert.equal(bindingOf(result.project, 'bind-proj-refund').state, 'unresolved');
  assert.equal(bindingOf(result.project, 'bind-proj-amount').state, 'confirmed');
});

test('syncModel：字段改类型 → changed 含字段与实体 gid，绑定不失效', () => {
  const project = publishedLibrary();
  const next = {...dataProject(), entities: dataProject().entities.map(entity => (entity.id === ENTITY
    ? {...entity, fields: entity.fields.map(field => (field.id === AMOUNT ? {...field, type: 'BIGINT'} : field))}
    : entity))};
  const result = ok(api.syncModel(project, 'dp-trade', exportDoc(next), {now: 't'}));
  assert.deepEqual(result.report.removed, []);
  assert.deepEqual(result.report.changed.slice().sort(),
    [`Entity:dp-trade:${ENTITY}`, `Field:dp-trade:${AMOUNT}`]);
  assert.equal(bindingOf(result.project, 'bind-proj-amount').state, 'confirmed');
});

test('syncModel：projectId 或 projectFile 与关联不符 → LINK_IDENTITY_MISMATCH，project 不变', () => {
  const project = publishedLibrary();
  const foreign = api.syncModel(project, 'dp-trade', exportDoc(otherProject()), {now: 't'});
  assert.equal(foreign.ok, false);
  assert.deepEqual(codesOf(foreign), ['LINK_IDENTITY_MISMATCH']);
  // 孤儿/被覆盖的旁路文件：projectId 相同但工程文件名不同
  const moved = api.syncModel(project, 'dp-trade',
    exportDoc(withoutField(dataProject(), ENTITY, AMOUNT), '另一个.pdma.json'), {now: 't'});
  assert.equal(moved.ok, false);
  assert.deepEqual(codesOf(moved), ['LINK_IDENTITY_MISMATCH']);
  assert.equal(bindingOf(project, 'bind-proj-amount').state, 'confirmed');
});

test('syncModel：关联未记录 projectFile 时不核对文件名', () => {
  const project = ok(api.linkModel(api.createMetricsProject({name: 'x', metadataId: 'ml'}),
    exportDoc(dataProject(), null), 'a.metadata.json')).project;
  assert.equal(project.modelLinks[0].projectFile, null);
  const result = ok(api.syncModel(project, 'dp-trade',
    exportDoc(withoutField(dataProject(), ENTITY, AMOUNT)), {now: 't'}));
  assert.equal(result.project.modelLinks[0].snapshot.meta.projectFile, '交易数据.pdma.json');
});

test('syncModel：格式无效 → 第一个校验 code；未关联 → MODEL_LINK_NOT_FOUND', () => {
  const project = publishedLibrary();
  const invalid = api.syncModel(project, 'dp-trade', {meta: {formatVersion: 1, projectId: 'dp-trade'}}, {now: 't'});
  assert.equal(invalid.ok, false);
  assert.equal(codesOf(invalid)[0], 'INVALID_DOC');
  assert.deepEqual(invalid.report, {removed: [], changed: []});
  const missing = api.syncModel(project, 'dp-none', exportDoc(dataProject()), {now: 't'});
  assert.equal(missing.ok, false);
  assert.deepEqual(codesOf(missing), ['MODEL_LINK_NOT_FOUND']);
});

test('syncModel：新快照与其他关联的 objectId 冲突 → MODEL_ID_CONFLICT', () => {
  const project = ok(api.linkModel(publishedLibrary(), exportDoc(otherProject(), null), 'user.metadata.json')).project;
  const next = {...otherProject(), entities: otherProject().entities.concat([{id: ENTITY, defKey: 'dup', fields: []}])};
  const result = api.syncModel(project, 'dp-user', exportDoc(next, null), {now: 't'});
  assert.equal(result.ok, false);
  assert.equal(codesOf(result)[0], 'MODEL_ID_CONFLICT');
});

test('syncModel：字段换挂到另一实体 → 旧端点绑定 unresolved，report.changed 含字段 gid', () => {
  const project = publishedLibrary();
  const moving = ORDER_FIELDS.filter(field => field.id === AMOUNT)[0];
  const next = {...dataProject(), entities: dataProject().entities.map((entity) => {
    if (entity.id === ENTITY) return {...entity, fields: entity.fields.filter(field => field.id !== AMOUNT)};
    return {...entity, fields: entity.fields.concat([moving])};
  })};
  const result = ok(api.syncModel(project, 'dp-trade', exportDoc(next), {now: 't'}));
  assert.deepEqual(result.report.removed, []);
  assert.ok(result.report.changed.indexOf(`Field:dp-trade:${AMOUNT}`) >= 0, JSON.stringify(result.report));
  assert.equal(bindingOf(result.project, 'bind-proj-amount').state, 'unresolved');
  assert.equal(bindingOf(result.project, 'bind-proj-amount').unresolved.objectId, ENTITY);
  assert.equal(bindingOf(result.project, 'bind-proj-refund').state, 'confirmed');
});

test('syncModel：字段改 defKey（同 id）→ changed，绑定仍 confirmed、指纹状态 changed', () => {
  const project = publishedLibrary();
  const next = {...dataProject(), entities: dataProject().entities.map(entity => (entity.id === ENTITY
    ? {...entity, fields: entity.fields.map(field => (field.id === AMOUNT ? {...field, defKey: 'pay_amount'} : field))}
    : entity))};
  const result = ok(api.syncModel(project, 'dp-trade', exportDoc(next), {now: 't'}));
  assert.ok(result.report.changed.indexOf(`Field:dp-trade:${AMOUNT}`) >= 0);
  const binding = bindingOf(result.project, 'bind-proj-amount');
  assert.equal(binding.state, 'confirmed');
  assert.equal(api.bindingFingerprintStatus(api.buildMetricsModelView(result.project), binding), 'changed');
});

test('syncModel：仅 projectName 变化 → 更新关联名称，绑定不动', () => {
  const project = publishedLibrary();
  const result = ok(api.syncModel(project, 'dp-trade', exportDoc({...dataProject(), name: '交易数据（新名）'}), {now: 't2'}));
  assert.notEqual(result.project, project);
  assert.deepEqual(result.report, {removed: [], changed: []});
  assert.equal(result.project.modelLinks[0].projectName, '交易数据（新名）');
  assert.equal(result.project.profile, project.profile);
});

test('buildMetricsModelView：快照中的空 defName / 字段 type 还原为 null', () => {
  const source = {name: 'n', metadataId: 'dp-null', entities: [{id: 'e-null', defKey: 'k',
    fields: [{id: 'f-null', defKey: 'c'}]}], logicEntities: [], conceptEntities: []};
  const project = ok(api.linkModel(api.createMetricsProject({name: 'x', metadataId: 'ml'}),
    exportDoc(source, null), 'n.metadata.json')).project;
  const entity = api.buildMetricsModelView(project).entities[0];
  assert.equal(entity.defName, null);
  assert.equal(entity.fields[0].defName, null);
  assert.equal(entity.fields[0].type, null);
  assert.equal(entity.fields[0].defKey, 'c');
});

// ---- relinkModel ----
test('relinkModel：工程移动/改名（同内容）→ 关联路径与工程文件名更新，绑定全部保留', () => {
  const project = publishedLibrary();
  const moved = exportDoc(dataProject(), '交易数据-改名.pdma.json');
  // 普通同步因工程文件名不符拒绝
  assert.equal(api.syncModel(project, 'dp-trade', moved, {now: 't'}).errors[0].code, 'LINK_IDENTITY_MISMATCH');
  const result = ok(api.relinkModel(project, 'dp-trade', moved, '../moved/交易数据-改名.metadata.json', {now: 't3'}));
  assert.deepEqual(result.report, {removed: [], changed: []});
  const link = result.project.modelLinks[0];
  assert.equal(link.path, '../moved/交易数据-改名.metadata.json');
  assert.equal(link.projectFile, '交易数据-改名.pdma.json');
  assert.equal(link.syncedAt, 't3');
  assert.equal(bindingOf(result.project, 'bind-proj-amount').state, 'confirmed');
  assert.equal(bindingOf(result.project, 'bind-proj-refund').state, 'confirmed');
  // 重新定位后按新工程文件名正常同步
  ok(api.syncModel(result.project, 'dp-trade',
    exportDoc(withoutField(dataProject(), ENTITY, 'field-channel'), '交易数据-改名.pdma.json'), {now: 't4'}));
});

test('relinkModel：新位置模型删了一个字段 → 只有该字段绑定 unresolved', () => {
  const project = publishedLibrary();
  const result = ok(api.relinkModel(project, 'dp-trade',
    exportDoc(withoutField(dataProject(), ENTITY, AMOUNT), '新.pdma.json'), 'new.metadata.json', {now: 't'}));
  assert.deepEqual(result.report.removed, [`Field:dp-trade:${AMOUNT}`]);
  assert.equal(bindingOf(result.project, 'bind-proj-amount').state, 'unresolved');
  assert.equal(bindingOf(result.project, 'bind-proj-refund').state, 'confirmed');
});

test('relinkModel：projectId 不符 / 未关联 / 格式无效 / 与其他关联冲突 → 拒绝，project 不变', () => {
  const project = ok(api.linkModel(publishedLibrary(), exportDoc(otherProject(), null), 'user.metadata.json')).project;
  const foreign = api.relinkModel(project, 'dp-trade', exportDoc(otherProject()), 'x.metadata.json', {now: 't'});
  assert.equal(foreign.ok, false);
  assert.deepEqual(codesOf(foreign), ['LINK_IDENTITY_MISMATCH']);
  const missing = api.relinkModel(project, 'dp-none', exportDoc(dataProject()), 'x.metadata.json', {now: 't'});
  assert.deepEqual(codesOf(missing), ['MODEL_LINK_NOT_FOUND']);
  const invalid = api.relinkModel(project, 'dp-trade', {}, 'x.metadata.json', {now: 't'});
  assert.equal(invalid.ok, false);
  assert.equal(codesOf(invalid)[0], 'UNSUPPORTED_FORMAT_VERSION');
  const next = {...otherProject(), entities: otherProject().entities.concat([{id: ENTITY, defKey: 'dup', fields: []}])};
  const conflict = api.relinkModel(project, 'dp-user', exportDoc(next, 'u.pdma.json'), 'u.metadata.json', {now: 't'});
  assert.equal(codesOf(conflict)[0], 'MODEL_ID_CONFLICT');
  assert.equal(project.modelLinks[0].path, '../data/交易数据.metadata.json');
  assert.equal(bindingOf(project, 'bind-proj-amount').state, 'confirmed');
});

// ---- unlinkModel ----
test('unlinkModel：移除关联，引用该模型的绑定全部 unresolved', () => {
  const project = publishedLibrary();
  const hashBefore = revisionHash(project);
  const next = api.unlinkModel(project, 'dp-trade');
  assert.deepEqual(next.modelLinks, []);
  assert.equal(bindingOf(next, 'bind-proj-amount').state, 'unresolved');
  assert.equal(bindingOf(next, 'bind-proj-refund').state, 'unresolved');
  assert.equal(revisionHash(next), hashBefore);
  assert.deepEqual(api.buildMetricsModelView(next).entities, []);
  assert.equal(api.unlinkModel(project, 'dp-none'), project);
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  failures.forEach(({name, error}) => console.error(`\n[${name}]\n${error && error.stack}`));
  process.exit(1);
}
