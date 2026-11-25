// 元数据旁路文件测试（Task E.3）：sidecarPathFor / writeModelSidecar，以及 saveProject 接线源码断言。
// 复跑：node tests/metadata/sidecar-test.cjs（仓库根目录）。真实加载 src/lib/metadata/sidecar.js。
// fs 使用内存假实现（fs.promises 风格：writeFile / rename / unlink），不触碰真实磁盘。
const path = require('path');
const fs = require('fs');
const assert = require('assert/strict');
const {loadEsModule, PROJECT_ROOT} = require('../metrics/loader.cjs');

const {sidecarPathFor, writeModelSidecar, readSidecarProjectId} =
  loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metadata', 'sidecar.js')).exports;
const {validateMetadataDoc} =
  loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metadata', 'index.js')).exports;

let passed = 0;
let failed = 0;
const tests = [];
const test = (name, fn) => tests.push({name, fn});

// 内存假 fs：files 为 路径 → 内容；可按方法注入失败
const makeFakeFs = (failures = {}) => {
  const files = new Map();
  const calls = [];
  return {
    files,
    calls,
    async writeFile(file, content) {
      calls.push(['writeFile', file]);
      if (failures.writeFile) {
        // 模拟写到一半失败：残留半截临时文件
        files.set(file, String(content).slice(0, 5));
        throw new Error('EACCES: permission denied');
      }
      files.set(file, String(content));
    },
    async rename(from, to) {
      calls.push(['rename', from, to]);
      if (failures.rename) throw new Error('EPERM: rename failed');
      if (!files.has(from)) throw new Error(`ENOENT: ${from}`);
      files.set(to, files.get(from));
      files.delete(from);
    },
    async readFile(file) {
      calls.push(['readFile', file]);
      if (!files.has(file)) throw new Error(`ENOENT: ${file}`);
      return files.get(file);
    },
    async unlink(file) {
      calls.push(['unlink', file]);
      if (!files.has(file)) throw new Error(`ENOENT: ${file}`);
      files.delete(file);
    },
  };
};

const makeProject = (extra = {}) => ({
  name: '订单',
  metadataId: 'proj1',
  entities: [
    {id: 'e1', defKey: 'ord', defName: '订单表', fields: [
      {id: 'f1', defKey: 'ord_id', defName: '订单ID', type: 'BIGINT'},
    ]},
  ],
  ...extra,
});

const now = () => '2026-11-25T08:00:00.000Z';

test('sidecarPathFor：.pdma.json 换成 .metadata.json', () => {
  assert.equal(sidecarPathFor('/a/b/订单.pdma.json'), '/a/b/订单.metadata.json');
});

test('sidecarPathFor：Windows 风格路径', () => {
  assert.equal(sidecarPathFor('C:\\work\\模型\\订单.pdma.json'), 'C:\\work\\模型\\订单.metadata.json');
});

test('sidecarPathFor：无 .pdma 的 .json 只去掉 .json', () => {
  assert.equal(sidecarPathFor('/a/b/订单.json'), '/a/b/订单.metadata.json');
  assert.equal(sidecarPathFor('D:\\x\\demo.v2.json'), 'D:\\x\\demo.v2.metadata.json');
});

test('sidecarPathFor：不以 .json 结尾时不去后缀', () => {
  assert.equal(sidecarPathFor('/a/b/订单.pdma'), '/a/b/订单.pdma.metadata.json');
});

test('writeModelSidecar：数据项目成功写出，内容通过 validateMetadataDoc', async () => {
  const fakeFs = makeFakeFs();
  const result = await writeModelSidecar('/a/b/订单.pdma.json', makeProject(), {fs: fakeFs, now});
  assert.deepEqual(result, {ok: true, path: '/a/b/订单.metadata.json'});
  assert.deepEqual([...fakeFs.files.keys()], ['/a/b/订单.metadata.json']);
  const doc = JSON.parse(fakeFs.files.get('/a/b/订单.metadata.json'));
  assert.equal(validateMetadataDoc(doc).ok, true);
  assert.equal(doc.meta.projectId, 'proj1');
  assert.equal(doc.meta.projectName, '订单');
  assert.equal(doc.meta.generatedAt, '2026-11-25T08:00:00.000Z');
  assert.equal(doc.objects.length, 2);
});

