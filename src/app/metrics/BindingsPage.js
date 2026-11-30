import React, {useEffect, useMemo, useRef, useState} from 'react';
import {FormatMessage, Message, Modal} from 'components';
import {metricApi, runMetricCommand} from './commands';
import {renderKindBadge, renderBindingStateTag, renderRoleTag, renderErrorList} from './parts';
import {
  availableRoles, bindingActionsOf, buildBindingPayload, emptyBindingForm, modelTargetOptions,
  releaseImpactOf, targetRevisionOptions, conceptOptions, listConceptBindings,
  listReleasedRevisionBindings, CONCEPT_TARGET_COLLECTIONS,
} from './bindingForm';

// 指标平台 M4B：模型关联页（替换 M2 的 PendingPage）。
// - 目录按业务概念 → 具体定义版本展开；选中版本展示真实关联分组
//   （getMetricModels：直接来源/间接来源/物化输出/使用引用/语义映射），
//   同一指标跨多个模型只展示这一份定义与版本，不复制定义、不复制计数；
// - 提供真实 importDiagnostics 处理结果入口：重命名/映射（CODE_RENAMED /
//   ID_REASSIGNED 的 from→to）、冲突（UNKNOWN_KEY_CONFLICT 的 key 与来源值）、
//   未随导入与失效原因（ENDPOINT_UNRESOLVED / UNKNOWN_SCHEMA 的明细）；
//   诊断只来自 profile.metricPlatform.importDiagnostics 真实存储，无诊断即空态；
// - 端点精确打开：onOpenModel({collection, objectId, fieldDefKey}) 由宿主定位到
//   模型编辑器与字段；端点不在场时保留历史端点快照展示并说明原因。
// - G.3（裁定 R-G1-1）：指标库项目（manageBindings）内新建模型关联，并按状态确认/重连/解除；
//   表单规则见 ./bindingForm（沿用已移除的模型侧面板），写入一律经工作台 commandRunner
//   （最新项目的模型视图 + mergeMetricsView 写回）；只读模式隐藏全部写操作；
//   快照中已找不到的端点只显示“端点不在场”，不可确认/重连。
// - R-G3-2：新建表单可选“业务概念”目标（仅语义映射、逻辑/概念层）；业务概念级关联（无具体版本）
//   不在版本目录里，单列“业务概念级语义关联”分区，同样可确认/重连/解除；
//   版本详情与概念分区都可“查看已解除关联”（released 历史可查）。
// 与 src/lib/metrics 约定一致：不使用 ?? / ?.

const DIAG_KEYS = {
  METRIC_IMPORT_CODE_RENAMED: 'metrics.binding.diag.codeRenamed',
  METRIC_IMPORT_ID_REASSIGNED: 'metrics.binding.diag.idReassigned',
  METRIC_IMPORT_ENDPOINT_UNRESOLVED: 'metrics.binding.diag.endpointUnresolved',
  METRIC_IMPORT_UNKNOWN_KEY_CONFLICT: 'metrics.binding.diag.unknownKeyConflict',
  METRIC_IMPORT_NAMESPACE_ADOPTED: 'metrics.binding.diag.namespaceAdopted',
  METRIC_IMPORT_UNKNOWN_SCHEMA: 'metrics.binding.diag.unknownSchema',
  METRIC_IMPORT_HASH_MISMATCH: 'metrics.binding.diag.hashMismatch',
};

const COLLECTION_LAYER_KEYS = {
  entities: 'metrics.model.physical',
  logicEntities: 'metrics.model.logical',
  conceptEntities: 'metrics.model.conceptual',
};

const GROUP_DEFS = [
  {key: 'sources', titleKey: 'metrics.binding.group.sources', testId: 'metrics-models-sources'},
  {key: 'indirectSources', titleKey: 'metrics.binding.group.indirectSources',
    testId: 'metrics-models-indirect'},
  {key: 'materializations', titleKey: 'metrics.binding.group.materializations',
    testId: 'metrics-models-materializations'},
  {key: 'consumers', titleKey: 'metrics.binding.group.consumers', testId: 'metrics-models-consumers'},
  {key: 'semantic', titleKey: 'metrics.binding.group.semantic', testId: 'metrics-models-semantic'},
];

const ROLE_OPTION_KEYS = {
  COMPUTES_FROM: 'metrics.binding.role.computesFrom',
  MATERIALIZES_INTO: 'metrics.binding.role.materializesInto',
  CONSUMED_BY: 'metrics.binding.role.consumedBy',
  SEMANTIC_MATCH: 'metrics.binding.role.semanticMatch',
};
const DIRECTION_KEYS = {
  COMPUTES_FROM: 'metrics.binding.dir.computesFrom',
  MATERIALIZES_INTO: 'metrics.binding.dir.materializesInto',
  CONSUMED_BY: 'metrics.binding.dir.consumedBy',
  SEMANTIC_MATCH: 'metrics.binding.dir.semanticMatch',
};
const targetKeyOf = (collection, objectId) => (objectId ? `${collection}:${objectId}` : '');

const layerName = (source, ref, endpoint) => {
  if (endpoint && endpoint.object) return endpoint.object.defName
    || endpoint.object.defKey || ref.objectId;
  return ref.objectName || ref.objectKey || ref.objectId;
};

