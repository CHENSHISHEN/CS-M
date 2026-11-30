import React, {useState} from 'react';
import {FormatMessage, Modal} from 'components';
import {renderErrorList} from './parts';
import {
  prepareSidecar, applyLink, applyRelink, syncLinkFromFile, unlinkLink, resolveLinkPath,
} from './modelLinks';

// 指标库“模型来源”页（Task F.2）：列出关联的数据项目，支持关联、同步、重新定位与取消关联。
// - 每个操作都基于宿主 getProject() 的最新项目执行（不闭包旧项目），成功后一次 updateProject；
// - 文件选择/读取/判存在由宿主 host 注入（{pickSidecar, readFile, fileExists, now}），本页不碰文件系统；
// - 读文件失败、身份不符等一律显示可读错误，项目保持不变；
// - 关联/重新定位前，所选元数据文件旁找不到数据项目文件时先提示（仍可继续）；
// - 上次同步的报告计数只在本次打开期间保留（不写入项目文件）。

const entityCountOf = link => (link && link.snapshot && Array.isArray(link.snapshot.objects)
  ? link.snapshot.objects.filter(object => object && object.type === 'Entity').length : 0);

const ModelLinksPage = ({project, getProject, updateProject, projectPath, host, readOnly}) => {
  const [notice, setNotice] = useState(null); // {kind:'ok'|'warn', key, data}
  const [errors, setErrors] = useState([]);
  const [reports, setReports] = useState({}); // projectId → {removed, changed}
  const links = (project && Array.isArray(project.modelLinks) ? project.modelLinks : [])
    .filter(link => link != null);

  const latest = () => (getProject ? getProject() : project);
  const showErrors = (list) => {
    setNotice(null);
    setErrors(list || []);
  };
  const showNotice = (kind, key, data) => {
    setErrors([]);
    setNotice({kind, key, data: data || {}});
  };
  const commit = (result) => {
    if (result.project !== latest()) updateProject(result.project);
  };
  const countsOf = report => ({
    removed: report && report.removed ? report.removed.length : 0,
    changed: report && report.changed ? report.changed.length : 0,
  });
  const errorText = error => (error && error.message ? error.message : String(error));

  // 选择元数据文件 → 读取/校验 → （数据项目文件不在旁边时先确认）→ then(prepared)
  const pickSidecar = (then) => {
    let pending;
    try {
      pending = host.pickSidecar();
    } catch (error) {
      showNotice('warn', 'metrics.links.pickFailed', {error: errorText(error)});
      return;
    }
    Promise.resolve(pending).then((file) => {
      if (!file) return;
      const prepared = prepareSidecar(file, host);
      if (!prepared.ok) {
        showErrors(prepared.errors);
        return;
      }
      if (!prepared.dataProjectMissing) {
        then(prepared);
        return;
      }
      Modal.confirm({
        title: FormatMessage.string({id: 'metrics.links.dataProjectMissingTitle'}),
        message: FormatMessage.string({id: 'metrics.links.dataProjectMissing',
          data: {file: prepared.dataProjectPath}}),
        onOk: () => then(prepared),
      });
    }).catch((error) => {
      showNotice('warn', 'metrics.links.pickFailed', {error: errorText(error)});
    });
  };

  const onLink = () => pickSidecar((prepared) => {
    const result = applyLink(latest(), prepared, {projectPath, now: host.now()});
    if (!result.ok) {
      showErrors(result.errors);
      return;
    }
    commit(result);
    showNotice('ok', 'metrics.links.linkDone', {name: prepared.doc.meta.projectName || ''});
  });

  const onSync = (link) => {
    const result = syncLinkFromFile(latest(), link.projectId,
      {projectPath, readFile: host.readFile, now: host.now()});
    if (!result.ok) {
      showErrors(result.errors);
      return;
    }
    commit(result);
    const counts = countsOf(result.report);
    setReports(prev => ({...prev, [link.projectId]: counts}));
    showNotice('ok', 'metrics.links.syncDone', counts);
  };

  const onRelink = link => pickSidecar((prepared) => {
    const result = applyRelink(latest(), link.projectId, prepared, {projectPath, now: host.now()});
    if (!result.ok) {
      showErrors(result.errors);
      return;
    }
    commit(result);
    setReports(prev => ({...prev, [link.projectId]: countsOf(result.report)}));
    showNotice('ok', 'metrics.links.relinkDone', {name: prepared.doc.meta.projectName || link.projectName});
  });

  const onUnlink = (link) => {
    const name = link.projectName || link.projectId;
    Modal.confirm({
      title: FormatMessage.string({id: 'metrics.links.unlinkTitle'}),
      message: FormatMessage.string({id: 'metrics.links.unlinkConfirm', data: {name}}),
      onOk: () => {
        const result = unlinkLink(latest(), link.projectId, {now: host.now()});
        if (!result.ok) {
          showNotice('warn', 'metrics.links.unlinkUnchanged');
          return;
        }
        commit(result);
        setReports((prev) => {
          const next = {...prev};
          delete next[link.projectId];
          return next;
        });
        showNotice('ok', 'metrics.links.unlinkDone', {name});
      },
    });
  };

  return <section className='chiner-metrics-page' data-testid='metrics-links-page'>
    <header className='chiner-metrics-page-header'>
      <div>
        <h2><FormatMessage id='metrics.links.title'/></h2>
        <p className='chiner-metrics-page-sub'><FormatMessage id='metrics.links.subtitle'/></p>
      </div>
      <button
        type='button'
        className='chiner-metrics-btn chiner-metrics-btn-primary'
        data-testid='metrics-links-add'
        disabled={readOnly}
        onClick={onLink}
      >
        <FormatMessage id='metrics.links.add'/>
      </button>
    </header>

    {notice != null && <div
      className={`chiner-metrics-notice${notice.kind === 'warn' ? ' chiner-metrics-notice-warn' : ''}`}
      role='status'
      data-testid='metrics-links-notice'>
      <FormatMessage id={notice.key} data={notice.data}/>
    </div>}
    {errors.length > 0 && <div className='chiner-metrics-field-errors'>
      {renderErrorList({errors, testId: 'metrics-links-errors'})}
    </div>}

    {links.length === 0 ? <div className='chiner-metrics-empty' data-testid='metrics-links-empty'>
      <h3><FormatMessage id='metrics.links.emptyTitle'/></h3>
      <p><FormatMessage id='metrics.links.emptyDesc'/></p>
    </div> : <ul className='chiner-metrics-links' data-testid='metrics-links-list'>
      {links.map((link) => {
        const report = reports[link.projectId];
        const absolute = resolveLinkPath(projectPath, link.path);
        return <li
          key={link.projectId}
          className='chiner-metrics-links-item'
          data-testid='metrics-links-item'
          data-project-id={link.projectId}>
          <div className='chiner-metrics-links-main'>
            <div className='chiner-metrics-links-name'>
              <span>{link.projectName || link.projectId}</span>
              <span className='chiner-metrics-tag'>
                <FormatMessage id='metrics.links.objects' data={{count: entityCountOf(link)}}/>
              </span>
            </div>
            <div className='chiner-metrics-links-meta'>
              <span><FormatMessage id='metrics.links.pathLabel'/></span>
              <code title={absolute || link.path}>{link.path}</code>
            </div>
            <div className='chiner-metrics-links-meta'>
              <span><FormatMessage id='metrics.links.syncedAt'/></span>
              <span>{link.syncedAt || '-'}</span>
            </div>
            <div className='chiner-metrics-links-meta' data-testid='metrics-links-report'>
              {report == null
                ? <FormatMessage id='metrics.links.noReport'/>
                : <FormatMessage id='metrics.links.lastReport' data={report}/>}
            </div>
          </div>
          <div className='chiner-metrics-links-actions'>
            <button
              type='button'
              className='chiner-metrics-btn'
              data-testid='metrics-links-sync'
              disabled={readOnly}
              onClick={() => onSync(link)}>
              <FormatMessage id='metrics.links.sync'/>
            </button>
            <button
              type='button'
              className='chiner-metrics-btn'
              data-testid='metrics-links-relink'
              disabled={readOnly}
              onClick={() => onRelink(link)}>
              <FormatMessage id='metrics.links.relink'/>
            </button>
            <button
              type='button'
              className='chiner-metrics-btn chiner-metrics-btn-danger'
              data-testid='metrics-links-unlink'
              disabled={readOnly}
              onClick={() => onUnlink(link)}>
              <FormatMessage id='metrics.links.unlink'/>
            </button>
          </div>
        </li>;
      })}
    </ul>}
  </section>;
};

export default ModelLinksPage;
