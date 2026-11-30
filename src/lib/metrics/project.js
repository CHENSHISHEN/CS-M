// 指标库独立项目（阶段 1 / F.1，纯函数）：项目结构 + 由关联模型快照拼出的模型视图。
// 指标库文件形状：
//   {module:'metrics', name, metadataId, version, profile:{metricPlatform}, modelLinks: ModelLink[]}
//   ModelLink = {projectId, projectName, projectFile, path, snapshot: MetadataDoc, syncedAt}
//   （path 为相对指标库文件的路径，原样保存；projectFile 取自快照 meta.projectFile，用于同步时核对身份）
// - 现有指标 API 需要的 source 由 buildMetricsModelView 临时拼出（entities/logicEntities/conceptEntities），
//   写回只经 mergeMetricsView 取 profile.metricPlatform，模型集合绝不落进指标库文件；
// - 绑定的 modelRef 不带 projectId：关联时拒绝与已关联快照 objectId 冲突的模型（MODEL_ID_CONFLICT），
//   因此删除/取消关联时可按旧快照的 objectId 定位绑定；数据项目移动/改名后用 relinkModel 重新定位来源（绑定保留）；失效一律走 markMetricBindingsUnresolved
//   （原因沿用 ENDPOINT_MISSING），从不自动复活（恢复须显式 restoreMetricBinding）。
// 约定同 M1：不修改入参；写操作返回 {ok:true, project, ...} 或 {ok:false, errors:[metricError]}；
// 构建链不识别空值合并运算符，使用 == null 风格。

import {metricError, missingFieldError} from './errors';
import {emptyMetricPlatform, METRIC_PLATFORM_KEY} from './store';
import {markMetricBindingsUnresolved} from './binding';
import {validateMetadataDoc} from '../metadata/format';

export const METRICS_PROJECT_MODULE = 'metrics';

// 快照实体层 → 指标 API 使用的模型集合（顺序即视图集合顺序）
const LAYER_COLLECTIONS = [
  {layer: 'concept', collection: 'conceptEntities'},
  {layer: 'logic', collection: 'logicEntities'},
  {layer: 'physical', collection: 'entities'},
];
const MODEL_COLLECTIONS = LAYER_COLLECTIONS.map(item => item.collection);

const isPlainObject = value =>
  value != null && typeof value === 'object' && !Array.isArray(value);
const listOf = value => (Array.isArray(value) ? value : []);
const compareText = (a, b) => {
  const left = a == null ? '' : String(a);
  const right = b == null ? '' : String(b);
  return left < right ? -1 : (left > right ? 1 : 0);
};
const collectionOfLayer = (layer) => {
  const hit = LAYER_COLLECTIONS.filter(item => item.layer === layer)[0];
  return hit == null ? null : hit.collection;
};

const linksOf = project => listOf(project == null ? null : project.modelLinks)
  .filter(isPlainObject);
const snapshotObjects = snapshot => (isPlainObject(snapshot) ? listOf(snapshot.objects) : [])
  .filter(isPlainObject);
const snapshotRelations = snapshot => (isPlainObject(snapshot) ? listOf(snapshot.relations) : [])
  .filter(isPlainObject);
const cloneDoc = doc => JSON.parse(JSON.stringify(doc));

const projectError = (code, path, messageKey, message, params) =>
  metricError(code, path, messageKey, message, params);
// 元数据文档校验失败：保留校验 code（INVALID_DOC / DUPLICATE_GID 等），统一文案键
const docErrors = validation => validation.errors.map(item => projectError(item.code,
  `doc.${item.path}`, 'metric.error.modelDocInvalid',
  `metadata document is invalid: ${item.code} at ${item.path}`, {code: item.code, path: item.path}));
const emptyReport = () => ({removed: [], changed: []});

// 空指标库：metricPlatform 直接用 store.js 的初始结构（namespace 留空，首写时由 writeMetricPlatform 生成）。
// version 与数据项目一致由调用方给出（createProject/saveProject 落盘时会以应用版本覆盖），未给出为 null。
export const createMetricsProject = (input) => {
  const opts = input == null ? {} : input;
  return {
    module: METRICS_PROJECT_MODULE,
    name: opts.name == null ? '' : opts.name,
    metadataId: opts.metadataId == null ? null : opts.metadataId,
    version: opts.version == null ? null : opts.version,
    profile: {[METRIC_PLATFORM_KEY]: emptyMetricPlatform()},
    modelLinks: [],
  };
};

