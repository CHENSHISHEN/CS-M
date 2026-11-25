// 保存时项目 metadataId 稳定性测试（Task E.3 修复 R-E3-2）：真实运行 src/actions/core/index.js 的
// saveProject thunk 与 src/reducers/core/index.js 的 reducer；落盘、历史、加载提示等外部依赖用桩替换，
// fs 为内存假实现（fs.promises 风格）。
// 复跑：node tests/metadata/save-metadata-id-test.cjs（仓库根目录）。
const path = require('path');
const fs = require('fs');
const babel = require('@babel/core');
const assert = require('assert/strict');
const {loadEsModule, PROJECT_ROOT} = require('../metrics/loader.cjs');

const metadata = loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metadata', 'index.js')).exports;

let passed = 0;
let failed = 0;
const tests = [];
const test = (name, fn) => tests.push({name, fn});

const clone = value => JSON.parse(JSON.stringify(value));

// 编译并以给定依赖表求值一个 ES 模块
const evalModule = (rel, deps) => {
  const file = path.join(PROJECT_ROOT, rel);
  const code = babel.transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file, babelrc: false, configFile: false, sourceType: 'module',
    presets: [[require.resolve('@babel/preset-env'), {targets: {node: '18'}, modules: 'commonjs'}]],
  }).code;
  const mod = {exports: {}};
  const localRequire = (spec) => {
    if (Object.prototype.hasOwnProperty.call(deps, spec)) return deps[spec];
    if (spec.startsWith('.')) throw new Error(`未提供桩: ${spec}（${rel}）`);
    return require(spec);
  };
  new Function('exports', 'require', 'module', '__filename', '__dirname', code)(
    mod.exports, localRequire, mod, file, path.dirname(file));
  return mod.exports;
};

// 每个用例一套全新环境：内存磁盘 + 内存假 fs + 真实 reducer 的迷你 store
const setup = () => {
  const disk = new Map(); // 工程文件路径 → 每次保存写入的数据（克隆）列表
  const files = new Map(); // 假 fs 中的文件（旁路文件）
  const notices = [];
  const hooks = {beforeSaveResolves: null, saveAsPath: '/p/new.pdma.json'};
  let uuidCount = 0;
  Math.uuid = () => {
    uuidCount += 1;
    return `UUID${uuidCount}`;
  };
  const fakeFs = {
    async writeFile(file, content) { files.set(file, String(content)); },
    async rename(from, to) { files.set(to, files.get(from)); files.delete(from); },
    async unlink(file) { files.delete(file); },
    async readFile(file) {
      if (!files.has(file)) throw new Error(`ENOENT: ${file}`);
      return files.get(file);
    },
  };
  const record = (file, data) => {
    if (!disk.has(file)) disk.set(file, []);
    disk.get(file).push(clone(data));
  };
  const middle = {
    saveJsonPromise: async () => {},
    saveProjectVersion: async (info, data) => {
      if (hooks.beforeSaveResolves) await hooks.beforeSaveResolves();
      record(info, data);
    },
    saveJsonPromiseAs: async (data) => {
      if (hooks.beforeSaveResolves) await hooks.beforeSaveResolves();
      record(hooks.saveAsPath, data);
      return hooks.saveAsPath;
    },
    getBackupAllFile: (args, cb) => cb(),
    trackProjectVersion: () => {},
    basename: (p, ext) => path.posix.basename(p, ext),
    writeLog: async () => {},
  };
  const actions = evalModule('src/actions/core/index.js', {
    fs: {promises: fakeFs},
    '../../lib/middle': middle,
    '../common': {
      openLoading: () => ({type: 'OPEN_LOADING'}),
      closeLoading: () => ({type: 'CLOSE_LOADING'}),
      optReset: () => ({type: 'OPT_RESET'}),
      STATUS: ['', 'SUCCESS', 'FAIL'],
    },
    '../config': {
      addHistory: (data, cb) => () => cb(),
      removeHistory: () => () => {},
      updateHistory: () => () => {},
    },
    '../../lang': {},
    '../../../profile': {projectSuffix: 'pdma'},
    '../../lib/template/empty': {},
    '../../../package': {version: '0.0.0-test'},
    '../../lib/datasource_util': {reduceProject: d => d, transformationData: d => d},
    '../../lib/cache': {setMemoryCache: () => {}},
    '../../lib/template': {},
    '../../lib/update': {compareVersion: () => 0},
    '../../lib/variable': {EDIT: 'edit', READING: 'reading'},
    '../../lib/Math': {},
    '../../lib/metadata': metadata,
    '../../components': {
      Message: {warring: (opts) => notices.push(opts)},
      FormatMessage: {string: ({id}) => id},
    },
  });
  const reducer = evalModule('src/reducers/core/index.js', {'../../actions/core': actions}).default;
  let state = {core: {}};
  const getState = () => state;
  const dispatch = (action) => {
    if (typeof action === 'function') return action(dispatch, getState);
    state = {...state, core: reducer(state.core, action)};
    return action;
  };
  const save = (data, saveAs = false) => new Promise((resolve) => {
    let error;
    dispatch(actions.saveProject(data, 'save', saveAs, (err) => { error = err; }))
      .then(ok => resolve({ok, error}));
  });
  const sidecarId = (file) => {
    const raw = files.get(file);
    return raw == null ? null : JSON.parse(raw).meta.projectId;
  };
  return {
    actions, dispatch, getState, save, disk, files, notices, hooks, sidecarId,
    uuidCalls: () => uuidCount,
  };
};

