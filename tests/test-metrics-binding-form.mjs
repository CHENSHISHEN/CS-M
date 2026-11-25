// 指标库内的模型关联（绑定）管理（Task G.3，裁定 R-G1-1）：bindingForm 纯函数 + 真实指标 lib。
//  1) rolesForCollection 与旧模型侧面板 ROLES_FOR_COLLECTION 一致；
//  2) targetRevisionOptions：COMPUTES_FROM 只列原子指标的已发布版本，其余角色列全部已发布版本；
//  3) modelTargetOptions：从 buildMetricsModelView 的三个集合列出实体与字段（字段保持原列序）；
//  4) buildBindingPayload：缺版本 / 缺对象 / 需时间字段未填 / 物化缺字段 / 角色不适用 → 结构化错误不抛；
//     完整表单 → 真实 createMetricBinding 成功，getMetricReadiness 为 ready:true；
//  5) 行操作（bindingActionsOf）与 confirm → 失效 → restore → release 状态流转（真实 lib，经工作台 runner）；
//     快照中端点缺失时不可确认 / 不可恢复；解除影响（releaseImpactOf）列出下游依赖版本；
//  6) 全流程后 mergeMetricsView 写回的指标库不含 entities / logicEntities / conceptEntities。
// 运行: node --import ./tests/esm-loader.mjs tests/test-metrics-binding-form.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import * as metricApi from '../src/lib/metric_platform';
import {exportModelMetadata} from '../src/lib/metadata';
import zh from '../src/lang/zh';
import en from '../src/lang/en';
import {runMetricCommand} from '../src/app/metrics/commands';
import {createMetricsLibraryRunner} from '../src/app/metrics/modelLinks';
import {
  rolesForCollection, targetRevisionOptions, modelTargetOptions, buildBindingPayload,
  availableRoles, bindingActionsOf, releaseImpactOf, emptyBindingForm,
  conceptOptions, listConceptBindings, listReleasedRevisionBindings, CONCEPT_TARGET_COLLECTIONS,
} from '../src/app/metrics/bindingForm';

const require = createRequire(import.meta.url);
const fixtures = require('./metrics/core-fixtures.cjs');

let count = 0;
function ok(name, fn) {
  fn();
  count += 1;
  console.log(`ok - ${name}`);
}
const lookup = (obj, dotted) => dotted.split('.').reduce((cur, key) => (cur == null ? cur : cur[key]), obj);

// ---- 夹具：数据项目（物理 + 逻辑 + 概念）→ 元数据文档 → 指标库快照 ----
const ORDER_FIELDS = [
  {id: 'field-order-id', defKey: 'order_id', defName: '订单号', type: 'VARCHAR'},
  {id: 'field-paid-amount', defKey: 'paid_amount', defName: '支付金额', type: 'DECIMAL'},
  {id: 'field-paid-at', defKey: 'paid_at', defName: '支付时间', type: 'DATETIME'},
  {id: 'field-channel', defKey: 'channel', defName: '渠道', type: 'VARCHAR'},
  {id: 'field-status', defKey: 'status', defName: '订单状态', type: 'VARCHAR'},
];
const ENTITY = 'entity-trade-order';
const AMOUNT = 'field-paid-amount';
const PAID_AT = 'field-paid-at';
const LOGIC = 'logic-order';
const CONCEPT = 'concept-order';
const dataProject = fields => ({
  name: '交易数据',
  metadataId: 'dp-trade',
  entities: [{id: ENTITY, defKey: 'trade_order', defName: '交易订单', type: 'P',
    fields: fields || ORDER_FIELDS.slice()}],
  logicEntities: [{id: LOGIC, defKey: 'order', defName: '订单',
    fields: [{id: 'logic-amount', defKey: 'amount', defName: '金额'}]}],
  conceptEntities: [{id: CONCEPT, defKey: 'order_concept', defName: '订单概念', fields: []}],
});
const exportDoc = source => exportModelMetadata(source, {
  generatedAt: '2026-11-25 10:00:00', projectFile: '交易数据.pdma.json',
});
const step = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  return result;
};

