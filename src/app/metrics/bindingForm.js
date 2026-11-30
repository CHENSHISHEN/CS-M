// 指标库“模型关联”页的新建/管理绑定（Task G.3，裁定 R-G1-1）：纯函数层，无 React。
// - 决定 P2 移除了数据建模侧的“指标关联”面板（ModelMetricPanel），这里沿用它的规则：
//   各层允许的角色、计算来源只能选原子指标的已发布版本、mapping 组装（aggregate 取自版本口径、
//   timeFieldId / usage / description）、物化输出必须落到字段、解除前列出真实下游影响；
// - 模型对象来自 buildMetricsModelView(project) 的三个集合（指标库快照），字段保持原列序；
// - buildBindingPayload 只组装 createMetricBinding 的参数，必填缺失返回结构化错误（不抛）；
//   写入一律由页面经工作台 runner（runMetricCommand）执行，不在这里改项目。
// - R-G3-2：恢复旧面板的“业务概念”目标（targetKind:'concept'，仅语义映射、逻辑/概念层，无具体版本），
//   并提供概念级关联与已解除关联的列表（版本目录里看不到这两类）。
// 约定同 src/lib/metrics：不使用空值合并运算符，== null 风格。

import {metricApi, listPublishedRevisionOptions} from './commands';

// 各层允许的角色（语义映射限概念/逻辑层；物理层用来源/落地/引用表达）
const ROLES_FOR_COLLECTION = {
  entities: ['COMPUTES_FROM', 'MATERIALIZES_INTO', 'CONSUMED_BY'],
  logicEntities: ['SEMANTIC_MATCH'],
  conceptEntities: ['SEMANTIC_MATCH'],
};
// 视图集合顺序：物理 → 逻辑 → 概念（计算来源最常用，放最前）
const MODEL_COLLECTIONS = ['entities', 'logicEntities', 'conceptEntities'];

const isText = value => typeof value === 'string' && value !== '';

export const rolesForCollection = collection => (Object.prototype.hasOwnProperty
  .call(ROLES_FOR_COLLECTION, collection) ? ROLES_FOR_COLLECTION[collection].slice() : []);

const revisionLabel = option => `${option.name == null ? '' : option.name} @ v${option.version}`
  + `${option.code ? ` · ${option.code}` : ''}`;

// 角色可选的目标版本：计算来源只能选原子已发布版本（派生/复合不能作为原始字段来源）
export const targetRevisionOptions = (source, role) => listPublishedRevisionOptions(source,
  role === 'COMPUTES_FROM' ? 'atomic' : null)
  .map(option => ({revisionId: option.revisionId, definitionId: option.definitionId,
    label: revisionLabel(option)}));

const nameLabel = (defKey, defName) => (isText(defName) && defName !== defKey
  ? `${defKey} · ${defName}` : String(defKey == null ? '' : defKey));

export const modelTargetOptions = (view) => {
  if (view == null) return [];
  const options = [];
  MODEL_COLLECTIONS.forEach((collection) => {
    (Array.isArray(view[collection]) ? view[collection] : []).forEach((entity) => {
      if (entity == null || !isText(entity.id)) return;
      options.push({
        collection,
        objectId: entity.id,
        label: nameLabel(entity.defKey == null ? entity.id : entity.defKey, entity.defName),
        fields: (Array.isArray(entity.fields) ? entity.fields : [])
          .filter(field => field != null && isText(field.id))
          .map(field => ({
            fieldId: field.id,
            label: nameLabel(field.defKey == null ? field.id : field.defKey, field.defName),
            type: field.type == null ? null : field.type,
          })),
      });
    });
  });
  return options;
};

// 业务概念目标（裁定 R-G3-2，沿用旧面板 targetKind:'concept'）：只能做语义映射，
// 端点限逻辑/概念层（lib createMetricBinding 的 SEMANTIC_COLLECTIONS）
export const CONCEPT_TARGET_COLLECTIONS = ['logicEntities', 'conceptEntities'];

export const conceptOptions = source => (metricApi.readMetricPlatform(source).concepts || [])
  .filter(concept => concept != null && isText(concept.id))
  .map(concept => ({conceptId: concept.id,
    label: `${concept.domain == null ? '' : concept.domain} / ${concept.name == null ? '' : concept.name}`}));

// 选定目标与对象层后可用的角色：本层允许，且该版本在该角色的目标版本内；
// 业务概念目标只有语义映射
export const availableRoles = (source, revisionId, collection, targetKind) => {
  const roles = rolesForCollection(collection);
  if (targetKind === 'concept') return roles.filter(role => role === 'SEMANTIC_MATCH');
  if (!isText(revisionId)) return roles;
  return roles.filter(role => targetRevisionOptions(source, role)
    .some(option => option.revisionId === revisionId));
};

