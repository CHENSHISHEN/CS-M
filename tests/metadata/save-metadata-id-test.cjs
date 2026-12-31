// 保存时项目 metadataId 稳定性测试（Task E.3 修复 R-E3-2；批次 E 修复波 R-E-F1）：真实运行
// src/actions/core/index.js 的 saveProject / autoSaveProject / createProject / removeProject / renameProject
// thunk 与 src/reducers/core/index.js 的 reducer；落盘、历史、加载提示等外部依赖用桩替换，
// fs 为内存假实现（fs.promises 风格）。
// 复跑：node tests/metadata/save-metadata-id-test.cjs（仓库根目录）。
const path = require('path');
const fs = require('fs');
const babel = require('@babel/core');
const assert = require('assert/strict');
const {loadEsModule, loadMetricApi, PROJECT_ROOT} = require('../metrics/loader.cjs');

const metadata = loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metadata', 'index.js')).exports;
const metricApi = loadMetricApi();
const linkPath = loadEsModule(path.join(PROJECT_ROOT, 'src', 'lib', 'metrics', 'linkPath.js')).exports;
// 新建项目合并的空模板桩（数据项目默认配置）：指标库不得合并（R-F2-1）
const EMPTY_TEMPLATE = {
  profile: {default: {db: 'DB-TPL'}},
  entities: [],
  logicEntities: [],
  dbConns: [],
};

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

// 真实的 src/lib/datasource_util.js（含 transformationData 全部旧版迁移）：依赖按 tests/test-catalog-data.cjs
// 的方式加载真实纯模块，只替换缓存/事件等运行期依赖；compareVersion 用真实 src/lib/update.js
let realDatasourceUtil = null;
const loadRealDatasourceUtil = () => {
  if (realDatasourceUtil != null) return realDatasourceUtil;
  const vm = require('vm');
  const lodash = require(path.join(PROJECT_ROOT, 'node_modules', 'lodash'));
  const vmLoad = (rel, imports = {}) => {
    const api = {};
    const code = babel.transformFileSync(path.join(PROJECT_ROOT, rel), {
      babelrc: false, configFile: false,
      presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}}]],
    }).code;
    vm.runInNewContext(code, {exports: api, Math, console, require(name) {
      if (Object.prototype.hasOwnProperty.call(imports, name)) return imports[name];
      throw new Error(`未提供依赖 ${name}（${rel}）`);
    }}, {filename: rel});
    return api;
  };
  const readJson = rel => JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, rel), 'utf8'));
  const catalog = vmLoad('src/lib/model_catalog.js');
  const conceptLinks = vmLoad('src/lib/concept_logical_links.js');
  const fieldRecommendation = vmLoad('src/lib/field_recommendation.js');
  const dataStandardLibrary = vmLoad('src/lib/data_standard_library.js', {'./field_recommendation': fieldRecommendation});
  const modelRules = vmLoad('src/lib/quality/modelRules.js', {'../data_standard_library.js': dataStandardLibrary});
  const projectMetadata = vmLoad('src/lib/quality/projectMetadata.js', {'./modelRules.js': modelRules});
  const metricHash = vmLoad('src/lib/metrics/hash.js');
  const metricErrors = vmLoad('src/lib/metrics/errors.js');
  const metricStore = vmLoad('src/lib/metrics/store.js', {'./hash': metricHash, './errors': metricErrors});
  const metricPersistence = vmLoad('src/lib/metrics/persistence.js', {'./store': metricStore, './hash': metricHash});
  const string = {firstUp: s => s[0].toUpperCase() + s.slice(1)};
  const util = vmLoad('src/lib/utils.js', {
    './template/教学管理系统.pdma.json': {}, '../lang': {}, lodash, dot: {},
    '../../profile': {separator: '::'}, './string': string,
    './Math': {}, './model_catalog': catalog, './concept_logical_links': conceptLinks,
    './quality/projectMetadata': projectMetadata, './metrics/persistence': metricPersistence,
  });
  const update = vmLoad('src/lib/update.js', {
    './middle': {platform: 'json'}, '../../package.json': readJson('package.json'), http: {},
  });
  realDatasourceUtil = vmLoad('src/lib/datasource_util.js', {
    'lodash/object': lodash, moment: {}, components: {FormatMessage: {string: ({id}) => id}},
    './cache': {getAllTabData: () => ({})}, '../lib/template/empty.json': readJson('src/lib/template/empty.json'),
    '../../profile': {separator: '::'}, './string': string, './update': update,
    './template/教学管理系统.pdma.json': readJson('src/lib/template/教学管理系统.pdma.json'),
    './subscribe': {}, './utils': util, './event_tool': {}, './concept_logical_links': conceptLinks,
    './quality/projectMetadata': projectMetadata, './metrics/persistence': metricPersistence,
    './template/upgradeBuiltin': {upgradeBuiltin: d => d},
    './drawing_persistence': {drawingPersistence: {isSaved: () => true}},
  });
  return realDatasourceUtil;
};

