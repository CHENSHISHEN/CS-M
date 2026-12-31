import moment from 'moment';
import _ from 'lodash/object';
import fs from 'fs';
//import crypto from 'crypto';

import {
  saveJsonPromise, saveProjectVersion, trackProjectVersion, readJsonPromise, saveJsonPromiseAs, openProjectFilePath,
removeAllVersionProject, openFileOrDirPath, ensureDirectoryExistence,
  renameVersion,
  dirSplicing, fileExists, deleteFile, basename, writeLog, getBackupAllFile,
  renameBackupAllFile, extractFile,
} from '../../lib/middle';
import { openLoading, closeLoading, optReset, STATUS } from '../common';
//import { pdman2sino, version2sino } from '../../lib/datasource_util';
import { removeHistory, addHistory, updateHistory } from '../config';
import allLangData from '../../lang';
import { projectSuffix } from '../../../profile';
import emptyProject from '../../lib/template/empty';
import { version } from '../../../package';
import {isProjectData, needsMigration, reduceProject, transformationData} from '../../lib/datasource_util';
import {setMemoryCache} from '../../lib/cache';
import * as template from '../../lib/template';
import {EDIT, READING} from '../../lib/variable';
import '../../lib/Math';
import {
  ensureProjectMetadataId, writeModelSidecar, readSidecarProjectId, removeModelSidecar, moveModelSidecar,
  sidecarErrorReason,
} from '../../lib/metadata';
import { Message, FormatMessage } from '../../components';
import {rebaseModelLinks} from '../../lib/metrics/linkPath';

/*
* 核心的action 负责整个项目的保存和删除
* */

/*
 * action 类型
 */

export const SAVE_PROJECT_SUCCESS = 'SAVE_PROJECT_SUCCESS'; // 保存成功
export const SAVE_PROJECT_FAIL = 'SAVE_PROJECT_FAIL'; // 保存失败

export const READ_PROJECT_SUCCESS = 'READ_PROJECT_SUCCESS'; // 读取成功
export const READ_PROJECT_FAIL = 'READ_PROJECT_FAIL'; // 读取失败

export const CREATE_PROJECT_SUCCESS = 'CREATE_PROJECT_SUCCESS'; // 创建成功
export const CREATE_PROJECT_ERROR = 'CREATE_PROJECT_ERROR'; // 创建失败

export const UPDATE_PROJECT = 'UPDATE_PROJECT'; // 更新项目
export const CLOSE_PROJECT = 'CLOSE_PROJECT'; // 关闭项目

export const UPDATE_PROJECT_INFO = 'UPDATE_PROJECT_INFO'; // 更新项目信息

/*
 * action 创建函数
 */

const saveProjectSuccess = (data) => {
  return {
    type: SAVE_PROJECT_SUCCESS,
    data,
  };
};

const saveProjectFail = (err) => {
  return {
    type: SAVE_PROJECT_FAIL,
    data: err,
  };
};

const readProjectSuccess = (data, path, isDemoProject, mode) => {
  return {
    type: READ_PROJECT_SUCCESS,
    data: {
      isDemoProject,
      info: path,
      data,
      mode,
    },
  };
};

const readProjectFail = (err) => {
  return {
    type: READ_PROJECT_FAIL,
    data: err,
  };
};

const createProjectSuccess = (data, path) => {
  return {
    type: CREATE_PROJECT_SUCCESS,
    data: {
      info: path,
      data,
    },
  };
};

const createProjectError = (error) => {
  return {
    type: CREATE_PROJECT_ERROR,
    data: error,
  };
};

export const updateProjectInfo = (info) => {
  return {
    type: UPDATE_PROJECT_INFO,
    data: info,
  };
};

// 文件保存、自动备份和改名共享同一项目队列，上一项失败不阻塞后续保存。
const projectOperations = new Map();
const queueProjectOperation = (info, operation) => {
  const key = info || '__newProject';
  const result = (projectOperations.get(key) || Promise.resolve()).catch(() => {}).then(operation);
  projectOperations.set(key, result);
  const clear = () => {
    if (projectOperations.get(key) === result) projectOperations.delete(key);
  };
  result.then(clear, clear);
  return result;
};
const withCallback = action => new Promise((resolve, reject) => {
  action(err => (err ? reject(err) : resolve()));
});

