// 指标库独立项目的 UI 纯函数部分（Task F.2）：
//  1) 工作台导航：module='metrics' 只有指标一个入口；数据项目不含指标入口（G.1）；
//  2) 关联路径 resolveLinkPath / relativeLinkPath（相对 ↔ 绝对，POSIX 与 Windows）往返正确；
//  3) 读取元数据旁路文件失败 → {ok:false, code:'LINK_FILE_MISSING' | 'LINK_FILE_INVALID'}，project 引用不变；
//  4) 关联/重新定位前检查数据项目文件是否在旁路文件旁；取消关联未生效时引用不变；
//  5) 指标库工作台的命令总在最新项目的视图上执行，合并写回不覆盖同步刚写入的失效标记（R-F2-2）；
//  6) 从指标库“打开模型”只定位到该模型所在的数据项目名与路径（P5）。
// 运行: node --import ./tests/esm-loader.mjs tests/test-metrics-project-ui.mjs
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import * as metricApi from '../src/lib/metric_platform';
import {exportModelMetadata} from '../src/lib/metadata';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  getWorkbenchPrimaryNavs, isMetricsLibraryCommandBlocked, METRICS_LIBRARY_COMMANDS,
} from '../src/app/workbench/navigation';
import zh from '../src/lang/zh';
import en from '../src/lang/en';
import {
  resolveLinkPath, relativeLinkPath, readSidecarDoc, prepareSidecar, applyLink, applyRelink,
  syncLinkFromFile, unlinkLink, modelOfObject, createMetricsLibraryRunner, isMetricsLibrary,
  rebaseModelLinks,
} from '../src/app/metrics/modelLinks';
import {
  guidanceOf, docReasonKeyOf, isLinkError, LINK_ERROR_CODES, MODEL_DOC_INVALID_KEY,
} from '../src/app/metrics/errorGuidance';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

const require = createRequire(import.meta.url);
const fixtures = require('./metrics/core-fixtures.cjs');

let count = 0;
function ok(name, fn) {
  fn();
  count += 1;
  console.log(`ok - ${name}`);
}

const lookup = (obj, dotted) => dotted.split('.').reduce((cur, key) => (cur == null ? cur : cur[key]), obj);

// ---- 夹具：数据项目 → 元数据旁路文件文档 ----
const ORDER_FIELDS = [
  {id: 'field-order-id', defKey: 'order_id', defName: '订单号', type: 'VARCHAR'},
  {id: 'field-paid-amount', defKey: 'paid_amount', defName: '支付金额', type: 'DECIMAL'},
  {id: 'field-paid-at', defKey: 'paid_at', defName: '支付时间', type: 'DATETIME'},
  {id: 'field-channel', defKey: 'channel', defName: '渠道', type: 'VARCHAR'},
  {id: 'field-status', defKey: 'status', defName: '订单状态', type: 'VARCHAR'},
  {id: 'field-is-test', defKey: 'is_test', defName: '测试单', type: 'BOOLEAN'},
  {id: 'field-is-void', defKey: 'is_void', defName: '作废单', type: 'BOOLEAN'},
];
const ENTITY = 'entity-trade-order';
const AMOUNT = 'field-paid-amount';
const withoutAmount = () => ORDER_FIELDS.filter(field => field.id !== AMOUNT);
const dataProject = (fields) => ({
  name: '交易数据',
  metadataId: 'dp-trade',
  entities: [{id: ENTITY, defKey: 'trade_order', defName: '交易订单', type: 'P',
    fields: fields || ORDER_FIELDS.slice()}],
  logicEntities: [],
  conceptEntities: [],
});
const exportDoc = source => exportModelMetadata(source, {
  generatedAt: '2026-11-25 10:00:00', projectFile: '交易数据.pdma.json',
});
const LIB = '/work/metrics/指标库.pdma.json';
const SIDECAR = '/work/data/交易数据.metadata.json';
const fakeDisk = files => ({
  readFile: (file) => {
    if (!Object.prototype.hasOwnProperty.call(files, file)) throw new Error(`ENOENT: ${file}`);
    return files[file];
  },
  fileExists: file => Object.prototype.hasOwnProperty.call(files, file),
});
const library = () => metricApi.createMetricsProject({name: '指标库', metadataId: 'ml-1'});
const linkedLibrary = () => {
  const disk = fakeDisk({[SIDECAR]: JSON.stringify(exportDoc(dataProject()))});
  const prepared = prepareSidecar(SIDECAR, disk);
  assert.equal(prepared.ok, true);
  const result = applyLink(library(), prepared, {projectPath: LIB, now: '2026-11-25 10:01:00'});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  return result.project;
};
const REV = 'mrev-ui-amount';
const boundLibrary = () => {
  const project = linkedLibrary();
  let view = metricApi.buildMetricsModelView(project);
  const step = (result) => {
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    return result.source;
  };
  view = step(metricApi.createMetricDraft(view, {...fixtures.paidAmountAtomic('metric-ui-amount'), revisionId: REV}));
  view = step(metricApi.publishMetricRevision(view, REV, {}));
  view = step(metricApi.createMetricBinding(view, {
    id: 'bind-ui-amount', role: 'COMPUTES_FROM', revisionId: REV, state: 'confirmed',
    modelRef: {collection: 'entities', objectId: ENTITY, fieldId: AMOUNT},
    mapping: {aggregate: 'SUM', timeFieldId: 'field-paid-at'},
    evidence: {kind: 'manual', confirmedBy: 'user-owner'},
  }));
  return metricApi.mergeMetricsView(project, view);
};
const bindingState = (project, id) =>
  project.profile.metricPlatform.bindings.filter(item => item.id === id)[0].state;