// 每个用例一套全新环境：内存磁盘 + 内存假 fs + 真实 reducer 的迷你 store
const setup = (options = {}) => {
  const disk = new Map(); // 工程文件路径 → 每次保存写入的数据（克隆）列表
  const files = new Map(); // 假 fs 中的文件（旁路文件）
  const notices = [];
  const hooks = {beforeSaveResolves: null, saveAsPath: '/p/new.pdma.json', fsFail: {}};
  const deleted = [];
  const failures = [];
  let uuidCount = 0;
  Math.uuid = () => {
    uuidCount += 1;
    return `UUID${uuidCount}`;
  };
  const fakeFs = {
    async writeFile(file, content) { files.set(file, String(content)); },
    async rename(from, to) {
      if (hooks.fsFail.rename) throw new Error('EPERM: operation not permitted, rename');
      files.set(to, files.get(from));
      files.delete(from);
    },
    async unlink(file) {
      if (!files.has(file)) throw new Error(`ENOENT: ${file}`);
      files.delete(file);
    },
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
    saveJsonPromise: async (file, data) => { record(file, typeof data === 'string' ? JSON.parse(data) : data); },
    openFileOrDirPath: async () => '/p',
    openProjectFilePath: async (message) => {
      if (hooks.pickError) throw new Error(message);
      return INFO;
    },
    ensureDirectoryExistence: () => {},
    dirSplicing: (dir, name) => path.posix.join(dir, name),
    fileExists: file => disk.has(file),
    deleteFile: (file) => { deleted.push(file); disk.delete(file); },
    extractFile: async file => JSON.stringify((disk.get(file) || [{}]).slice(-1)[0]),
    renameVersion: () => () => {},
    renameBackupAllFile: () => () => {},
    saveProjectVersion: async (info, data) => {
      if (hooks.beforeSaveResolves) await hooks.beforeSaveResolves();
      record(info, data);
    },
    // 与真实 saveJsonPromiseAs 一致：落盘内容经 refactor(序列化数据, 新路径) 处理
    saveJsonPromiseAs: async (data, refactor) => {
      if (hooks.beforeSaveResolves) await hooks.beforeSaveResolves();
      const text = JSON.stringify(data);
      record(hooks.saveAsPath, JSON.parse(refactor ? refactor(text, hooks.saveAsPath) : text));
      return hooks.saveAsPath;
    },
    readJsonPromise: async file => clone((disk.get(file) || []).slice(-1)[0]),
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
      closeLoading: (status, result) => {
        if (status === 'FAIL') failures.push(result);
        return {type: 'CLOSE_LOADING'};
      },
      optReset: () => ({type: 'OPT_RESET'}),
      STATUS: ['', 'SUCCESS', 'FAIL'],
    },
    '../config': {
      addHistory: (data, cb) => () => cb(),
      removeHistory: () => () => {},
      updateHistory: (oldHistory, newHistory, cb) => () => cb && cb(),
    },
    '../../lang': {zh: {invalidProjectFile: '无效文件', invalidProjectData: '无效工程'}},
    '../../../profile': {projectSuffix: 'pdma'},
    '../../lib/template/empty': EMPTY_TEMPLATE,
    '../../../package': {version: '0.0.0-test'},
    '../../lib/datasource_util': options.realDatasourceUtil
      ? loadRealDatasourceUtil() : {reduceProject: d => d, transformationData: d => d,
        needsMigration: () => false, isProjectData: d => !!d?.version},
    '../../lib/cache': {setMemoryCache: () => {}},
    '../../lib/template': {},
    '../../lib/variable': {EDIT: 'edit', READING: 'reading'},
    '../../lib/Math': {},
    '../../lib/metadata': metadata,
    '../../lib/metrics/linkPath': linkPath,
    '../../components': {
      Message: {warring: (opts) => notices.push(opts)},
      // 带 error 参数时拼出“文案键|原因”，便于断言提示内容
      FormatMessage: {string: ({id, data}) => (data && data.error != null ? `${id}|${data.error}` : id)},
    },
  });
  const reducer = evalModule('src/reducers/core/index.js', {'../../actions/core': actions}).default;
  let state = {core: {}, config: {data: [{lang: 'zh'}]}};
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
    actions, dispatch, getState, save, disk, files, notices, hooks, sidecarId, deleted, failures,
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
  assert.notEqual(afterFirst, newer, 'ID 以新对象并入，不就地修改保存期间的新数据');
  assert.equal('metadataId' in newer, false, '保存期间的新数据对象不得被改写');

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