export const emptyBindingForm = revisionId => ({
  targetKind: 'revision',
  revisionId: isText(revisionId) ? revisionId : '',
  conceptId: '',
  collection: '',
  objectId: '',
  fieldId: '',
  role: '',
  timeFieldId: '',
  usage: '',
  description: '',
  evidenceNote: '',
  state: 'suggested',
});

const formError = (code, field, messageKey, message, params) => ({
  code, field, path: field, messageKey, message, params: params == null ? {} : params,
});
const required = field => formError('MISSING_FIELD', field, `metrics.binding.form.required.${field}`,
  `missing required field: ${field}`, {field});
const unknownRef = (field, ref) => formError('UNKNOWN_REFERENCE', field, 'metric.error.unknownReference',
  `${field} is not in the current model snapshot: ${ref}`, {ref});
const invalid = (field, message) => formError('INVALID_VALUE', field, 'metric.error.invalidValue', message);

const revisionOf = (source, revisionId) => (metricApi.readMetricPlatform(source).revisions || [])
  .filter(revision => revision != null && revision.id === revisionId)[0] || null;

// 表单 → createMetricBinding 参数（规则同旧面板 submitLinkForm / submitDisabled，
// 并按就绪判定要求：版本声明了时间角色时，计算来源必须指定时间字段）
export const buildBindingPayload = (form, options) => {
  const f = form == null ? emptyBindingForm() : form;
  const source = options == null ? null : options.source;
  if (f.targetKind === 'concept') return buildConceptPayload(f, source);
  const errors = [];
  if (!isText(f.revisionId)) errors.push(required('revisionId'));
  if (!isText(f.objectId)) errors.push(required('objectId'));
  if (errors.length) return {ok: false, errors};

  const revision = revisionOf(source, f.revisionId);
  if (revision == null) return {ok: false, errors: [unknownRef('revisionId', f.revisionId)]};
  const target = modelTargetOptions(source).filter(option => option.collection === f.collection
    && option.objectId === f.objectId)[0];
  if (target == null) return {ok: false, errors: [unknownRef('objectId', f.objectId)]};
  if (!isText(f.role)) return {ok: false, errors: [required('role')]};
  if (rolesForCollection(target.collection).indexOf(f.role) < 0) {
    return {ok: false, errors: [invalid('role', `role ${f.role} is not allowed on ${target.collection}`)]};
  }
  const option = targetRevisionOptions(source, f.role)
    .filter(item => item.revisionId === f.revisionId)[0];
  if (option == null) {
    return {ok: false, errors: [invalid('revisionId',
      `revision ${f.revisionId} cannot be the target of role ${f.role}`)]};
  }

  const fieldIds = target.fields.map(field => field.fieldId);
  // 概念层对象不带字段（对象级语义映射）
  const fieldId = target.collection === 'conceptEntities' || !isText(f.fieldId) ? null : f.fieldId;
  if (fieldId != null && fieldIds.indexOf(fieldId) < 0) errors.push(unknownRef('fieldId', fieldId));
  if (f.role === 'MATERIALIZES_INTO' && fieldId == null) errors.push(required('fieldId'));

  const mapping = {};
  if (f.role === 'COMPUTES_FROM') {
    const spec = revision.spec == null ? {} : revision.spec;
    if (isText(spec.aggregation)) mapping.aggregate = spec.aggregation;
    if (isText(f.timeFieldId)) {
      if (fieldIds.indexOf(f.timeFieldId) < 0) errors.push(unknownRef('timeFieldId', f.timeFieldId));
      else mapping.timeFieldId = f.timeFieldId;
    } else if (typeof spec.timeRole === 'string' && spec.timeRole.trim() !== '') {
      errors.push(formError('MISSING_FIELD', 'timeFieldId', 'metrics.binding.form.timeFieldRequired',
        'compute source needs a time field for the metric time role', {timeRole: spec.timeRole}));
    }
  } else if (f.role === 'MATERIALIZES_INTO' || f.role === 'CONSUMED_BY') {
    if (isText(f.usage)) mapping.usage = f.usage;
  } else if (f.role === 'SEMANTIC_MATCH' && isText(f.description)) {
    mapping.description = f.description;
  }
  if (errors.length) return {ok: false, errors};

  const modelRef = {collection: target.collection, objectId: target.objectId};
  if (fieldId != null) modelRef.fieldId = fieldId;
  const payload = {
    role: f.role,
    revisionId: f.revisionId,
    definitionId: option.definitionId,
    modelRef,
  };
  if (Object.keys(mapping).length) payload.mapping = mapping;
  payload.evidence = evidenceOf(f);
  payload.state = stateOf(f);
  return {ok: true, payload};
};