// ---- 1) 导航 ----
ok('getWorkbenchPrimaryNavs(metrics) 只有指标一个入口（menuType 11）', () => {
  const navs = getWorkbenchPrimaryNavs('metrics');
  assert.deepEqual(navs.map(nav => nav.id), ['metrics']);
  assert.equal(navs[0].menuType, '11');
});
ok('数据项目导航含模型入口、不含指标入口（G.1 决定 P2）', () => {
  const ids = getWorkbenchPrimaryNavs('data').map(nav => nav.id);
  assert.ok(ids.indexOf('model') >= 0 && ids.indexOf('metrics') < 0);
  assert.deepEqual(getWorkbenchPrimaryNavs(undefined).map(nav => nav.id), ids);
});
ok('isMetricsLibrary 只认 module=metrics', () => {
  assert.equal(isMetricsLibrary({module: 'metrics'}), true);
  assert.equal(isMetricsLibrary({module: 'data'}), false);
  assert.equal(isMetricsLibrary({}), false);
  assert.equal(isMetricsLibrary(null), false);
});

// ---- 2) 路径 ----
ok('POSIX：相对路径往返（同目录 / 兄弟目录 / 子目录）', () => {
  const cases = [
    ['/work/metrics/lib.pdma.json', '/work/metrics/a.metadata.json', 'a.metadata.json'],
    ['/work/metrics/lib.pdma.json', '/work/data/a.metadata.json', '../data/a.metadata.json'],
    ['/work/metrics/lib.pdma.json', '/work/metrics/sub/a.metadata.json', 'sub/a.metadata.json'],
    ['/lib.pdma.json', '/x/y/a.metadata.json', 'x/y/a.metadata.json'],
  ];
  cases.forEach(([project, target, rel]) => {
    assert.equal(relativeLinkPath(project, target), rel);
    assert.equal(resolveLinkPath(project, rel), target);
  });
});
ok('Windows：相对路径往返，盘符与目录大小写不敏感，结果用反斜杠', () => {
  const project = 'C:\\work\\metrics\\lib.pdma.json';
  assert.equal(relativeLinkPath(project, 'C:\\work\\data\\a.metadata.json'), '../data/a.metadata.json');
  assert.equal(resolveLinkPath(project, '../data/a.metadata.json'), 'C:\\work\\data\\a.metadata.json');
  assert.equal(resolveLinkPath(project, '..\\data\\a.metadata.json'), 'C:\\work\\data\\a.metadata.json');
  assert.equal(relativeLinkPath(project, 'c:\\Work\\metrics\\a.metadata.json'), 'a.metadata.json');
  assert.equal(relativeLinkPath('C:/work/metrics/lib.pdma.json', 'C:/work/data/a.metadata.json'),
    '../data/a.metadata.json');
});
ok('不同盘符 / UNC 根不同 → 保存绝对路径，解析原样返回', () => {
  const project = 'C:\\work\\lib.pdma.json';
  assert.equal(relativeLinkPath(project, 'D:\\data\\a.metadata.json'), 'D:\\data\\a.metadata.json');
  assert.equal(resolveLinkPath(project, 'D:\\data\\a.metadata.json'), 'D:\\data\\a.metadata.json');
  const unc = '\\\\server\\share\\data\\a.metadata.json';
  assert.equal(relativeLinkPath(project, unc), unc);
  assert.equal(resolveLinkPath(project, unc), unc);
  assert.equal(relativeLinkPath('\\\\server\\share\\m\\lib.pdma.json', unc), '../data/a.metadata.json');
  assert.equal(resolveLinkPath('\\\\server\\share\\m\\lib.pdma.json', '../data/a.metadata.json'), unc);
});
ok('绝对 POSIX 链接原样解析；./ 与多余分隔符规范化；缺项目路径时相对路径无法解析', () => {
  assert.equal(resolveLinkPath('/w/lib.pdma.json', '/other/a.metadata.json'), '/other/a.metadata.json');
  assert.equal(resolveLinkPath('/w/m/lib.pdma.json', './x//a.metadata.json'), '/w/m/x/a.metadata.json');
  assert.equal(resolveLinkPath(null, 'a.metadata.json'), null);
  assert.equal(resolveLinkPath('/w/lib.pdma.json', ''), null);
  assert.equal(relativeLinkPath(null, '/w/a.metadata.json'), '/w/a.metadata.json');
});