const BindingsPage = ({source, commandRunner, onOpenDefinition, onOpenLineage, onOpenModel, readOnly,
                        focus, manageBindings, onDirtyChange}) => {
  const [selected, setSelected] = useState(null); // {definitionId, revisionId}
  const [nonce, setNonce] = useState(0);
  // focus 定位请求只消费一次：未消费时优先定位目标；用户手动选择版本后以本地
  // 选择为准（不再被老 focus 覆盖）；新的 nonce 仍可再次定位。
  const [consumedNonce, setConsumedNonce] = useState(null);

  const store = useMemo(() => metricApi.readMetricPlatform(source), [source, nonce]);
  const concepts = store.concepts || [];
  const definitions = store.definitions || [];
  const revisions = store.revisions || [];
  const diagnostics = store.importDiagnostics || [];

  // 目录树：业务概念 → 定义 → 已发布版本（真实存储；未归属概念单独成组）
  const tree = useMemo(() => {
    const defsByConcept = {};
    const loose = [];
    definitions.forEach((definition) => {
      if (definition.conceptId
        && concepts.some(concept => concept.id === definition.conceptId)) {
        (defsByConcept[definition.conceptId] = defsByConcept[definition.conceptId] || [])
          .push(definition);
      } else {
        loose.push(definition);
      }
    });
    const publishedOf = (definitionId) => revisions
      .filter(revision => revision.definitionId === definitionId
        && revision.status === 'published');
    const conceptNodes = concepts
      .filter(concept => (defsByConcept[concept.id] || []).length > 0)
      .map(concept => ({
        key: concept.id,
        domain: concept.domain,
        name: concept.name,
        definitions: (defsByConcept[concept.id] || []).map(definition => ({
          definition,
          versions: publishedOf(definition.id),
        })),
      }));
    const looseNode = loose.length ? {
      key: '__none__',
      domain: null,
      name: null,
      definitions: loose.map(definition => ({
        definition,
        versions: publishedOf(definition.id),
      })),
    } : null;
    return conceptNodes.concat(looseNode ? [looseNode] : []);
  }, [definitions, revisions, concepts]);

  // focus（从模型编辑器“查看血缘”进入）：定位到具体定义版本（nonce 只消费一次）
  const effectiveSelected = useMemo(() => {
    if (focus && focus.nonce && focus.definitionId && focus.nonce !== consumedNonce) {
      const definition = definitions.filter(d => d.id === focus.definitionId)[0];
      if (!definition) return selected;
      let revisionId = focus.revisionId;
      if (revisionId == null) {
        const published = revisions.filter(r => r.definitionId === definition.id
          && r.status === 'published');
        revisionId = published.length ? published[published.length - 1].id : null;
      }
      return revisionId == null ? null : {definitionId: definition.id, revisionId};
    }
    return selected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus && focus.nonce, focus && focus.definitionId, focus && focus.revisionId,
    consumedNonce, definitions, revisions, selected]);

  const revision = effectiveSelected
    ? revisions.filter(r => r.id === effectiveSelected.revisionId)[0] : null;
  const definition = effectiveSelected
    ? definitions.filter(d => d.id === effectiveSelected.definitionId)[0] : null;

  const metricModels = useMemo(() => {
    if (revision == null) return null;
    return metricApi.getMetricModels(source, revision.id, {includeReleased: false});
  }, [source, revision, nonce]);

  // M4B 定义声明来源投影（只读）：目标版本及依赖闭包内原子的 spec.source 端点；
  // 已被同端点生效绑定覆盖的去掉（绑定优先，不重复计数），不计入 direct/transitive
  const declared = useMemo(() => {
    if (revision == null) return [];
    const all = metricApi.getDeclaredSpecSources(source, revision.id);
    const bindings = (store.bindings || []);
    return all.filter(entry => !metricApi.declaredCoveredByBinding(source, entry, bindings));
  }, [source, revision, store, nonce]);

  const bindingCount = (store.bindings || [])
    .filter(binding => binding.state !== 'released').length;

  // ---- G.3 新建 / 管理模型关联（仅指标库项目，非只读） ----
  const writable = !!manageBindings && !readOnly && !!commandRunner
    && !!commandRunner.updateDataSource;
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(() => emptyBindingForm());
  const [formBase, setFormBase] = useState(() => emptyBindingForm());
  const [formErrors, setFormErrors] = useState([]);
  const formRef = useRef(null);
  const revisionOptions = useMemo(() => (manageBindings
    ? targetRevisionOptions(source, null) : []), [manageBindings, source, nonce]);
  const modelTargets = useMemo(() => (manageBindings ? modelTargetOptions(source) : []),
    [manageBindings, source]);
  const formTarget = modelTargets.filter(target => target.collection === form.collection
    && target.objectId === form.objectId)[0] || null;
  const formRoles = formTarget == null ? []
    : availableRoles(source, form.revisionId, formTarget.collection, form.targetKind);
  const conceptTargets = useMemo(() => (manageBindings ? conceptOptions(source) : []),
    [manageBindings, source, nonce]);
  const formObjectTargets = form.targetKind === 'concept'
    ? modelTargets.filter(target => CONCEPT_TARGET_COLLECTIONS.indexOf(target.collection) >= 0)
    : modelTargets;
  const [showReleased, setShowReleased] = useState(false);
  const [showConceptReleased, setShowConceptReleased] = useState(false);
  const conceptBindings = useMemo(() => listConceptBindings(source, {includeReleased: true}),
    [source, nonce]);
  const conceptActive = conceptBindings.filter(item => item.binding.state !== 'released');
  const conceptReleased = conceptBindings.filter(item => item.binding.state === 'released');
  const releasedOfRevision = useMemo(() => (revision == null ? []
    : listReleasedRevisionBindings(source, revision.id)), [source, revision, nonce]);
  const formRevision = form.revisionId
    ? revisions.filter(item => item.id === form.revisionId)[0] || null : null;
  const formSpec = formRevision && formRevision.spec ? formRevision.spec : {};

  const formDirty = writable && formOpen && JSON.stringify(form) !== JSON.stringify(formBase);
  useEffect(() => {
    onDirtyChange && onDirtyChange(formDirty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formDirty]);

  // 版本/对象变化后角色收敛到可用角色；换对象时清空字段选择
  const updateForm = (patch) => {
    setForm((pre) => {
      const next = {...pre, ...patch};
      // 切换目标类型：版本/概念互斥；概念目标只允许逻辑/概念层对象
      if (patch.targetKind !== undefined && patch.targetKind !== pre.targetKind) {
        next.revisionId = '';
        next.conceptId = '';
        if (next.targetKind === 'concept'
          && CONCEPT_TARGET_COLLECTIONS.indexOf(next.collection) < 0) {
          next.collection = '';
          next.objectId = '';
        }
      }
      if (next.objectId !== pre.objectId) {
        next.fieldId = '';
        next.timeFieldId = '';
      }
      const target = modelTargets.filter(item => item.collection === next.collection
        && item.objectId === next.objectId)[0];
      const roles = target == null ? []
        : availableRoles(source, next.revisionId, target.collection, next.targetKind);
      if (roles.indexOf(next.role) < 0) next.role = roles.length ? roles[0] : '';
      return next;
    });
  };
  const openForm = () => {
    // 只预填可作为目标的已发布版本（聚焦未发布版本时留空，避免表单静默不可提交）
    const preset = revision != null && revisionOptions.some(option => option.revisionId === revision.id)
      ? revision.id : '';
    const base = emptyBindingForm(preset);
    setForm(base);
    setFormBase(base);
    setFormErrors([]);
    setFormOpen(true);
  };
  const closeForm = () => {
    setFormOpen(false);
    setFormErrors([]);
  };
  const cancelForm = () => {
    if (!formDirty) {
      closeForm();
      return;
    }
    Modal.confirm({
      title: FormatMessage.string({id: 'metrics.dirty.title'}),
      message: FormatMessage.string({id: 'metrics.binding.form.cancelDirty'}),
      onOk: closeForm,
    });
  };
  const locateFormError = path => (formRef.current
    ? formRef.current.querySelector(`[data-error-path="${path}"] select, [data-error-path="${path}"] input`)
    : null);

  const errorTitle = (result) => {
    const first = result && result.errors && result.errors[0];
    if (first == null) return FormatMessage.string({id: 'metric.error.invalidValue'});
    return FormatMessage.string({id: first.messageKey || 'metric.error.invalidValue',
      data: first.params || {}});
  };
  const runBindingCommand = (run, okKey) => {
    const result = runMetricCommand(commandRunner, run);
    if (result && result.ok) {
      setNonce(n => n + 1);
      Message.success({title: FormatMessage.string({id: okKey})});
    } else {
      Message.error({title: errorTitle(result)});
    }
    return result;
  };

  const submitForm = () => {
    const built = buildBindingPayload(form, {source: commandRunner.getSource()});
    if (!built.ok) {
      setFormErrors(built.errors);
      return;
    }
    const result = runMetricCommand(commandRunner,
      latest => metricApi.createMetricBinding(latest, built.payload));
    if (result && result.ok) {
      closeForm();
      if (built.payload.revisionId != null) {
        setSelected({definitionId: built.payload.definitionId, revisionId: built.payload.revisionId});
        if (focus && focus.nonce && focus.nonce !== consumedNonce) setConsumedNonce(focus.nonce);
      }
      setNonce(n => n + 1);
      Message.success({title: FormatMessage.string({id: 'metrics.binding.done.created'})});
    } else {
      setFormErrors((result && result.errors) || []);
    }
  };

  const onConfirmBinding = binding => runBindingCommand(latest => metricApi.confirmMetricBinding(
    latest, binding.id, {}), 'metrics.binding.done.confirmed');
  const onRestoreBinding = binding => runBindingCommand(latest => metricApi.restoreMetricBinding(
    latest, binding.id, {}), 'metrics.binding.done.restored');
  // 解除前展示真实影响：该版本的下游依赖者（getBindingImpact 派生），二次确认
  const onReleaseBinding = (binding) => {
    const dependents = releaseImpactOf(commandRunner.getSource(), binding);
    Modal.confirm({
      title: FormatMessage.string({id: 'metrics.binding.releaseConfirm.title'}),
      message: <div className='chiner-metrics-binding-confirm' data-testid='metrics-binding-release-confirm'>
        <p><FormatMessage
          id={dependents.length ? 'metrics.binding.releaseConfirm.impact'
            : 'metrics.binding.releaseConfirm.message'}
          data={{count: dependents.length}}/></p>
        {dependents.length > 0 && <ul className='chiner-metrics-binding-impact-list'>
          {dependents.map(dep => <li key={dep.revisionId}>
            <code>{dep.definitionCode}</code>
            <span>{' v' + dep.version}</span>
          </li>)}
        </ul>}
        <p className='chiner-metrics-binding-confirm-note'>
          <FormatMessage id='metrics.binding.releaseConfirm.keepNote'/>
        </p>
      </div>,
      onOk: () => runBindingCommand(latest => metricApi.releaseMetricBinding(
        latest, binding.id, {reason: 'manual-release'}), 'metrics.binding.done.released'),
    });
  };

  const renderEndpointRow = (item, groupKey) => {
    const binding = item.binding;
    const ref = binding.modelRef;
    const field = item.endpoint && item.endpoint.field
      ? item.endpoint.field : (ref.fieldKey
        ? {defKey: ref.fieldKey, defName: ref.fieldName} : null);
    const open = item.endpoint && item.endpoint.present && onOpenModel;
    // 写操作只给本版本的直接绑定（间接来源属于上游版本，到上游版本处管理）
    const actions = writable && groupKey !== 'indirectSources' ? bindingActionsOf(item) : [];
    return <div
      key={binding.id + (item.viaRevisionId || '')}
      className={`chiner-metrics-binding-row${item.endpoint && item.endpoint.present
        ? '' : ' chiner-metrics-binding-row-missing'}`}
      data-testid='metrics-model-row'
      data-role={binding.role}
      data-state={binding.state}>
      <div className='chiner-metrics-binding-row-main'>
        <div className='chiner-metrics-binding-row-title'>
          <strong>{layerName(source, ref, item.endpoint)}</strong>
          <code>{ref.objectKey || ref.objectId}</code>
          <span className='chiner-metrics-tag'>
            <FormatMessage id={COLLECTION_LAYER_KEYS[ref.collection]
              || 'metrics.model.physical'}/>
          </span>
          {groupKey === 'concept' && item.metric.concept
            ? <span className='chiner-metrics-tag' data-testid='metrics-model-concept'>
              {`${item.metric.concept.domain || ''} / ${item.metric.concept.name || ''}`}
            </span> : null}
          {renderRoleTag(binding.role)}
          {renderBindingStateTag(binding.state)}
          {item.fingerprintStatus === 'changed'
            ? <span className='chiner-metrics-tag chiner-metrics-tag-warn'
              data-testid='metrics-binding-fp-changed'>
              <FormatMessage id='metrics.binding.fp.changed'/>
            </span> : null}
          {groupKey === 'indirectSources' && item.viaRevisionId
            ? <span className='chiner-metrics-tag chiner-metrics-tag-draft'
              data-testid='metrics-model-via'>
              <FormatMessage id='metrics.binding.viaRevision'
                data={{version: viaVersionOf(revisions, item.viaRevisionId)}}/>
            </span> : null}
        </div>
        <div className='chiner-metrics-binding-row-meta'>
          {field && <span className='chiner-metrics-binding-field'>
            <FormatMessage id='metrics.binding.endpointField'/>
            {field.defKey || field.defName}
          </span>}
          {binding.evidence && binding.evidence.note
            ? <span title={binding.evidence.note}>{binding.evidence.note}</span> : null}
          {binding.state === 'unresolved' && binding.unresolved
            ? <span className='chiner-metrics-binding-unresolved-reason'>
              <FormatMessage id='metrics.binding.unresolvedWhy'/>
              {binding.unresolved.reason}
            </span> : null}
        </div>
      </div>
      <div className='chiner-metrics-binding-row-actions'>
        {open && <button
          type='button'
          className='chiner-metrics-btn chiner-metrics-btn-mini'
          data-testid='metrics-model-open'
          onClick={() => onOpenModel({
            collection: ref.collection,
            objectId: ref.objectId,
            fieldDefKey: field ? (field.defKey || null) : null,
          })}>
          <FormatMessage id='metrics.binding.openModel'/>
        </button>}
        {!item.endpoint.present
          ? <span className='chiner-metrics-tag chiner-metrics-tag-warn'
            data-testid='metrics-model-endpoint-missing'>
            <FormatMessage id='metrics.binding.endpointMissing'/>
          </span> : null}
        {actions.indexOf('confirm') >= 0 && <button
          type='button'
          className='chiner-metrics-btn chiner-metrics-btn-mini chiner-metrics-btn-primary'
          data-testid='metrics-binding-confirm'
          onClick={() => onConfirmBinding(binding)}>
          <FormatMessage id='metrics.binding.confirm'/>
        </button>}
        {actions.indexOf('restore') >= 0 && <button
          type='button'
          className='chiner-metrics-btn chiner-metrics-btn-mini chiner-metrics-btn-primary'
          data-testid='metrics-binding-restore'
          onClick={() => onRestoreBinding(binding)}>
          <FormatMessage id='metrics.binding.restore'/>
        </button>}
        {actions.indexOf('release') >= 0 && <button
          type='button'
          className='chiner-metrics-btn chiner-metrics-btn-mini chiner-metrics-binding-release'
          data-testid='metrics-binding-release'
          onClick={() => onReleaseBinding(binding)}>
          <FormatMessage id='metrics.binding.release'/>
        </button>}
      </div>
    </div>;
  };

  const renderBindingForm = () => {
    const role = form.role;
    const fields = formTarget == null ? [] : formTarget.fields;
    const showField = formTarget != null && formTarget.collection !== 'conceptEntities';
    const timeRole = typeof formSpec.timeRole === 'string' ? formSpec.timeRole.trim() : '';
    return <div className='chiner-metrics-binding-form' data-testid='metrics-binding-form' ref={formRef}>
      <h4><FormatMessage id='metrics.binding.formTitle'/></h4>
      {modelTargets.length === 0 && <p className='chiner-metrics-field-hint'
        data-testid='metrics-binding-form-no-targets'>
        <FormatMessage id='metrics.binding.emptyTargets'/>
      </p>}
      <div className='chiner-metrics-binding-form-grid'>
        <label>
          <span><FormatMessage id='metrics.binding.form.targetKind'/></span>
          <select
            data-testid='metrics-binding-form-target-kind'
            value={form.targetKind}
            onChange={e => updateForm({targetKind: e.target.value})}>
            <option value='revision'>{FormatMessage.string({id: 'metrics.binding.form.targetRevision'})}</option>
            <option value='concept'>{FormatMessage.string({id: 'metrics.binding.form.targetConcept'})}</option>
          </select>
        </label>
        {form.targetKind === 'concept' ? <label data-error-path='conceptId'>
          <span><FormatMessage id='metrics.binding.form.concept'/></span>
          <select
            data-testid='metrics-binding-form-concept'
            value={form.conceptId}
            onChange={e => updateForm({conceptId: e.target.value})}>
            <option value=''>{FormatMessage.string({id: 'metrics.binding.form.selectConcept'})}</option>
            {conceptTargets.map(option => <option key={option.conceptId} value={option.conceptId}>
              {option.label}
            </option>)}
          </select>
        </label> : <label data-error-path='revisionId'>
          <span><FormatMessage id='metrics.binding.form.revision'/></span>
          <select
            data-testid='metrics-binding-form-revision'
            value={form.revisionId}
            onChange={e => updateForm({revisionId: e.target.value})}>
            <option value=''>{FormatMessage.string({id: 'metrics.binding.form.selectRevision'})}</option>
            {revisionOptions.map(option => <option key={option.revisionId} value={option.revisionId}>
              {option.label}
            </option>)}
          </select>
        </label>}
        <label data-error-path='objectId'>
          <span><FormatMessage id='metrics.binding.form.object'/></span>
          <select
            data-testid='metrics-binding-form-object'
            value={targetKeyOf(form.collection, form.objectId)}
            onChange={(e) => {
              const target = modelTargets.filter(item => targetKeyOf(item.collection, item.objectId)
                === e.target.value)[0];
              updateForm(target == null ? {collection: '', objectId: ''}
                : {collection: target.collection, objectId: target.objectId});
            }}>
            <option value=''>{FormatMessage.string({id: 'metrics.binding.form.selectObject'})}</option>
            {formObjectTargets.map(target => <option
              key={targetKeyOf(target.collection, target.objectId)}
              value={targetKeyOf(target.collection, target.objectId)}>
              {`${target.label} · ${FormatMessage.string({id: COLLECTION_LAYER_KEYS[target.collection]})}`}
            </option>)}
          </select>
        </label>
        <label data-error-path='role'>
          <span><FormatMessage id='metrics.binding.form.role'/></span>
          <select
            data-testid='metrics-binding-form-role'
            value={role}
            disabled={formRoles.length === 0}
            onChange={e => updateForm({role: e.target.value})}>
            {formRoles.length === 0 && <option value=''>
              {FormatMessage.string({id: 'metrics.binding.form.selectRole'})}
            </option>}
            {formRoles.map(item => <option key={item} value={item}>
              {FormatMessage.string({id: ROLE_OPTION_KEYS[item]})}
            </option>)}
          </select>
        </label>
        {showField && <label data-error-path='fieldId'>
          <span><FormatMessage id='metrics.binding.form.endpointField'/></span>
          <select
            data-testid='metrics-binding-form-field'
            value={form.fieldId}
            onChange={e => updateForm({fieldId: e.target.value})}>
            <option value=''>
              {FormatMessage.string({id: role === 'MATERIALIZES_INTO'
                ? 'metrics.binding.form.fieldRequired' : 'metrics.binding.form.fieldOptional'})}
            </option>
            {fields.map(field => <option key={field.fieldId} value={field.fieldId}>{field.label}</option>)}
          </select>
        </label>}
        {role === 'COMPUTES_FROM' && formSpec.aggregation ? <label>
          <span><FormatMessage id='metrics.binding.form.aggregate'/></span>
          <input readOnly data-testid='metrics-binding-form-aggregate' value={formSpec.aggregation}/>
        </label> : null}
        {role === 'COMPUTES_FROM' && <label data-error-path='timeFieldId'>
          <span><FormatMessage id='metrics.binding.form.timeField'/></span>
          <select
            data-testid='metrics-binding-form-timefield'
            value={form.timeFieldId}
            onChange={e => updateForm({timeFieldId: e.target.value})}>
            <option value=''>{FormatMessage.string({id: 'metrics.binding.form.timeFieldNone'})}</option>
            {fields.map(field => <option key={field.fieldId} value={field.fieldId}>{field.label}</option>)}
          </select>
        </label>}
        {(role === 'MATERIALIZES_INTO' || role === 'CONSUMED_BY') && <label>
          <span><FormatMessage id='metrics.binding.form.usage'/></span>
          <input
            data-testid='metrics-binding-form-usage'
            value={form.usage}
            placeholder={FormatMessage.string({id: 'metrics.binding.form.usagePlaceholder'})}
            onChange={e => updateForm({usage: e.target.value})}/>
        </label>}
        {role === 'SEMANTIC_MATCH' && <label>
          <span><FormatMessage id='metrics.binding.form.description'/></span>
          <input
            data-testid='metrics-binding-form-description'
            value={form.description}
            placeholder={FormatMessage.string({id: 'metrics.binding.form.descriptionPlaceholder'})}
            onChange={e => updateForm({description: e.target.value})}/>
        </label>}
        <label>
          <span><FormatMessage id='metrics.binding.form.state'/></span>
          <select
            data-testid='metrics-binding-form-state'
            value={form.state}
            onChange={e => updateForm({state: e.target.value})}>
            <option value='suggested'>{FormatMessage.string({id: 'metrics.binding.state.suggested'})}</option>
            <option value='confirmed'>{FormatMessage.string({id: 'metrics.binding.state.confirmed'})}</option>
          </select>
        </label>
        <label>
          <span><FormatMessage id='metrics.binding.form.evidence'/></span>
          <input
            data-testid='metrics-binding-form-evidence'
            value={form.evidenceNote}
            placeholder={FormatMessage.string({id: 'metrics.binding.form.evidencePlaceholder'})}
            onChange={e => updateForm({evidenceNote: e.target.value})}/>
        </label>
      </div>
      {role === 'COMPUTES_FROM' && timeRole ? <p className='chiner-metrics-field-hint'
        data-testid='metrics-binding-form-timehint'>
        <FormatMessage id='metrics.binding.form.timeFieldHint' data={{timeRole}}/>
      </p> : null}
      {form.targetKind === 'concept' ? <p className='chiner-metrics-field-hint'
        data-testid='metrics-binding-form-concept-hint'>
        <FormatMessage id='metrics.binding.form.conceptHint'/>
      </p> : null}
      {role ? <p className='chiner-metrics-binding-dir-preview' role='status'
        data-testid='metrics-binding-dir-preview'>
        <FormatMessage id={DIRECTION_KEYS[role]}/>
      </p> : null}
      <p className='chiner-metrics-field-hint'>
        <FormatMessage id='metrics.binding.form.hint'/>
      </p>
      {renderErrorList({errors: formErrors, onLocate: locateFormError,
        testId: 'metrics-binding-form-errors'})}
      <div className='chiner-metrics-binding-form-actions'>
        <button
          type='button'
          className='chiner-metrics-btn chiner-metrics-btn-primary'
          data-testid='metrics-binding-submit'
          disabled={!(form.targetKind === 'concept' ? form.conceptId : form.revisionId)
            || !form.objectId || !role
            || (role === 'MATERIALIZES_INTO' && !form.fieldId)}
          onClick={submitForm}>
          <FormatMessage id='metrics.binding.submit'/>
        </button>
        <button
          type='button'
          className='chiner-metrics-btn'
          data-testid='metrics-binding-cancel'
          onClick={cancelForm}>
          <FormatMessage id='metrics.binding.cancel'/>
        </button>
      </div>
    </div>;
  };

  // “查看已解除关联”：released 只读展示（无写操作），保留端点快照与解除原因
  const renderReleasedToggle = (items, shown, setShown, testId) => (items.length > 0 ? <div
    className='chiner-metrics-binding-released'
    data-testid={testId}>
    <button
      type='button'
      className='chiner-metrics-btn chiner-metrics-btn-mini'
      data-testid={`${testId}-toggle`}
      aria-expanded={shown}
      onClick={() => setShown(pre => !pre)}>
      <FormatMessage id={shown ? 'metrics.binding.hideReleased' : 'metrics.binding.showReleased'}
        data={{count: items.length}}/>
    </button>
    {shown && <div className='chiner-metrics-binding-rows' data-testid={`${testId}-rows`}>
      {items.map(item => renderEndpointRow(item, 'released'))}
    </div>}
  </div> : null);

  const diagCount = diagnostics.length;

  // M5B 业务化布局：有内容的分组优先可见（定义声明来源同样优先），空分组不再
  // 各占一块把真实来源挤出首屏，收敛为一条紧凑说明（分组名保留，建立后自动展示）
  const groupsWithItems = [];
  const emptyGroupNames = [];
  GROUP_DEFS.forEach((group) => {
    const items = metricModels ? (metricModels[group.key] || []) : [];
    if (items.length > 0) groupsWithItems.push({group, items});
    else emptyGroupNames.push(FormatMessage.string({id: group.titleKey}));
  });

  return <section className='chiner-metrics-page' data-testid='metrics-bindings-page'>
    <header className='chiner-metrics-page-header'>
      <div>
        <h2 data-testid='metrics-bindings-title'>
          <FormatMessage id='metrics.binding.pageTitle'/>
        </h2>
        <p className='chiner-metrics-page-sub'>
          <FormatMessage id='metrics.binding.pageSub' data={{count: bindingCount}}/>
        </p>
      </div>
      {writable && !formOpen && <button
        type='button'
        className='chiner-metrics-btn chiner-metrics-btn-primary'
        data-testid='metrics-binding-add'
        onClick={openForm}>
        <FormatMessage id='metrics.binding.add'/>
      </button>}
    </header>

    {writable && formOpen && renderBindingForm()}

    <div
      className={`chiner-metrics-importdiag${diagCount ? '' : ' chiner-metrics-importdiag-empty'}`}
      data-testid='metrics-importdiag'>
      {diagCount === 0 ? <p className='chiner-metrics-importdiag-empty-text'>
        <FormatMessage id='metrics.binding.diag.empty'/>
      </p> : <>
        <div className='chiner-metrics-importdiag-head'>
          <h3><FormatMessage id='metrics.binding.diag.title'/></h3>
          <span className='chiner-metrics-tag' data-testid='metrics-importdiag-count'>
            <FormatMessage id='metrics.binding.diag.count' data={{count: diagCount}}/>
          </span>
        </div>
        <ul className='chiner-metrics-importdiag-list'>
          {diagnostics.map((diag, index) => <li
            key={`${diag.code}-${index}`}
            data-testid='metrics-importdiag-item'
            data-code={diag.code}>
            <span
              className='chiner-metrics-tag chiner-metrics-tag-warn'
              data-testid='metrics-importdiag-code'>
              <FormatMessage id={DIAG_KEYS[diag.code] || 'metrics.binding.diag.other'}/>
            </span>
            <span className='chiner-metrics-importdiag-detail'>
              {diag.from != null && diag.to != null
                ? <code data-testid='metrics-importdiag-remap'>
                  {`${diag.from} → ${diag.to}`}
                </code> : null}
              {diag.key != null
                ? <code data-testid='metrics-importdiag-key'>{diag.key}</code> : null}
              {diag.collection != null
                ? <code data-testid='metrics-importdiag-endpoint'>
                  {`${diag.collection}/${diag.objectId || ''}${diag.fieldId
                    ? '.' + diag.fieldId : ''}`}
                </code> : null}
              {diag.schemaVersion != null
                ? <code data-testid='metrics-importdiag-schema'>
                  {`schemaVersion=${diag.schemaVersion}`}
                </code> : null}
              {diag.message ? <span className='chiner-metrics-importdiag-message'>
                {diag.message}
              </span> : null}
            </span>
          </li>)}
        </ul>
        <p className='chiner-metrics-table-note'>
          <FormatMessage id='metrics.binding.diag.note'/>
        </p>
      </>}
    </div>

    <div className='chiner-metrics-catalog'>
      <aside className='chiner-metrics-catalog-domains'>
        <div className='chiner-metrics-catalog-domains-head'>
          <span><FormatMessage id='metrics.binding.treeTitle'/></span>
        </div>
        {tree.length === 0 ? <p className='chiner-metrics-domains-empty'>
          <FormatMessage id='metrics.binding.treeEmpty'/>
        </p> : tree.map(node => <div
          key={node.key}
          className='chiner-metrics-binding-tree-node'
          data-testid='metrics-binding-tree-concept'>
          <div className='chiner-metrics-binding-tree-concept-name'>
            {node.domain
              ? <span>{node.domain}{' / '}{node.name}</span>
              : <span><FormatMessage id='metrics.catalog.noConcept'/></span>}
            <span className='chiner-metrics-domain-count'>
              {node.definitions.length}</span>
          </div>
          {node.definitions.map(({definition: def, versions}) => <div
            key={def.id}
            className='chiner-metrics-binding-tree-def'>
            <div className='chiner-metrics-binding-tree-def-name' title={def.code}>
              {renderKindBadge(def.kind)}
              <span>{def.name}</span>
            </div>
            {versions.length === 0 ? <span
              className='chiner-metrics-binding-tree-version chiner-metrics-binding-tree-version-none'>
              <FormatMessage id='metrics.binding.noPublished'/>
            </span> : versions.map(version => {
              const activeSel = effectiveSelected
                && effectiveSelected.revisionId === version.id;
              return <button
                key={version.id}
                type='button'
                className={`chiner-metrics-binding-tree-version${activeSel ? ' active' : ''}`}
                data-testid='metrics-binding-tree-version'
                data-revision-id={version.id}
                onClick={() => {
                  setSelected({definitionId: def.id, revisionId: version.id});
                  if (focus && focus.nonce && focus.nonce !== consumedNonce) {
                    setConsumedNonce(focus.nonce); // 定位请求就此消费，手动选择生效
                  }
                  setNonce(n => n + 1);
                }}>
                <code>v{version.version}</code>
                <span>{bindingCountOf(store, version.id)}</span>
              </button>;
            })}
          </div>)}
        </div>)}
        <div className='chiner-metrics-catalog-domains-note'>
          <FormatMessage id='metrics.binding.treeNote'/>
        </div>
      </aside>

      <div className='chiner-metrics-catalog-main'>
        {revision == null || definition == null ? <div
          className='chiner-metrics-empty'
          data-testid='metrics-models-empty'>
          <h3><FormatMessage id='metrics.binding.detailEmptyTitle'/></h3>
          <p><FormatMessage id='metrics.binding.detailEmptyDesc'/></p>
        </div> : <div className='chiner-metrics-models-detail'
          data-testid='metrics-models-detail'
          data-revision-id={revision.id}>
          <header className='chiner-metrics-models-detail-head'>
            <div>
              <h3>
                {definition.name}
                <code>v{revision.version}</code>
                {renderKindBadge(definition.kind)}
              </h3>
              <p className='chiner-metrics-page-sub'>
                <FormatMessage id='metrics.binding.detailSub'
                  data={{direct: metricModels ? metricModels.counts.directCount : 0,
                    transitive: metricModels ? metricModels.counts.transitiveCount : 0}}/>
              </p>
            </div>
            <div className='chiner-metrics-models-detail-actions'>
              {onOpenDefinition && <button
                type='button'
                className='chiner-metrics-btn'
                data-testid='metrics-models-open-definition'
                onClick={() => onOpenDefinition(definition.id, 'view')}>
                <FormatMessage id='metrics.binding.openDefinition'/>
              </button>}
              {onOpenLineage && <button
                type='button'
                className='chiner-metrics-btn'
                data-testid='metrics-models-open-lineage'
                onClick={() => onOpenLineage(definition.id, revision.id)}>
                <FormatMessage id='metrics.nav.lineage'/>
              </button>}
            </div>
          </header>
          {groupsWithItems.map(({group, items}) => <div
            key={group.key}
            className='chiner-metrics-binding-group'
            data-testid={group.testId}>
            <div className='chiner-metrics-binding-group-head'>
              <span className='chiner-metrics-binding-group-title'>
                <FormatMessage id={group.titleKey}/>
              </span>
              <span className='chiner-metrics-binding-group-count'>{items.length}</span>
            </div>
            <div className='chiner-metrics-binding-rows'>
              {items.map(item => renderEndpointRow(item, group.key))}
            </div>
          </div>)}
          {emptyGroupNames.length > 0 && <p
            className='chiner-metrics-binding-group-compact'
            data-testid='metrics-binding-groups-empty'>
            <FormatMessage id='metrics.binding.groupCompact'
              data={{names: emptyGroupNames.join('、')}}/>
          </p>}
          {renderReleasedToggle(releasedOfRevision, showReleased, setShowReleased,
            'metrics-binding-released')}
          <div
            className={`chiner-metrics-binding-group chiner-metrics-declared-group${declared.length ? '' : ' chiner-metrics-binding-group-collapsed'}`}
            data-testid='metrics-models-declared'>
            <div className='chiner-metrics-binding-group-head'>
              <span className='chiner-metrics-binding-group-title'>
                <FormatMessage id='metrics.binding.declared.title'/>
              </span>
              <span className='chiner-metrics-binding-group-count'>{declared.length}</span>
              <span className='chiner-metrics-tag chiner-metrics-binding-role-DECLARED'>
                <FormatMessage id='metrics.binding.declared.tag'/>
              </span>
            </div>
            {declared.length ? <>
              <p className='chiner-metrics-binding-group-empty chiner-metrics-declared-note'>
                <FormatMessage id='metrics.binding.declared.note'/>
              </p>
              <div className='chiner-metrics-binding-rows'>
                {declared.map(entry => {
                  const field = entry.endpoint.field;
                  const open = entry.endpoint.present && onOpenModel;
                  return <div
                    key={'declared-' + entry.ownerId}
                    className='chiner-metrics-binding-row chiner-metrics-declared-row'
                    data-testid='metrics-declared-row'
                    data-revision-id={entry.ownerId}>
                    <div className='chiner-metrics-binding-row-main'>
                      <div className='chiner-metrics-binding-row-title'>
                        <strong>{entry.endpoint.present
                          ? (entry.endpoint.object.defName
                            || entry.endpoint.object.defKey || entry.specSource.modelId)
                          : entry.specSource.modelId}</strong>
                        {entry.endpoint.present
                          && <code>{entry.endpoint.object.defKey || entry.specSource.modelId}</code>}
                        {entry.endpoint.present && <span className='chiner-metrics-tag'>
                          <FormatMessage id={COLLECTION_LAYER_KEYS[entry.endpoint.collection]
                            || 'metrics.model.physical'}/>
                        </span>}
                        <span className='chiner-metrics-tag chiner-metrics-binding-role-DECLARED'>
                          <FormatMessage id='metrics.binding.declared.tag'/>
                        </span>
                        {entry.designOnly && <span className='chiner-metrics-tag chiner-metrics-tag-warn'>
                          <FormatMessage id='metrics.binding.declared.designOnly'/>
                        </span>}
                        {!entry.direct && <span className='chiner-metrics-tag chiner-metrics-tag-draft'>
                          <FormatMessage id='metrics.binding.declared.via'
                            data={{version: entry.revision.version}}/>
                        </span>}
                      </div>
                      <div className='chiner-metrics-binding-row-meta'>
                        {entry.definition && <span><code>{entry.definition.code}</code></span>}
                        <span className='chiner-metrics-binding-field'>
                          {field
                            ? <><FormatMessage id='metrics.binding.endpointField'/>
                              {field.defKey || field.id}</>
                            : <FormatMessage id='metrics.binding.declared.modelLevel'/>}
                        </span>
                      </div>
                    </div>
                    <div className='chiner-metrics-binding-row-actions'>
                      {open && <button
                        type='button'
                        className='chiner-metrics-btn chiner-metrics-btn-mini'
                        data-testid='metrics-model-open'
                        onClick={() => onOpenModel({
                          collection: entry.endpoint.collection,
                          objectId: entry.specSource.modelId,
                          fieldDefKey: field ? (field.defKey || null) : null,
                        })}>
                        <FormatMessage id='metrics.binding.openModel'/>
                      </button>}
                      {!entry.endpoint.present
                        ? <span className='chiner-metrics-tag chiner-metrics-tag-warn'>
                          <FormatMessage id='metrics.binding.endpointMissing'/>
                        </span> : null}
                    </div>
                  </div>;
                })}
              </div>
            </> : null}
          </div>
        </div>}
      </div>
    </div>

    {conceptBindings.length > 0 && <div
      className='chiner-metrics-binding-group chiner-metrics-concept-bindings'
      data-testid='metrics-concept-bindings'>
      <div className='chiner-metrics-binding-group-head'>
        <span className='chiner-metrics-binding-group-title'>
          <FormatMessage id='metrics.binding.conceptLevel.title'/>
        </span>
        <span className='chiner-metrics-binding-group-count'>{conceptActive.length}</span>
      </div>
      <p className='chiner-metrics-binding-group-empty'>
        <FormatMessage id={conceptActive.length ? 'metrics.binding.conceptLevel.sub'
          : 'metrics.binding.conceptLevel.empty'} data={{count: conceptActive.length}}/>
      </p>
      {conceptActive.length > 0 && <div className='chiner-metrics-binding-rows'>
        {conceptActive.map(item => renderEndpointRow(item, 'concept'))}
      </div>}
      {renderReleasedToggle(conceptReleased, showConceptReleased, setShowConceptReleased,
        'metrics-concept-released')}
    </div>}
  </section>;
};

const viaVersionOf = (revisions, revisionId) => {
  const hit = (revisions || []).filter(r => r.id === revisionId)[0];
  return hit ? hit.version : '?';
};

const bindingCountOf = (store, revisionId) => (store.bindings || [])
  .filter(binding => binding.metricRevisionId === revisionId
    && binding.state !== 'released').length;

export default React.memo(BindingsPage);
