// 模型元数据导出与格式校验测试（Task E.2）：exportModelMetadata / validateMetadataDoc。
// 复跑：node tests/metadata/format-test.cjs（仓库根目录）。真实加载 src/lib/metadata/index.js。
// 加载器复用 tests/metrics/loader.cjs 的 loadEsModule（Babel commonjs 编译 ES 模块）。
// 夹具在测试内构造：概念、逻辑、物理各一张表，一条概念-逻辑关联，物理表带 logicalEntityId。
const path = require('path');
const assert = require('assert/strict');
const {loadEsModule, PROJECT_ROOT} = require('../metrics/loader.cjs');

const api = loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metadata', 'index.js')).exports;
const {
  METADATA_FORMAT_VERSION, exportModelMetadata, validateMetadataDoc, makeGlobalId,
} = api;
const {contentHash} = loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metrics', 'hash.js')).exports;

let passed = 0;
let failed = 0;
const test = (name, fn) => {
  try {
    fn();
    passed += 1;
    console.log(`PASS ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}`);
    console.log(`     ${error && error.message ? error.message.split('\n')[0] : error}`);
  }
};

const clone = (value) => JSON.parse(JSON.stringify(value));
const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

const makeProject = () => ({
  name: '演示项目',
  metadataId: 'proj1',
  conceptEntities: [
    {id: 'c1', defKey: 'customer', defName: '客户', fields: [
      {id: 'cf1', defKey: 'name', defName: '名称', type: 'VARCHAR'},
    ]},
  ],
  logicEntities: [
    {id: 'l1', defKey: 'customer_l', defName: '客户逻辑', fields: [
      {id: 'lf1', defKey: 'cust_id', defName: '客户ID', type: 'BIGINT'},
      {id: 'lf2', defKey: 'cust_name', defName: '客户名称', type: 'VARCHAR'},
    ]},
  ],
  entities: [
    {id: 'p1', defKey: 'dim_customer', defName: '客户维表', logicalEntityId: 'l1', fields: [
      {id: 'pf1', defKey: 'cust_id', defName: '客户ID', type: 'BIGINT'},
      {id: 'pf2', defKey: 'cust_name', defName: '客户名称', type: 'STRING'},
    ]},
  ],
  profile: {modelCatalog: {conceptLogicalLinks: [
    {id: 'k1', conceptEntityId: 'c1', logicalEntityId: 'l1'},
    // 失效边（端点不存在）不得导出
    {id: 'k2', conceptEntityId: 'c-missing', logicalEntityId: 'l1'},
  ]}},
});

const byGid = (doc) => {
  const map = {};
  doc.objects.forEach((object) => { map[object.gid] = object; });
  return map;
};

test('METADATA_FORMAT_VERSION = 1', () => {
  assert.equal(METADATA_FORMAT_VERSION, 1);
});

test('导出对象数与关系数精确', () => {
  const doc = exportModelMetadata(deepFreeze(makeProject()), {generatedAt: '2026-11-25T00:00:00Z'});
  // 3 个实体 + 5 个字段
  assert.equal(doc.objects.length, 8);
  assert.equal(doc.objects.filter(o => o.type === 'Entity').length, 3);
  assert.equal(doc.objects.filter(o => o.type === 'Field').length, 5);
  // contains 5 条 + derivedFrom 2 条（物理→逻辑、逻辑→概念；失效边不导出）
  assert.equal(doc.relations.length, 7);
  assert.equal(doc.relations.filter(r => r.type === 'contains').length, 5);
  const derived = doc.relations.filter(r => r.type === 'derivedFrom');
  // 关系按 type|from|to 排序
  assert.deepEqual(derived, [
    {type: 'derivedFrom', from: 'Entity:proj1:l1', to: 'Entity:proj1:c1'},
    {type: 'derivedFrom', from: 'Entity:proj1:p1', to: 'Entity:proj1:l1'},
  ]);
});