// ---- 3) 读取旁路文件 ----
ok('readSidecarDoc：读失败 → LINK_FILE_MISSING；解析失败 → LINK_FILE_INVALID；容忍 BOM', () => {
  const disk = fakeDisk({'/a.metadata.json': '\uFEFF{"meta":{}}', '/bad.metadata.json': '{oops'});
  assert.deepEqual(readSidecarDoc(disk.readFile, '/none.metadata.json').code, 'LINK_FILE_MISSING');
  assert.deepEqual(readSidecarDoc(disk.readFile, '/bad.metadata.json').code, 'LINK_FILE_INVALID');
  assert.deepEqual(readSidecarDoc(disk.readFile, '/a.metadata.json'), {ok: true, doc: {meta: {}}});
  assert.equal(readSidecarDoc(() => null, '/a.metadata.json').code, 'LINK_FILE_MISSING');
});
ok('syncLinkFromFile：关联文件缺失 → {ok:false, code:LINK_FILE_MISSING}，project 引用不变，文案可读', () => {
  const project = boundLibrary();
  const result = syncLinkFromFile(project, 'dp-trade', {projectPath: LIB, ...fakeDisk({}), now: 'T'});
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LINK_FILE_MISSING');
  assert.equal(result.project, project);
  assert.equal(result.errors[0].messageKey, 'metrics.links.fileMissing');
  assert.ok(lookup(zh, 'metrics.links.fileMissing') && lookup(en, 'metrics.links.fileMissing'));
  assert.equal(result.errors[0].params.file, SIDECAR);
});
ok('syncLinkFromFile：关联文件损坏 → LINK_FILE_INVALID，project 引用不变', () => {
  const project = boundLibrary();
  const result = syncLinkFromFile(project, 'dp-trade',
    {projectPath: LIB, ...fakeDisk({[SIDECAR]: 'not json'}), now: 'T'});
  assert.equal(result.code, 'LINK_FILE_INVALID');
  assert.equal(result.project, project);
  assert.ok(lookup(zh, result.errors[0].messageKey) && lookup(en, result.errors[0].messageKey));
});
ok('syncLinkFromFile：字段被删 → 绑定失效、报告计数；身份不符 → LINK_IDENTITY_MISMATCH 且引用不变', () => {
  const project = boundLibrary();
  const removed = exportDoc(dataProject(withoutAmount()));
  const result = syncLinkFromFile(project, 'dp-trade',
    {projectPath: LIB, ...fakeDisk({[SIDECAR]: JSON.stringify(removed)}), now: 'T2'});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.report.removed.length, 1);
  assert.equal(bindingState(result.project, 'bind-ui-amount'), 'unresolved');
  assert.equal(result.project.modelLinks[0].syncedAt, 'T2');
  const foreign = exportModelMetadata({...dataProject(), metadataId: 'dp-other'},
    {generatedAt: 'x', projectFile: '交易数据.pdma.json'});
  const mismatch = syncLinkFromFile(project, 'dp-trade',
    {projectPath: LIB, ...fakeDisk({[SIDECAR]: JSON.stringify(foreign)}), now: 'T3'});
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'LINK_IDENTITY_MISMATCH');
  assert.equal(mismatch.project, project);
  const unknown = syncLinkFromFile(project, 'dp-none', {projectPath: LIB, ...fakeDisk({}), now: 'T'});
  assert.equal(unknown.code, 'MODEL_LINK_NOT_FOUND');
  assert.equal(unknown.project, project);
});

