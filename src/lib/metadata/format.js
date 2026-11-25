// 元数据层（纯逻辑）：数据项目模型 → 统一元数据文档导出与格式校验。
// 文档形状（E.3 写入侧车文件、F.1 在指标库项目中据此重建模型视图，属契约）：
//   {meta: {formatVersion, projectId, projectName, module:'data', generatedAt, contentHash},
//    objects: [{gid, type:'Entity'|'Field', objectId, layer?, name, label, parentGid?, dataType?, fingerprint}],
//    relations: [{type:'contains'|'derivedFrom', from, to}]}
// - Entity 来自 conceptEntities/logicEntities/entities（layer = concept/logic/physical），name=defKey、label=defName；
// - Field 带 parentGid 与 dataType（字段 type）；
// - contains：实体→字段；derivedFrom：物理表→逻辑实体（logicalEntityId）、逻辑实体→概念实体（仅有效的概念-逻辑关联）；
// - fingerprint 只覆盖对象自身语义字段（不含时间戳）；实体指纹含字段 ID 列表及各字段指纹，
//   故字段内容变化会传导到所在实体（字段顺序属语义，计入实体指纹）；meta.contentHash 覆盖 objects + relations；
// - objects 按 gid、relations 按 type|from|to 排序，实体/关联在数组中的顺序变化不改变 contentHash。
// 注：构建链不识别 ??，使用 == null 风格。

import {makeGlobalId, parseGlobalId} from './globalId';
import {contentHash} from '../metrics/hash';
import {readConceptLogicalLinks, isLinkEffective} from '../concept_logical_links';

export const METADATA_FORMAT_VERSION = 1;

const ENTITY = 'Entity';
const FIELD = 'Field';
const OBJECT_TYPES = [ENTITY, FIELD];

// 实体集合与层次（输出最终按 gid / 关系键排序，与此处及输入数组顺序无关）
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

// 稳定排序键：对象按 gid，关系按 type|from|to（与输入数组顺序无关，保证 contentHash 稳定）
const compareText = (a, b) => (a < b ? -1 : (a > b ? 1 : 0));
const relationKey = relation => `${relation.type}|${relation.from}|${relation.to}`;

export const exportModelMetadata = (dataSource, options) => {
  const projectId = dataSource == null ? null : dataSource.metadataId;
  // 缺失、空串或含 ':'（不能作为全局 ID 段）一律视为缺 metadataId
  if (!isUsableId(projectId)) {
    throw new Error('METADATA_ID_REQUIRED');
  }
  const generatedAt = options == null || options.generatedAt == null ? null : options.generatedAt;
  const objects = [];
  const relations = [];
  // 各层实体 id → gid，用于 derivedFrom 端点存在性判断
  const gidsByLayer = {concept: Object.create(null), logic: Object.create(null), physical: Object.create(null)};
  const physicalEntities = [];
  // 去掉 null 元素后的实体集合（概念-逻辑关联有效性判断也基于该清洗后的源，避免对 null 取 id）
  const cleaned = {};
  LAYERS.forEach(({key}) => {
    cleaned[key] = listOf(dataSource[key]).filter(entity => entity != null);
  });

  LAYERS.forEach(({key, layer}) => {
    cleaned[key]
      .filter(entity => isUsableId(entity.id))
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

  const derivedKeys = Object.create(null);
  const addDerived = (from, to) => {
    if (from == null || to == null || from === to) return; // 端点缺失或自环跳过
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
  const linkSource = {
    ...dataSource,
    conceptEntities: cleaned.conceptEntities,
    logicEntities: cleaned.logicEntities,
  };
  listOf(readConceptLogicalLinks(dataSource))
    .filter(link => link != null && isLinkEffective(linkSource, link))
    .forEach((link) => {
      addDerived(gidsByLayer.logic[link.logicalEntityId], gidsByLayer.concept[link.conceptEntityId]);
    });

  objects.sort((a, b) => compareText(a.gid, b.gid));
  relations.sort((a, b) => compareText(relationKey(a), relationKey(b)));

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