test('meta 与对象形状', () => {
  const doc = exportModelMetadata(makeProject(), {generatedAt: 'T1'});
  assert.deepEqual(Object.keys(doc.meta),
    ['formatVersion', 'projectId', 'projectName', 'module', 'projectFile', 'generatedAt', 'contentHash']);
  assert.equal(doc.meta.projectFile, null);
  assert.equal(doc.meta.formatVersion, 1);
  assert.equal(doc.meta.projectId, 'proj1');
  assert.equal(doc.meta.projectName, '演示项目');
  assert.equal(doc.meta.module, 'data');
  assert.equal(doc.meta.generatedAt, 'T1');
  assert.equal(doc.meta.contentHash, contentHash({objects: doc.objects, relations: doc.relations}));
  const objects = byGid(doc);
  const physical = objects[makeGlobalId('Entity', 'proj1', 'p1')];
  assert.equal(physical.type, 'Entity');
  assert.equal(physical.objectId, 'p1');
  assert.equal(physical.layer, 'physical');
  assert.equal(physical.name, 'dim_customer');
  assert.equal(physical.label, '客户维表');
  assert.match(physical.fingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.equal(objects['Entity:proj1:c1'].layer, 'concept');
  assert.equal(objects['Entity:proj1:l1'].layer, 'logic');
  const field = objects['Field:proj1:pf2'];
  assert.deepEqual(Object.keys(field).sort(),
    ['dataType', 'fingerprint', 'gid', 'label', 'name', 'objectId', 'parentGid', 'position', 'type']);
  assert.equal(field.position, 1);
  assert.equal(field.parentGid, 'Entity:proj1:p1');
  assert.equal(field.dataType, 'STRING');
  assert.equal(field.name, 'cust_name');
  assert.equal(field.label, '客户名称');
  assert.equal(field.fingerprint, contentHash({name: 'cust_name', label: '客户名称', dataType: 'STRING'}));
  assert.ok(doc.relations.some(r => r.type === 'contains'
    && r.from === 'Entity:proj1:p1' && r.to === 'Field:proj1:pf2'));
});

test('同一输入两次导出（generatedAt 不同）objects/relations/contentHash 相同', () => {
  const a = exportModelMetadata(makeProject(), {generatedAt: 'T1'});
  const b = exportModelMetadata(makeProject(), {generatedAt: 'T2'});
  assert.deepEqual(a.objects, b.objects);
  assert.deepEqual(a.relations, b.relations);
  assert.equal(a.meta.contentHash, b.meta.contentHash);
  assert.notEqual(a.meta.generatedAt, b.meta.generatedAt);
});

test('改一个字段的 type 只改变该字段与所在实体的 fingerprint', () => {
  const before = exportModelMetadata(makeProject(), {generatedAt: 'T1'});
  const changed = makeProject();
  changed.entities[0].fields[1].type = 'VARCHAR';
  const after = exportModelMetadata(changed, {generatedAt: 'T1'});
  const b = byGid(before);
  const a = byGid(after);
  const diff = Object.keys(b).filter(gid => b[gid].fingerprint !== a[gid].fingerprint).sort();
  assert.deepEqual(diff, ['Entity:proj1:p1', 'Field:proj1:pf2']);
  assert.notEqual(before.meta.contentHash, after.meta.contentHash);
});

test('objects 按 gid、relations 按 type|from|to 排序', () => {
  const doc = exportModelMetadata(makeProject(), {generatedAt: 'T1'});
  const gids = doc.objects.map(o => o.gid);
  assert.deepEqual(gids, gids.slice().sort());
  const keys = doc.relations.map(r => `${r.type}|${r.from}|${r.to}`);
  assert.deepEqual(keys, keys.slice().sort());
});

test('实体与关联数组顺序不同 → objects/relations/contentHash 相同', () => {
  const base = makeProject();
  base.entities.push({id: 'p3', defKey: 'dim_region', defName: '地区维表', logicalEntityId: 'l2',
    fields: [{id: 'pf3', defKey: 'region_id', defName: '地区ID', type: 'BIGINT'}]});
  base.logicEntities.push({id: 'l2', defKey: 'region_l', defName: '地区逻辑', fields: []});
  base.conceptEntities.push({id: 'c2', defKey: 'region', defName: '地区', fields: []});
  base.profile.modelCatalog.conceptLogicalLinks.push(
    {id: 'k3', conceptEntityId: 'c2', logicalEntityId: 'l2'});
  const reordered = clone(base);
  reordered.entities.reverse();
  reordered.logicEntities.reverse();
  reordered.conceptEntities.reverse();
  reordered.profile.modelCatalog.conceptLogicalLinks.reverse();
  const a = exportModelMetadata(base, {generatedAt: 'T1'});
  const b = exportModelMetadata(reordered, {generatedAt: 'T2'});
  assert.deepEqual(a.objects, b.objects);
  assert.deepEqual(a.relations, b.relations);
  assert.equal(a.meta.contentHash, b.meta.contentHash);
});

test('实体内字段顺序变化改变该实体 fingerprint', () => {
  const before = exportModelMetadata(makeProject(), {generatedAt: 'T1'});
  const changed = makeProject();
  changed.entities[0].fields.reverse();
  const after = exportModelMetadata(changed, {generatedAt: 'T1'});
  const b = byGid(before);
  const a = byGid(after);
  const diff = Object.keys(b).filter(gid => b[gid].fingerprint !== a[gid].fingerprint);
  assert.deepEqual(diff, ['Entity:proj1:p1']);
});

test('自环 derivedFrom 跳过（物理表与逻辑实体同 id）', () => {
  const project = makeProject();
  project.entities.push({id: 'l1', defKey: 'same_id', defName: '同号', logicalEntityId: 'l1'});
  const doc = exportModelMetadata(project, {generatedAt: 'T1'});
  assert.equal(doc.relations.some(r => r.from === r.to), false);
});

test('缺 metadataId 抛 METADATA_ID_REQUIRED', () => {
  const project = makeProject();
  delete project.metadataId;
  assert.throws(() => exportModelMetadata(project, {generatedAt: 'T1'}),
    {message: 'METADATA_ID_REQUIRED'});
  assert.throws(() => exportModelMetadata(null, {generatedAt: 'T1'}),
    {message: 'METADATA_ID_REQUIRED'});
  const empty = makeProject();
  empty.metadataId = '';
  assert.throws(() => exportModelMetadata(empty, {generatedAt: 'T1'}),
    {message: 'METADATA_ID_REQUIRED'});
});

test('metadataId 含 \':\' 抛 METADATA_ID_REQUIRED', () => {
  const project = makeProject();
  project.metadataId = 'a:b';
  assert.throws(() => exportModelMetadata(project, {generatedAt: 'T1'}),
    {message: 'METADATA_ID_REQUIRED'});
});

test('null 实体、无 fields 的实体、null 字段不抛', () => {
  const project = makeProject();
  project.entities.push(null, {id: 'p2', defKey: 'empty_table', defName: '空表'});
  project.entities[0].fields.push(null);
  project.logicEntities.push({defKey: 'no_id'});
  const doc = exportModelMetadata(project, {generatedAt: 'T1'});
  const objects = byGid(doc);
  // 无 fields 的实体照常导出为 Entity（无字段、无 contains）；无 id 的实体跳过
  assert.equal(objects['Entity:proj1:p2'].layer, 'physical');
  assert.equal(doc.objects.length, 9);
  assert.equal(doc.relations.length, 7);
  assert.deepEqual(validateMetadataDoc(doc), {ok: true, errors: []});
  // 缺 conceptEntities/logicEntities/entities/profile 的项目也不抛
  const bare = exportModelMetadata({metadataId: 'proj2'}, {generatedAt: 'T1'});
  assert.deepEqual(bare.objects, []);
  assert.deepEqual(bare.relations, []);
});

test('概念层含 null 元素且存在关联时不抛，有效边照常导出', () => {
  const project = makeProject();
  project.conceptEntities.unshift(null);
  const doc = exportModelMetadata(project, {generatedAt: 'T1'});
  assert.ok(doc.relations.some(r => r.type === 'derivedFrom'
    && r.from === 'Entity:proj1:l1' && r.to === 'Entity:proj1:c1'));
  assert.equal(validateMetadataDoc(doc).ok, true);
});

test('逻辑层含 null 元素且存在关联时不抛，有效边照常导出', () => {
  const project = makeProject();
  project.logicEntities.unshift(null);
  const doc = exportModelMetadata(project, {generatedAt: 'T1'});
  assert.equal(doc.relations.filter(r => r.type === 'derivedFrom').length, 2);
  assert.equal(validateMetadataDoc(doc).ok, true);
});

test('conceptLogicalLinks 非数组或含 null 元素时不抛', () => {
  const project = makeProject();
  project.profile.modelCatalog.conceptLogicalLinks = {};
  const doc = exportModelMetadata(project, {generatedAt: 'T1'});
  assert.equal(doc.relations.filter(r => r.type === 'derivedFrom').length, 1);
  const withNull = makeProject();
  withNull.profile.modelCatalog.conceptLogicalLinks.unshift(null);
  const doc2 = exportModelMetadata(withNull, {generatedAt: 'T1'});
  assert.equal(doc2.relations.filter(r => r.type === 'derivedFrom').length, 2);
});

test('物理表 logicalEntityId 指向不存在的逻辑实体时不导出 derivedFrom', () => {
  const project = makeProject();
  project.entities[0].logicalEntityId = 'l-missing';
  const doc = exportModelMetadata(project, {generatedAt: 'T1'});
  assert.equal(doc.relations.filter(r => r.type === 'derivedFrom').length, 1);
  assert.equal(validateMetadataDoc(doc).ok, true);
});

test('validateMetadataDoc 对导出结果 ok:true', () => {
  const doc = exportModelMetadata(makeProject(), {generatedAt: 'T1'});
  assert.deepEqual(validateMetadataDoc(doc), {ok: true, errors: []});
});

test('validateMetadataDoc 重复 gid → DUPLICATE_GID', () => {
  const doc = clone(exportModelMetadata(makeProject(), {generatedAt: 'T1'}));
  doc.objects.push(clone(doc.objects[1]));
  const result = validateMetadataDoc(doc);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, [{code: 'DUPLICATE_GID', path: 'objects[8].gid'}]);
});

