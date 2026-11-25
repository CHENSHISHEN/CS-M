#!/usr/bin/env node
// 模块边界测试（CS-M 阶段 1，决定 P2）：数据建模工作台不再承载指标入口与模型侧指标联动。
// 数据侧规则（Task G.1）：
//  1) src/app/container/**、src/app/workbench/** 的 import 不引用 src/app/metrics/**；
//     src/** 中除指标 UI 自身与宿主 src/app/main/index.js 外，任何文件都不引用 src/app/metrics/**；
//  2) 宿主 src/app/main/index.js 只为指标库项目引用 MetricsWorkbench（及其需要的 modelLinks/ModelLinksPage），
//     不再给数据项目挂指标平台、指标定位事件与“打开模型”跳转；
//  3) 模型编辑器不再有“指标关联”页签，字段删除恢复为直接删除（无指标影响确认接缝）；
//  4) getWorkbenchPrimaryNavs('data') 不含 metrics；指标库导航不变；
//  5) 旧数据项目（含 profile.metricPlatform）经数据侧写操作（建表、删字段）后 metricPlatform 深相等（Review Focus 5）。
// 运行: node tests/test-module-boundaries.cjs（仓库根目录）。数据均为合成夹具。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const ROOT = path.resolve(__dirname, '..');
const babel = require(path.join(ROOT, 'node_modules/@babel/core'));
const lodash = require(path.join(ROOT, 'node_modules/lodash'));
const {loadEsModule} = require('./metrics/loader.cjs');

const rel = file => path.relative(ROOT, file).split(path.sep).join('/');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

// ---- import 扫描器：收集 import/export-from/require/import() 的模块说明符，相对路径解析为仓库路径 ----
const walk = (dir) => {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir, {withFileTypes: true}).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(js|jsx|mjs|cjs)$/.test(entry.name)) out.push(full);
  });
  return out;
};
const SPECIFIER_PATTERNS = [
  /\bimport\s+[^'"]*?\bfrom\s*['"]([^'"]+)['"]/g,
  /\bexport\s+[^'"]*?\bfrom\s*['"]([^'"]+)['"]/g,
  /\bimport\s*['"]([^'"]+)['"]/g,
  /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
  /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
];
const resolveSpecifier = (fromFile, specifier) => {
  if (!specifier.startsWith('.')) return null; // 包名/别名（components 等）不属于 src/app/metrics
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [base, `${base}.js`, `${base}.jsx`, path.join(base, 'index.js')];
  const hit = candidates.find(c => fs.existsSync(c) && fs.statSync(c).isFile());
  return rel(hit || base);
};
const importsOf = (file) => {
  const code = fs.readFileSync(file, 'utf8');
  const found = new Set();
  SPECIFIER_PATTERNS.forEach((pattern) => {
    let match;
    pattern.lastIndex = 0;
    while ((match = pattern.exec(code)) !== null) {
      const resolved = resolveSpecifier(file, match[1]);
      if (resolved) found.add(resolved);
    }
  });
  return Array.from(found);
};
const isMetricsUi = target => target === 'src/app/metrics' || target.startsWith('src/app/metrics/');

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
    console.log(`     ${error && error.message ? error.message.split('\n').join('\n     ') : error}`);
  }
};

// ---- 1) 数据侧目录不引用指标 UI ----
test('扫描器能识别相对 import（自检：宿主引用 MetricsWorkbench）', () => {
  const hostImports = importsOf(path.join(ROOT, 'src/app/main/index.js'));
  assert.ok(hostImports.indexOf('src/app/metrics/MetricsWorkbench.js') >= 0, hostImports.join('\n'));
});

test('src/app/container/** 与 src/app/workbench/** 不引用 src/app/metrics/**', () => {
  const violations = [];
  ['src/app/container', 'src/app/workbench'].forEach((dir) => {
    walk(path.join(ROOT, dir)).forEach((file) => {
      importsOf(file).filter(isMetricsUi).forEach(t => violations.push(`${rel(file)} -> ${t}`));
    });
  });
  assert.deepEqual(violations, []);
});

test('src/** 中除指标 UI 自身与宿主外不引用 src/app/metrics/**（含 src/lib 删除确认）', () => {
  const violations = [];
  walk(path.join(ROOT, 'src')).forEach((file) => {
    const from = rel(file);
    if (isMetricsUi(from) || from === 'src/app/main/index.js') return;
    importsOf(file).filter(isMetricsUi).forEach(t => violations.push(`${from} -> ${t}`));
  });
  assert.deepEqual(violations, []);
});

// ---- 2) 宿主只为指标库挂指标工作台 ----
const HOST_ALLOWED = ['src/app/metrics/MetricsWorkbench.js', 'src/app/metrics/modelLinks.js',
  'src/app/metrics/ModelLinksPage.js'];