// —— 批次 E 修复波（R-E-F1）——

// 让第一个落盘操作卡在闸门上，以便在其后排队并在执行前切换项目
const gateFirstWrite = (env) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  env.hooks.beforeSaveResolves = async () => {
    env.hooks.beforeSaveResolves = null;
    await gate;
  };
  return () => release();
};

test('I-1 保存排在自动保存之后、执行前切换到项目 B：A 用自己的身份，B 的 redux 不被改动', async () => {
  const env = setup();
  // A 的旁路文件记录了 A 的身份；redux 与保存参数都不带 ID（排队时捕获的旧数据）
  env.files.set(SIDECAR, JSON.stringify({meta: {formatVersion: 1, projectId: 'A-ID'}, objects: [], relations: []}));
  openProject(env, makeData());
  const release = gateFirstWrite(env);
  const auto = env.dispatch(env.actions.autoSaveProject(makeData()));
  const saving = env.save(makeData());
  const b = makeData({name: 'B', metadataId: 'B-ID'});
  openProject(env, b, '/p/B.pdma.json');
  release();
  await auto;
  const result = await saving;
  assert.equal(result.ok, true);
  const writes = env.disk.get(INFO);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].metadataId, undefined, '自动保存不得借用 B 的 ID');
  assert.equal(writes[1].metadataId, 'A-ID', '保存须用 A 自己的身份');
  assert.equal(env.sidecarId(SIDECAR), 'A-ID');
  const core = env.getState().core;
  assert.equal(core.info, '/p/B.pdma.json');
  assert.equal(core.data, b, 'B 的 redux 数据不得被 A 的快照替换或改写');
  assert.equal(b.metadataId, 'B-ID');
  assert.equal(env.uuidCalls(), 0);
});