export const autoSaveProject = (data) => {
  const tempData = {
    ...data,
    updatedTime: moment().format('YYYY-M-D HH:mm:ss'),
    version,
  };
  return (dispatch, getState) => {
    const {info, mode} = getState()?.core || {};
    if (mode === READING || !info) return Promise.resolve(false);
    return queueProjectOperation(info, async () => {
      // 参数缺 metadataId 时沿用同一项目 redux 中的可用 ID（排队期间已切换项目则不借用）；自动保存从不生成 ID
      const core = getState()?.core || {};
      const currentId = core.info === info ? core.data?.metadataId : null;
      const toSave = !hasMetadataId(tempData.metadataId) && isUsableMetadataId(currentId)
        ? {...tempData, metadataId: currentId} : tempData;
      await saveProjectVersion(info, toSave, toSave.entities?.length > 1000);
      await withCallback(cb => getBackupAllFile({info, data: toSave}, cb));
      return true;
    }).catch(async (err) => {
      await writeLog(err).catch(() => {});
      return false;
    });
  };
};

// 元数据旁路文件：保存成功后写出；失败只告警，不影响保存结果。
// 提示“一次性”= 本次会话内每个工程路径只弹一次（console.warn 每次失败都记）。
const sidecarNoticeShown = new Set();
const sidecarOptions = () => ({fs: fs.promises, now: () => new Date().toISOString()});
const reportSidecarResult = (projectPath, result) => {
  try {
    if (!result || result.ok) return;
    console.warn(`[metadata] 旁路文件写出失败 ${projectPath}: ${result.error}`);
    if (sidecarNoticeShown.has(projectPath)) return;
    sidecarNoticeShown.add(projectPath);
    // 常见失败给出可读原因，其余显示原始信息
    const reason = sidecarErrorReason(result.error);
    const error = reason ? FormatMessage.string({id: `metadata.sidecarReason.${reason}`}) : result.error;
    Message.warring({
      title: FormatMessage.string({id: 'metadata.sidecarWriteFailed', data: {error}}),
      time: 5000,
    });
  } catch (e) {
    // 提示失败不得影响保存
  }
};

// 项目身份（metadataId）在保存队列内确定，避免每次调用各自生成导致漂移。优先级：
// 当前 redux 数据（仅当 redux 仍是本项目）→ 本次保存参数 → （普通保存、数据项目）工程旁已有旁路文件的
// projectId → 新生成。旁路文件兜底覆盖“恢复无 ID 的旧版本/备份后保存”；读取失败视为无旁路文件，不阻塞保存。
const hasMetadataId = value => typeof value === 'string' && value !== '';
// 可作全局 ID 段的 ID（非空且不含 ':'），自动保存只沿用这类 ID
const isUsableMetadataId = value => hasMetadataId(value) && value.indexOf(':') === -1;
const resolveSaveMetadataId = async (current, data, saveAs, info) => {
  if (hasMetadataId(current?.metadataId)) return current.metadataId;
  if (hasMetadataId(data?.metadataId)) return data.metadataId;
  if (!saveAs && info && (data?.module || 'data') === 'data') {
    return readSidecarProjectId(info, {fs: fs.promises});
  }
  return null;
};

// 保存成功后的 redux 发布。redux 已切换到其他项目（info 变化）时：不发布、不改 memoryCache，返回 false。
// 仍是本项目时：引用未变则发布 canonical 已存快照；落盘窗口内 redux 已被其他入口更新则不覆盖新变更
// （保持脏状态），只把本次落盘使用的 metadataId 并入当前数据，使下次保存沿用同一身份。
// 保存开始时 redux 就已不是本项目（排队期间切走又重新打开）：只并入 ID，不动 memoryCache。
// 另存为（savedPath 为新路径）时，指标库当前数据的模型来源仍相对旧位置 info：一并按新位置重算后并入。
const publishSavedProject = (dispatch, getState, start, tempData, info, savedPath) => {
  const core = getState()?.core || {};
  if (core.info !== info) return false;
  if (start.same) setMemoryCache('data', tempData);
  if (start.same && core.data === start.data) {
    dispatch(saveProjectSuccess(tempData));
    return true;
  }
  const current = core.data;
  if (current && typeof current === 'object') {
    const patch = {};
    if (current.metadataId !== tempData.metadataId) patch.metadataId = tempData.metadataId;
    if (current.module === 'metrics' && savedPath && savedPath !== info) {
      const links = rebaseModelLinks(current.modelLinks, info, savedPath);
      if (links !== current.modelLinks) patch.modelLinks = links;
    }
    if (Object.keys(patch).length > 0) dispatch(updateProject({...current, ...patch}));
  }
  return true;
};