const ATOMIC_REV = 'mrev-g3-amount';
const DERIVED_REV = 'mrev-g3-amount-7d';
const ORDERS_REV = 'mrev-g3-orders';
const CONCEPT_PAY = 'mconcept-g3-pay';
// 指标库：关联数据项目快照，发布原子（含 timeRole）与依赖它的派生
const publishedLibrary = () => {
  const project = step(metricApi.linkModel(metricApi.createMetricsProject({name: '指标库', metadataId: 'ml-g3'}),
    exportDoc(dataProject()), '../data/交易数据.metadata.json', {now: '2026-11-25 10:01:00'})).project;
  let view = metricApi.buildMetricsModelView(project);
  view = step(metricApi.createMetricDraft(view, {...fixtures.paidAmountAtomic('metric-g3-amount'),
    revisionId: ATOMIC_REV})).source;
  view = step(metricApi.publishMetricRevision(view, ATOMIC_REV, {})).source;
  view = step(metricApi.createMetricDraft(view, {...fixtures.paidOrdersAtomic('metric-g3-orders'),
    revisionId: ORDERS_REV})).source;
  view = step(metricApi.publishMetricRevision(view, ORDERS_REV, {})).source;
  const derived = fixtures.paidAmount7dDerived('metric-g3-amount-7d', ATOMIC_REV);
  view = step(metricApi.createMetricDraft(view, {...derived, revisionId: DERIVED_REV})).source;
  view = step(metricApi.publishMetricRevision(view, DERIVED_REV, {})).source;
  view = step(metricApi.createMetricConcept(view, {id: CONCEPT_PAY, domain: '交易', name: '支付'})).source;
  return metricApi.mergeMetricsView(project, view);
};
// 指标库工作台 runner（与 main 挂载一致：最新项目视图执行、mergeMetricsView 写回）
const libraryHost = (project) => {
  const box = {project};
  const runner = createMetricsLibraryRunner({
    getProject: () => box.project,
    updateProject: (next) => { box.project = next; },
  });
  const commandRunner = {getSource: runner.getSource, updateDataSource: runner.updateDataSource, readOnly: false};
  return {box, runner, commandRunner};
};
const formOf = patch => ({...emptyBindingForm(), ...patch});
const codesOf = result => result.errors.map(error => `${error.code}@${error.field}`);

// ---- 1) 角色 ----
ok('rolesForCollection 与旧 ROLES_FOR_COLLECTION 一致', () => {
  assert.deepEqual(rolesForCollection('entities'), ['COMPUTES_FROM', 'MATERIALIZES_INTO', 'CONSUMED_BY']);
  assert.deepEqual(rolesForCollection('logicEntities'), ['SEMANTIC_MATCH']);
  assert.deepEqual(rolesForCollection('conceptEntities'), ['SEMANTIC_MATCH']);
  assert.deepEqual(rolesForCollection('unknown'), []);
  // 返回副本：调用方改动不影响常量
  rolesForCollection('entities').push('X');
  assert.equal(rolesForCollection('entities').length, 3);
});

// ---- 2) 目标版本 ----
ok('targetRevisionOptions：COMPUTES_FROM 只列原子已发布版本，其余角色列全部已发布版本', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  const computes = targetRevisionOptions(view, 'COMPUTES_FROM');
  assert.deepEqual(computes.map(o => o.revisionId).sort(), [ATOMIC_REV, ORDERS_REV].sort());
  const amount = computes.filter(o => o.revisionId === ATOMIC_REV)[0];
  assert.equal(amount.definitionId, 'metric-g3-amount');
  assert.ok(/已支付成交金额/.test(amount.label) && /v1/.test(amount.label) && /paid_amount/.test(amount.label),
    amount.label);
  const all = targetRevisionOptions(view, 'CONSUMED_BY').map(o => o.revisionId).sort();
  assert.deepEqual(all, [ATOMIC_REV, DERIVED_REV, ORDERS_REV].sort());
  assert.deepEqual(targetRevisionOptions(view, null).map(o => o.revisionId).sort(), all);
});
ok('availableRoles：派生版本在物理表上不提供计算来源；逻辑/概念层只有语义映射', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  assert.deepEqual(availableRoles(view, ATOMIC_REV, 'entities'), ['COMPUTES_FROM', 'MATERIALIZES_INTO', 'CONSUMED_BY']);
  assert.deepEqual(availableRoles(view, DERIVED_REV, 'entities'), ['MATERIALIZES_INTO', 'CONSUMED_BY']);
  assert.deepEqual(availableRoles(view, DERIVED_REV, 'logicEntities'), ['SEMANTIC_MATCH']);
  assert.deepEqual(availableRoles(view, '', 'entities'), ['COMPUTES_FROM', 'MATERIALIZES_INTO', 'CONSUMED_BY']);
  assert.deepEqual(availableRoles(view, ATOMIC_REV, ''), []);
});