test('I-1 同上但 A 无任何既有 ID：A 生成自己的新 ID，不借用 B 的', async () => {
  const env = setup();
  openProject(env, makeData());
  const release = gateFirstWrite(env);
  const auto = env.dispatch(env.actions.autoSaveProject(makeData()));
  const saving = env.save(makeData());
  const b = makeData({name: 'B', metadataId: 'B-ID'});
  openProject(env, b, '/p/B.pdma.json');
  release();
  await auto;
  await saving;
  assert.equal(env.disk.get(INFO)[1].metadataId, 'UUID1');
  assert.equal(env.sidecarId(SIDECAR), 'UUID1');
  assert.equal(env.getState().core.data, b);
});

test('I-1 另存为排队、执行前切换到 B：B 的 info 与数据都不被改动', async () => {
  const env = setup();
  openProject(env, makeData({metadataId: 'A-ID'}));
  const release = gateFirstWrite(env);
  const auto = env.dispatch(env.actions.autoSaveProject(env.getState().core.data));
  const saving = env.save(env.getState().core.data, true);
  const b = makeData({name: 'B', metadataId: 'B-ID'});
  openProject(env, b, '/p/B.pdma.json');
  release();
  await auto;
  assert.equal((await saving).ok, true);
  assert.equal(env.disk.get('/p/new.pdma.json')[0].metadataId, 'A-ID');
  assert.equal(env.sidecarId('/p/new.metadata.json'), 'A-ID');
  const core = env.getState().core;
  assert.equal(core.info, '/p/B.pdma.json');
  assert.equal(core.data, b);
});

test('M-2 自动保存：参数无 ID 而同一项目的 redux 有 ID 时沿用；自动保存从不生成 ID', async () => {
  const env = setup();
  openProject(env, makeData({metadataId: 'A-ID'}));
  assert.equal(await env.dispatch(env.actions.autoSaveProject(makeData())), true);
  assert.equal(env.disk.get(INFO)[0].metadataId, 'A-ID');
  const bare = setup();
  openProject(bare, makeData());
  await bare.dispatch(bare.actions.autoSaveProject(makeData()));
  assert.equal('metadataId' in bare.disk.get(INFO)[0], false);
  assert.equal(bare.uuidCalls(), 0);
  // redux 中的 ID 不可用（含 ':'）时不沿用
  const bad = setup();
  openProject(bad, makeData({metadataId: 'a:b'}));
  await bad.dispatch(bad.actions.autoSaveProject(makeData()));
  assert.equal('metadataId' in bad.disk.get(INFO)[0], false);
});

test('旁路文件 rename 抛错：保存仍成功，只提示一次且原因可读', async () => {
  const env = setup();
  openProject(env, makeData());
  env.hooks.fsFail.rename = true;
  const first = await env.save(env.getState().core.data);
  assert.equal(first.ok, true);
  assert.equal(first.error, undefined);
  assert.equal(env.disk.get(INFO).length, 1);
  assert.equal(env.notices.length, 1);
  assert.equal(env.notices[0].title, 'metadata.sidecarWriteFailed|metadata.sidecarReason.noPermission');
  const second = await env.save(env.getState().core.data);
  assert.equal(second.ok, true);
  assert.equal(env.notices.length, 1, '同一工程路径本次会话只提示一次');
  assert.equal([...env.files.keys()].length, 0, '不得残留临时文件');
});

test('旁路文件因字段 ID 重复被拒：提示显示可读原因而非错误码', async () => {
  const env = setup();
  openProject(env, makeData({entities: [
    {id: 'e1', defKey: 'a', fields: [{id: 'dup', defKey: 'x'}]},
    {id: 'e2', defKey: 'b', fields: [{id: 'dup', defKey: 'y'}]},
  ]}));
  assert.equal((await env.save(env.getState().core.data)).ok, true);
  assert.equal(env.notices[0].title, 'metadata.sidecarWriteFailed|metadata.sidecarReason.duplicateGid');
});

test('旁路文件兜底只用于数据项目：画图项目旁即使有旁路文件也不沿用其 ID', async () => {
  const env = setup();
  env.files.set(SIDECAR, JSON.stringify({meta: {formatVersion: 1, projectId: 'DATA-ID'}, objects: [], relations: []}));
  openProject(env, {name: '图', module: 'drawing', drawings: []});
  await env.save(env.getState().core.data);
  assert.equal(env.disk.get(INFO)[0].metadataId, 'UUID1');
});