export const saveProject = (data, title, saveAs, callback) => {
  const time = moment().format('YYYY-M-D HH:mm:ss');
  const baseData = {
    ...data,
    createdTime: saveAs ? time : data.createdTime || time,
    updatedTime: time,
    version,
  };
  return (dispatch, getState) => {
    const {info, mode} = getState()?.core || {};
    if (mode === READING) {
      callback && callback(new Error('Project is read only'));
      return Promise.resolve(false);
    }
    return queueProjectOperation(info, async () => {
      dispatch(openLoading(title));
      // 保存结果接缝：记录保存开始时的 redux 数据引用。异步落盘窗口内若出现
      // 新的项目更新（其他入口直接更新 redux），成功后不覆盖——保留新变更并保持
      // validateNeedSave 脏状态待下次保存；引用未变才发布 canonical 已存快照，
      // 使 redux 与 memoryCache('data') 引用一致（否则保存后恒判“未保存”）。
      // 排队期间可能已切换到其他项目：只在 redux 仍是本项目（info 相同）时使用其数据与 ID。
      const core = getState()?.core || {};
      const start = {same: core.info === info, data: core.data};
      let error;
      try {
        // 所有模块的项目文件都带稳定的 metadataId（补上的 ID 进入本次保存的数据）
        const knownId = await resolveSaveMetadataId(start.same ? start.data : null, baseData, saveAs, info);
        const {dataSource: tempData} = ensureProjectMetadataId(
          hasMetadataId(knownId) ? {...baseData, metadataId: knownId} : baseData, () => Math.uuid());
        if (saveAs) {
          const getName = p => basename(p, '.json').split('.')[0];
          // 指标库另存为：模型来源的相对路径按新文件位置重算（旧位置 info 解析出绝对路径）
          const rebasedLinks = (target, newPath) => (target.module === 'metrics'
            ? {modelLinks: rebaseModelLinks(target.modelLinks, info, newPath)} : {});
          const path = await saveJsonPromiseAs(tempData, (d, f) => {
            const oldData = JSON.parse(d.toString().replace(/^\uFEFF/, ''));
            oldData.name = getName(f);
            return JSON.stringify({...oldData, ...rebasedLinks(oldData, f)}, null, 2);
          });
          const name = getName(path);
          Object.assign(tempData, rebasedLinks(tempData, path));
          await withCallback(cb => addHistory({
            describe: tempData.describe || '', name, avatar: tempData.avatar || '', path,
          }, cb)(dispatch, getState));
          tempData.name = name;
          trackProjectVersion(path, tempData);
          // 已切换到其他项目时不得把其 info 改成本项目的新路径
          if (publishSavedProject(dispatch, getState, start, tempData, info, path)) {
            dispatch(updateProjectInfo(path));
          }
          // 旁路文件跟随另存为后的新路径
          reportSidecarResult(path, await writeModelSidecar(path, tempData, sidecarOptions()));
        } else {
          await saveProjectVersion(info, tempData, tempData.entities?.length > 1000);
          await withCallback(cb => getBackupAllFile({info, data: tempData}, cb));
          publishSavedProject(dispatch, getState, start, tempData, info);
          reportSidecarResult(info, await writeModelSidecar(info, tempData, sidecarOptions()));
        }
      } catch (err) {
        error = err;
        dispatch(saveProjectFail(err));
      } finally {
        dispatch(closeLoading());
      }
      callback && callback(error);
      return !error;
    });
  };
};

export const close = () => {
  return {
    type: CLOSE_PROJECT,
  };
};

export const closeProject = (type) => {
  return (dispatch) => {
    dispatch(optReset(type));
    dispatch(close());
  };
};

export const readProject = (path, title, getState, type, isDemoProject, mode = EDIT) => {
  return (dispatch) => {
    dispatch(openLoading(title)); // 开启全局loading
    const config = getState()?.config?.data[0];
    // 判断项目文件是否为只读权限
    readJsonPromise(path, true)
      .then((data) => {
        if (isProjectData(data)) trackProjectVersion(path, data);
        if (!isProjectData(data)) {
          // 无效的项目
          const err = new Error(allLangData[config.lang].invalidProjectData);
          dispatch(readProjectFail(err));
          dispatch(closeLoading(STATUS[2], err));
        } else if (!isDemoProject && mode !== READING) {
          const newData = transformationData(data);
          // 将打开的项目记录存储到用户信息中
          addHistory({
            describe: newData.describe || '',
            name: newData.name || '',
            avatar: newData.avatar || '',
            path,
          }, (err) => {
            if (!err) {
              setMemoryCache('data', newData);
              dispatch(readProjectSuccess(newData, path, isDemoProject, mode));
              dispatch(closeLoading(STATUS[1], null, '', type));
            } else {
              dispatch(readProjectFail(err));
              dispatch(closeLoading(STATUS[2], err));
            }
          })(dispatch, getState);
        } else {
          const newData = transformationData(data);
          setMemoryCache('data', newData);
          dispatch(readProjectSuccess(newData, path, isDemoProject, mode));
          dispatch(closeLoading(STATUS[1], null, '', type));
        }
      })
      .catch((err) => {
        dispatch(readProjectFail(err));
        dispatch(closeLoading(STATUS[2], err));
      });
  };
};