test('validateMetadataDoc 悬挂关系 → DANGLING_RELATION', () => {
  const doc = clone(exportModelMetadata(makeProject(), {generatedAt: 'T1'}));
  doc.relations.push({type: 'contains', from: 'Entity:proj1:p1', to: 'Field:proj1:nope'});
  const result = validateMetadataDoc(doc);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, [{code: 'DANGLING_RELATION', path: 'relations[7].to'}]);
});

test('validateMetadataDoc 错误版本号 → UNSUPPORTED_FORMAT_VERSION', () => {
  const doc = clone(exportModelMetadata(makeProject(), {generatedAt: 'T1'}));
  doc.meta.formatVersion = 2;
  const result = validateMetadataDoc(doc);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, [{code: 'UNSUPPORTED_FORMAT_VERSION', path: 'meta.formatVersion'}]);
});

test('validateMetadataDoc gid 格式错误 → INVALID_GID', () => {
  const doc = clone(exportModelMetadata(makeProject(), {generatedAt: 'T1'}));
  doc.objects[0].gid = 'bad-gid';
  const result = validateMetadataDoc(doc);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some(e => e.code === 'INVALID_GID' && e.path === 'objects[0].gid'));
  // gid 类型段与对象 type 不一致同样视为格式错误
  const doc2 = clone(exportModelMetadata(makeProject(), {generatedAt: 'T1'}));
  doc2.objects[0].gid = doc2.objects[0].gid.replace(/^Entity:/, 'Field:');
  assert.ok(validateMetadataDoc(doc2).errors.some(e => e.code === 'INVALID_GID'
    && e.path === 'objects[0].gid'));
});

