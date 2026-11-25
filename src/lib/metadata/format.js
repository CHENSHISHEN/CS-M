// 元数据层（纯逻辑）：数据项目模型 → 统一元数据文档导出与格式校验。
// 文档形状（E.3 写入侧车文件、F.1 在指标库项目中据此重建模型视图，属契约）：
//   {meta: {formatVersion, projectId, projectName, module:'data', projectFile, generatedAt, contentHash},
//    objects: [{gid, type:'Entity'|'Field', objectId, layer?, name, label, parentGid?, dataType?, position?, fingerprint}],
//    relations: [{type:'contains'|'derivedFrom', from, to}]}
// - Entity 来自 conceptEntities/logicEntities/entities（layer = concept/logic/physical），name=defKey、label=defName；
// - Field 带 parentGid、dataType（字段 type）与 position（过滤后在所属实体字段中的序号，用于还原列顺序）；
// - contains：实体→字段；derivedFrom：物理表→逻辑实体（logicalEntityId）、逻辑实体→概念实体（仅有效的概念-逻辑关联）；
// - fingerprint 只覆盖对象自身语义字段（不含时间戳）；实体指纹含字段 ID 列表及各字段指纹，
//   故字段内容变化会传导到所在实体（字段顺序属语义，计入实体指纹；position 不计入字段指纹，
//   避免插入一列导致其后所有字段都判为“变化”）；meta.contentHash 覆盖 objects + relations（含 position）；
// - meta.projectFile 为工程文件名（不含目录，可为 null），供同步时核对旁路文件旁的工程文件仍在；不计入 contentHash；
// - objects 按 gid、relations 按 type|from|to 排序，实体/关联在数组中的顺序变化不改变 contentHash。
// 注：构建链不识别空值合并运算符，使用 == null 风格。

import {makeGlobalId, parseGlobalId} from './globalId';
import {contentHash} from '../metrics/hash';
import {readConceptLogicalLinks, isLinkEffective} from '../concept_logical_links';

export const METADATA_FORMAT_VERSION = 1;

const ENTITY = 'Entity';
const FIELD = 'Field';
const OBJECT_TYPES = [ENTITY, FIELD];
const RELATION_TYPES = ['contains', 'derivedFrom'];
const ENTITY_LAYERS = ['concept', 'logic', 'physical'];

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

const exportField = (projectId, parentGid, field, position) => {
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
    position,
    fingerprint: contentHash({name, label, dataType}),
  };
};

const exportEntity = (projectId, layer, entity) => {
  const gid = makeGlobalId(ENTITY, projectId, entity.id);
  // null 字段、无可用 id 的字段跳过；缺 fields 视为空表
  const fields = listOf(entity.fields)
    .filter(field => field != null && isUsableId(field.id))
    .map((field, position) => exportField(projectId, gid, field, position));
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
  const opts = options == null ? {} : options;
  const generatedAt = opts.generatedAt == null ? null : opts.generatedAt;
  const projectFile = opts.projectFile == null ? null : String(opts.projectFile);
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
      projectFile,
      generatedAt,
      contentHash: contentHash({objects, relations}),
    },
    objects,
    relations,
  };
};

// 校验（F.1 会用它检查用户选择的任意文件，故须对垃圾输入从不抛错）：
// - meta：formatVersion 受支持、projectId 可作 gid 段；
// - objects：gid 三段且类型段与 type 一致（INVALID_GID）、项目段等于 meta.projectId（FOREIGN_GID）、
//   gid 唯一（DUPLICATE_GID）、objectId 等于 gid 对象段（OBJECT_ID_MISMATCH）、
//   Entity.layer ∈ concept/logic/physical（INVALID_LAYER）、Field.parentGid 指向存在的 Entity（INVALID_PARENT）；
// - relations：type ∈ contains/derivedFrom（INVALID_RELATION_TYPE）、两端存在（DANGLING_RELATION）。
// errors 为 [{code, path}]，path 形如 'objects[3].gid'。
const has = (map, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key);

export const validateMetadataDoc = (doc) => {
  if (doc == null || typeof doc !== 'object' || Array.isArray(doc)) {
    return {ok: false, errors: [{code: 'INVALID_DOC', path: ''}]};
  }
  const errors = [];
  const meta = doc.meta != null && typeof doc.meta === 'object' ? doc.meta : null;
  if (meta == null || meta.formatVersion !== METADATA_FORMAT_VERSION) {
    errors.push({code: 'UNSUPPORTED_FORMAT_VERSION', path: 'meta.formatVersion'});
  }
  const projectId = meta == null ? null : meta.projectId;
  const projectIdOk = isUsableId(projectId);
  if (meta != null && !projectIdOk) errors.push({code: 'INVALID_DOC', path: 'meta.projectId'});
  const objectsOk = Array.isArray(doc.objects);
  const relationsOk = Array.isArray(doc.relations);
  if (!objectsOk) errors.push({code: 'INVALID_DOC', path: 'objects'});
  if (!relationsOk) errors.push({code: 'INVALID_DOC', path: 'relations'});

  // gid → type（只登记格式有效且首次出现的对象），供 parentGid 与关系端点检查
  const seen = Object.create(null);
  const fields = [];
  if (objectsOk) {
    doc.objects.forEach((object, index) => {
      const base = `objects[${index}]`;
      const gid = object == null ? null : object.gid;
      const parsed = parseGlobalId(gid);
      if (parsed == null || OBJECT_TYPES.indexOf(object.type) === -1 || parsed.type !== object.type) {
        errors.push({code: 'INVALID_GID', path: `${base}.gid`});
        return;
      }
      if (has(seen, gid)) {
        errors.push({code: 'DUPLICATE_GID', path: `${base}.gid`});
        return;
      }
      seen[gid] = object.type;
      if (projectIdOk && parsed.projectId !== projectId) {
        errors.push({code: 'FOREIGN_GID', path: `${base}.gid`});
      }
      if (object.objectId !== parsed.objectId) {
        errors.push({code: 'OBJECT_ID_MISMATCH', path: `${base}.objectId`});
      }
      if (object.type === ENTITY && ENTITY_LAYERS.indexOf(object.layer) === -1) {
        errors.push({code: 'INVALID_LAYER', path: `${base}.layer`});
      }
      if (object.type === FIELD) fields.push({object, base});
    });
  }
  // 父实体可能排在字段之后，登记完全部对象后再查
  fields.forEach(({object, base}) => {
    if (!has(seen, object.parentGid) || seen[object.parentGid] !== ENTITY) {
      errors.push({code: 'INVALID_PARENT', path: `${base}.parentGid`});
    }
  });
  if (relationsOk) {
    doc.relations.forEach((relation, index) => {
      const type = relation == null ? null : relation.type;
      if (RELATION_TYPES.indexOf(type) === -1) {
        errors.push({code: 'INVALID_RELATION_TYPE', path: `relations[${index}].type`});
      }
      ['from', 'to'].forEach((end) => {
        const gid = relation == null ? null : relation[end];
        if (!has(seen, gid)) {
          errors.push({code: 'DANGLING_RELATION', path: `relations[${index}].${end}`});
        }
      });
    });
  }
  return {ok: errors.length === 0, errors};
};