// ---- 4) 关联 / 重新定位 / 取消关联 ----
ok('prepareSidecar：只接受 .metadata.json；数据项目文件不在旁边时标记 dataProjectMissing', () => {
  const doc = JSON.stringify(exportDoc(dataProject()));
  const notSidecar = prepareSidecar('/work/data/交易数据.pdma.json', fakeDisk({}));
  assert.equal(notSidecar.ok, false);
  assert.equal(notSidecar.code, 'LINK_FILE_NOT_SIDECAR');
  assert.ok(lookup(zh, notSidecar.errors[0].messageKey) && lookup(en, notSidecar.errors[0].messageKey));
  const lonely = prepareSidecar(SIDECAR, fakeDisk({[SIDECAR]: doc}));
  assert.equal(lonely.ok, true);
  assert.equal(lonely.dataProjectMissing, true);
  assert.equal(lonely.dataProjectPath, '/work/data/交易数据.pdma.json');
  const paired = prepareSidecar(SIDECAR, fakeDisk({[SIDECAR]: doc, '/work/data/交易数据.pdma.json': '{}'}));
  assert.equal(paired.dataProjectMissing, false);
  assert.equal(prepareSidecar(SIDECAR, fakeDisk({})).code, 'LINK_FILE_MISSING');
});
ok('applyLink：path 存为相对指标库文件的路径', () => {
  const project = linkedLibrary();
  assert.equal(project.modelLinks[0].path, '../data/交易数据.metadata.json');
  assert.equal(project.modelLinks[0].projectName, '交易数据');
});
ok('applyRelink：数据项目移动后用新位置旁路文件重新定位，path 更新、绑定保留', () => {
  const project = boundLibrary();
  const moved = '/archive/交易数据.metadata.json';
  const doc = exportModelMetadata(dataProject(), {generatedAt: 'y', projectFile: '交易数据.pdma.json'});
  const prepared = prepareSidecar(moved, fakeDisk({[moved]: JSON.stringify(doc)}));
  const result = applyRelink(project, 'dp-trade', prepared, {projectPath: LIB, now: 'T4'});
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.project.modelLinks[0].path, '../../archive/交易数据.metadata.json');
  assert.equal(bindingState(result.project, 'bind-ui-amount'), 'confirmed');
});
ok('unlinkLink：关联存在 → 移除且绑定失效；未关联 → ok:false 且引用不变', () => {
  const project = boundLibrary();
  const done = unlinkLink(project, 'dp-trade', {now: 'T5'});
  assert.equal(done.ok, true);
  assert.deepEqual(done.project.modelLinks, []);
  assert.equal(bindingState(done.project, 'bind-ui-amount'), 'unresolved');
  const noop = unlinkLink(project, 'dp-none', {now: 'T5'});
  assert.equal(noop.ok, false);
  assert.equal(noop.project, project);
});