test('validateMetadataDoc 非对象/缺数组 → INVALID_DOC 不抛', () => {
  assert.deepEqual(validateMetadataDoc(null), {ok: false, errors: [{code: 'INVALID_DOC', path: ''}]});
  const result = validateMetadataDoc({meta: {formatVersion: 1}});
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, [
    {code: 'INVALID_DOC', path: 'meta.projectId'},
    {code: 'INVALID_DOC', path: 'objects'},
    {code: 'INVALID_DOC', path: 'relations'},
  ]);
});

// —— 批次 E 修复波（R-E-F1）：字段顺序、projectFile、校验加强 ——

test('Field.position：过滤后在所属实体内的序号，gid 排序后仍可按 position 还原列顺序', () => {
  const project = {metadataId: 'P', name: 'n', entities: [{id: 'e1', defKey: 'T', fields: [
    {id: 'zz', defKey: 'B'}, null, {defKey: 'no_id'}, {id: 'aa', defKey: 'A'},
  ]}]};
  const doc = exportModelMetadata(project, {generatedAt: 'T1'});
  const fields = doc.objects.filter(o => o.type === 'Field');
  // objects 按 gid 排序：aa 在 zz 之前
  assert.deepEqual(fields.map(f => f.objectId), ['aa', 'zz']);
  const objects = byGid(doc);
  assert.equal(objects['Field:P:zz'].position, 0);
  assert.equal(objects['Field:P:aa'].position, 1);
  const restored = fields.slice().sort((a, b) => a.position - b.position).map(f => f.name);
  assert.deepEqual(restored, ['B', 'A']);
  assert.equal(validateMetadataDoc(doc).ok, true);
});