test('宿主 src/app/main/index.js 只引用 MetricsWorkbench / modelLinks / ModelLinksPage', () => {
  const extra = importsOf(path.join(ROOT, 'src/app/main/index.js'))
    .filter(isMetricsUi).filter(t => HOST_ALLOWED.indexOf(t) < 0);
  assert.deepEqual(extra, []);
});

test('宿主不再给数据项目挂指标平台、指标定位事件与模型跳转', () => {
  const host = read('src/app/main/index.js');
  ['openMetricTarget', 'openModelFromMetrics', 'metricsOpenRequest', 'setMetricsOpenRequest',
    'metricsKeepAlive', 'openMetric=', 'metrics.binding.diag.importNotice']
    .forEach(token => assert.equal(host.indexOf(token), -1, `宿主仍含 ${token}`));
  const at = host.indexOf('<MetricsWorkbench');
  assert.ok(at > 0, '指标库仍挂 MetricsWorkbench');
  assert.equal(host.indexOf('<MetricsWorkbench', at + 1), -1, 'MetricsWorkbench 只挂一处');
  // 挂载点由 isMetricsProject 门控（数据项目不挂）
  const guard = host.lastIndexOf('{isMetricsProject ? (', at);
  assert.ok(guard > 0 && at - guard < 400, 'MetricsWorkbench 挂载须由 {isMetricsProject ? ( 门控');
  const mount = host.slice(at, host.indexOf('/>', at));
  assert.ok(mount.indexOf('onOpenModel={openModelFromLibrary}') >= 0, '只保留指标库“打开模型”提示（P5）');
});

// ---- 3) 模型编辑器与字段表 ----
test('模型编辑器不再有指标关联页签，字段删除不经指标影响确认', () => {
  const hits = [];
  walk(path.join(ROOT, 'src/app/container')).concat([path.join(ROOT, 'src/components/table/index.js')])
    .forEach((file) => {
      const code = fs.readFileSync(file, 'utf8');
      ['ModelMetricPanel', 'makeFieldsDeleteCheck', 'checkFieldsDelete', 'openMetric',
        'metricBindings', 'applyDeleteImpact'].forEach((token) => {
        if (code.indexOf(token) >= 0) hits.push(`${rel(file)}: ${token}`);
      });
    });
  assert.deepEqual(hits, []);
});

// ---- 4) 导航 ----
const navigation = loadEsModule(path.join(ROOT, 'src/app/workbench/navigation.js')).exports;
test("getWorkbenchPrimaryNavs('data') 与旧项目（module 缺失）不含 metrics", () => {
  ['data', undefined].forEach((module) => {
    const ids = navigation.getWorkbenchPrimaryNavs(module).map(nav => nav.id);
    assert.ok(ids.indexOf('model') >= 0, `${module} 仍有模型入口`);
    assert.equal(ids.indexOf('metrics'), -1, `${module} 不应含 metrics：${ids.join(',')}`);
  });
});
test("getWorkbenchPrimaryNavs('metrics') 仍只有指标一个入口（menuType 11）", () => {
  const navs = navigation.getWorkbenchPrimaryNavs('metrics');
  assert.deepEqual(navs.map(nav => nav.id), ['metrics']);
  assert.equal(navs[0].menuType, '11');
});

// ---- 5) 旧数据项目的 profile.metricPlatform 经数据侧写操作不变 ----
let sequence = 0;
const testMath = Object.create(Math);
testMath.uuid = () => `generated-${++sequence}`;
const tabs = {};
const dom = {style: {}, setAttribute() {}, getBoundingClientRect() { return {width: 160, height: 24}; }};
function load(file, imports = {}) {
  const api = {};
  const code = babel.transformFileSync(path.join(ROOT, file), {
    babelrc: false, configFile: false,
    presets: [[require.resolve(path.join(ROOT, 'node_modules/@babel/preset-env')), {targets: {node: 'current'}}]],
    plugins: [require.resolve(path.join(ROOT, 'node_modules/@babel/plugin-proposal-optional-chaining'))],
  }).code;
  vm.runInNewContext(code, {exports: api, Math: testMath, console,
    document: {getElementById: () => dom, createElement: () => dom, body: {appendChild() {}}},
    require(name) {
      if (Object.prototype.hasOwnProperty.call(imports, name)) return imports[name];
      throw new Error(`Unexpected import ${name}`);
    },
  }, {filename: file});
  return api;
}
const catalog = load('src/lib/model_catalog.js');
const conceptLinks = load('src/lib/concept_logical_links.js');
const fieldRecommendation = load('src/lib/field_recommendation.js');
const dataStandardLibrary = load('src/lib/data_standard_library.js', {'./field_recommendation': fieldRecommendation});
const modelRules = load('src/lib/quality/modelRules.js', {'../data_standard_library.js': dataStandardLibrary});
const projectMetadata = load('src/lib/quality/projectMetadata.js', {'./modelRules.js': modelRules});
const metricHash = load('src/lib/metrics/hash.js');
const metricErrors = load('src/lib/metrics/errors.js');
const metricStore = load('src/lib/metrics/store.js', {'./hash': metricHash, './errors': metricErrors});
const metricPersistence = load('src/lib/metrics/persistence.js', {'./store': metricStore, './hash': metricHash});
const util = load('src/lib/utils.js', {
  './template/教学管理系统.pdma.json': {}, '../lang': {}, lodash, dot: {},
  '../../profile': {separator: '::'}, './string': {firstUp: s => s[0].toUpperCase() + s.slice(1)},
  './Math': {}, './model_catalog': catalog, './concept_logical_links': conceptLinks,
  './quality/projectMetadata': projectMetadata, './metrics/persistence': metricPersistence,
});
const data = load('src/lib/datasource_util.js', {
  'lodash/object': lodash, moment: {}, components: {FormatMessage: {string: ({id}) => id}},
  './cache': {getAllTabData: () => tabs}, '../lib/template/empty.json': {},
  '../../profile': {separator: '::'}, './string': {firstUp: s => s[0].toUpperCase() + s.slice(1)},
  './update': {}, './template/教学管理系统.pdma.json': {}, './subscribe': {}, './utils': util,
  './event_tool': {}, './concept_logical_links': conceptLinks,
  './quality/projectMetadata': projectMetadata, './metrics/persistence': metricPersistence,
  './drawing_persistence': {drawingPersistence: {isSaved: () => true}},
});