// ---- 5) 工作台命令总在最新项目上执行（R-F2-2） ----
ok('createMetricsLibraryRunner：getSource 跟随最新项目；写回不覆盖同步写入的失效标记', () => {
  let current = boundLibrary();
  let updates = 0;
  const runner = createMetricsLibraryRunner({
    getProject: () => current,
    updateProject: (next) => { updates += 1; current = next; },
  });
  const staleView = runner.getSource();
  assert.equal(runner.getSource(), staleView, '同一项目引用复用同一视图');
  assert.ok(staleView.entities.some(entity => entity.id === ENTITY));
  // 同步删除字段（写入失效标记）
  const removed = exportDoc(dataProject(withoutAmount()));
  const synced = syncLinkFromFile(current, 'dp-trade',
    {projectPath: LIB, ...fakeDisk({[SIDECAR]: JSON.stringify(removed)}), now: 'T6'});
  current = synced.project;
  // 之后的命令经 getSource 拿到最新视图，写回后失效标记仍在
  const latest = runner.getSource();
  assert.notEqual(latest, staleView);
  const created = metricApi.createDictionaryEntry(latest, 'units', {id: 'unit-cny', code: 'CNY', name: '人民币元'});
  assert.equal(created.ok, true, JSON.stringify(created.errors));
  runner.updateDataSource(created.source);
  assert.equal(updates, 1);
  assert.equal(bindingState(current, 'bind-ui-amount'), 'unresolved');
  assert.equal(metricApi.readMetricDictionary(current).units.length, 1);
  ['entities', 'logicEntities', 'conceptEntities'].forEach(key => assert.equal(current[key], undefined, key));
  // metricPlatform 未变 → 不写
  runner.updateDataSource(runner.getSource());
  assert.equal(updates, 1);
  assert.equal(runner.viewOf(current), runner.getSource());
});

// ---- 6) 打开模型（P5） ----
ok('modelOfObject：按快照中的 objectId 找到数据项目名与路径；不存在为 null', () => {
  const project = linkedLibrary();
  assert.deepEqual(modelOfObject(project, ENTITY),
    {projectId: 'dp-trade', projectName: '交易数据', path: '../data/交易数据.metadata.json'});
  assert.equal(modelOfObject(project, 'nope'), null);
  assert.equal(modelOfObject(null, ENTITY), null);
});

// ---- 7) 另存为重算模型来源路径（R-F2-6） ----
ok('rebaseModelLinks：按新文件位置重算相对路径；绝对路径/无法解析的保持；无变化返回原数组', () => {
  const links = [
    {projectId: 'a', path: '../data/a.metadata.json'},
    {projectId: 'b', path: 'D:\\x\\b.metadata.json'},
    {projectId: 'c', path: 'c.metadata.json'},
  ];
  const moved = rebaseModelLinks(links, '/work/metrics/lib.pdma.json', '/work/archive/2026/lib.pdma.json');
  assert.deepEqual(moved.map(link => link.path),
    ['../../data/a.metadata.json', 'D:\\x\\b.metadata.json', '../../metrics/c.metadata.json']);
  assert.equal(moved[1], links[1]);
  assert.equal(links[0].path, '../data/a.metadata.json', '不修改入参');
  moved.forEach((link, index) => assert.equal(
    resolveLinkPath('/work/archive/2026/lib.pdma.json', link.path),
    resolveLinkPath('/work/metrics/lib.pdma.json', links[index].path)));
  assert.equal(rebaseModelLinks(links, '/work/metrics/lib.pdma.json', '/work/metrics/copy.pdma.json'), links);
  assert.equal(rebaseModelLinks(links, null, '/w/x.pdma.json'), links);
  assert.equal(rebaseModelLinks(undefined, '/a', '/b'), undefined);
  const win = rebaseModelLinks([{projectId: 'w', path: '../data/w.metadata.json'}],
    'C:\\work\\metrics\\lib.pdma.json', 'C:\\work\\lib.pdma.json');
  assert.equal(win[0].path, 'data/w.metadata.json');
});