// ---- 3) 模型对象 ----
ok('modelTargetOptions：三个集合的实体与字段，字段保持原列序', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  const options = modelTargetOptions(view);
  assert.deepEqual(options.map(o => `${o.collection}/${o.objectId}`),
    [`entities/${ENTITY}`, `logicEntities/${LOGIC}`, `conceptEntities/${CONCEPT}`]);
  const order = options[0];
  assert.ok(/trade_order/.test(order.label) && /交易订单/.test(order.label), order.label);
  assert.deepEqual(order.fields.map(f => f.fieldId), ORDER_FIELDS.map(f => f.id), '原列序，不按字母排');
  assert.deepEqual(order.fields.map(f => f.type), ORDER_FIELDS.map(f => f.type));
  assert.ok(/paid_amount/.test(order.fields[1].label) && /支付金额/.test(order.fields[1].label));
  assert.deepEqual(options[1].fields.map(f => f.fieldId), ['logic-amount']);
  assert.deepEqual(options[2].fields, []);
  assert.deepEqual(modelTargetOptions(null), []);
});

// ---- 4) 表单 → payload ----
ok('buildBindingPayload：缺版本 / 缺对象 → 结构化错误（不抛），文案键 zh/en 齐全', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  const empty = buildBindingPayload(formOf({}), {source: view});
  assert.equal(empty.ok, false);
  assert.deepEqual(codesOf(empty), ['MISSING_FIELD@revisionId', 'MISSING_FIELD@objectId']);
  const noObject = buildBindingPayload(formOf({revisionId: ATOMIC_REV, role: 'COMPUTES_FROM'}), {source: view});
  assert.deepEqual(codesOf(noObject), ['MISSING_FIELD@objectId']);
  empty.errors.concat(noObject.errors).forEach((error) => {
    assert.ok(error.messageKey && error.path, JSON.stringify(error));
    assert.ok(lookup(zh, error.messageKey) && lookup(en, error.messageKey), error.messageKey);
  });
  assert.doesNotThrow(() => buildBindingPayload(null, {source: view}));
  assert.equal(buildBindingPayload(null, {source: view}).ok, false);
});
ok('buildBindingPayload：指标声明时间角色而计算来源未选时间字段 → MISSING_FIELD@timeFieldId', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  const result = buildBindingPayload(formOf({revisionId: ATOMIC_REV, collection: 'entities', objectId: ENTITY,
    fieldId: AMOUNT, role: 'COMPUTES_FROM'}), {source: view});
  assert.deepEqual(codesOf(result), ['MISSING_FIELD@timeFieldId']);
  const key = result.errors[0].messageKey;
  assert.ok(lookup(zh, key) && lookup(en, key), key);
  assert.equal(result.errors[0].params.timeRole, '支付时间');
  // 时间字段只对计算来源要求：同一版本作使用引用不要求
  const consumed = buildBindingPayload(formOf({revisionId: ATOMIC_REV, collection: 'entities', objectId: ENTITY,
    role: 'CONSUMED_BY'}), {source: view});
  assert.equal(consumed.ok, true, JSON.stringify(consumed.errors));
});
ok('buildBindingPayload：物化缺字段 / 角色不适用于该层 / 派生作计算来源 / 对象或时间字段不在快照中 → 错误', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  const base = {revisionId: ATOMIC_REV, collection: 'entities', objectId: ENTITY};
  assert.deepEqual(codesOf(buildBindingPayload(formOf({...base, role: 'MATERIALIZES_INTO'}), {source: view})),
    ['MISSING_FIELD@fieldId']);
  assert.deepEqual(codesOf(buildBindingPayload(formOf({...base, role: 'SEMANTIC_MATCH'}), {source: view})),
    ['INVALID_VALUE@role']);
  assert.deepEqual(codesOf(buildBindingPayload(formOf({...base, revisionId: DERIVED_REV, role: 'COMPUTES_FROM',
    timeFieldId: PAID_AT}), {source: view})), ['INVALID_VALUE@revisionId']);
  assert.deepEqual(codesOf(buildBindingPayload(formOf({...base, role: 'COMPUTES_FROM', timeFieldId: 'nope'}),
    {source: view})), ['UNKNOWN_REFERENCE@timeFieldId']);
  assert.deepEqual(codesOf(buildBindingPayload(formOf({...base, objectId: 'ghost', role: 'COMPUTES_FROM',
    timeFieldId: PAID_AT}), {source: view})), ['UNKNOWN_REFERENCE@objectId']);
});
ok('buildBindingPayload：完整计算来源 → payload（aggregate 取自版本口径）→ 真实 createMetricBinding → 就绪', () => {
  const host = libraryHost(publishedLibrary());
  const before = metricApi.getMetricReadiness(host.runner.getSource(), ATOMIC_REV);
  assert.equal(before.ready, false);
  const built = buildBindingPayload(formOf({revisionId: ATOMIC_REV, collection: 'entities', objectId: ENTITY,
    fieldId: AMOUNT, role: 'COMPUTES_FROM', timeFieldId: PAID_AT, evidenceNote: '口径评审', state: 'confirmed'}),
  {source: host.runner.getSource()});
  assert.equal(built.ok, true, JSON.stringify(built.errors));
  assert.deepEqual(built.payload, {
    role: 'COMPUTES_FROM',
    revisionId: ATOMIC_REV,
    definitionId: 'metric-g3-amount',
    modelRef: {collection: 'entities', objectId: ENTITY, fieldId: AMOUNT},
    mapping: {aggregate: 'SUM', timeFieldId: PAID_AT},
    evidence: {kind: 'manual', note: '口径评审'},
    state: 'confirmed',
  });
  const result = runMetricCommand(host.commandRunner,
    latest => metricApi.createMetricBinding(latest, built.payload));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  const after = metricApi.getMetricReadiness(host.runner.getSource(), ATOMIC_REV);
  assert.deepEqual(after, {ready: true, reasons: []});
  // 写回经 mergeMetricsView：指标库不含模型集合
  ['entities', 'logicEntities', 'conceptEntities'].forEach((key) => {
    assert.equal(Object.prototype.hasOwnProperty.call(host.box.project, key), false, key);
  });
  assert.equal(host.box.project.profile.metricPlatform.bindings.length, 1);
});
ok('buildBindingPayload：物化 / 引用带 usage，语义映射带 description、概念层不带字段', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  const mat = buildBindingPayload(formOf({revisionId: DERIVED_REV, collection: 'entities', objectId: ENTITY,
    fieldId: AMOUNT, role: 'MATERIALIZES_INTO', usage: 'DWS 日表'}), {source: view});
  assert.equal(mat.ok, true, JSON.stringify(mat.errors));
  assert.deepEqual(mat.payload.mapping, {usage: 'DWS 日表'});
  assert.equal(mat.payload.state, 'suggested');
  assert.deepEqual(mat.payload.evidence, {kind: 'manual'});
  assert.equal(step(metricApi.createMetricBinding(view, mat.payload)).binding.role, 'MATERIALIZES_INTO');
  const sem = buildBindingPayload(formOf({revisionId: DERIVED_REV, collection: 'conceptEntities', objectId: CONCEPT,
    fieldId: 'stale', role: 'SEMANTIC_MATCH', description: '订单语义', timeFieldId: PAID_AT, usage: 'x'}),
  {source: view});
  assert.equal(sem.ok, true, JSON.stringify(sem.errors));
  assert.deepEqual(sem.payload.modelRef, {collection: 'conceptEntities', objectId: CONCEPT});
  assert.deepEqual(sem.payload.mapping, {description: '订单语义'});
  assert.equal(step(metricApi.createMetricBinding(view, sem.payload)).binding.role, 'SEMANTIC_MATCH');
  // 不填可选说明时不带 mapping
  const consumed = buildBindingPayload(formOf({revisionId: DERIVED_REV, collection: 'entities', objectId: ENTITY,
    role: 'CONSUMED_BY'}), {source: view});
  assert.equal(consumed.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(consumed.payload, 'mapping'), false);
});