const flush = () => new Promise(resolve => setImmediate(resolve));

test('createProject：新项目带新生成的 metadataId，并覆盖同名位置残留的旧旁路文件', async () => {
  const env = setup();
  env.files.set(SIDECAR, JSON.stringify({meta: {formatVersion: 1, projectId: 'DEAD-ID'}, objects: [], relations: []}));
  await env.dispatch(env.actions.createProject({name: '订单'}, '/p', 'create'));
  const created = env.disk.get(INFO)[0];
  assert.equal(created.metadataId, 'UUID1');
  assert.equal(env.getState().core.data.metadataId, 'UUID1');
  assert.equal(env.sidecarId(SIDECAR), 'UUID1');
  // 之后保存沿用新 ID，不再被残留旁路文件带偏
  await env.save(env.getState().core.data);
  assert.equal(env.disk.get(INFO)[1].metadataId, 'UUID1');
  assert.equal(env.uuidCalls(), 1);
});

test('createProject：调用方已给出 metadataId 时保留；非数据项目不写旁路文件', async () => {
  const env = setup();
  await env.dispatch(env.actions.createProject({name: '订单', module: 'drawing', metadataId: 'GIVEN'}, '/p', 'create'));
  assert.equal(env.disk.get(INFO)[0].metadataId, 'GIVEN');
  assert.equal(env.files.size, 0);
  assert.equal(env.uuidCalls(), 0);
});

test('createProject：数据项目合并空模板默认配置', async () => {
  const env = setup();
  await env.dispatch(env.actions.createProject({name: '订单'}, '/p', 'create'));
  const created = env.disk.get(INFO)[0];
  assert.deepEqual(created.profile, EMPTY_TEMPLATE.profile);
  assert.deepEqual(created.entities, []);
});

test('createProject：指标库不合并数据项目空模板，文件只含指标库结构与保存附加字段，不写旁路文件', async () => {
  const env = setup();
  const library = metricApi.createMetricsProject({name: '订单'});
  await env.dispatch(env.actions.createProject(library, '/p', 'create'));
  const created = env.disk.get(INFO)[0];
  assert.deepEqual(Object.keys(created).sort(),
    ['createdTime', 'metadataId', 'modelLinks', 'module', 'name', 'profile', 'updatedTime', 'version']);
  assert.equal(created.module, 'metrics');
  assert.deepEqual(Object.keys(created.profile), ['metricPlatform']);
  assert.deepEqual(created.modelLinks, []);
  assert.equal(created.metadataId, 'UUID1');
  assert.equal(created.version, '0.0.0-test');
  assert.equal(env.files.size, 0);
});

test('readProject（真实 transformationData）：保存过的指标库可重新打开，redux 数据键集合与文件一致', async () => {
  const env = setup({realDatasourceUtil: true});
  const library = metricApi.createMetricsProject({name: '订单'});
  await env.dispatch(env.actions.createProject(library, '/p', 'create'));
  const file = env.disk.get(INFO)[0];
  assert.equal(file.version, '0.0.0-test');
  // 文件版本低于 3.x 时旧版迁移会全部触发；用应用真实版本号（0.5.0）复现
  env.disk.get(INFO).push({...clone(file), version: '0.5.0'});
  env.dispatch(env.actions.close());
  env.dispatch(env.actions.readProject(INFO, 'open', env.getState, 'type'));
  await flush();
  const opened = env.getState().core.data;
  assert.ok(opened, '打开成功进入 redux');
  assert.deepEqual(Object.keys(opened).sort(), Object.keys(file).sort());
  assert.deepEqual(opened, {...clone(file), version: '0.5.0'});
  assert.equal(env.getState().core.info, INFO);
});