const INFO = '/p/订单.pdma.json';
const SIDECAR = '/p/订单.metadata.json';
const makeData = (extra = {}) => ({
  name: '订单',
  createdTime: '2026-1-1 00:00:00',
  entities: [{id: 'e1', defKey: 'ord', defName: '订单', fields: [{id: 'f1', defKey: 'id', type: 'INT'}]}],
  ...extra,
});
const openProject = (env, data, info = INFO) => {
  env.dispatch(env.actions.updateProjectInfo(info));
  env.dispatch(env.actions.updateProject(data));
};

test('无 ID 项目首次保存：生成 ID，写入工程与旁路文件，并发布到 redux', async () => {
  const env = setup();
  openProject(env, makeData());
  const result = await env.save(env.getState().core.data);
  assert.equal(result.ok, true);
  const saved = env.disk.get(INFO)[0];
  assert.equal(saved.metadataId, 'UUID1');
  assert.equal(env.getState().core.data.metadataId, 'UUID1');
  assert.equal(env.sidecarId(SIDECAR), 'UUID1');
});

test('落盘窗口内 redux 被替换：新变更保留、并入本次 ID 且保持脏；下次保存沿用同一 ID', async () => {
  const env = setup();
  const original = makeData();
  openProject(env, original);
  const newer = makeData({entities: [...original.entities,
    {id: 'e2', defKey: 'pay', defName: '支付', fields: []}]});
  env.hooks.beforeSaveResolves = async () => {
    env.hooks.beforeSaveResolves = null;
    env.dispatch(env.actions.updateProject(newer)); // 其他入口（如 AI 命令）在保存期间更新 redux
  };
  const first = await env.save(original);
  assert.equal(first.ok, true);
  assert.equal(env.disk.get(INFO)[0].metadataId, 'UUID1');
  const afterFirst = env.getState().core.data;
  assert.equal(afterFirst.metadataId, 'UUID1', 'redux 须带上本次落盘的 ID');
  assert.equal(afterFirst.entities.length, 2, 'redux 须保留保存期间的新变更');
  assert.notEqual(afterFirst, newer, '只合并 ID，不替换为已存快照');

  const second = await env.save(afterFirst);
  assert.equal(second.ok, true);
  const saves = env.disk.get(INFO);
  assert.equal(saves[1].metadataId, 'UUID1');
  assert.equal(saves[1].entities.length, 2);
  assert.equal(env.sidecarId(SIDECAR), 'UUID1');
  assert.equal(env.uuidCalls(), 1);
});

test('保存参数无 ID 但 redux 已有 ID：以 redux 为准', async () => {
  const env = setup();
  openProject(env, makeData({metadataId: 'REDUX-ID'}));
  await env.save(makeData());
  assert.equal(env.disk.get(INFO)[0].metadataId, 'REDUX-ID');
  assert.equal(env.uuidCalls(), 0);
});