// ---- 5) 行操作与状态流转 ----
const bindingItem = (source, id) => metricApi.listMetricBindings(source, {bindingId: id, includeReleased: true})[0];
ok('confirm → 失效（快照删字段）→ restore → release：行操作随状态变化，端点缺失时不可确认/恢复', () => {
  const host = libraryHost(publishedLibrary());
  const built = buildBindingPayload(formOf({revisionId: ATOMIC_REV, collection: 'entities', objectId: ENTITY,
    fieldId: AMOUNT, role: 'COMPUTES_FROM', timeFieldId: PAID_AT}), {source: host.runner.getSource()});
  const created = runMetricCommand(host.commandRunner,
    latest => metricApi.createMetricBinding(latest, {...built.payload, id: 'bind-g3'}));
  assert.equal(created.ok, true, JSON.stringify(created.errors));
  let item = bindingItem(host.runner.getSource(), 'bind-g3');
  assert.equal(item.binding.state, 'suggested');
  assert.deepEqual(bindingActionsOf(item), ['confirm', 'release']);
  assert.equal(metricApi.getMetricReadiness(host.runner.getSource(), ATOMIC_REV).ready, false, '建议态不算就绪');

  step(runMetricCommand(host.commandRunner, latest => metricApi.confirmMetricBinding(latest, 'bind-g3', {})));
  item = bindingItem(host.runner.getSource(), 'bind-g3');
  assert.equal(item.binding.state, 'confirmed');
  assert.deepEqual(bindingActionsOf(item), ['release']);
  assert.equal(metricApi.getMetricReadiness(host.runner.getSource(), ATOMIC_REV).ready, true);

  // 同步快照：字段被删 → 绑定失效、端点缺失 → 不可确认也不可恢复，只可解除
  const removed = exportDoc(dataProject(ORDER_FIELDS.filter(field => field.id !== AMOUNT)));
  host.box.project = step(metricApi.syncModel(host.box.project, 'dp-trade', removed, {now: 'T2'})).project;
  item = bindingItem(host.runner.getSource(), 'bind-g3');
  assert.equal(item.binding.state, 'unresolved');
  assert.equal(item.endpoint.present, false);
  assert.deepEqual(bindingActionsOf(item), ['release']);
  const blocked = runMetricCommand(host.commandRunner,
    latest => metricApi.restoreMetricBinding(latest, 'bind-g3', {}));
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errors[0].code, 'BINDING_ENDPOINT_MISSING');

  // 字段回来后可显式恢复（回到建议态），再解除
  host.box.project = step(metricApi.syncModel(host.box.project, 'dp-trade', exportDoc(dataProject()),
    {now: 'T3'})).project;
  item = bindingItem(host.runner.getSource(), 'bind-g3');
  assert.deepEqual(bindingActionsOf(item), ['restore', 'release']);
  step(runMetricCommand(host.commandRunner, latest => metricApi.restoreMetricBinding(latest, 'bind-g3', {})));
  item = bindingItem(host.runner.getSource(), 'bind-g3');
  assert.equal(item.binding.state, 'suggested');
  step(runMetricCommand(host.commandRunner,
    latest => metricApi.releaseMetricBinding(latest, 'bind-g3', {reason: 'manual-release'})));
  item = bindingItem(host.runner.getSource(), 'bind-g3');
  assert.equal(item.binding.state, 'released');
  assert.deepEqual(bindingActionsOf(item), []);
  ['entities', 'logicEntities', 'conceptEntities'].forEach((key) => {
    assert.equal(Object.prototype.hasOwnProperty.call(host.box.project, key), false, key);
  });
});
ok('bindingActionsOf：建议态但版本未发布或对象缺失 → 不可确认', () => {
  const base = {binding: {state: 'suggested'}, endpoint: {present: true}, metric: {revision: {}, metricStatus: 'draft'}};
  assert.deepEqual(bindingActionsOf(base), ['release']);
  assert.deepEqual(bindingActionsOf({...base, metric: {revision: {}, metricStatus: 'published'},
    endpoint: {present: false}}), ['release']);
  assert.deepEqual(bindingActionsOf({...base, metric: {revision: null}}), ['confirm', 'release']);
  assert.deepEqual(bindingActionsOf(null), []);
});
ok('只读 runner：写命令被拦截（READ_ONLY），项目不变', () => {
  const host = libraryHost(publishedLibrary());
  const before = host.box.project;
  const built = buildBindingPayload(formOf({revisionId: ATOMIC_REV, collection: 'entities', objectId: ENTITY,
    role: 'CONSUMED_BY'}), {source: host.runner.getSource()});
  const result = runMetricCommand({...host.commandRunner, readOnly: true},
    latest => metricApi.createMetricBinding(latest, built.payload));
  assert.equal(result.ok, false);
  assert.equal(result.errors[0].code, 'READ_ONLY');
  assert.equal(host.box.project, before);
});
ok('releaseImpactOf：解除计算来源列出该版本的下游依赖（派生）', () => {
  const host = libraryHost(publishedLibrary());
  const built = buildBindingPayload(formOf({revisionId: ATOMIC_REV, collection: 'entities', objectId: ENTITY,
    fieldId: AMOUNT, role: 'COMPUTES_FROM', timeFieldId: PAID_AT}), {source: host.runner.getSource()});
  step(runMetricCommand(host.commandRunner,
    latest => metricApi.createMetricBinding(latest, {...built.payload, id: 'bind-impact'})));
  const source = host.runner.getSource();
  const dependents = releaseImpactOf(source, bindingItem(source, 'bind-impact').binding);
  assert.deepEqual(dependents.map(dep => dep.revisionId), [DERIVED_REV]);
  assert.equal(dependents[0].definitionCode, 'paid_amount_7d');
  assert.deepEqual(releaseImpactOf(source, null), []);
});

