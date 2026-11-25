// 指标页错误 → 业务化引导（纯映射，无 React / 文件系统依赖，便于单测）。
// - 通用：只读 / 状态冲突 / 其余校验类（“先发布所需版本”等）；
// - 模型来源（Task F 终审 M-2）：关联文件缺失/损坏/选错、身份不符、重复/冲突/自关联/关联不存在，
//   以及元数据文档校验失败（metric.error.modelDocInvalid，校验码如 DUPLICATE_GID），
//   给出关联专用的下一步，不再提示“先发布所需版本”；这类错误在错误清单里不直出原始路径/错误码
//   （路径如 file、doc.meta 不对应任何表单控件，错误码留在技术详情中）。
// 约定同 src/lib/metrics：不使用空值合并运算符，== null 风格。

export const MODEL_DOC_INVALID_KEY = 'metric.error.modelDocInvalid';

const LINK_NEXT_KEYS = {
  LINK_FILE_MISSING: 'metrics.err.nextLinkRelocate',
  LINK_IDENTITY_MISMATCH: 'metrics.err.nextLinkRelocate',
  LINK_FILE_INVALID: 'metrics.err.nextLinkResave',
  LINK_FILE_NOT_SIDECAR: 'metrics.err.nextLinkPick',
  MODEL_SELF_LINK: 'metrics.err.nextLinkPick',
  MODEL_ALREADY_LINKED: 'metrics.err.nextLinkExisting',
  MODEL_ID_CONFLICT: 'metrics.err.nextLinkConflict',
  MODEL_LINK_NOT_FOUND: 'metrics.err.nextLinkNotFound',
};
export const LINK_ERROR_CODES = Object.keys(LINK_NEXT_KEYS);

// 元数据文档校验码（src/lib/metadata/format.js validateMetadataDoc）→ 可读原因文案键
const DOC_REASON_KEYS = {
  INVALID_DOC: 'metrics.err.docReason.invalidDoc',
  UNSUPPORTED_FORMAT_VERSION: 'metrics.err.docReason.unsupportedVersion',
  INVALID_GID: 'metrics.err.docReason.invalidGid',
  DUPLICATE_GID: 'metrics.err.docReason.duplicateGid',
  FOREIGN_GID: 'metrics.err.docReason.foreignGid',
  OBJECT_ID_MISMATCH: 'metrics.err.docReason.objectIdMismatch',
  INVALID_LAYER: 'metrics.err.docReason.invalidLayer',
  INVALID_PARENT: 'metrics.err.docReason.invalidParent',
  INVALID_RELATION_TYPE: 'metrics.err.docReason.invalidRelationType',
  DANGLING_RELATION: 'metrics.err.docReason.danglingRelation',
};
export const docReasonKeyOf = code => DOC_REASON_KEYS[code] || 'metrics.err.docReason.unknown';

const ERROR_GUIDANCE_STATE = ['REVISION_CONFLICT', 'ACTIVE_DRAFT_EXISTS', 'IMMUTABLE_PUBLISHED',
  'DUPLICATE_CODE', 'DUPLICATE_ID', 'SCHEMA_VERSION_UNSUPPORTED', 'STORE_CORRUPT'];

const asError = error => (error != null && typeof error === 'object' ? error : {code: error});

// 模型来源类错误：关联错误码，或元数据文档校验失败
export const isLinkError = (error) => {
  if (error == null) return false;
  const item = asError(error);
  return item.messageKey === MODEL_DOC_INVALID_KEY || LINK_NEXT_KEYS[item.code] != null;
};

// error（{code, messageKey}）或错误码 → {impactKey, nextKey}
export const guidanceOf = (error) => {
  const item = asError(error);
  const code = item.code;
  if (item.messageKey === MODEL_DOC_INVALID_KEY) {
    return {impactKey: 'metrics.err.impactLink', nextKey: 'metrics.err.nextLinkResave'};
  }
  if (code != null && LINK_NEXT_KEYS[code] != null) {
    return {impactKey: 'metrics.err.impactLink', nextKey: LINK_NEXT_KEYS[code]};
  }
  if (code === 'READ_ONLY') {
    return {impactKey: 'metrics.err.impactReadonly', nextKey: 'metrics.err.nextReadonly'};
  }
  if (code && ERROR_GUIDANCE_STATE.indexOf(code) >= 0) {
    return {impactKey: 'metrics.err.impactState', nextKey: 'metrics.err.nextState'};
  }
  return {impactKey: 'metrics.err.impactValidation', nextKey: 'metrics.err.nextValidation'};
};
