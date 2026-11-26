#!/usr/bin/env node
// 模块边界测试（CS-M 阶段 1，决定 P2）：数据建模工作台不再承载指标入口与模型侧指标联动。
// 数据侧规则（Task G.1）：
//  1) src/app/container/**、src/app/workbench/** 的 import 不引用 src/app/metrics/**；
//     src/** 中除指标 UI 自身与宿主 src/app/main/index.js 外，任何文件都不引用 src/app/metrics/**；
//  2) 宿主 src/app/main/index.js 只为指标库项目引用 MetricsWorkbench（及指标库需要的 modelLinks 运行器），
//     不再给数据项目挂指标平台、指标定位事件与“打开模型”跳转；
//  3) 模型编辑器不再有“指标关联”页签，字段删除恢复为直接删除（无指标影响确认接缝）；
//  4) getWorkbenchPrimaryNavs('data') 不含 metrics；指标库导航不变；
//  4b) Task G.2：数据左轨顺序 模型/总览/标准/质量/交付/数据库/版本，“质量”=规则检查（menuType 5）；
//  4c) Task H.1（决定 P4）：画图项目只有画图入口、业务项目只有业务入口；canNavigateToDataAsset 门控
//      数据资产跳转（画图/业务/指标库只提示）；画图/业务项目不挂模型资源树/属性栏，顶栏只留保存/另存为/刷新/主题；
//  5) 旧数据项目（含合法的 profile.metricPlatform 存储）经打开（transformationData）与数据侧写操作
//     （建表、删字段 + 保存）后 metricPlatform 深相等（Review Focus 5）；夹具先自检“确实能被指标失效写入改变”。
// 运行: node tests/test-module-boundaries.cjs（仓库根目录）。数据均为合成夹具。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const ROOT = path.resolve(__dirname, '..');
const babel = require(path.join(ROOT, 'node_modules/@babel/core'));
const lodash = require(path.join(ROOT, 'node_modules/lodash'));
const {loadEsModule, loadMetricApi} = require('./metrics/loader.cjs');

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
const HOST_ALLOWED = ['src/app/metrics/MetricsWorkbench.js', 'src/app/metrics/modelLinks.js'];
test('宿主 src/app/main/index.js 只引用 MetricsWorkbench / modelLinks（指标库运行器）', () => {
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
  // 门控与挂载之间只允许空白、JSX 注释与一层不含 '>' 的 <div ...> 容器
  const gated = /\{isMetricsProject \? \(\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)*<div\b[^>]*>\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)*<MetricsWorkbench\b/;
  assert.ok(gated.test(host), 'MetricsWorkbench 挂载须由 {isMetricsProject ? ( 直接门控');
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

// ---- 4b) 数据建模左轨重组（Task G.2）：模型/总览/标准/质量/交付/数据库/版本，规则检查作为“质量” ----
const DATA_RAIL_ORDER = ['model', 'overview', 'standard', 'quality', 'delivery', 'database', 'versions'];
test('数据项目与旧项目（module 缺失）左轨顺序精确为 模型/总览/标准/质量/交付/数据库/版本', () => {
  ['data', undefined].forEach((module) => {
    assert.deepEqual(navigation.getWorkbenchPrimaryNavs(module).map(nav => nav.id), DATA_RAIL_ORDER);
  });
});
test('“质量”入口进入规则检查（menuType 5），且仅在规则检查页高亮', () => {
  const quality = navigation.getWorkbenchPrimaryNavs('data').filter(nav => nav.id === 'quality')[0];
  assert.equal(quality.menuType, '5');
  assert.deepEqual(quality.activeMenuTypes, ['5']);
  assert.equal(quality.icon, 'fa-check-square-o');
  assert.ok(!quality.readOnlyHidden, '质量入口只读模式下仍可用');
});
test('只读模式下仅 标准、版本 按 readOnlyHidden 隐藏，其余入口可用', () => {
  const READING = 'reading-flag';
  const navs = navigation.getWorkbenchPrimaryNavs('data');
  const hidden = navs.filter(nav => navigation.isWorkbenchNavDisabled(nav, READING, READING)).map(nav => nav.id);
  assert.deepEqual(hidden, ['standard', 'versions']);
  assert.deepEqual(navs.filter(nav => navigation.isWorkbenchNavDisabled(nav, 'edit', READING)), []);
});
test('左轨每个入口在 zh/en 都有 workbench.domain.<id> 标签（质量 / Quality）', () => {
  const zh = loadEsModule(path.join(ROOT, 'src/lang/zh.js')).exports.default;
  const en = loadEsModule(path.join(ROOT, 'src/lang/en.js')).exports.default;
  DATA_RAIL_ORDER.forEach((id) => {
    assert.equal(typeof zh.workbench.domain[id], 'string', `zh 缺 workbench.domain.${id}`);
    assert.equal(typeof en.workbench.domain[id], 'string', `en 缺 workbench.domain.${id}`);
  });
  assert.equal(zh.workbench.domain.quality, '质量');
  assert.equal(en.workbench.domain.quality, 'Quality');
});
test('左轨“质量”有专属线性图标；规则检查的次级入口保持可用', () => {
  const shell = read('src/app/workbench/WorkbenchShell.js');
  const icons = read('src/app/workbench/icons.js');
  const railIcons = (shell.match(/const WB_RAIL_ICONS = \{([\s\S]*?)\};/) || [])[1] || '';
  const qualityIcon = (railIcons.match(/\bquality:\s*'([^']+)'/) || [])[1];
  assert.ok(qualityIcon, 'WB_RAIL_ICONS 缺 quality 映射');
  assert.ok(new RegExp(`\\n\\s*${qualityIcon}:\\s*'`).test(icons), `icons.js 缺 ${qualityIcon} 图标`);
  const secondary = navigation.getWorkbenchSecondaryNavs().filter(nav => nav.id === 'checkrule')[0];
  assert.ok(secondary && secondary.menuType === '5', '次级规则检查入口仍在');
});
// ---- 4c) Task H.1（决定 P4）：画图/业务项目只保留各自导航，数据资产引用只提示不跳转 ----
test("画图项目左轨只有画图（menuType 7），业务项目只有业务（menuType 8）", () => {
  const drawing = navigation.getWorkbenchPrimaryNavs('drawing');
  assert.deepEqual(drawing.map(nav => nav.id), ['drawing']);
  assert.equal(drawing[0].menuType, '7');
  const business = navigation.getWorkbenchPrimaryNavs('business');
  assert.deepEqual(business.map(nav => nav.id), ['business']);
  assert.equal(business[0].menuType, '8');
});
test('canNavigateToDataAsset：数据项目（含 module 缺失）可跳转，画图/业务/指标库不可', () => {
  [undefined, null, '', 'data'].forEach(module =>
    assert.equal(navigation.canNavigateToDataAsset(module), true, String(module)));
  ['drawing', 'business', 'metrics'].forEach(module =>
    assert.equal(navigation.canNavigateToDataAsset(module), false, module));
});
test('isPlatformProjectCommandBlocked：画图/业务项目顶栏只放行保存/另存为/刷新/主题；其他项目不受影响', () => {
  assert.deepEqual(navigation.PLATFORM_PROJECT_COMMANDS, ['save', 'saveAs', 'refresh', 'theme']);
  ['drawing', 'business'].forEach((module) => {
    navigation.PLATFORM_PROJECT_COMMANDS.forEach(key =>
      assert.equal(navigation.isPlatformProjectCommandBlocked(module, key), false, `${module} ${key}`));
    ['pdman', 'importDDL', 'excel', 'db', 'domains', 'appCodes', 'importConfig', 'importDicts', 'toggleCase',
      'configMenu', 'dbConnectMenu', 'compareDb', 'aiAssistant', 'history', 'word', 'html', 'sql', 'dict',
      'png', 'svg', 'export-excel', 'forwardEngineering', 'compareTable', 'empty', 'logic', 'alignLeft',
      undefined].forEach(key =>
      assert.equal(navigation.isPlatformProjectCommandBlocked(module, key), true, `${module} ${String(key)}`));
  });
  ['data', undefined, 'metrics'].forEach(module =>
    assert.equal(navigation.isPlatformProjectCommandBlocked(module, 'importConfig'), false, String(module)));
});
test('宿主：navigatePlatform 在画图/业务项目遇到数据资产请求时提示而不切换；iconClick/_openModal 先拦截', () => {
  const host = read('src/app/main/index.js');
  const nav = host.slice(host.indexOf('const navigatePlatform = request => {'));
  const guard = nav.indexOf('if (!canNavigateToDataAsset(dataSourceRef.current?.module)) {');
  assert.ok(guard > 0, 'navigatePlatform 缺数据资产门控');
  assert.ok(guard < nav.indexOf("setMenuType('1')"), '门控须在切回模型域之前');
  const body = nav.slice(guard, nav.indexOf('return;', guard));
  assert.ok(body.indexOf("FormatMessage.string({id: 'platformV3.dataAssetInDataProject'})") > 0, '提示文案');
  assert.equal(body.indexOf('setMenuType'), -1, '提示分支不切换工作区');
  const iconClick = host.slice(host.indexOf('const iconClick = (e, key) => {'));
  const block = iconClick.indexOf('isPlatformProjectCommandBlocked(dataSourceRef.current?.module, key)) return;');
  assert.ok(block > 0 && block < iconClick.indexOf('switch (key)'), 'iconClick 在分支表之前拦截画图/业务项目');
  const openModal = host.slice(host.indexOf('const _openModal = (name, active) => {'));
  assert.ok(openModal.indexOf('if (isPlatformProject) return;') > 0
    && openModal.indexOf('if (isPlatformProject) return;') < openModal.indexOf('let modal'), '_openModal 先拦截');
  assert.ok(host.includes('platformProject={isPlatformProject}'), '顶栏收到画图/业务项目标记');
});
test('宿主：画图/业务项目不挂模型资源树、编辑区与属性栏', () => {
  const host = read('src/app/main/index.js');
  assert.ok(/const isPlatformProject = !isDataWorkbenchModule\(restProps\?\.dataSource\?\.module\);/.test(host));
  [`className={\`\${currentPrefix}-home-resize-container\`}`, `className={\`\${currentPrefix}-home-resize-other\`}`]
    .forEach((marker) => {
      const at = host.indexOf(marker);
      assert.ok(at > 0, marker);
      assert.ok(host.slice(at - 120, at).includes('{(isMetricsProject || isPlatformProject) ? null : <div'), marker);
    });
  const at = host.indexOf('<WorkbenchInspector');
  assert.ok(host.slice(at - 400, at).includes('{!isMetricsProject && !isPlatformProject && '), '属性栏按项目门控');
});
test('顶栏：画图/业务项目隐藏新建/数据库/导入/导出/工具/搜索，更多只留另存为与刷新', () => {
  const shell = read('src/app/workbench/WorkbenchShell.js');
  const topbar = shell.slice(shell.indexOf('export const WorkbenchTopbar'), shell.indexOf('export const WorkbenchSidebar'));
  assert.ok(topbar.includes("if (isPlatformProjectCommandBlocked(platformProject ? 'drawing' : null, m.key)) return;"));
  ["title={FormatMessage.string({id: 'toolbar.create'})}", "title={FormatMessage.string({id: 'toolbar.dbConnect'})}",
    "title={FormatMessage.string({id: 'toolbar.import'})}", "title={FormatMessage.string({id: 'toolbar.export'})}",
    "title={FormatMessage.string({id: 'toolbar.tool'})}", '<SearchSuggest'].forEach((marker) => {
    const at = topbar.indexOf(marker);
    assert.ok(at > 0, marker);
    assert.ok(topbar.slice(Math.max(0, at - 220), at).includes('!platformProject &&'), `${marker} 受 platformProject 门控`);
  });
  const more = topbar.slice(topbar.indexOf('const moreMenus = useMemo'), topbar.indexOf('const aiEntry'));
  const platformBranch = more.slice(more.indexOf('if (platformProject) {'));
  assert.ok(more.indexOf('if (platformProject) {') > 0
    && /^if \(platformProject\) \{\s*return saveAsRefresh\(\);\s*\}/.test(platformBranch), '更多菜单与指标库同样收窄');
  assert.ok(!more.includes('aiAssistant') && !more.includes('configMenu'));
});
test('左轨：画图/业务项目不显示类型设置/规则检查等数据侧次级导航', () => {
  const shell = read('src/app/workbench/WorkbenchShell.js');
  const rail = shell.slice(shell.indexOf('export const WorkbenchRail'), shell.indexOf('export const WorkbenchStatusbar'));
  const at = rail.indexOf('-wb-rail-secondary');
  assert.ok(at > 0);
  assert.ok(rail.slice(Math.max(0, at - 200), at).includes('{canNavigateToDataAsset(module) ? <div'), '次级导航只在数据项目显示');
});
test('新增文案 platformV3.dataAssetInDataProject zh/en 齐全', () => {
  const lookup = (file) => {
    const code = read(file);
    const at = code.indexOf('"dataAssetInDataProject"');
    return at > 0 ? code.slice(at, code.indexOf('\n', at)) : '';
  };
  assert.ok(lookup('src/lang/zh.js').includes('该引用位于数据建模项目'));
  assert.ok(/[A-Za-z]/.test(lookup('src/lang/en.js')) && !/[\u4e00-\u9fff]/.test(lookup('src/lang/en.js')));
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
// 打开路径的版本迁移用真实 compareVersion（非 json 平台不读 package.json）
// 旧版迁移会从内置空模板/示例模板补默认配置：加载仓库自带模板（非用户数据）
const templateJson = name => JSON.parse(read(`src/lib/template/${name}`));
const update = load('src/lib/update.js', {'./middle': {platform: 'web'}});
const data = load('src/lib/datasource_util.js', {
  'lodash/object': lodash, moment: {}, components: {FormatMessage: {string: ({id}) => id}},
  './cache': {getAllTabData: () => tabs}, '../lib/template/empty.json': templateJson('empty.json'),
  '../../profile': {separator: '::'}, './string': {firstUp: s => s[0].toUpperCase() + s.slice(1)},
  './update': update, './template/教学管理系统.pdma.json': templateJson('教学管理系统.pdma.json'),
  './subscribe': {}, './utils': util,
  './event_tool': {}, './concept_logical_links': conceptLinks,
  './quality/projectMetadata': projectMetadata, './metrics/persistence': metricPersistence,
  './drawing_persistence': {drawingPersistence: {isSaved: () => true}},
});

const clone = value => JSON.parse(JSON.stringify(value));
// 旧数据项目夹具：用真实指标 API 在小订单模型上建合法存储（schemaVersion/namespace/concepts/
// definitions/revisions/bindings 均由 lib 生成）：发布原子指标并以 modelRef 绑定物理字段 field-paid-amount
const metricApi = loadMetricApi();
const coreFixtures = require('./metrics/core-fixtures.cjs');
const BOUND = {collection: 'entities', objectId: 'entity-trade-order', fieldId: 'field-paid-amount'};
const must = (result, step) => {
  assert.ok(result && result.ok, `${step}: ${JSON.stringify(result && result.errors)}`);
  return result.source;
};
const buildMetricSource = () => {
  let s = coreFixtures.baseProject();
  s = must(metricApi.createMetricConcept(s, {id: 'concept-pay', domain: '交易', name: '支付',
    owner: 'user-owner'}), 'createMetricConcept');
  s = must(metricApi.createMetricDraft(s, {...coreFixtures.paidAmountAtomic('metric-paid-amount'),
    revisionId: 'mrev-paid-1', conceptId: 'concept-pay'}), 'createMetricDraft');
  s = must(metricApi.publishMetricRevision(s, 'mrev-paid-1', {publishedAt: '2026-10-28T00:00:00Z'}),
    'publishMetricRevision');
  s = must(metricApi.createMetricBinding(s, {id: 'bind-paid-1', role: 'COMPUTES_FROM',
    revisionId: 'mrev-paid-1', state: 'confirmed', modelRef: BOUND, mapping: {aggregate: 'SUM'},
    createdAt: '2026-10-28T01:00:00Z', createdBy: 'user-designer',
    evidence: {kind: 'manual', confirmedBy: 'user-owner', note: '字段级确认'}}), 'createMetricBinding');
  return s;
};
const METRIC_SOURCE = buildMetricSource();
const legacyDataProject = () => {
  const base = clone(METRIC_SOURCE);
  return {
    ...base,
    version: '4.9.4', module: 'data',
    profile: {...base.profile, dataTypeSupports: [], codeTemplates: [], uiHint: [],
      modelCatalog: {version: 1, layers: [{id: 'layer', defKey: 'DWD', defName: '明细层'}], categories: [
        {id: 'cat', layerId: 'layer', kind: 'domain', defKey: 'TRADE', members: {entity: [BOUND.objectId]}},
      ]}},
    entities: base.entities.map(e => ({...e, headers: []})),
    views: [], domains: [], dataTypeMapping: {mappings: []},
  };
};
const resetTabs = () => Object.keys(tabs).forEach((key) => { delete tabs[key]; });

test('夹具自检：metricPlatform 是合法存储，删字段后直接 applyDeleteImpact 会把绑定标为 unresolved', () => {
  const source = legacyDataProject();
  const mp = source.profile.metricPlatform;
  assert.equal(mp.schemaVersion, 1);
  assert.ok(mp.namespace && Array.isArray(mp.concepts) && mp.definitions.length === 1
    && mp.revisions.length === 1 && mp.bindings.length === 1);
  assert.deepEqual(mp.bindings[0].modelRef.fieldId, BOUND.fieldId);
  assert.equal(mp.bindings[0].metricRevisionId, 'mrev-paid-1');
  const before = clone(mp);
  const afterDelete = {...source, entities: source.entities.map(e => (e.id === BOUND.objectId
    ? {...e, fields: e.fields.filter(f => f.id !== BOUND.fieldId)} : e))};
  const impacted = metricApi.applyDeleteImpact(afterDelete,
    {collection: BOUND.collection, objectId: BOUND.objectId, fieldIds: [BOUND.fieldId]});
  assert.notDeepEqual(impacted.profile.metricPlatform, before, '指标失效写入必须能改变夹具（否则深相等无意义）');
  assert.equal(impacted.profile.metricPlatform.bindings[0].state, 'unresolved');
});

test('旧数据项目打开（真实 transformationData）后 profile.metricPlatform 深相等', () => {
  // 4.9.4：当前格式（无迁移）；3.5.0：走完 3.5.2~4.9.2 全部旧版迁移。<3.5.0 的 PDMan 时代文件会经
  // reduceProject 重建全部对象 ID，metricPlatform 随之按 M4A remap 保持一致（既有 lib 行为，不在本条范围）
  ['4.9.4', '3.5.0'].forEach((version) => {
    const source = {...legacyDataProject(), version};
    const before = clone(source.profile.metricPlatform);
    const opened = data.transformationData(source);
    assert.deepEqual(opened.profile.metricPlatform, before, `version ${version}`);
    if (version === '3.5.0') {
      // 自检：旧版迁移确实执行并改写了项目其他部分（只有 metricPlatform 原样）
      const withoutMetrics = p => ({...p, profile: {...p.profile, metricPlatform: null}});
      assert.notDeepEqual(withoutMetrics(clone(opened)), withoutMetrics(clone(source)), '迁移已执行');
    }
  });
});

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

test('旧数据项目打开后删除被指标绑定的字段（编辑器草稿 + 保存）后 profile.metricPlatform 深相等', () => {
  resetTabs();
  const source = data.transformationData(legacyDataProject());
  const before = clone(source.profile.metricPlatform);
  const entity = source.entities.find(e => e.id === BOUND.objectId);
  tabs[BOUND.objectId] = {type: 'entity', isInit: false,
    data: {...clone(entity), fields: entity.fields.filter(f => f.id !== BOUND.fieldId)}};
  const saved = data.updateAllData(source);
  assert.equal(saved.result.status, true);
  assert.equal(saved.dataSource.entities.find(e => e.id === BOUND.objectId).fields
    .some(f => f.id === BOUND.fieldId), false, '字段已删除');
  assert.deepEqual(saved.dataSource.profile.metricPlatform, before);
  resetTabs();
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
