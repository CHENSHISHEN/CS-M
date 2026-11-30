// 元数据全局 ID 测试（Task E.1）：makeGlobalId / parseGlobalId / ensureProjectMetadataId。
// 复跑：node tests/metadata/global-id-test.cjs（仓库根目录）。真实加载 src/lib/metadata/globalId.js。
// 加载器复用 tests/metrics/loader.cjs 的 loadEsModule（Babel commonjs 编译 ES 模块）。
const path = require('path');
const assert = require('assert/strict');
const {loadEsModule, PROJECT_ROOT} = require('../metrics/loader.cjs');

const api = loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metadata', 'globalId.js')).exports;
const {makeGlobalId, parseGlobalId, ensureProjectMetadataId} = api;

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

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
};

test('makeGlobalId 拼接 type:projectId:objectId', () => {
  assert.equal(makeGlobalId('Field', 'p1', 'f1'), 'Field:p1:f1');
});

test('makeGlobalId 空参数抛错', () => {
  assert.throws(() => makeGlobalId('', 'p1', 'f1'), Error);
  assert.throws(() => makeGlobalId('Field', '', 'f1'), Error);
  assert.throws(() => makeGlobalId('Field', 'p1', ''), Error);
  assert.throws(() => makeGlobalId(undefined, 'p1', 'f1'), Error);
  assert.throws(() => makeGlobalId('Field', null, 'f1'), Error);
  assert.throws(() => makeGlobalId('Field', 'p1'), Error);
});

test('makeGlobalId 含冒号的参数抛错', () => {
  assert.throws(() => makeGlobalId('Fi:eld', 'p1', 'f1'), Error);
  assert.throws(() => makeGlobalId('Field', 'p:1', 'f1'), Error);
  assert.throws(() => makeGlobalId('Field', 'p1', 'f:1'), Error);
});

test('parseGlobalId 与 makeGlobalId 往返一致', () => {
  const gid = makeGlobalId('Entity', 'proj-uuid', 'ent-9');
  assert.deepEqual(parseGlobalId(gid), {type: 'Entity', projectId: 'proj-uuid', objectId: 'ent-9'});
  assert.equal(makeGlobalId(...Object.values(parseGlobalId('Field:p1:f1'))), 'Field:p1:f1');
});

test('parseGlobalId 格式不符返回 null', () => {
  assert.equal(parseGlobalId('a:b'), null);
  assert.equal(parseGlobalId(''), null);
  assert.equal(parseGlobalId(null), null);
  assert.equal(parseGlobalId(undefined), null);
  assert.equal(parseGlobalId('a:b:c:d'), null);
  assert.equal(parseGlobalId('a::c'), null);
  assert.equal(parseGlobalId(':b:c'), null);
  assert.equal(parseGlobalId('a:b:'), null);
  assert.equal(parseGlobalId(42), null);
});

test('ensureProjectMetadataId 已有 ID 返回同一引用且 created:false', () => {
  const ds = deepFreeze({name: 'demo', metadataId: 'meta-1', entities: []});
  let calls = 0;
  const result = ensureProjectMetadataId(ds, () => {
    calls += 1;
    return 'never';
  });
  assert.equal(result.dataSource, ds);
  assert.equal(result.created, false);
  assert.equal(calls, 0);
});

test('ensureProjectMetadataId 缺失 ID 返回新对象、不改入参（深冻结不抛）', () => {
  const ds = deepFreeze({name: 'demo', entities: [{id: 'e1'}], profile: {a: 1}});
  const result = ensureProjectMetadataId(ds, () => 'new-uuid');
  assert.notEqual(result.dataSource, ds);
  assert.equal(result.created, true);
  assert.equal(result.dataSource.metadataId, 'new-uuid');
  assert.equal(result.dataSource.name, 'demo');
  // 浅拷贝：子对象引用保持不变
  assert.equal(result.dataSource.entities, ds.entities);
  assert.equal(result.dataSource.profile, ds.profile);
  assert.equal('metadataId' in ds, false);
});

test('ensureProjectMetadataId 空字符串或非字符串 metadataId 视为缺失', () => {
  const empty = deepFreeze({metadataId: ''});
  const r1 = ensureProjectMetadataId(empty, () => 'id-a');
  assert.equal(r1.created, true);
  assert.equal(r1.dataSource.metadataId, 'id-a');
  assert.equal(empty.metadataId, '');
  const numeric = deepFreeze({metadataId: 123});
  const r2 = ensureProjectMetadataId(numeric, () => 'id-b');
  assert.equal(r2.created, true);
  assert.equal(r2.dataSource.metadataId, 'id-b');
});

console.log(`\nglobal-id-test: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
