// 元数据旁路文件（sidecar）：数据项目保存后，在工程文件旁写出 `<工程名>.metadata.json`，
// 供独立的指标库项目链接（文档形状见 ./format.js）。
// - 只处理 module 为 data 或缺失的项目；画图、业务、指标库项目跳过；
// - 先校验导出文档，无效（如旧项目字段 id 重复）则拒绝写出，避免产生损坏的旁路文件；
// - 原子写：同目录隐藏临时文件（点前缀，与 src/lib/json.js 一致）+ rename，失败时删除临时文件；
// - meta.projectFile 记录工程文件名；项目删除/改名移动时随之删除/迁移（removeModelSidecar / moveModelSidecar），
//   避免孤儿旁路文件被同名新项目沿用身份，或被指标库当作仍有效的模型同步；
// - fs 由调用方注入（fs.promises 风格：writeFile / rename / unlink / readFile），本模块不依赖 Node 内置模块；
// - 从不抛错：任何异常转成 {ok:false, error}；readSidecarProjectId 出错一律视为“无旁路文件”。
// 注：构建链不识别空值合并运算符，使用 == null 风格。

import {exportModelMetadata, validateMetadataDoc} from './format';

const SIDECAR_SUFFIX = '.metadata.json';
// 工程文件后缀固定为 `.pdma.json`（与 profile.projectSuffix 一致，此处不引入 profile 以保持纯逻辑）
const PROJECT_SUFFIX_RE = /\.pdma\.json$/;
const JSON_SUFFIX_RE = /\.json$/;
// 与保存路径一致：实体超过该数量时写紧凑 JSON（见 src/actions/core 的 entities.length > 1000）
const COMPACT_ENTITY_THRESHOLD = 1000;
// 从旁路文件沿用的项目 ID 须形如 ID（Math.uuid 输出为 36 位十六进制与 '-'）
const ADOPTABLE_ID_RE = /^[A-Za-z0-9_-]+$/;
const ADOPTABLE_ID_MAX = 64;

const isDataProject = (dataSource) => (dataSource.module || 'data') === 'data';

const isAdoptableProjectId = (value) =>
  typeof value === 'string' && value.length <= ADOPTABLE_ID_MAX && ADOPTABLE_ID_RE.test(value);

// 拆出目录前缀（含末尾分隔符）与文件名，兼容 POSIX 与 Windows 分隔符
const splitPath = (file) => {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return {dir: file.slice(0, index + 1), base: file.slice(index + 1)};
};

const isPath = value => typeof value === 'string' && value !== '';

// `/a/b/订单.pdma.json` → `/a/b/订单.metadata.json`；仅以 .json 结尾时去掉 .pdma.json 或 .json
export const sidecarPathFor = (projectPath) => {
  if (JSON_SUFFIX_RE.test(projectPath)) {
    const base = PROJECT_SUFFIX_RE.test(projectPath)
      ? projectPath.replace(PROJECT_SUFFIX_RE, '')
      : projectPath.replace(JSON_SUFFIX_RE, '');
    return `${base}${SIDECAR_SUFFIX}`;
  }
  return `${projectPath}${SIDECAR_SUFFIX}`;
};

const errorText = (error) => (error != null && error.message ? error.message : String(error));

// 旁路文件失败原因 → 可读原因键（文案在 metadata.sidecarReason.*）；无对应时返回 null（显示原始信息）
export const sidecarErrorReason = (error) => {
  const message = error == null ? '' : String(error);
  if (message === 'DUPLICATE_GID') return 'duplicateGid';
  if (message === 'METADATA_ID_REQUIRED') return 'metadataIdRequired';
  if (/\b(EACCES|EPERM)\b/.test(message)) return 'noPermission';
  return null;
};

const parseDoc = (raw) => {
  try {
    const doc = JSON.parse(String(raw).replace(/^\uFEFF/, ''));
    return doc != null && typeof doc === 'object' && doc.meta != null && typeof doc.meta === 'object'
      ? doc : null;
  } catch (error) {
    return null;
  }
};

// 旁路文件是否属于该工程文件：旧版旁路文件无 projectFile 时视为属于
// （X.json 与 X.pdma.json 映射到同一旁路文件，靠 projectFile 区分）
const belongsTo = (doc, projectPath) => {
  const file = doc == null ? null : doc.meta.projectFile;
  return file == null || file === splitPath(projectPath).base;
};

// 读取旁路文件原文；不存在或读失败返回 null
const readRaw = async (fs, file) => {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    return null;
  }
};

// 同目录点前缀临时文件 + rename；失败时删除临时文件后抛出
const atomicWrite = async (fs, target, text) => {
  const {dir, base} = splitPath(target);
  const tempPath = `${dir}.${base}.${Date.now()}-${Math.random().toString(36).slice(2, 10)}.tmp`;
  try {
    await fs.writeFile(tempPath, text, 'utf8');
    await fs.rename(tempPath, target);
  } catch (error) {
    if (typeof fs.unlink === 'function') {
      try {
        await fs.unlink(tempPath);
      } catch (ignore) {
        // 临时文件可能根本未创建
      }
    }
    throw error;
  }
};

const hasFs = (fs, methods) => fs != null && methods.every(name => typeof fs[name] === 'function');