test('writeModelSidecar：原子写——临时文件在同目录，随后 rename 到目标', async () => {
  const fakeFs = makeFakeFs();
  await writeModelSidecar('/a/b/订单.pdma.json', makeProject(), {fs: fakeFs, now});
  const [write, rename] = fakeFs.calls;
  assert.equal(write[0], 'writeFile');
  assert.equal(rename[0], 'rename');
  assert.equal(rename[1], write[1]);
  assert.equal(rename[2], '/a/b/订单.metadata.json');
  assert.notEqual(write[1], rename[2]);
  assert.equal(path.posix.dirname(write[1]), '/a/b');
  // 点前缀隐藏临时文件（与 src/lib/json.js 的原子写一致）
  assert.match(path.posix.basename(write[1]), /^\.订单\.metadata\.json\..+\.tmp$/);
});

test('writeModelSidecar：Windows 路径的临时文件同样在同目录且点前缀', async () => {
  const fakeFs = makeFakeFs();
  const result = await writeModelSidecar('C:\\w\\订单.pdma.json', makeProject(), {fs: fakeFs, now});
  assert.equal(result.ok, true);
  const [write] = fakeFs.calls;
  assert.ok(write[1].startsWith('C:\\w\\.订单.metadata.json.'), write[1]);
});

test('writeModelSidecar：module 缺失或为 data 均视为数据项目', async () => {
  const fakeFs = makeFakeFs();
  const result = await writeModelSidecar('/p/x.pdma.json', makeProject({module: 'data'}), {fs: fakeFs, now});
  assert.equal(result.ok, true);
  assert.equal(fakeFs.files.has('/p/x.metadata.json'), true);
});

test('writeModelSidecar：writeFile 抛错时返回 ok:false 且无残留临时文件', async () => {
  const fakeFs = makeFakeFs({writeFile: true});
  const result = await writeModelSidecar('/a/b/订单.pdma.json', makeProject(), {fs: fakeFs, now});
  assert.equal(result.ok, false);
  assert.match(result.error, /EACCES/);
  assert.equal(fakeFs.files.size, 0);
});

test('writeModelSidecar：rename 抛错时返回 ok:false 且无残留临时文件', async () => {
  const fakeFs = makeFakeFs({rename: true});
  const result = await writeModelSidecar('/a/b/订单.pdma.json', makeProject(), {fs: fakeFs, now});
  assert.equal(result.ok, false);
  assert.match(result.error, /EPERM/);
  assert.equal(fakeFs.files.size, 0);
});

test('writeModelSidecar：画图、业务、指标库项目被跳过，不写文件', async () => {
  for (const module of ['drawing', 'business', 'metrics']) {
    const fakeFs = makeFakeFs();
    const result = await writeModelSidecar('/a/b/x.pdma.json', makeProject({module}), {fs: fakeFs, now});
    assert.deepEqual(result, {ok: true, skipped: true}, module);
    assert.equal(fakeFs.calls.length, 0, module);
  }
});

test('writeModelSidecar：缺 metadataId 返回 METADATA_ID_REQUIRED，不抛错不写文件', async () => {
  const fakeFs = makeFakeFs();
  const ds = makeProject();
  delete ds.metadataId;
  const result = await writeModelSidecar('/a/b/x.pdma.json', ds, {fs: fakeFs, now});
  assert.deepEqual(result, {ok: false, error: 'METADATA_ID_REQUIRED'});
  assert.equal(fakeFs.calls.length, 0);
});

test('writeModelSidecar：旧项目字段 id 重复导致文档无效时拒绝写出（返回首个错误码）', async () => {
  const fakeFs = makeFakeFs();
  const ds = makeProject({entities: [
    {id: 'e1', defKey: 'a', defName: 'A', fields: [{id: 'dup', defKey: 'x', type: 'INT'}]},
    {id: 'e2', defKey: 'b', defName: 'B', fields: [{id: 'dup', defKey: 'y', type: 'INT'}]},
  ]});
  const result = await writeModelSidecar('/a/b/x.pdma.json', ds, {fs: fakeFs, now});
  assert.deepEqual(result, {ok: false, error: 'DUPLICATE_GID'});
  assert.equal(fakeFs.calls.length, 0);
});

test('writeModelSidecar：缺 fs 或路径非法时返回 ok:false 而不抛', async () => {
  const r1 = await writeModelSidecar('/a/b/x.pdma.json', makeProject(), {now});
  assert.equal(r1.ok, false);
  const r2 = await writeModelSidecar('', makeProject(), {fs: makeFakeFs(), now});
  assert.equal(r2.ok, false);
  const r3 = await writeModelSidecar('/a/b/x.pdma.json', null, {fs: makeFakeFs(), now});
  assert.equal(r3.ok, false);
});

test('readSidecarProjectId：读取已有旁路文件的 meta.projectId', async () => {
  const fakeFs = makeFakeFs();
  await writeModelSidecar('/a/b/订单.pdma.json', makeProject(), {fs: fakeFs, now});
  assert.equal(await readSidecarProjectId('/a/b/订单.pdma.json', {fs: fakeFs}), 'proj1');
});