test('readProject（真实 transformationData）：CS-M 自己保存的数据项目可重新打开，不重复执行旧版迁移', async () => {
  const env = setup({realDatasourceUtil: true});
  // CS-M 保存时写入应用版本（0.x / 1.x），不是 PDManer 的 3.x、4.x 文件版本
  for (const version of ['0.4.0', '0.5.0', '1.0.0']) {
    const saved = {...clone(EMPTY_TEMPLATE), name: '订单', version, metadataId: 'M1',
      entities: [{id: 'E1', type: 'P', defKey: 't_order', defName: '订单', headers: [],
        sysProps: {nameTemplate: '{defKey}'}, indexes: [], correlations: [],
        fields: [{id: 'F1', defKey: 'id', domain: null, comment: null, baseType: 'B1'}]}]};
    env.disk.set(INFO, [clone(saved)]);
    env.dispatch(env.actions.close());
    env.dispatch(env.actions.readProject(INFO, 'open', env.getState, 'type'));
    await flush();
    assert.deepEqual(env.failures, [], version);
    const opened = env.getState().core.data;
    assert.deepEqual(opened.entities, saved.entities, `${version} 表结构不变`);
    assert.deepEqual(opened.profile.dataTypeSupports, saved.profile.dataTypeSupports, `${version} 数据库类型不变`);
  }
});

test('openProject：选中的文件无效时把错误交给全局弹窗，不能静默', async () => {
  const env = setup({realDatasourceUtil: true});
  env.hooks.pickError = true;
  env.dispatch(env.actions.openProject('open', 'type'));
  await flush();
  assert.deepEqual(env.failures.map(e => e.message), ['无效文件']);
  // 是 json 但不是工程（旁路元数据文件、普通配置等）
  env.hooks.pickError = false;
  for (const data of [{meta: {}, tables: []}, {version: '1.0.0', name: 'npm'}, [1], null]) {
    env.failures.length = 0;
    env.disk.set(INFO, [data]);
    env.dispatch(env.actions.openProject('open', 'type'));
    await flush();
    assert.deepEqual(env.failures.map(e => e.message), ['无效工程'], JSON.stringify(data));
    assert.equal(env.getState().core.data, undefined);
  }
});

test('readProject（真实 transformationData）：数据项目照旧执行旧版迁移', async () => {
  const env = setup({realDatasourceUtil: true});
  const util = loadRealDatasourceUtil();
  const old = {name: '订单', version: '4.0.0', profile: {dataTypeSupports: [], codeTemplates: []},
    entities: [], views: [], dataTypeMapping: {mappings: []}};
  assert.notDeepEqual(util.transformationData(clone(old)), old, '迁移确实改写数据项目');
  env.disk.set(INFO, [old]);
  env.dispatch(env.actions.readProject(INFO, 'open', env.getState, 'type'));
  await flush();
  assert.ok(env.getState().core.data.profile.headers, '4.1.0 迁移补上 profile.headers');
});

test('saveProject 另存为：指标库模型来源路径按新位置重算（落盘与 redux 一致）', async () => {
  const env = setup();
  const library = {
    ...metricApi.createMetricsProject({name: '订单', metadataId: 'ML'}),
    modelLinks: [{projectId: 'dp', projectName: '交易', projectFile: '交易.pdma.json',
      path: '../data/交易.metadata.json', snapshot: {}, syncedAt: 'T'}],
  };
  env.hooks.saveAsPath = '/archive/2026/订单.pdma.json';
  openProject(env, library, '/work/metrics/订单.pdma.json');
  const result = await env.save(env.getState().core.data, true);
  assert.equal(result.ok, true, String(result.error));
  const saved = env.disk.get('/archive/2026/订单.pdma.json')[0];
  assert.equal(saved.modelLinks[0].path, '../../work/data/交易.metadata.json');
  assert.equal(env.getState().core.data.modelLinks[0].path, '../../work/data/交易.metadata.json');
  assert.equal(env.getState().core.info, '/archive/2026/订单.pdma.json');
  assert.equal(library.modelLinks[0].path, '../data/交易.metadata.json', '不修改入参');
  assert.equal(env.files.size, 0, '指标库不写旁路文件');
});

