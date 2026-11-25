// 元数据旁路文件（sidecar）：数据项目保存后，在工程文件旁写出 `<工程名>.metadata.json`，
// 供独立的指标库项目链接（文档形状见 ./format.js）。
// - 只处理 module 为 data 或缺失的项目；画图、业务、指标库项目跳过；
// - 先校验导出文档，无效（如旧项目字段 id 重复）则拒绝写出，避免产生损坏的旁路文件；
// - 原子写：同目录隐藏临时文件（点前缀，与 src/lib/json.js 一致）+ rename，失败时删除临时文件；
// - fs 由调用方注入（fs.promises 风格：writeFile / rename / unlink / readFile），本模块不依赖 Node 内置模块；
// - 从不抛错：任何异常转成 {ok:false, error}；readSidecarProjectId 出错一律视为“无旁路文件”。
// 注：构建链不识别空值合并运算符，使用 == null 风格。

import {exportModelMetadata, validateMetadataDoc} from './format';

const SIDECAR_SUFFIX = '.metadata.json';
// 工程文件后缀固定为 `.pdma.json`（与 profile.projectSuffix 一致，此处不引入 profile 以保持纯逻辑）
const PROJECT_SUFFIX_RE = /\.pdma\.json$/;
const JSON_SUFFIX_RE = /\.json$/;

const isDataProject = (dataSource) => (dataSource.module || 'data') === 'data';

// 可用作全局 ID 段的项目 ID：非空且不含 ':'（与 exportModelMetadata 的 metadataId 校验一致）
const isUsableProjectId = (value) =>
  typeof value === 'string' && value !== '' && value.indexOf(':') === -1;

// 拆出目录前缀（含末尾分隔符）与文件名，兼容 POSIX 与 Windows 分隔符
const splitPath = (file) => {
  const index = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return {dir: file.slice(0, index + 1), base: file.slice(index + 1)};
};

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

// options: {fs, now}；now() 返回写入 meta.generatedAt 的时间串，缺省为当前 ISO 时间
export const writeModelSidecar = async (projectPath, dataSource, options) => {
  const opts = options == null ? {} : options;
  const fs = opts.fs;
  let tempPath = null;
  try {
    if (dataSource == null || typeof dataSource !== 'object') {
      return {ok: false, error: 'INVALID_PROJECT'};
    }
    if (!isDataProject(dataSource)) return {ok: true, skipped: true};
    if (typeof projectPath !== 'string' || projectPath === '') {
      return {ok: false, error: 'INVALID_PROJECT_PATH'};
    }
    if (fs == null || typeof fs.writeFile !== 'function' || typeof fs.rename !== 'function') {
      return {ok: false, error: 'FS_UNAVAILABLE'};
    }
    const generatedAt = typeof opts.now === 'function' ? opts.now() : new Date().toISOString();
    const doc = exportModelMetadata(dataSource, {generatedAt});
    const check = validateMetadataDoc(doc);
    if (!check.ok) return {ok: false, error: check.errors[0].code};

    const target = sidecarPathFor(projectPath);
    // 临时文件与目标同目录（保证 rename 不跨设备），点前缀隐藏，崩溃残留时不显眼
    const {dir, base} = splitPath(target);
    tempPath = `${dir}.${base}.${Date.now()}-${Math.random().toString(36).slice(2, 10)}.tmp`;
    await fs.writeFile(tempPath, JSON.stringify(doc, null, 2), 'utf8');
    await fs.rename(tempPath, target);
    tempPath = null;
    return {ok: true, path: target};
  } catch (error) {
    if (tempPath != null && fs != null && typeof fs.unlink === 'function') {
      try {
        await fs.unlink(tempPath);
      } catch (ignore) {
        // 临时文件可能根本未创建
      }
    }
    return {ok: false, error: errorText(error)};
  }
};

// 读取工程旁已有旁路文件中的 meta.projectId（用于恢复旧版本/备份后沿用原项目身份）。
// 文件不存在、读失败、JSON 损坏或 projectId 不可用时返回 null，从不抛错。
export const readSidecarProjectId = async (projectPath, options) => {
  try {
    const fs = options == null ? null : options.fs;
    if (typeof projectPath !== 'string' || projectPath === '') return null;
    if (fs == null || typeof fs.readFile !== 'function') return null;
    const raw = await fs.readFile(sidecarPathFor(projectPath), 'utf8');
    const doc = JSON.parse(String(raw).replace(/^\uFEFF/, ''));
    const projectId = doc == null || doc.meta == null ? null : doc.meta.projectId;
    return isUsableProjectId(projectId) ? projectId : null;
  } catch (error) {
    return null;
  }
};