// ---- 8) 顶栏与命令（指标库只保留适用操作） ----
ok('isMetricsLibraryCommandBlocked：指标库只放行保存/另存为/刷新/主题；其他项目不受影响', () => {
  assert.deepEqual(METRICS_LIBRARY_COMMANDS, ['save', 'saveAs', 'refresh', 'theme']);
  METRICS_LIBRARY_COMMANDS.forEach(key => assert.equal(isMetricsLibraryCommandBlocked('metrics', key), false, key));
  ['pdman', 'importDDL', 'excel', 'db', 'domains', 'appCodes', 'importConfig', 'importDicts', 'toggleCase',
    'configMenu', 'aiAssistant', 'history', 'word', 'sql', 'png', 'forwardEngineering', 'compareTable',
    'dbConnectMenu', 'empty', 'alignLeft', undefined].forEach(
    key => assert.equal(isMetricsLibraryCommandBlocked('metrics', key), true, String(key)));
  ['data', undefined, 'drawing', 'business'].forEach(
    module => assert.equal(isMetricsLibraryCommandBlocked(module, 'importConfig'), false, String(module)));
});
ok('宿主 iconClick / _openModal 对指标库先拦截；顶栏按 metricsLibrary 隐藏导入/导出/工具/搜索/AI/设置', () => {
  const main = read('src/app/main/index.js');
  const iconClick = main.slice(main.indexOf('const iconClick = (e, key) => {'));
  const guard = iconClick.indexOf('isMetricsLibraryCommandBlocked(dataSourceRef.current?.module, key)) return;');
  assert.ok(guard > 0 && guard < iconClick.indexOf('switch (key)'), 'iconClick 在分支表之前拦截');
  const openModal = main.slice(main.indexOf('const _openModal = (name, active) => {'));
  assert.ok(openModal.indexOf('if (isMetricsLibrary(dataSourceRef.current)) return;') < openModal.indexOf('let modal'));
  assert.ok(main.includes('metricsLibrary={isMetricsProject}'), '顶栏收到指标库标记');
  const shell = read('src/app/workbench/WorkbenchShell.js');
  const topbar = shell.slice(shell.indexOf('export const WorkbenchTopbar'), shell.indexOf('export const WorkbenchSidebar'));
  assert.ok(topbar.includes("if (isMetricsLibraryCommandBlocked(metricsLibrary ? 'metrics' : null, m.key)) return;"));
  ["title={FormatMessage.string({id: 'toolbar.import'})}", "title={FormatMessage.string({id: 'toolbar.export'})}",
    "title={FormatMessage.string({id: 'toolbar.tool'})}", '<SearchSuggest'].forEach((marker) => {
    const at = topbar.indexOf(marker);
    assert.ok(at > 0, marker);
    const before = topbar.slice(Math.max(0, at - 200), at);
    assert.ok(before.includes('!metricsLibrary &&'), `${marker} 受 metricsLibrary 门控`);
  });
  const more = topbar.slice(topbar.indexOf('const moreMenus = useMemo'), topbar.indexOf('const aiEntry'));
  assert.ok(more.includes('if (metricsLibrary)') && !more.includes('aiAssistant') && !more.includes('configMenu'));
});

ok('新增文案 zh/en 齐全', () => {
  ['metrics.nav.links', 'metrics.links.title', 'metrics.links.fileMissing', 'metrics.links.fileInvalid',
    'metrics.links.notSidecar', 'metrics.links.dataProjectMissing', 'metrics.links.unlinkConfirm',
    'metrics.links.unlinkUnchanged', 'metrics.links.openModel', 'home.createMetrics', 'home.openMetrics']
    .forEach((key) => {
      assert.ok(lookup(zh, key), `zh ${key}`);
      assert.ok(lookup(en, key), `en ${key}`);
    });
});