test('M-3 指标库另存为期间 redux 被替换：redux 中模型来源按新位置重算，新变更保留', async () => {
  const env = setup();
  const library = {
    ...metricApi.createMetricsProject({name: '订单', metadataId: 'ML'}),
    modelLinks: [{projectId: 'dp', projectName: '交易', projectFile: '交易.pdma.json',
      path: '../data/交易.metadata.json', snapshot: {}, syncedAt: 'T'}],
  };
  env.hooks.saveAsPath = '/archive/2026/订单.pdma.json';
  openProject(env, library, '/work/metrics/订单.pdma.json');
  // 落盘窗口内其他入口更新 redux：新描述 + 新增一条关联（路径仍相对旧位置）
  const newer = {
    ...library,
    describe: '新描述',
    modelLinks: library.modelLinks.concat([{projectId: 'dp2', projectName: '库存',
      projectFile: '库存.pdma.json', path: '库存.metadata.json', snapshot: {}, syncedAt: 'T'}]),
  };
  env.hooks.beforeSaveResolves = async () => {
    env.hooks.beforeSaveResolves = null;
    env.dispatch(env.actions.updateProject(newer));
  };
  const result = await env.save(env.getState().core.data, true);
  assert.equal(result.ok, true, String(result.error));
  const core = env.getState().core;
  assert.equal(core.info, '/archive/2026/订单.pdma.json');
  assert.equal(core.data.describe, '新描述', '新变更保留');
  assert.equal(core.data.metadataId, 'ML');
  assert.deepEqual(core.data.modelLinks.map(link => link.path),
    ['../../work/data/交易.metadata.json', '../../work/metrics/库存.metadata.json']);
  assert.equal(newer.modelLinks[0].path, '../data/交易.metadata.json', '不修改 redux 中的旧对象');
});

test('M-3 数据项目另存为期间 redux 被替换：只并入 ID，不加 modelLinks', async () => {
  const env = setup();
  openProject(env, makeData());
  const newer = makeData({describe: '新描述'});
  env.hooks.beforeSaveResolves = async () => {
    env.hooks.beforeSaveResolves = null;
    env.dispatch(env.actions.updateProject(newer));
  };
  await env.save(env.getState().core.data, true);
  const data = env.getState().core.data;
  assert.equal('modelLinks' in data, false);
  assert.deepEqual(Object.keys(data).sort(), Object.keys(newer).concat(['metadataId']).sort());
});

test('removeProject：删除工程文件的同时删除旁路文件；旁路文件不存在不报错', async () => {
  const env = setup();
  openProject(env, makeData());
  await env.save(env.getState().core.data);
  assert.equal(env.files.has(SIDECAR), true);
  await env.dispatch(env.actions.removeProject({path: INFO, name: '订单'}, 'remove'));
  assert.deepEqual(env.deleted, [INFO]);
  assert.equal(env.files.has(SIDECAR), false);
  await env.dispatch(env.actions.removeProject({path: '/p/无旁路.pdma.json'}, 'remove'));
  await flush();
});

test('renameProject 移动：旁路文件随工程迁移并更新 projectFile；旧位置不留孤儿', async () => {
  const env = setup();
  openProject(env, makeData());
  await env.save(env.getState().core.data);
  const ok = await env.dispatch(env.actions.renameProject(
    {name: '销售订单', path: '/q'}, {name: '订单', path: INFO}, 'rename', {path: INFO}));
  assert.equal(ok, true);
  assert.equal(env.files.has(SIDECAR), false);
  const moved = JSON.parse(env.files.get('/q/销售订单.metadata.json'));
  assert.equal(moved.meta.projectId, 'UUID1');
  assert.equal(moved.meta.projectFile, '销售订单.pdma.json');
  assert.equal(moved.meta.projectName, '销售订单');
});

