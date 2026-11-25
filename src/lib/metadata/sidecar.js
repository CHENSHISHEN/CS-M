// 元数据旁路文件（sidecar）：数据项目保存后，在工程文件旁写出 `<工程名>.metadata.json`，
// 供独立的指标库项目链接（文档形状见 ./format.js）。
// - 只处理 module 为 data 或缺失的项目；画图、业务、指标库项目跳过；
// - 先校验导出文档，无效（如旧项目字段 id 重复）则拒绝写出，避免产生损坏的旁路文件；
// - 原子写：同目录临时文件 + rename，失败时删除临时文件；
// - fs 由调用方注入（fs.promises 风格：writeFile / rename / unlink），本模块不依赖 Node 内置模块；
// - 从不抛错：任何异常转成 {ok:false, error}。
// 注：构建链不识别 ??，使用 == null 风格。

import {exportModelMetadata, validateMetadataDoc} from './format';

const SIDECAR_SUFFIX = '.metadata.json';
// 工程文件后缀固定为 `.pdma.json`（与 profile.projectSuffix 一致，此处不引入 profile 以保持纯逻辑）
const PROJECT_SUFFIX_RE = /\.pdma\.json$/;
const JSON_SUFFIX_RE = /\.json$/;

const isDataProject = (dataSource) => (dataSource.module || 'data') === 'data';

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
    // 临时文件与目标同目录，保证 rename 不跨设备
    tempPath = `${target}.${Date.now()}-${Math.random().toString(36).slice(2, 10)}.tmp`;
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