const clone = value => JSON.parse(JSON.stringify(value));
// 旧数据项目夹具：module=data，profile.metricPlatform 中有绑定到物理字段 pf-amount 的指标关联
const legacyMetricPlatform = () => ({
  version: 1,
  definitions: [{id: 'metric-paid-amount', code: 'paid_amount', name: '支付金额', kind: 'atomic'}],
  revisions: [{id: 'mrev-paid-amount-1', definitionId: 'metric-paid-amount', version: 1,
    status: 'published', hash: 'sha256:legacy'}],
  bindings: [{id: 'binding-1', revisionId: 'mrev-paid-amount-1', role: 'COMPUTES_FROM',
    state: 'confirmed', endpoint: {collection: 'entities', objectId: 'p-order', fieldId: 'pf-amount'}}],
  importDiagnostics: [{code: 'RENAMED', from: 'old-id', to: 'p-order'}],
});
const legacyDataProject = () => ({
  version: '4.9.4', module: 'data',
  profile: {dataTypeSupports: [], codeTemplates: [], uiHint: [], default: {},
    modelCatalog: {version: 1, layers: [{id: 'layer', defKey: 'DWD', defName: '明细层'}], categories: [
      {id: 'cat', layerId: 'layer', kind: 'domain', defKey: 'TRADE', members: {entity: ['p-order']}},
    ]},
    metricPlatform: legacyMetricPlatform()},
  entities: [{id: 'p-order', type: 'P', defKey: 'TRADE_ORDER', defName: '订单', headers: [],
    fields: [{id: 'pf-id', defKey: 'ID'}, {id: 'pf-amount', defKey: 'PAY_AMOUNT'}]}],
  logicEntities: [], conceptEntities: [], views: [], dicts: [], domains: [],
  dataTypeMapping: {mappings: []}, viewGroups: [], diagrams: [],
});
const resetTabs = () => Object.keys(tabs).forEach((key) => { delete tabs[key]; });

test('旧数据项目建表（目录新建物理表 + 保存）后 profile.metricPlatform 深相等', () => {
  resetTabs();
  const source = legacyDataProject();
  const before = clone(source.profile.metricPlatform);
  const created = catalog.appendObjectWithOptionalCategory(source, 'entity',
    {id: 'p-new', type: 'P', defKey: 'NEW_TABLE', defName: '新表', headers: [], fields: [{id: 'nf', defKey: 'ID'}]},
    'cat');
  assert.equal(created.entities.length, 2);
  tabs['p-new'] = {type: 'entity', isInit: false, data: clone(created.entities[1])};
  const saved = data.updateAllData(created);
  assert.equal(saved.result.status, true);
  assert.deepEqual(saved.dataSource.profile.metricPlatform, before);
  resetTabs();
});

test('旧数据项目删除被指标绑定的字段（编辑器草稿 + 保存）后 profile.metricPlatform 深相等', () => {
  resetTabs();
  const source = legacyDataProject();
  const before = clone(source.profile.metricPlatform);
  const entity = source.entities[0];
  tabs['p-order'] = {type: 'entity', isInit: false,
    data: {...clone(entity), fields: entity.fields.filter(f => f.id !== 'pf-amount')}};
  const saved = data.updateAllData(source);
  assert.equal(saved.result.status, true);
  assert.deepEqual(saved.dataSource.entities[0].fields.map(f => f.id), ['pf-id']);
  assert.deepEqual(saved.dataSource.profile.metricPlatform, before);
  resetTabs();
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