// ---- 6) 业务概念级语义映射（裁定 R-G3-2） ----
ok('conceptOptions / availableRoles(concept)：概念目标只有语义映射，限逻辑/概念层', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  assert.deepEqual(conceptOptions(view), [{conceptId: CONCEPT_PAY, label: '交易 / 支付'}]);
  assert.deepEqual(CONCEPT_TARGET_COLLECTIONS, ['logicEntities', 'conceptEntities']);
  assert.deepEqual(availableRoles(view, '', 'entities', 'concept'), []);
  assert.deepEqual(availableRoles(view, '', 'logicEntities', 'concept'), ['SEMANTIC_MATCH']);
  assert.deepEqual(availableRoles(view, '', 'conceptEntities', 'concept'), ['SEMANTIC_MATCH']);
  assert.equal(emptyBindingForm().targetKind, 'revision');
});
ok('buildBindingPayload(concept)：缺概念 / 缺对象 / 未知概念 / 物理层或非语义角色 → 结构化错误', () => {
  const view = metricApi.buildMetricsModelView(publishedLibrary());
  const concept = patch => buildBindingPayload(formOf({targetKind: 'concept', ...patch}), {source: view});
  const empty = concept({});
  assert.deepEqual(codesOf(empty), ['MISSING_FIELD@conceptId', 'MISSING_FIELD@objectId']);
  empty.errors.forEach(error => assert.ok(lookup(zh, error.messageKey) && lookup(en, error.messageKey),
    error.messageKey));
  assert.deepEqual(codesOf(concept({conceptId: 'ghost', collection: 'logicEntities', objectId: LOGIC,
    role: 'SEMANTIC_MATCH'})), ['UNKNOWN_REFERENCE@conceptId']);
  assert.deepEqual(codesOf(concept({conceptId: CONCEPT_PAY, collection: 'entities', objectId: ENTITY,
    role: 'SEMANTIC_MATCH'})), ['INVALID_VALUE@role']);
  assert.deepEqual(codesOf(concept({conceptId: CONCEPT_PAY, collection: 'logicEntities', objectId: LOGIC,
    role: 'CONSUMED_BY'})), ['INVALID_VALUE@role']);
  assert.deepEqual(codesOf(concept({conceptId: CONCEPT_PAY, collection: 'logicEntities', objectId: LOGIC})),
    ['MISSING_FIELD@role']);
});
ok('概念级语义映射：经 runner 真实创建 → 出现在概念级列表 → confirm → release（可查已解除）', () => {
  const host = libraryHost(publishedLibrary());
  const built = buildBindingPayload(formOf({targetKind: 'concept', conceptId: CONCEPT_PAY,
    revisionId: ATOMIC_REV, collection: 'logicEntities', objectId: LOGIC, fieldId: 'logic-amount',
    role: 'SEMANTIC_MATCH', description: '订单金额语义', timeFieldId: PAID_AT}), {source: host.runner.getSource()});
  assert.equal(built.ok, true, JSON.stringify(built.errors));
  assert.deepEqual(built.payload, {
    role: 'SEMANTIC_MATCH', revisionId: null, conceptId: CONCEPT_PAY, definitionId: null,
    modelRef: {collection: 'logicEntities', objectId: LOGIC, fieldId: 'logic-amount'},
    mapping: {description: '订单金额语义'}, evidence: {kind: 'manual'}, state: 'suggested',
  });
  step(runMetricCommand(host.commandRunner,
    latest => metricApi.createMetricBinding(latest, {...built.payload, id: 'bind-concept'})));
  let list = listConceptBindings(host.runner.getSource());
  assert.deepEqual(list.map(item => item.binding.id), ['bind-concept']);
  assert.equal(list[0].metric.concept.id, CONCEPT_PAY);
  assert.equal(list[0].binding.metricRevisionId, null);
  assert.deepEqual(bindingActionsOf(list[0]), ['confirm', 'release']);
  // 与版本绑定互不混入：不出现在任何版本的关联里
  assert.equal(metricApi.listMetricBindings(host.runner.getSource(), {revisionId: ATOMIC_REV}).length, 0);
  // 页头计数（非已解除）= 版本目录 + 概念级列表
  assert.equal(metricApi.countActiveMetricBindings(host.runner.getSource()), 1);

  step(runMetricCommand(host.commandRunner, latest => metricApi.confirmMetricBinding(latest, 'bind-concept', {})));
  list = listConceptBindings(host.runner.getSource());
  assert.equal(list[0].binding.state, 'confirmed');
  assert.deepEqual(bindingActionsOf(list[0]), ['release']);
  assert.deepEqual(releaseImpactOf(host.runner.getSource(), list[0].binding), []);

  step(runMetricCommand(host.commandRunner,
    latest => metricApi.releaseMetricBinding(latest, 'bind-concept', {reason: 'manual-release'})));
  assert.deepEqual(listConceptBindings(host.runner.getSource()), []);
  const released = listConceptBindings(host.runner.getSource(), {includeReleased: true});
  assert.deepEqual(released.map(item => item.binding.state), ['released']);
  assert.deepEqual(bindingActionsOf(released[0]), []);
  ['entities', 'logicEntities', 'conceptEntities'].forEach((key) => {
    assert.equal(Object.prototype.hasOwnProperty.call(host.box.project, key), false, key);
  });
});
ok('概念级语义映射：快照删对象 → 失效不可恢复 → 对象回来后 restore；只读 runner 拦截', () => {
  const host = libraryHost(publishedLibrary());
  const built = buildBindingPayload(formOf({targetKind: 'concept', conceptId: CONCEPT_PAY,
    collection: 'conceptEntities', objectId: CONCEPT, role: 'SEMANTIC_MATCH', state: 'confirmed'}),
  {source: host.runner.getSource()});
  assert.equal(built.ok, true, JSON.stringify(built.errors));
  assert.deepEqual(built.payload.modelRef, {collection: 'conceptEntities', objectId: CONCEPT});
  const readOnly = runMetricCommand({...host.commandRunner, readOnly: true},
    latest => metricApi.createMetricBinding(latest, {...built.payload, id: 'bind-concept-2'}));
  assert.equal(readOnly.ok, false);
  assert.equal(readOnly.errors[0].code, 'READ_ONLY');
  step(runMetricCommand(host.commandRunner,
    latest => metricApi.createMetricBinding(latest, {...built.payload, id: 'bind-concept-2'})));
  const without = {...dataProject(), conceptEntities: []};
  host.box.project = step(metricApi.syncModel(host.box.project, 'dp-trade', exportDoc(without), {now: 'T2'})).project;
  let item = listConceptBindings(host.runner.getSource())[0];
  assert.equal(item.binding.state, 'unresolved');
  assert.deepEqual(bindingActionsOf(item), ['release']);
  host.box.project = step(metricApi.syncModel(host.box.project, 'dp-trade', exportDoc(dataProject()),
    {now: 'T3'})).project;
  item = listConceptBindings(host.runner.getSource())[0];
  assert.deepEqual(bindingActionsOf(item), ['restore', 'release']);
  step(runMetricCommand(host.commandRunner, latest => metricApi.restoreMetricBinding(latest, 'bind-concept-2', {})));
  assert.equal(listConceptBindings(host.runner.getSource())[0].binding.state, 'suggested');
});
ok('listReleasedRevisionBindings：版本的已解除直接绑定可查（解除文案“released 状态可查”成立）', () => {
  const host = libraryHost(publishedLibrary());
  const built = buildBindingPayload(formOf({revisionId: ATOMIC_REV, collection: 'entities', objectId: ENTITY,
    role: 'CONSUMED_BY'}), {source: host.runner.getSource()});
  step(runMetricCommand(host.commandRunner,
    latest => metricApi.createMetricBinding(latest, {...built.payload, id: 'bind-rel'})));
  assert.deepEqual(listReleasedRevisionBindings(host.runner.getSource(), ATOMIC_REV), []);
  step(runMetricCommand(host.commandRunner,
    latest => metricApi.releaseMetricBinding(latest, 'bind-rel', {reason: 'manual-release'})));
  const released = listReleasedRevisionBindings(host.runner.getSource(), ATOMIC_REV);
  assert.deepEqual(released.map(item => item.binding.id), ['bind-rel']);
  assert.deepEqual(listReleasedRevisionBindings(host.runner.getSource(), ''), []);
});

// ---- 文案 ----
ok('新建/管理关联文案 zh/en 成对', () => {
  ['metrics.binding.add', 'metrics.binding.formTitle', 'metrics.binding.form.revision',
    'metrics.binding.form.object', 'metrics.binding.form.timeFieldRequired', 'metrics.binding.confirm',
    'metrics.binding.restore', 'metrics.binding.release', 'metrics.binding.releaseConfirm.title',
    'metrics.binding.releaseConfirm.impact', 'metrics.binding.done.created', 'metrics.binding.dir.computesFrom',
    'metrics.binding.form.targetKind', 'metrics.binding.form.targetRevision', 'metrics.binding.form.targetConcept',
    'metrics.binding.form.concept', 'metrics.binding.form.selectConcept', 'metrics.binding.showReleased',
    'metrics.binding.hideReleased', 'metrics.binding.conceptLevel.title', 'metrics.binding.conceptLevel.sub',
  ].forEach((key) => {
    assert.ok(lookup(zh, key), `zh ${key}`);
    assert.ok(lookup(en, key), `en ${key}`);
  });
});

console.log(`\ntest-metrics-binding-form: ${count} passed`);