// options: {fs, now}；now() 返回写入 meta.generatedAt 的时间串，缺省为当前 ISO 时间
export const writeModelSidecar = async (projectPath, dataSource, options) => {
  const opts = options == null ? {} : options;
  const fs = opts.fs;
  try {
    if (dataSource == null || typeof dataSource !== 'object') {
      return {ok: false, error: 'INVALID_PROJECT'};
    }
    if (!isDataProject(dataSource)) return {ok: true, skipped: true};
    if (!isPath(projectPath)) {
      return {ok: false, error: 'INVALID_PROJECT_PATH'};
    }
    if (!hasFs(fs, ['writeFile', 'rename'])) {
      return {ok: false, error: 'FS_UNAVAILABLE'};
    }
    const generatedAt = typeof opts.now === 'function' ? opts.now() : new Date().toISOString();
    const doc = exportModelMetadata(dataSource, {generatedAt, projectFile: splitPath(projectPath).base});
    const check = validateMetadataDoc(doc);
    if (!check.ok) return {ok: false, error: check.errors[0].code};

    const target = sidecarPathFor(projectPath);
    const compact = Array.isArray(dataSource.entities)
      && dataSource.entities.length > COMPACT_ENTITY_THRESHOLD;
    await atomicWrite(fs, target, compact ? JSON.stringify(doc) : JSON.stringify(doc, null, 2));
    return {ok: true, path: target};
  } catch (error) {
    return {ok: false, error: errorText(error)};
  }
};

// 读取工程旁已有旁路文件中的 meta.projectId（用于恢复旧版本/备份后沿用原项目身份）。
// 文件不存在、读失败、JSON 损坏、projectId 不形如 ID（≤64 位、仅字母数字 _ -）
// 或旁路文件属于另一个工程文件（meta.projectFile 不符）时返回 null，从不抛错。
export const readSidecarProjectId = async (projectPath, options) => {
  try {
    const fs = options == null ? null : options.fs;
    if (!isPath(projectPath) || !hasFs(fs, ['readFile'])) return null;
    const raw = await readRaw(fs, sidecarPathFor(projectPath));
    const doc = raw == null ? null : parseDoc(raw);
    if (doc == null || !belongsTo(doc, projectPath)) return null;
    return isAdoptableProjectId(doc.meta.projectId) ? doc.meta.projectId : null;
  } catch (error) {
    return null;
  }
};

// 项目删除时删除其旁路文件。不存在视为成功；属于其他工程文件时保留；损坏的一并删除。
export const removeModelSidecar = async (projectPath, options) => {
  const fs = options == null ? null : options.fs;
  try {
    if (!isPath(projectPath)) return {ok: false, error: 'INVALID_PROJECT_PATH'};
    if (!hasFs(fs, ['readFile', 'unlink'])) return {ok: false, error: 'FS_UNAVAILABLE'};
    const target = sidecarPathFor(projectPath);
    const raw = await readRaw(fs, target);
    if (raw == null) return {ok: true, skipped: true};
    const doc = parseDoc(raw);
    if (doc != null && !belongsTo(doc, projectPath)) return {ok: true, skipped: true};
    await fs.unlink(target);
    return {ok: true, path: target};
  } catch (error) {
    return {ok: false, error: errorText(error)};
  }
};

// 项目改名/移动后迁移旁路文件：更新 meta.projectFile（及可选 projectName）写到新工程旁，再删旧文件。
// objects/relations/contentHash 不变。旧文件损坏或新文件写失败时只删除旧文件（下次保存重新生成），
// 不留孤儿。options: {fs, projectName}
export const moveModelSidecar = async (oldProjectPath, newProjectPath, options) => {
  const opts = options == null ? {} : options;
  const fs = opts.fs;
  let from = null;
  try {
    if (!isPath(oldProjectPath) || !isPath(newProjectPath)) {
      return {ok: false, error: 'INVALID_PROJECT_PATH'};
    }
    if (!hasFs(fs, ['readFile', 'writeFile', 'rename', 'unlink'])) {
      return {ok: false, error: 'FS_UNAVAILABLE'};
    }
    const source = sidecarPathFor(oldProjectPath);
    const target = sidecarPathFor(newProjectPath);
    if (source === target) return {ok: true, skipped: true};
    const raw = await readRaw(fs, source);
    if (raw == null) return {ok: true, skipped: true};
    const doc = parseDoc(raw);
    if (doc != null && !belongsTo(doc, oldProjectPath)) return {ok: true, skipped: true};
    from = source;
    if (doc == null) {
      await fs.unlink(source);
      return {ok: true, skipped: true};
    }
    doc.meta.projectFile = splitPath(newProjectPath).base;
    if (opts.projectName != null) doc.meta.projectName = String(opts.projectName);
    const compact = String(raw).indexOf('\n') === -1;
    await atomicWrite(fs, target, compact ? JSON.stringify(doc) : JSON.stringify(doc, null, 2));
    await fs.unlink(source);
    return {ok: true, path: target};
  } catch (error) {
    if (from != null) {
      try {
        await fs.unlink(from);
      } catch (ignore) {
        // 旧文件已不存在或无法删除：不影响主流程
      }
    }
    return {ok: false, error: errorText(error)};
  }
};
