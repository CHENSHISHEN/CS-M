// 元数据层（纯逻辑）：全局 ID 与项目 metadataId。
// 全局 ID 格式：`${type}:${projectId}:${objectId}`，三段均为非空且不含 ':' 的字符串。
// 项目 metadataId 由调用方注入的 newId() 生成（生产用 src/lib/Math.js 的 Math.uuid），本模块不依赖 Math.js。
// 注：构建链不识别空值合并运算符，使用 == null 风格。

const SEPARATOR = ':';

const isValidSegment = (value) =>
  typeof value === 'string' && value !== '' && value.indexOf(SEPARATOR) === -1;

export const makeGlobalId = (type, projectId, objectId) => {
  const segments = {type, projectId, objectId};
  Object.keys(segments).forEach((name) => {
    if (!isValidSegment(segments[name])) {
      throw new Error(`makeGlobalId: ${name} 必须是非空且不含 ':' 的字符串`);
    }
  });
  return `${type}${SEPARATOR}${projectId}${SEPARATOR}${objectId}`;
};

// 格式不符（非字符串、段数不为 3、任一段为空）返回 null
export const parseGlobalId = (gid) => {
  if (typeof gid !== 'string' || gid === '') return null;
  const parts = gid.split(SEPARATOR);
  if (parts.length !== 3 || parts.some((part) => part === '')) return null;
  return {type: parts[0], projectId: parts[1], objectId: parts[2]};
};

// 已有非空字符串 metadataId：原样返回（引用相等、created:false）；
// 否则返回浅拷贝并补上 metadataId，从不修改入参。
export const ensureProjectMetadataId = (dataSource, newId) => {
  const current = dataSource == null ? null : dataSource.metadataId;
  if (typeof current === 'string' && current !== '') {
    return {dataSource, created: false};
  }
  return {dataSource: {...dataSource, metadataId: newId()}, created: true};
};