// ---- 模型视图 ----
// 快照 → 三层集合：id=objectId、defKey=name、defName=label；字段 type=dataType，按 position 排序；
// 物理表 logicalEntityId 由 derivedFrom（物理 → 逻辑）还原；defName / 字段 type 为空串时还原为 null。实体按集合分组后按 defKey、id 稳定排序（不按 gid）。
// 导出时 null 会被写成 ''，还原为 null，让依赖 null 的回退（如 lineage 显示名回退到 defKey）照常工作；
// 原值本就是 '' 的情形无法区分，一并按 null 处理
const emptyToNull = value => (value == null || value === '' ? null : value);
const entitiesOfSnapshot = (snapshot, pools) => {
  const objects = snapshotObjects(snapshot);
  const entityByGid = Object.create(null);
  const fieldsByParent = Object.create(null);
  objects.forEach((object, index) => {
    if (object.type === 'Entity' && collectionOfLayer(object.layer) != null) {
      entityByGid[object.gid] = object;
    } else if (object.type === 'Field') {
      if (fieldsByParent[object.parentGid] == null) fieldsByParent[object.parentGid] = [];
      fieldsByParent[object.parentGid].push({object, index});
    }
  });
  const logicalOf = Object.create(null);
  snapshotRelations(snapshot).forEach((relation) => {
    if (relation.type !== 'derivedFrom') return;
    const from = entityByGid[relation.from];
    const to = entityByGid[relation.to];
    if (from == null || to == null || from.layer !== 'physical' || to.layer !== 'logic') return;
    if (logicalOf[relation.from] == null) logicalOf[relation.from] = to.objectId;
  });
  Object.keys(entityByGid).forEach((gid) => {
    const entity = entityByGid[gid];
    const position = item => (typeof item.object.position === 'number' ? item.object.position : item.index);
    const fields = (fieldsByParent[gid] || [])
      .slice()
      .sort((a, b) => (position(a) - position(b)) || (a.index - b.index))
      .map(({object}) => ({id: object.objectId, defKey: object.name,
        defName: emptyToNull(object.label), type: emptyToNull(object.dataType)}));
    const restored = {id: entity.objectId, defKey: entity.name, defName: emptyToNull(entity.label)};
    if (logicalOf[gid] != null) restored.logicalEntityId = logicalOf[gid];
    restored.fields = fields;
    pools[collectionOfLayer(entity.layer)].push(restored);
  });
};

export const buildMetricsModelView = (project) => {
  const pools = {};
  MODEL_COLLECTIONS.forEach((collection) => { pools[collection] = []; });
  linksOf(project).forEach(link => entitiesOfSnapshot(link.snapshot, pools));
  MODEL_COLLECTIONS.forEach((collection) => {
    pools[collection].sort((a, b) => compareText(a.defKey, b.defKey) || compareText(a.id, b.id));
  });
  return {...(project == null ? {} : project), ...pools};
};

// 只取 nextView.profile.metricPlatform 写回；未变（引用相等）返回原 project。
// 写回时同时丢弃 project 上残留的模型集合键，保证指标库文件里不出现 entities 等。
export const mergeMetricsView = (project, nextView) => {
  const nextProfile = nextView == null ? null : nextView.profile;
  if (!isPlainObject(nextProfile)) return project;
  const profile = project == null || !isPlainObject(project.profile) ? {} : project.profile;
  const nextPlatform = nextProfile[METRIC_PLATFORM_KEY];
  if (nextPlatform === profile[METRIC_PLATFORM_KEY]) return project;
  const merged = {...(project == null ? {} : project), profile: {...profile, [METRIC_PLATFORM_KEY]: nextPlatform}};
  MODEL_COLLECTIONS.forEach((collection) => { delete merged[collection]; });
  return merged;
};

// ---- 关联 / 同步 / 取消关联 ----
const objectIdsOf = snapshot => snapshotObjects(snapshot)
  .map(object => object.objectId)
  .filter(id => typeof id === 'string');

// doc 中与 links（不含 exceptProjectId）已有快照 objectId 冲突的第一个 ID；无冲突为 null
const conflictOf = (links, doc, exceptProjectId) => {
  const taken = Object.create(null);
  links.forEach((link) => {
    if (link.projectId === exceptProjectId) return;
    objectIdsOf(link.snapshot).forEach((id) => { taken[id] = link.projectId; });
  });
  const hit = objectIdsOf(doc).filter(id => taken[id] != null)[0];
  return hit == null ? null : {objectId: hit, projectId: taken[hit]};
};
const conflictError = conflict => projectError('MODEL_ID_CONFLICT', 'doc.objects',
  'metric.error.modelIdConflict',
  `model object id already used by linked project ${conflict.projectId}: ${conflict.objectId}`,
  {ref: conflict.objectId, projectId: conflict.projectId});