test('redux 与保存参数都无 ID、工程旁已有旁路文件：沿用其 projectId（恢复旧版本/备份）', async () => {
  const env = setup();
  env.files.set(SIDECAR, JSON.stringify({meta: {formatVersion: 1, projectId: 'OLD-ID'}, objects: [], relations: []}));
  openProject(env, makeData());
  const result = await env.save(env.getState().core.data);
  assert.equal(result.ok, true);
  assert.equal(env.disk.get(INFO)[0].metadataId, 'OLD-ID');
  assert.equal(env.getState().core.data.metadataId, 'OLD-ID');
  assert.equal(env.sidecarId(SIDECAR), 'OLD-ID');
  assert.equal(env.uuidCalls(), 0);
});

test('旁路文件损坏或 projectId 不可用：生成新 ID，保存照常成功', async () => {
  for (const raw of ['{broken', JSON.stringify({meta: {projectId: 'bad:id'}})]) {
    const env = setup();
    env.files.set(SIDECAR, raw);
    openProject(env, makeData());
    const result = await env.save(env.getState().core.data);
    assert.equal(result.ok, true);
    assert.equal(result.error, undefined);
    assert.equal(env.disk.get(INFO)[0].metadataId, 'UUID1');
    assert.equal(env.sidecarId(SIDECAR), 'UUID1');
  }
});

test('连续两次排队保存（均来自无 ID 数据）：只生成一个 ID，每次落盘都相同', async () => {
  const env = setup();
  openProject(env, makeData());
  const data = env.getState().core.data;
  const [a, b] = await Promise.all([env.save(data), env.save(data)]);
  assert.equal(a.ok && b.ok, true);
  const ids = env.disk.get(INFO).map(d => d.metadataId);
  assert.deepEqual(ids, ['UUID1', 'UUID1']);
  assert.equal(env.uuidCalls(), 1);
});

test('保存期间切换到其他项目：不把本项目 ID 并入新项目', async () => {
  const env = setup();
  openProject(env, makeData());
  const other = makeData({name: '其他'});
  env.hooks.beforeSaveResolves = async () => {
    env.hooks.beforeSaveResolves = null;
    openProject(env, other, '/p/其他.pdma.json');
  };
  await env.save(makeData());
  assert.equal(env.disk.get(INFO)[0].metadataId, 'UUID1');
  assert.equal(env.getState().core.data, other);
  assert.equal('metadataId' in env.getState().core.data, false);
});

test('另存为期间 redux 被替换：新变更并入 ID，旁路文件写在新路径旁', async () => {
  const env = setup();
  openProject(env, makeData());
  const newer = makeData({describe: '新描述'});
  env.hooks.beforeSaveResolves = async () => {
    env.hooks.beforeSaveResolves = null;
    env.dispatch(env.actions.updateProject(newer));
  };
  const result = await env.save(env.getState().core.data, true);
  assert.equal(result.ok, true);
  assert.equal(env.disk.get('/p/new.pdma.json')[0].metadataId, 'UUID1');
  const core = env.getState().core;
  assert.equal(core.info, '/p/new.pdma.json');
  assert.equal(core.data.metadataId, 'UUID1');
  assert.equal(core.data.describe, '新描述');
  assert.equal(env.sidecarId('/p/new.metadata.json'), 'UUID1');
});

test('画图项目：补 metadataId 但不写旁路文件、不提示', async () => {
  const env = setup();
  openProject(env, {name: '图', module: 'drawing', drawings: []});
  const result = await env.save(env.getState().core.data);
  assert.equal(result.ok, true);
  assert.equal(env.disk.get(INFO)[0].metadataId, 'UUID1');
  assert.equal(env.files.size, 0);
  assert.equal(env.notices.length, 0);
});

(async () => {
  const warn = console.warn;
  console.warn = () => {}; // 失败告警属预期路径，保持输出干净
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
  console.warn = warn;
  console.log(`\nsave-metadata-id-test: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
})();