export const openDemoProject = (h, t, title, type) => {
  return (dispatch, getState) => {
    dispatch(openLoading(title));
    let tempH = h;
    let isDemoProject = t || getState().core.isDemoProject;
    if (!tempH) {
      tempH = template[isDemoProject];
    }
    const data = transformationData(needsMigration('3.5.0', tempH.version)
      ? reduceProject(tempH, 'defKey') : tempH);
    setMemoryCache('data', data);
    dispatch(readProjectSuccess(data, '', isDemoProject, EDIT));
    dispatch(closeLoading(STATUS[1], null, '', type));
  };
};

export const openProject = (title, type, path, suffix, isDemoProject, mode) => {
  // 从系统中选择项目 无需传递路径
  return (dispatch, getState) => {
    if (path) {
      readProject(path, title, getState, type, isDemoProject, mode)(dispatch);
    } else {
      const config = getState()?.config?.data[0];
      openProjectFilePath(allLangData[config.lang].invalidProjectFile, suffix).then((filePath) => {
        if (filePath) readProject(filePath, title, getState, type, isDemoProject, mode)(dispatch);
      }).catch((err) => {
        dispatch(readProjectFail(err));
        // 只派发失败不会有任何提示，需要同时把错误交给全局弹窗
        dispatch(closeLoading(STATUS[2], err));
      });
    }
  };
};

export const createProject = (data, path, title, type) => {
  return (dispatch, getState) => {
    dispatch(openLoading(title));
    // 如果传递的路径则直接保存 反之则需要选取路径
    return new Promise((res, rej) => {
      if (!path) {
        openFileOrDirPath([], ['openDirectory']).then((dir) => {
          res(dir);
        }).catch(rej);
      } else {
        // 校验目录是否存在 如果不存在则需要创建
        ensureDirectoryExistence(path);
        res(path);
      }
    }).then((projectDir) => {
      if (!projectDir) {
        dispatch(closeLoading());
        return;
      }
      // 拼接路径和项目名
      const realFilePath = dirSplicing(projectDir, `${data.name}.${projectSuffix}.json`);
      const config = getState()?.config?.data[0];
      if (fileExists(realFilePath)) {
        throw new Error(allLangData[config.lang].createProjectExists);
      } else {
        const time = moment().format('YYYY-M-D HH:mm:ss');
        // 新项目创建即带 metadataId（调用方已给出则保留），避免首次保存时沿用同名位置残留旁路文件中的旧身份。
        // 指标库（module=metrics）不合并数据项目空模板：文件里只有指标库结构，不带模型集合与数据项目默认配置
        const {dataSource: newData} = ensureProjectMetadataId({
          ...(data?.module === 'metrics' ? {} : emptyProject),
          ...data,
          version,
          createdTime: time,
          updatedTime: time,
        }, () => Math.uuid());
        return saveJsonPromise(realFilePath, newData, false, true, true).then(async () => {
          trackProjectVersion(realFilePath, newData);
          // 数据项目立即写出旁路文件，覆盖可能残留的旧文件；失败只告警
          reportSidecarResult(realFilePath, await writeModelSidecar(realFilePath, newData, sidecarOptions()));
          addHistory({
            describe: newData.describe || '',
            name: newData.name || '',
            avatar: newData.avatar || '',
            path: realFilePath,
          }, (err) => {
            if (!err) {
              dispatch(createProjectSuccess(newData, realFilePath));
              dispatch(closeLoading(STATUS[1], null, '', type));
            } else {
             // dispatch(createProjectError(err));
              dispatch(closeLoading(STATUS[2], err));
            }
          })(dispatch, getState);
        }).catch((err) => {
          dispatch(createProjectError(err));
          dispatch(closeLoading(STATUS[2], err));
        });
      }
    }).catch((err) => {
      dispatch(closeLoading(STATUS[2], err));
     // dispatch(createProjectError(err));
    });
  };
};

export const removeAllVersionProjectData = (title) => {
  return (dispatch, getState) => {
    const project = getState()?.core?.info;
    dispatch(openLoading(title));
    removeAllVersionProject(project);
    dispatch(removeAllVersionSuccess());
    dispatch(closeLoading(STATUS[1], null));
  };
};