export const linkModel = (project, doc, path, options) => {
  const validation = validateMetadataDoc(doc);
  if (!validation.ok) return {ok: false, errors: docErrors(validation)};
  if (typeof path !== 'string' || path === '') {
    return {ok: false, errors: [missingFieldError('link', 'path')]};
  }
  const projectId = doc.meta.projectId;
  if (project != null && projectId === project.metadataId) {
    return {ok: false, errors: [projectError('MODEL_SELF_LINK', 'doc.meta.projectId',
      'metric.error.modelSelfLink', 'a metrics library cannot link itself', {projectId})]};
  }
  const links = linksOf(project);
  if (links.some(link => link.projectId === projectId)) {
    return {ok: false, errors: [projectError('MODEL_ALREADY_LINKED', 'doc.meta.projectId',
      'metric.error.modelAlreadyLinked', `model project already linked: ${projectId}`, {projectId})]};
  }
  const conflict = conflictOf(links, doc, null);
  if (conflict != null) return {ok: false, errors: [conflictError(conflict)]};
  const opts = options == null ? {} : options;
  const link = {
    projectId,
    projectName: doc.meta.projectName == null ? '' : doc.meta.projectName,
    projectFile: doc.meta.projectFile == null ? null : doc.meta.projectFile,
    path,
    snapshot: cloneDoc(doc),
    syncedAt: opts.now == null ? null : opts.now,
  };
  return {ok: true, project: {...project, modelLinks: listOf(project == null ? null : project.modelLinks).concat([link])}};
};

// 快照端点索引：实体键 collection|objectId、字段键 collection|父 objectId|fieldId（与绑定 modelRef 对齐）
const endpointIndex = (snapshot) => {
  const objects = snapshotObjects(snapshot);
  const entityByGid = Object.create(null);
  objects.forEach((object) => {
    if (object.type === 'Entity' && collectionOfLayer(object.layer) != null) entityByGid[object.gid] = object;
  });
  const entities = Object.create(null);
  const fields = Object.create(null);
  Object.keys(entityByGid).forEach((gid) => {
    const entity = entityByGid[gid];
    const collection = collectionOfLayer(entity.layer);
    entities[`${collection}\u0000${entity.objectId}`] = {collection, objectId: entity.objectId};
  });
  objects.forEach((object) => {
    if (object.type !== 'Field') return;
    const parent = entityByGid[object.parentGid];
    if (parent == null) return;
    const collection = collectionOfLayer(parent.layer);
    fields[`${collection}\u0000${parent.objectId}\u0000${object.objectId}`] = {
      collection, objectId: parent.objectId, fieldId: object.objectId,
      entityKey: `${collection}\u0000${parent.objectId}`,
    };
  });
  return {entities, fields};
};

// 依次标记失效；存储不可写（损坏/版本不支持）时返回 {ok:false, errors}
const markAll = (project, queries, at) => {
  let next = project;
  for (let i = 0; i < queries.length; i += 1) {
    const result = markMetricBindingsUnresolved(next, queries[i], {at, reason: 'ENDPOINT_MISSING'});
    if (!result.ok) return {ok: false, errors: result.errors};
    next = result.source;
  }
  return {ok: true, project: next};
};

const notLinkedError = projectId => projectError('MODEL_LINK_NOT_FOUND', 'projectId',
  'metric.error.modelLinkNotFound', `model project is not linked: ${projectId}`, {projectId});

// 用新快照替换关联快照（syncModel / relinkModel 共用；调用方已完成校验与身份核对）：
// - 内容（contentHash）与名称均未变且关联元数据不变 → 原样返回 project（空操作）；
// - 内容未变 → 只更新关联元数据（名称、路径、工程文件名、同步时间），绑定不动；
// - 内容变化 → 先查与其他关联的 objectId 冲突，再生成 report、标记失效、替换快照。
// linkPatch 为要更新的关联元数据（path / projectFile）。
const applySnapshot = (project, link, newDoc, linkPatch, now) => {
  const fail = errors => ({ok: false, errors, report: emptyReport()});
  const links = linksOf(project);
  const conflict = conflictOf(links, newDoc, link.projectId);
  if (conflict != null) return fail([conflictError(conflict)]);
  const projectName = newDoc.meta.projectName == null ? link.projectName : newDoc.meta.projectName;
  const nextLink = {...link, ...linkPatch, projectName, snapshot: cloneDoc(newDoc), syncedAt: now};
  const replaceLink = target => ({
    ...target,
    modelLinks: listOf(target.modelLinks).map(item => (item === link ? nextLink : item)),
  });
  const oldMeta = isPlainObject(link.snapshot) && isPlainObject(link.snapshot.meta) ? link.snapshot.meta : {};
  if (oldMeta.contentHash != null && oldMeta.contentHash === newDoc.meta.contentHash) {
    const metaUnchanged = projectName === link.projectName
      && Object.keys(linkPatch).every(key => linkPatch[key] === link[key]);
    if (metaUnchanged) return {ok: true, project, report: emptyReport()};
    return {ok: true, project: replaceLink(project), report: emptyReport()};
  }

  // 报告：按 gid 比较（旧有新无 → removed；指纹不同或挂接位置/层次变化 → changed）
  const newByGid = Object.create(null);
  snapshotObjects(newDoc).forEach((object) => { newByGid[object.gid] = object; });
  const report = emptyReport();
  snapshotObjects(link.snapshot).forEach((object) => {
    const current = newByGid[object.gid];
    if (current == null) {
      report.removed.push(object.gid);
    } else if (current.fingerprint !== object.fingerprint || current.parentGid !== object.parentGid
      || current.layer !== object.layer) {
      report.changed.push(object.gid);
    }
  });

  // 失效：按端点（集合 + 对象 + 字段）比较，覆盖删除与字段换挂实体；实体已失效的不再逐字段标记
  const before = endpointIndex(link.snapshot);
  const after = endpointIndex(newDoc);
  const queries = [];
  Object.keys(before.entities).forEach((key) => {
    if (after.entities[key] == null) queries.push(before.entities[key]);
  });
  Object.keys(before.fields).forEach((key) => {
    const field = before.fields[key];
    if (after.fields[key] != null || after.entities[field.entityKey] == null) return;
    queries.push({collection: field.collection, objectId: field.objectId, fieldId: field.fieldId});
  });
  const marked = markAll(project, queries, now);
  if (!marked.ok) return fail(marked.errors);
  return {ok: true, project: replaceLink(marked.project), report};
};

