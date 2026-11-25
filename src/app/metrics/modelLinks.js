// 指标库“模型来源”（Task F.2）：纯函数层，无 React、无文件系统依赖（读文件/判存在由宿主注入）。
// - 关联路径：ModelLink.path 存为相对指标库文件的路径（统一 '/' 分隔；跨盘符/UNC 根不同时存绝对路径），
//   resolveLinkPath 按指标库文件所在目录还原绝对路径（POSIX 与 Windows 均可）；
// - 读取旁路文件：任何读失败 → LINK_FILE_MISSING，JSON 解析失败 → LINK_FILE_INVALID，project 引用不变；
// - 指标库工作台的命令执行器：getSource 总取最新项目的模型视图，写回经 mergeMetricsView，
//   避免旧视图上的命令覆盖同步刚写入的失效标记。
// 约定同 src/lib/metrics：不使用空值合并运算符，== null 风格。

import {
  buildMetricsModelView, mergeMetricsView, linkModel, syncModel, relinkModel, unlinkModel,
  METRICS_PROJECT_MODULE,
} from '../../lib/metric_platform';
import {resolveLinkPath, relativeLinkPath} from '../../lib/metrics/linkPath';

export {resolveLinkPath, relativeLinkPath, rebaseModelLinks} from '../../lib/metrics/linkPath';

export const isMetricsLibrary = dataSource =>
  dataSource != null && dataSource.module === METRICS_PROJECT_MODULE;

// ---- 读取元数据旁路文件 ----
const isText = value => typeof value === 'string' && value !== '';
const SIDECAR_SUFFIX = /\.metadata\.json$/i;
const FILE_MESSAGE_KEYS = {
  LINK_FILE_MISSING: 'metrics.links.fileMissing',
  LINK_FILE_INVALID: 'metrics.links.fileInvalid',
  LINK_FILE_NOT_SIDECAR: 'metrics.links.notSidecar',
};
const fileError = (code, file) => ({
  code,
  path: 'file',
  messageKey: FILE_MESSAGE_KEYS[code],
  message: `metadata file ${code}: ${file}`,
  params: {file: file == null ? '' : file},
});
const emptyReport = () => ({removed: [], changed: []});
const fileFailure = (project, code, file) => ({
  ok: false, code, project, errors: [fileError(code, file)], report: emptyReport(),
});

export const readSidecarDoc = (readFile, filePath) => {
  let text;
  try {
    text = readFile(filePath);
  } catch (error) {
    return {ok: false, code: 'LINK_FILE_MISSING'};
  }
  if (text == null) return {ok: false, code: 'LINK_FILE_MISSING'};
  try {
    return {ok: true, doc: JSON.parse(String(text).replace(/^\uFEFF/, ''))};
  } catch (error) {
    return {ok: false, code: 'LINK_FILE_INVALID'};
  }
};

// 选中的旁路文件 → {ok, doc, filePath, dataProjectPath, dataProjectMissing}：
// 数据项目文件（meta.projectFile）不在旁路文件旁时 dataProjectMissing=true（仍允许关联，由界面提示）
export const prepareSidecar = (filePath, host) => {
  if (!isText(filePath) || !SIDECAR_SUFFIX.test(filePath)) {
    return {ok: false, code: 'LINK_FILE_NOT_SIDECAR', errors: [fileError('LINK_FILE_NOT_SIDECAR', filePath)]};
  }
  const read = readSidecarDoc(host.readFile, filePath);
  if (!read.ok) return {ok: false, code: read.code, errors: [fileError(read.code, filePath)]};
  const meta = read.doc != null && typeof read.doc === 'object' && read.doc.meta != null
    && typeof read.doc.meta === 'object' ? read.doc.meta : {};
  const dataProjectPath = isText(meta.projectFile)
    ? resolveLinkPath(filePath, meta.projectFile) : null;
  let dataProjectMissing = false;
  if (dataProjectPath != null) {
    try {
      dataProjectMissing = !host.fileExists(dataProjectPath);
    } catch (error) {
      dataProjectMissing = true;
    }
  }
  return {ok: true, doc: read.doc, filePath, dataProjectPath, dataProjectMissing};
};

const firstCode = errors => (errors && errors.length ? errors[0].code : null);
const withProject = (project, result) => ({
  ...result,
  code: result.ok ? null : firstCode(result.errors),
  project: result.ok ? result.project : project,
});

export const applyLink = (project, prepared, options) => {
  const opts = options == null ? {} : options;
  return withProject(project, linkModel(project, prepared.doc,
    relativeLinkPath(opts.projectPath, prepared.filePath), {now: opts.now}));
};

export const applyRelink = (project, projectId, prepared, options) => {
  const opts = options == null ? {} : options;
  return withProject(project, relinkModel(project, projectId, prepared.doc,
    relativeLinkPath(opts.projectPath, prepared.filePath), {now: opts.now}));
};

const linkOf = (project, projectId) => (project != null && Array.isArray(project.modelLinks)
  ? project.modelLinks.filter(link => link != null && link.projectId === projectId)[0] : null);

// 同步：按关联路径读取旁路文件；读不到或解析失败时 project 引用不变（快照与绑定不动）
export const syncLinkFromFile = (project, projectId, options) => {
  const opts = options == null ? {} : options;
  const link = linkOf(project, projectId);
  if (link == null) {
    return withProject(project, syncModel(project, projectId, null, {now: opts.now}));
  }
  const file = resolveLinkPath(opts.projectPath, link.path);
  if (file == null) return fileFailure(project, 'LINK_FILE_MISSING', link.path);
  const read = readSidecarDoc(opts.readFile, file);
  if (!read.ok) return fileFailure(project, read.code, file);
  return withProject(project, syncModel(project, projectId, read.doc, {now: opts.now}));
};

// 取消关联：unlinkModel 返回同一引用（未关联 / 指标存储不可写）时 ok:false
export const unlinkLink = (project, projectId, options) => {
  const opts = options == null ? {} : options;
  const next = unlinkModel(project, projectId, {now: opts.now});
  return {ok: next !== project, project: next};
};

// 从指标库“打开模型”：按快照里的 objectId 找到模型所在的数据项目（只给名称与路径，不跳转）
export const modelOfObject = (project, objectId) => {
  if (project == null || !Array.isArray(project.modelLinks)) return null;
  const hit = project.modelLinks.filter(link => link != null && link.snapshot != null
    && Array.isArray(link.snapshot.objects)
    && link.snapshot.objects.some(object => object != null && object.objectId === objectId))[0];
  if (hit == null) return null;
  return {projectId: hit.projectId, projectName: hit.projectName, path: hit.path};
};

// ---- 指标库工作台命令执行器 ----
// getSource 总是基于 getProject() 的最新项目构建（同一项目引用复用同一视图）；
// updateDataSource 只把视图里的 metricPlatform 合并回最新项目，未变化不写。
export const createMetricsLibraryRunner = ({getProject, updateProject}) => {
  let lastProject;
  let lastView = null;
  const viewOf = (project) => {
    if (project !== lastProject || lastView == null) {
      lastProject = project;
      lastView = buildMetricsModelView(project);
    }
    return lastView;
  };
  return {
    viewOf,
    getSource: () => viewOf(getProject()),
    updateDataSource: (nextView) => {
      const current = getProject();
      const next = mergeMetricsView(current, nextView);
      if (next !== current) updateProject(next);
      return next;
    },
  };
};