export const updateProject = (data) => {
  return {
    type: UPDATE_PROJECT,
    data,
  };
};

// 改名/移动成功后迁移旁路文件（失败时删除旧文件）；任何错误都不影响改名结果
const moveSidecarAfterRename = async (oldFilePath, newFilePath, projectName) => {
  try {
    const result = await moveModelSidecar(oldFilePath, newFilePath, {fs: fs.promises, projectName});
    if (!result.ok) console.warn(`[metadata] 旁路文件迁移失败 ${oldFilePath}: ${result.error}`);
  } catch (e) {
    // 迁移失败不得回滚已完成的改名
  }
};

export const renameProject = (newData, oldData, title, dataInfo) => {
  return (dispatch, getState) => {
    const oldFilePath = dirSplicing(dataInfo.path, '');
    const newFilePath = dirSplicing(newData.path, `${newData.name}.${projectSuffix}.json`);
    return queueProjectOperation(oldFilePath, async () => {
      dispatch(openLoading(title));
      const config = getState()?.config?.data[0];
      const moving = oldFilePath !== newFilePath;
      const rollbackDirectories = [];
      const oldHistory = {...oldData, path: oldFilePath};
      const newHistory = {
        describe: newData.describe || '',
        name: newData.name || '',
        avatar: newData.avatar || '',
        path: newFilePath,
      };
      let oldContents;
      let written = false;
      let historyAttempted = false;
      try {
        if (moving && fileExists(newFilePath)) {
          throw new Error(allLangData[config.lang].createProjectExists);
        }
        oldContents = await extractFile(oldFilePath);
        if (moving) {
          // 两个目录全部校验通过后才开始迁移，避免只完成一半。
          renameVersion(oldFilePath, newFilePath, oldData, newData, true);
          renameBackupAllFile(oldFilePath, newFilePath, oldData, newData, true);
          rollbackDirectories.push(renameVersion(oldFilePath, newFilePath, oldData, newData));
          rollbackDirectories.push(renameBackupAllFile(oldFilePath, newFilePath, oldData, newData));
        }
        const merged = {...oldData, ...newData, updatedTime: moment().format('YYYY-M-D HH:mm:ss')};
        // 指标库：模型来源存的是相对项目文件的路径，移动/改名后按新文件位置重算（同目录改名时不变）
        if (merged.module === 'metrics' && Array.isArray(merged.modelLinks)) {
          merged.modelLinks = rebaseModelLinks(merged.modelLinks, oldFilePath, newFilePath);
        }
        await saveJsonPromise(newFilePath, _.omit(merged, ['path']), false, moving, true);
        written = true;
        historyAttempted = true;
        await withCallback(cb => updateHistory(oldHistory, newHistory, cb)(dispatch, getState));
        // 项目与全部历史落盘成功后，最后才删除旧文件。
        if (moving) {
          deleteFile(oldFilePath);
          await moveSidecarAfterRename(oldFilePath, newFilePath, newData.name);
        }
        dispatch(closeLoading(STATUS[1], null));
        return true;
      } catch (err) {
        const rollbackErrors = [];
        if (historyAttempted) {
          await withCallback(cb => updateHistory(newHistory, oldHistory, cb)(dispatch, getState))
            .catch(e => rollbackErrors.push(e.message));
        }
        if (written) {
          try {
            if (moving) deleteFile(newFilePath);
            else await saveJsonPromise(oldFilePath, oldContents.toString());
          } catch (e) { rollbackErrors.push(e.message); }
        }
        rollbackDirectories.reverse().forEach((rollback) => {
          try { rollback(); } catch (e) { rollbackErrors.push(e.message); }
        });
        if (rollbackErrors.length) err.message += `; rollback: ${rollbackErrors.join('; ')}`;
        dispatch(closeLoading(STATUS[2], err));
        return false;
      }
    });
  };
};

export const removeProject = (data, title) => {
  return (dispatch, getState) => {
    dispatch(openLoading(title));
    // 删除项目
    deleteFile(data.path);
    // 更新历史记录
    removeHistory(data)(dispatch, getState);
    // 一并删除旁路文件，避免同名新项目沿用已删除项目的身份、指标库同步到冻结的孤儿快照；失败只记日志
    return removeModelSidecar(data.path, {fs: fs.promises}).then((result) => {
      if (!result.ok) console.warn(`[metadata] 旁路文件删除失败 ${data.path}: ${result.error}`);
    }).catch(() => {});
  };
};
