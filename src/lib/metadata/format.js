// 元数据层（纯逻辑）：数据项目模型 → 统一元数据文档导出与格式校验。
// 文档形状（E.3 写入侧车文件、F.1 在指标库项目中据此重建模型视图，属契约）：
//   {meta: {formatVersion, projectId, projectName, module:'data', generatedAt, contentHash},
//    objects: [{gid, type:'Entity'|'Field', objectId, layer?, name, label, parentGid?, dataType?, fingerprint}],
//    relations: [{type:'contains'|'derivedFrom', from, to}]}
// - Entity 来自 conceptEntities/logicEntities/entities（layer = concept/logic/physical），name=defKey、label=defName；
// - Field 带 parentGid 与 dataType（字段 type）；
// - contains：实体→字段；derivedFrom：物理表→逻辑实体（logicalEntityId）、逻辑实体→概念实体（仅有效的概念-逻辑关联）；
// - fingerprint 只覆盖对象自身语义字段（不含时间戳）；实体指纹含字段 ID 列表及各字段指纹，
//   故字段内容变化会传导到所在实体；meta.contentHash 覆盖 objects + relations。
// 注：构建链不识别 ??，使用 == null 风格。

import {makeGlobalId, parseGlobalId} from './globalId';
import {contentHash} from '../metrics/hash';
import {readConceptLogicalLinks, isLinkEffective} from '../concept_logical_links';

export const METADATA_FORMAT_VERSION = 1;

const ENTITY = 'Entity';
const FIELD = 'Field';
const OBJECT_TYPES = [ENTITY, FIELD];

// 实体集合与层次的固定顺序（决定导出顺序，保证同输入同输出）
const LAYERS = [
  {key: 'conceptEntities', layer: 'concept'},
  {key: 'logicEntities', layer: 'logic'},
  {key: 'entities', layer: 'physical'},
];

// 可作为全局 ID 段的对象 id：非空且不含 ':' 的字符串（与 makeGlobalId 规则一致）
const isUsableId = (value) =>
  typeof value === 'string' && value !== '' && value.indexOf(':') === -1;

const text = (value) => (value == null ? '' : String(value));

const listOf = (value) => (Array.isArray(value) ? value : []);

const exportField = (projectId, parentGid, field) => {
  const name = text(field.defKey);
  const label = text(field.defName);
  const dataType = text(field.type);
  return {
    gid: makeGlobalId(FIELD, projectId, field.id),
    type: FIELD,
    objectId: field.id,
    name,
    label,
    parentGid,
    dataType,
    fingerprint: contentHash({name, label, dataType}),
  };
};

const exportEntity = (projectId, layer, entity) => {
  const gid = makeGlobalId(ENTITY, projectId, entity.id);
  // null 字段、无可用 id 的字段跳过；缺 fields 视为空表
  const fields = listOf(entity.fields)
    .filter(field => field != null && isUsableId(field.id))
    .map(field => exportField(projectId, gid, field));
  const name = text(entity.defKey);
  const label = text(entity.defName);
  const object = {
    gid,
    type: ENTITY,
    objectId: entity.id,
    layer,
    name,
    label,
    fingerprint: contentHash({
      name,
      label,
      layer,
      fields: fields.map(field => ({id: field.objectId, fingerprint: field.fingerprint})),
    }),
  };
  return {object, fields};
};

export const exportModelMetadata = (dataSource, options) => {
  const projectId = dataSource == null ? null : dataSource.metadataId;
  if (typeof projectId !== 'string' || projectId === '') {
    throw new Error('METADATA_ID_REQUIRED');
  }
  const generatedAt = options == null || options.generatedAt == null ? null : options.generatedAt;
  const objects = [];
  const relations = [];
  // 各层实体 id → gid，用于 derivedFrom 端点存在性判断
  const gidsByLayer = {concept: {}, logic: {}, physical: {}};
  const physicalEntities = [];

  LAYERS.forEach(({key, layer}) => {
    listOf(dataSource[key])
      .filter(entity => entity != null && isUsableId(entity.id))
      .forEach((entity) => {
        const {object, fields} = exportEntity(projectId, layer, entity);
        objects.push(object);
        fields.forEach((field) => {
          objects.push(field);
          relations.push({type: 'contains', from: object.gid, to: field.gid});
        });
        gidsByLayer[layer][entity.id] = object.gid;
        if (layer === 'physical') physicalEntities.push(entity);
      });
  });

  const derivedKeys = {};
  const addDerived = (from, to) => {
    if (from == null || to == null) return;
    const pairKey = `${from}|${to}`;
    if (derivedKeys[pairKey]) return;
    derivedKeys[pairKey] = true;
    relations.push({type: 'derivedFrom', from, to});
  };

  // 物理表 → 逻辑实体：只认 logicalEntityId，且逻辑实体须在本次导出中存在
  physicalEntities.forEach((entity) => {
    if (entity.logicalEntityId == null) return;
    addDerived(gidsByLayer.physical[entity.id], gidsByLayer.logic[entity.logicalEntityId]);
  });

  // 逻辑实体 → 概念实体：仅有效的概念-逻辑关联
  readConceptLogicalLinks(dataSource)
    .filter(link => isLinkEffective(dataSource, link))
    .forEach((link) => {
      addDerived(gidsByLayer.logic[link.logicalEntityId], gidsByLayer.concept[link.conceptEntityId]);
    });

  return {
    meta: {
      formatVersion: METADATA_FORMAT_VERSION,
      projectId,
      projectName: text(dataSource.name),
      module: 'data',
      generatedAt,
      contentHash: contentHash({objects, relations}),
    },
    objects,
    relations,
  };
};

// 校验：版本号、gid 格式（三段且类型段与 type 一致）、gid 唯一、关系两端存在。
// 从不抛错；errors 为 [{code, path}]，path 形如 'objects[3].gid'。
export const validateMetadataDoc = (doc) => {
  if (doc == null || typeof doc !== 'object' || Array.isArray(doc)) {
    return {ok: false, errors: [{code: 'INVALID_DOC', path: ''}]};
  }
  const errors = [];
  const meta = doc.meta;
  if (meta == null || meta.formatVersion !== METADATA_FORMAT_VERSION) {
    errors.push({code: 'UNSUPPORTED_FORMAT_VERSION', path: 'meta.formatVersion'});
  }
  const objectsOk = Array.isArray(doc.objects);
  const relationsOk = Array.isArray(doc.relations);
  if (!objectsOk) errors.push({code: 'INVALID_DOC', path: 'objects'});
  if (!relationsOk) errors.push({code: 'INVALID_DOC', path: 'relations'});

  const seen = {};
  if (objectsOk) {
    doc.objects.forEach((object, index) => {
      const path = `objects[${index}].gid`;
      const gid = object == null ? null : object.gid;
      const parsed = parseGlobalId(gid);
      if (parsed == null || OBJECT_TYPES.indexOf(object.type) === -1 || parsed.type !== object.type) {
        errors.push({code: 'INVALID_GID', path});
        return;
      }
      if (Object.prototype.hasOwnProperty.call(seen, gid)) {
        errors.push({code: 'DUPLICATE_GID', path});
        return;
      }
      seen[gid] = true;
    });
  }
  if (relationsOk) {
    doc.relations.forEach((relation, index) => {
      ['from', 'to'].forEach((end) => {
        const gid = relation == null ? null : relation[end];
        if (typeof gid !== 'string' || !Object.prototype.hasOwnProperty.call(seen, gid)) {
          errors.push({code: 'DANGLING_RELATION', path: `relations[${index}].${end}`});
        }
      });
    });
  }
  return {ok: errors.length === 0, errors};
};