test('renameProject 移动时旁路文件迁移失败：改名照常成功，旧旁路文件被删除', async () => {
  const env = setup();
  openProject(env, makeData());
  await env.save(env.getState().core.data);
  env.hooks.fsFail.rename = true;
  const ok = await env.dispatch(env.actions.renameProject(
    {name: '销售订单', path: '/q'}, {name: '订单', path: INFO}, 'rename', {path: INFO}));
  assert.equal(ok, true);
  assert.equal(env.files.size, 0);
});

const METRICS_FILE = '/work/metrics/订单.pdma.json';
const makeLibrary = () => ({
  ...metricApi.createMetricsProject({name: '订单', metadataId: 'ML'}),
  modelLinks: [
    {projectId: 'dp', projectName: '交易', projectFile: '交易.pdma.json',
      path: '../data/交易.metadata.json', snapshot: {}, syncedAt: 'T'},
    {projectId: 'abs', projectName: '外部', projectFile: '外部.pdma.json',
      path: 'D:\\other\\外部.metadata.json', snapshot: {}, syncedAt: 'T'},
  ],
});
const renameTo = async (env, oldData, oldFile, newData) => env.dispatch(env.actions.renameProject(
  newData, oldData, 'rename', {path: oldFile}));

test('I-1 renameProject 移动指标库：模型来源路径按新位置重算，仍指向原旁路文件', async () => {
  const env = setup();
  const library = makeLibrary();
  env.disk.set(METRICS_FILE, [clone(library)]);
  const ok = await renameTo(env, library, METRICS_FILE, {name: '订单', path: '/archive/2026'});
  assert.equal(ok, true);
  const written = env.disk.get('/archive/2026/订单.pdma.json').slice(-1)[0];
  assert.deepEqual(written.modelLinks.map(link => link.path),
    ['../../work/data/交易.metadata.json', 'D:\\other\\外部.metadata.json'], '跨根的绝对路径保持原样');
  assert.equal(linkPath.resolveLinkPath('/archive/2026/订单.pdma.json', written.modelLinks[0].path),
    '/work/data/交易.metadata.json');
  assert.equal(library.modelLinks[0].path, '../data/交易.metadata.json', '不修改入参');
  assert.equal(env.disk.has(METRICS_FILE), false);
});

test('I-1 renameProject 同目录改名指标库：模型来源路径不变', async () => {
  const env = setup();
  const library = makeLibrary();
  env.disk.set(METRICS_FILE, [clone(library)]);
  const ok = await renameTo(env, library, METRICS_FILE, {name: '销售', path: '/work/metrics'});
  assert.equal(ok, true);
  const written = env.disk.get('/work/metrics/销售.pdma.json').slice(-1)[0];
  assert.deepEqual(written.modelLinks, library.modelLinks);
});

test('I-1 renameProject 移动数据/画图项目：写出内容仍为旧数据合并新信息（不动 modelLinks 等键）', async () => {
  for (const data of [makeData({modelLinks: [{path: 'x.metadata.json'}]}),
    {name: '图', module: 'drawing', drawings: [], metadataId: 'D'}]) {
    const env = setup();
    env.disk.set(INFO, [clone(data)]);
    const newData = {name: '新', path: '/q', describe: '描述'};
    const ok = await renameTo(env, data, INFO, newData);
    assert.equal(ok, true);
    const written = env.disk.get('/q/新.pdma.json').slice(-1)[0];
    const {updatedTime, ...rest} = written;
    assert.ok(updatedTime);
    assert.deepEqual(rest, {...clone(data), name: '新', describe: '描述'});
  }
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
