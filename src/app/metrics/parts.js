import React from 'react';
import {FormatMessage} from 'components';
import {KIND_KEYS, STATUS_KEYS} from './commands';
import {guidanceOf, isLinkError, docReasonKeyOf, MODEL_DOC_INVALID_KEY} from './errorGuidance';

// 指标平台 M2：页面级共享渲染助手（纯渲染函数，无 hooks——直接调用渲染，
// 与组件写法在真实 React 下等价，同时便于无渲染器的合成测试逐层执行）。

// M1 结构化错误 → 本地化文案（messageKey + params），附定位 path。
// 模型来源类错误（isLinkError）的 path（file、doc.meta 等）不对应表单控件，不直出；
// 元数据文档校验失败把校验码换成可读原因（{reason}）
export const renderMetricErrorText = (error) => {
  if (error == null) return null;
  const params = error.messageKey === MODEL_DOC_INVALID_KEY
    ? {...(error.params || {}), reason: FormatMessage.string({id: docReasonKeyOf(error.code)})}
    : error.params;
  return <span className='chiner-metrics-err-text'>
    <FormatMessage id={error.messageKey || 'metric.error.invalidValue'} data={params}/>
    {error.path && !isLinkError(error) ? <code className='chiner-metrics-err-path'>{error.path}</code> : null}
  </span>;
};

// M5B 错误业务化：按错误码类别给出“业务影响 + 下一步”摘要（真实失败不被隐藏，
// 不伪造成功）；错误码 / 开发期 message 留在可展开技术详情中。映射见 ./errorGuidance

// 错误清单：点击项滚动并聚焦到对应表单控件（data-error-path 与 M1 path 对齐）
export const renderErrorList = ({errors, onLocate, testId}) => {
  if (!errors || !errors.length) return null;
  return <ul className='chiner-metrics-errors' data-testid={testId || 'metrics-error-list'}>
    {errors.map((error, index) => {
      const guidance = guidanceOf(error);
      const linkError = isLinkError(error);
      return <li
        key={`${error.code}-${error.path}-${index}`}
        className='chiner-metrics-errors-item'
      >
        <button
          type='button'
          onClick={() => {
            if (!error.path || !onLocate) return;
            const target = onLocate(error.path);
            if (target && target.focus && target.scrollIntoView) {
              target.scrollIntoView({block: 'center'});
              target.focus();
            }
          }}
        >
          {linkError ? null : <span className='chiner-metrics-errors-code'>{error.code}</span>}
          {renderMetricErrorText(error)}
          <span className='chiner-metrics-errors-guide' data-testid='metrics-error-guide'>
            <FormatMessage id={guidance.impactKey}/>
            <FormatMessage id={guidance.nextKey}/>
          </span>
        </button>
        {error.message ? <details className='chiner-metrics-errors-tech'
          data-testid='metrics-error-tech'>
          <summary><FormatMessage id='metrics.err.techTitle'/></summary>
          <span className='chiner-metrics-errors-code'>{error.code}</span>
          <code className='chiner-metrics-err-path'>{error.message}</code>
        </details> : null}
      </li>;
    })}
  </ul>;
};

export const renderKindBadge = kind => <span
  className={`chiner-metrics-tag chiner-metrics-tag-kind-${kind}`}
  data-testid={`metrics-kind-${kind}`}>
  <FormatMessage id={KIND_KEYS[kind] || 'metrics.kind.atomic'}/>
</span>;

export const renderScopeBadge = scope => {
  const isDept = scope && scope.kind === 'department';
  return <span
    className={`chiner-metrics-tag ${isDept ? 'chiner-metrics-tag-dept' : 'chiner-metrics-tag-public'}`}>
    {isDept
      ? <FormatMessage id='metrics.scope.departmentNamed' data={{dept: scope.departmentId}}/>
      : <FormatMessage id='metrics.scope.public'/>}
  </span>;
};

export const renderStatusBadge = status => <span
  className={`chiner-metrics-tag chiner-metrics-tag-status-${status}`}>
  <FormatMessage id={STATUS_KEYS[status] || 'metrics.status.draft'}/>
</span>;

// 表单字段行：label + 控件插槽 + 校验定位锚点（data-error-path 对齐 M1 错误 path）
export const renderFieldRow = ({labelKey, errorPath, hint, span, children}) => <div
  className={`chiner-metrics-field${span ? ' chiner-metrics-field-span' : ''}`}
  data-error-path={errorPath}>
  <label className='chiner-metrics-field-label'>
    <FormatMessage id={labelKey}/>
  </label>
  <div className='chiner-metrics-field-control'>{children}</div>
  {hint ? <p className='chiner-metrics-field-hint'><FormatMessage id={hint}/></p> : null}
</div>;

// 绑定状态 / 角色标签（关联页与血缘页共用；原在模型侧“指标关联”面板，决定 P2 移除该面板后迁到此处）
const BINDING_ROLE_KEYS = {
  COMPUTES_FROM: 'metrics.binding.role.computesFrom',
  MATERIALIZES_INTO: 'metrics.binding.role.materializesInto',
  CONSUMED_BY: 'metrics.binding.role.consumedBy',
  SEMANTIC_MATCH: 'metrics.binding.role.semanticMatch',
};

const BINDING_STATE_KEYS = {
  suggested: 'metrics.binding.state.suggested',
  confirmed: 'metrics.binding.state.confirmed',
  unresolved: 'metrics.binding.state.unresolved',
  released: 'metrics.binding.state.released',
};

export const renderBindingStateTag = state => <span
  className={`chiner-metrics-tag chiner-metrics-binding-state-${state}`}
  data-testid={`metrics-binding-state-${state}`}>
  <FormatMessage id={BINDING_STATE_KEYS[state] || 'metrics.binding.state.suggested'}/>
</span>;

export const renderRoleTag = role => <span
  className={`chiner-metrics-tag chiner-metrics-binding-role-${role}`}
  data-testid={`metrics-binding-role-${role}`}>
  <FormatMessage id={BINDING_ROLE_KEYS[role] || BINDING_ROLE_KEYS.COMPUTES_FROM}/>
</span>;