const evidenceOf = f => (isText(f.evidenceNote) ? {kind: 'manual', note: f.evidenceNote} : {kind: 'manual'});
const stateOf = f => (f.state === 'confirmed' ? 'confirmed' : 'suggested');

// 业务概念级语义映射：无具体版本，conceptId 必填；端点限逻辑/概念层，逻辑层可选字段
const buildConceptPayload = (f, source) => {
  const errors = [];
  if (!isText(f.conceptId)) errors.push(required('conceptId'));
  if (!isText(f.objectId)) errors.push(required('objectId'));
  if (errors.length) return {ok: false, errors};
  if (conceptOptions(source).every(option => option.conceptId !== f.conceptId)) {
    return {ok: false, errors: [unknownRef('conceptId', f.conceptId)]};
  }
  const target = modelTargetOptions(source).filter(option => option.collection === f.collection
    && option.objectId === f.objectId)[0];
  if (target == null) return {ok: false, errors: [unknownRef('objectId', f.objectId)]};
  if (!isText(f.role)) return {ok: false, errors: [required('role')]};
  if (f.role !== 'SEMANTIC_MATCH' || CONCEPT_TARGET_COLLECTIONS.indexOf(target.collection) < 0) {
    return {ok: false, errors: [invalid('role',
      `concept targets only allow SEMANTIC_MATCH on logic/concept objects (got ${f.role} on ${target.collection})`)]};
  }
  const fieldId = target.collection === 'conceptEntities' || !isText(f.fieldId) ? null : f.fieldId;
  if (fieldId != null && target.fields.every(field => field.fieldId !== fieldId)) {
    return {ok: false, errors: [unknownRef('fieldId', fieldId)]};
  }
  const modelRef = {collection: target.collection, objectId: target.objectId};
  if (fieldId != null) modelRef.fieldId = fieldId;
  const payload = {role: 'SEMANTIC_MATCH', revisionId: null, conceptId: f.conceptId, definitionId: null, modelRef};
  if (isText(f.description)) payload.mapping = {description: f.description};
  payload.evidence = evidenceOf(f);
  payload.state = stateOf(f);
  return {ok: true, payload};
};

// 业务概念级绑定（无具体版本、带 metricConceptId）：按版本组织的目录里看不到，单独列出
export const listConceptBindings = (source, options) => metricApi.listMetricBindings(source, {
  role: 'SEMANTIC_MATCH',
  includeReleased: options != null && options.includeReleased === true,
}).filter(item => item.binding.metricRevisionId == null && item.binding.metricConceptId != null);

// 某版本已解除的直接绑定（“查看已解除关联”）
export const listReleasedRevisionBindings = (source, revisionId) => (isText(revisionId)
  ? metricApi.listMetricBindings(source, {revisionId, state: 'released', includeReleased: true}) : []);

// 每条绑定按状态可做的操作：
// - 确认：建议态、端点仍在快照中、所指版本已发布（或无具体版本）；
// - 恢复：已失效且端点按原稳定 ID 回到快照中（不自动复活）；
// - 解除：除已解除外都可解除。
export const bindingActionsOf = (item) => {
  if (item == null || item.binding == null) return [];
  const state = item.binding.state;
  const present = item.endpoint != null && item.endpoint.present === true;
  const metric = item.metric == null ? {} : item.metric;
  const actions = [];
  if (state === 'suggested' && present
    && (metric.revision == null || metric.metricStatus === 'published')) actions.push('confirm');
  if (state === 'unresolved' && present) actions.push('restore');
  if (state !== 'released') actions.push('release');
  return actions;
};

// 解除前的真实影响：该绑定端点上、同一指标版本的下游依赖者（派生/复合/部门基线）
export const releaseImpactOf = (source, binding) => {
  if (binding == null || binding.modelRef == null) return [];
  const ref = binding.modelRef;
  const impact = metricApi.getBindingImpact(source,
    {collection: ref.collection, objectId: ref.objectId, fieldId: ref.fieldId});
  const entry = impact.metrics.filter(item => item.metric.revision != null
    && item.metric.revision.id === binding.metricRevisionId)[0];
  return entry ? entry.dependents : [];
};