test('Field.position 计入 contentHash，但不计入字段 fingerprint', () => {
  const before = exportModelMetadata(makeProject(), {generatedAt: 'T1'});
  const changed = makeProject();
  changed.entities[0].fields.reverse();
  const after = exportModelMetadata(changed, {generatedAt: 'T1'});
  const b = byGid(before);
  const a = byGid(after);
  assert.equal(b['Field:proj1:pf1'].position, 0);
  assert.equal(a['Field:proj1:pf1'].position, 1);
  assert.equal(a['Field:proj1:pf1'].fingerprint, b['Field:proj1:pf1'].fingerprint);
  assert.equal(a['Field:proj1:pf2'].fingerprint, b['Field:proj1:pf2'].fingerprint);
  assert.notEqual(after.meta.contentHash, before.meta.contentHash);
  assert.equal(after.meta.contentHash, contentHash({objects: after.objects, relations: after.relations}));
});

test('meta.projectFile 来自选项，不计入 contentHash', () => {
  const a = exportModelMetadata(makeProject(), {generatedAt: 'T1', projectFile: '订单.pdma.json'});
  const b = exportModelMetadata(makeProject(), {generatedAt: 'T1', projectFile: '另一个.pdma.json'});
  const c = exportModelMetadata(makeProject(), {generatedAt: 'T1'});
  assert.equal(a.meta.projectFile, '订单.pdma.json');
  assert.equal(b.meta.projectFile, '另一个.pdma.json');
  assert.equal(c.meta.projectFile, null);
  assert.equal(a.meta.contentHash, b.meta.contentHash);
  assert.equal(a.meta.contentHash, c.meta.contentHash);
  assert.equal(validateMetadataDoc(a).ok, true);
});

const exported = () => clone(exportModelMetadata(makeProject(), {generatedAt: 'T1'}));
const indexOfGid = (doc, gid) => doc.objects.findIndex(o => o.gid === gid);

test('validateMetadataDoc 关系类型不在 {contains, derivedFrom} → INVALID_RELATION_TYPE', () => {
  const doc = exported();
  doc.relations[0].type = 'references';
  doc.relations.push({type: null, from: 'Entity:proj1:p1', to: 'Entity:proj1:l1'});
  assert.deepEqual(validateMetadataDoc(doc).errors, [
    {code: 'INVALID_RELATION_TYPE', path: 'relations[0].type'},
    {code: 'INVALID_RELATION_TYPE', path: 'relations[7].type'},
  ]);
});