ok('M-2 模型来源页错误：关联类错误码给出关联专用引导，不再提示“先发布所需版本”', () => {
  const generic = guidanceOf({code: 'REQUIRED'});
  assert.deepEqual(generic, {impactKey: 'metrics.err.impactValidation', nextKey: 'metrics.err.nextValidation'});
  assert.deepEqual(guidanceOf({code: 'READ_ONLY'}).nextKey, 'metrics.err.nextReadonly');
  assert.deepEqual(guidanceOf({code: 'REVISION_CONFLICT'}).nextKey, 'metrics.err.nextState');
  // 兼容旧调用：直接传错误码
  assert.deepEqual(guidanceOf('READ_ONLY').nextKey, 'metrics.err.nextReadonly');
  const expected = {
    LINK_FILE_MISSING: 'metrics.err.nextLinkRelocate',
    LINK_IDENTITY_MISMATCH: 'metrics.err.nextLinkRelocate',
    LINK_FILE_INVALID: 'metrics.err.nextLinkResave',
    LINK_FILE_NOT_SIDECAR: 'metrics.err.nextLinkPick',
    MODEL_SELF_LINK: 'metrics.err.nextLinkPick',
    MODEL_ALREADY_LINKED: 'metrics.err.nextLinkExisting',
    MODEL_ID_CONFLICT: 'metrics.err.nextLinkConflict',
    MODEL_LINK_NOT_FOUND: 'metrics.err.nextLinkNotFound',
  };
  assert.deepEqual(LINK_ERROR_CODES.slice().sort(), Object.keys(expected).sort());
  Object.keys(expected).forEach((code) => {
    const guidance = guidanceOf({code});
    assert.equal(guidance.impactKey, 'metrics.err.impactLink', code);
    assert.equal(guidance.nextKey, expected[code], code);
    assert.equal(isLinkError({code}), true, code);
  });
  // 元数据文档校验失败（任意校验码）：重新保存数据项目
  ['DUPLICATE_GID', 'DANGLING_RELATION', 'INVALID_GID', 'FOREIGN_GID', 'INVALID_DOC'].forEach((code) => {
    const error = {code, messageKey: MODEL_DOC_INVALID_KEY};
    assert.equal(guidanceOf(error).nextKey, 'metrics.err.nextLinkResave', code);
    assert.equal(isLinkError(error), true, code);
  });
  assert.equal(isLinkError({code: 'REQUIRED'}), false);
  assert.equal(isLinkError(null), false);
  [...new Set(Object.values(expected).concat(['metrics.err.impactLink']))].forEach((key) => {
    assert.ok(lookup(zh, key), `zh ${key}`);
    assert.ok(lookup(en, key), `en ${key}`);
    assert.ok(!/发布/.test(lookup(zh, key)), `${key} 不应提示发布`);
  });
});

ok('M-2 元数据校验码 → 可读原因；文案不再直出 {code}/{path}', () => {
  const codes = ['INVALID_DOC', 'UNSUPPORTED_FORMAT_VERSION', 'INVALID_GID', 'DUPLICATE_GID', 'FOREIGN_GID',
    'OBJECT_ID_MISMATCH', 'INVALID_LAYER', 'INVALID_PARENT', 'INVALID_RELATION_TYPE', 'DANGLING_RELATION'];
  const keys = codes.map(docReasonKeyOf);
  assert.equal(new Set(keys).size, codes.length, '每个校验码有自己的原因');
  keys.concat([docReasonKeyOf('SOMETHING_NEW'), docReasonKeyOf(undefined)]).forEach((key) => {
    assert.ok(lookup(zh, key) && lookup(en, key), key);
    assert.ok(!/[A-Z]{3,}_[A-Z]/.test(lookup(zh, key)), `${key} 不含错误码`);
  });
  assert.equal(docReasonKeyOf('SOMETHING_NEW'), 'metrics.err.docReason.unknown');
  // 真实 linkModel 返回的校验错误使用该文案键
  const doc = exportModelMetadata({metadataId: 'dp', entities: [{id: 'e1', defKey: 'a', fields: []}]}, {});
  const broken = {...doc, objects: doc.objects.concat([doc.objects[0]])};
  const result = metricApi.linkModel(metricApi.createMetricsProject({name: 'L', metadataId: 'ML'}),
    broken, 'x.metadata.json', {now: 'T'});
  assert.equal(result.ok, false);
  assert.equal(result.errors[0].code, 'DUPLICATE_GID');
  assert.equal(result.errors[0].messageKey, MODEL_DOC_INVALID_KEY);
  [zh, en].forEach((lang) => {
    const text = lookup(lang, MODEL_DOC_INVALID_KEY);
    assert.ok(text.includes('{reason}') && !text.includes('{code}') && !text.includes('{path}'), text);
  });
});

ok('M-2 错误清单：关联类错误隐藏原始路径与错误码（只留在技术详情中），文档无效文案带可读原因', () => {
  const parts = read('src/app/metrics/parts.js');
  assert.ok(parts.includes("from './errorGuidance'"), 'parts.js 使用 errorGuidance');
  assert.ok(!/const guidanceOf = /.test(parts), 'parts.js 不再自带 guidanceOf');
  assert.ok(parts.includes('isLinkError(error)') && parts.includes('docReasonKeyOf('));
});

console.log(`\ntest-metrics-project-ui: ${count} passed`);