const identityError = (projectId, link, doc, docFile) => projectError('LINK_IDENTITY_MISMATCH', 'doc.meta',
  'metric.error.linkIdentityMismatch',
  `metadata document does not belong to linked project ${projectId}`,
  {projectId, actualProjectId: doc.meta.projectId, projectFile: link.projectFile, actualProjectFile: docFile});

export const syncModel = (project, projectId, newDoc, options) => {
  const fail = errors => ({ok: false, errors, report: emptyReport()});
  const link = linksOf(project).filter(item => item.projectId === projectId)[0];
  if (link == null) return fail([notLinkedError(projectId)]);
  const validation = validateMetadataDoc(newDoc);
  if (!validation.ok) return fail(docErrors(validation));
  // 身份核对：旁路文件可能是孤儿或被其他工程覆盖（projectId / 工程文件名不符即拒绝）；
  // 工程确实被移动或改名时走 relinkModel（重新定位模型来源）
  const docFile = newDoc.meta.projectFile == null ? null : newDoc.meta.projectFile;
  if (newDoc.meta.projectId !== projectId || (link.projectFile != null && docFile !== link.projectFile)) {
    return fail([identityError(projectId, link, newDoc, docFile)]);
  }
  const opts = options == null ? {} : options;
  // 旧关联未记录工程文件名时补上
  const linkPatch = link.projectFile == null ? {projectFile: docFile} : {};
  return applySnapshot(project, link, newDoc, linkPatch, opts.now == null ? null : opts.now);
};

// 重新定位模型来源：数据项目被移动或改名后，用户选择新位置的元数据文件。
// 只要求 projectId 与关联一致（不核对工程文件名），更新 path / projectFile / projectName，
// 其余同 syncModel：只有真正消失的端点失效；内容相同则只更新关联元数据，绑定不动。
export const relinkModel = (project, projectId, doc, path, options) => {
  const fail = errors => ({ok: false, errors, report: emptyReport()});
  const link = linksOf(project).filter(item => item.projectId === projectId)[0];
  if (link == null) return fail([notLinkedError(projectId)]);
  const validation = validateMetadataDoc(doc);
  if (!validation.ok) return fail(docErrors(validation));
  const docFile = doc.meta.projectFile == null ? null : doc.meta.projectFile;
  if (doc.meta.projectId !== projectId) return fail([identityError(projectId, link, doc, docFile)]);
  if (typeof path !== 'string' || path === '') return fail([missingFieldError('link', 'path')]);
  const opts = options == null ? {} : options;
  return applySnapshot(project, link, doc, {path, projectFile: docFile}, opts.now == null ? null : opts.now);
};

// 取消关联：该模型快照内全部实体上的绑定标记 unresolved 后移除关联。
// 未关联 → 原样返回；指标存储不可写（损坏/版本不支持）→ 原样返回（不在无法标记失效时静默断开）。
export const unlinkModel = (project, projectId, options) => {
  const link = linksOf(project).filter(item => item.projectId === projectId)[0];
  if (link == null) return project;
  const index = endpointIndex(link.snapshot);
  const queries = Object.keys(index.entities).map(key => index.entities[key]);
  const opts = options == null ? {} : options;
  const marked = markAll(project, queries, opts.now == null ? null : opts.now);
  if (!marked.ok) return project;
  return {
    ...marked.project,
    modelLinks: listOf(marked.project.modelLinks).filter(item => item !== link),
  };
};