test('validateMetadataDoc gid 项目段与 meta.projectId 不一致 → FOREIGN_GID', () => {
  const doc = exported();
  const index = indexOfGid(doc, 'Field:proj1:pf2');
  doc.objects[index].gid = 'Field:other:pf2';
  doc.relations.forEach((relation) => {
    if (relation.to === 'Field:proj1:pf2') relation.to = 'Field:other:pf2';
  });
  assert.deepEqual(validateMetadataDoc(doc).errors, [{code: 'FOREIGN_GID', path: `objects[${index}].gid`}]);
  const noProject = exported();
  noProject.meta.projectId = 'a:b';
  assert.deepEqual(validateMetadataDoc(noProject).errors, [{code: 'INVALID_DOC', path: 'meta.projectId'}]);
});

test('validateMetadataDoc 实体 layer 不在 {concept, logic, physical} → INVALID_LAYER', () => {
  const doc = exported();
  const index = indexOfGid(doc, 'Entity:proj1:p1');
  doc.objects[index].layer = 'table';
  const missing = indexOfGid(doc, 'Entity:proj1:c1');
  delete doc.objects[missing].layer;
  assert.deepEqual(validateMetadataDoc(doc).errors, [
    {code: 'INVALID_LAYER', path: `objects[${missing}].layer`},
    {code: 'INVALID_LAYER', path: `objects[${index}].layer`},
  ]);
});

test('validateMetadataDoc 字段 parentGid 缺失、悬挂或指向字段 → INVALID_PARENT', () => {
  const doc = exported();
  const pf1 = indexOfGid(doc, 'Field:proj1:pf1');
  const pf2 = indexOfGid(doc, 'Field:proj1:pf2');
  const lf1 = indexOfGid(doc, 'Field:proj1:lf1');
  delete doc.objects[pf1].parentGid;
  doc.objects[pf2].parentGid = 'Entity:proj1:nope';
  doc.objects[lf1].parentGid = 'Field:proj1:lf2';
  assert.deepEqual(validateMetadataDoc(doc).errors, [
    {code: 'INVALID_PARENT', path: `objects[${lf1}].parentGid`},
    {code: 'INVALID_PARENT', path: `objects[${pf1}].parentGid`},
    {code: 'INVALID_PARENT', path: `objects[${pf2}].parentGid`},
  ].sort((x, y) => Number(x.path.match(/\d+/)[0]) - Number(y.path.match(/\d+/)[0])));
});

test('validateMetadataDoc objectId 与 gid 对象段不一致 → OBJECT_ID_MISMATCH', () => {
  const doc = exported();
  doc.objects[0].objectId = 'other';
  delete doc.objects[1].objectId;
  assert.deepEqual(validateMetadataDoc(doc).errors, [
    {code: 'OBJECT_ID_MISMATCH', path: 'objects[0].objectId'},
    {code: 'OBJECT_ID_MISMATCH', path: 'objects[1].objectId'},
  ]);
});

test('validateMetadataDoc 对任意垃圾输入从不抛错', () => {
  const garbage = [undefined, 0, 'x', [], true, {meta: 'x', objects: 'y', relations: 3},
    {meta: {formatVersion: 1, projectId: 'p'}, objects: [null, 1, 'Entity:p:a', [], {gid: 7},
      {gid: 'Field:p:f', type: 'Field', objectId: 'f', parentGid: 9},
      {gid: 'Entity:p:e', type: 'Entity', objectId: 'e', layer: {}}],
    relations: [null, 'x', 5, {}, {type: 'contains', from: {}, to: []}]},
    {meta: null, objects: [], relations: []}];
  garbage.forEach((doc) => {
    const result = validateMetadataDoc(doc);
    assert.equal(result.ok, false);
    assert.ok(Array.isArray(result.errors) && result.errors.length > 0);
  });
});

test('真实导出（含 null 元素、无字段实体、多层关联）仍通过加强后的校验', () => {
  const project = makeProject();
  project.entities.push(null, {id: 'p2', defKey: 'empty_table', defName: '空表'});
  project.conceptEntities.unshift(null);
  assert.deepEqual(validateMetadataDoc(exportModelMetadata(project, {generatedAt: 'T1', projectFile: 'x.pdma.json'})),
    {ok: true, errors: []});
});

console.log(`\nformat-test: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