test('readSidecarProjectId：不存在、损坏、projectId 不可用或缺 fs 时返回 null 不抛', async () => {
  const fakeFs = makeFakeFs();
  assert.equal(await readSidecarProjectId('/a/b/x.pdma.json', {fs: fakeFs}), null);
  fakeFs.files.set('/a/b/x.metadata.json', '{not json');
  assert.equal(await readSidecarProjectId('/a/b/x.pdma.json', {fs: fakeFs}), null);
  fakeFs.files.set('/a/b/x.metadata.json', JSON.stringify({meta: {projectId: 'a:b'}}));
  assert.equal(await readSidecarProjectId('/a/b/x.pdma.json', {fs: fakeFs}), null);
  fakeFs.files.set('/a/b/x.metadata.json', JSON.stringify({meta: {projectId: ''}}));
  assert.equal(await readSidecarProjectId('/a/b/x.pdma.json', {fs: fakeFs}), null);
  fakeFs.files.set('/a/b/x.metadata.json', 'null');
  assert.equal(await readSidecarProjectId('/a/b/x.pdma.json', {fs: fakeFs}), null);
  fakeFs.files.set('/a/b/x.metadata.json', '\uFEFF' + JSON.stringify({meta: {projectId: 'keep'}}));
  assert.equal(await readSidecarProjectId('/a/b/x.pdma.json', {fs: fakeFs}), 'keep');
  assert.equal(await readSidecarProjectId('/a/b/x.pdma.json', {}), null);
  assert.equal(await readSidecarProjectId('', {fs: fakeFs}), null);
});

// —— saveProject 接线源码断言 ——
const coreSource = fs.readFileSync(path.join(PROJECT_ROOT, 'src', 'actions', 'core', 'index.js'), 'utf8');
const saveProjectBody = (() => {
  const start = coreSource.indexOf('export const saveProject = ');
  const end = coreSource.indexOf('export const close = ', start);
  assert.ok(start >= 0 && end > start, '找不到 saveProject 源码');
  return coreSource.slice(start, end);
})();

test('saveProject：保存前用 ensureProjectMetadataId + Math.uuid 补 ID（对所有模块）', () => {
  const ensureAt = saveProjectBody.indexOf('ensureProjectMetadataId(');
  assert.ok(ensureAt >= 0, '未调用 ensureProjectMetadataId');
  assert.match(saveProjectBody, /ensureProjectMetadataId\([\s\S]*?\(\)\s*=>\s*Math\.uuid\(\)\)/);
  assert.ok(ensureAt < saveProjectBody.indexOf('saveJsonPromiseAs('), '补 ID 须在另存为之前');
  assert.ok(ensureAt < saveProjectBody.indexOf('saveProjectVersion('), '补 ID 须在普通保存之前');
});

test('saveProject：另存为与普通保存两个分支都在保存成功之后调用 writeModelSidecar', () => {
  const branchSplit = saveProjectBody.indexOf('} else {', saveProjectBody.indexOf('if (saveAs) {'));
  assert.ok(branchSplit > 0, '找不到两个保存分支');
  const saveAsBranch = saveProjectBody.slice(saveProjectBody.indexOf('if (saveAs) {'), branchSplit);
  const normalEnd = saveProjectBody.indexOf('} catch (err) {', branchSplit);
  const normalBranch = saveProjectBody.slice(branchSplit, normalEnd);

  const asCall = saveAsBranch.indexOf('writeModelSidecar(');
  assert.ok(asCall >= 0, '另存为分支未调用 writeModelSidecar');
  assert.ok(asCall > saveAsBranch.indexOf('await saveJsonPromiseAs('), '另存为：须在落盘之后');
  // 另存为：旁路文件跟随新路径
  assert.match(saveAsBranch, /writeModelSidecar\(path,/);

  const normalCall = normalBranch.indexOf('writeModelSidecar(');
  assert.ok(normalCall >= 0, '普通保存分支未调用 writeModelSidecar');
  assert.ok(normalCall > normalBranch.indexOf('await saveProjectVersion('), '普通保存：须在落盘之后');
  assert.ok(normalCall > normalBranch.indexOf('await withCallback(cb => getBackupAllFile('), '普通保存：须在备份之后');
  assert.match(normalBranch, /writeModelSidecar\(info,/);
});

(async () => {
  for (const {name, fn} of tests) {
    try {
      await fn();
      passed += 1;
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${name}`);
      console.log(`     ${error && error.message ? error.message.split('\n')[0] : error}`);
    }
  }
  console.log(`\nsidecar-test: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
