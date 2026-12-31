// 删除表 表更名 增加字段 删除字段 修改字段

import _ from 'lodash/object';
import {_getDefaultTemplate, _transform, _getTemplateString, _getDataByChanges} from './utils';

const refactorEntityFields = (fields, currentDataSource, db) => {
  return fields.map(f => ({...f, ..._transform(f, currentDataSource, db)}));
}


/**
 * 深度比较两个 obj 是否值相同<br/>
 * 会比较 obj 的属性值是否相同<br/>
 * 如果是数组，会按照顺序进行比对, 哪怕元素一样, 顺序不一样也会返回 false <br/>
 * @param x
 * @param y
 * @returns {boolean|this is string[]}
 */
const deepCompareObj = (x, y) => {
    // 如果x或y 都是 null 或者 undefined, 则直接返回 true
    if (x === y) {
        return true;
    }
    // 如果x或y 只有一个是 null 或者 undefined, 则直接返回 false
    if (!x || !y) {
        return false;
    }

    const xKeys = Object.keys(x);
    const yKeys = Object.keys(y);
    if (xKeys.length !== yKeys.length) {
        return false;
    }
    return xKeys.every(key => {
            if (typeof x[key] === 'object' && typeof y[key] === 'object') {
                return deepCompareObj(x[key], y[key]);
            }
            return x[key] === y[key];
        }
    );
};

const compareObj = (current, pre, names, omitNames = [], refactor) => {
  const compareNames = names || [...new Set(Object.keys(current).concat(Object.keys(pre)))];
  return compareNames.filter(n => !omitNames.includes(n)).reduce((p, n) => {
    if (!(n in current) && (n in pre)) {
      return p.concat({opt: 'delete', data: n});
    } else if (!(n in pre) && (n in current)) {
      return p.concat({opt: 'add', data: n});
    } else if (current[n] !== pre[n]) {
      if (refactor && (Array.isArray(current[n]) || Array.isArray(pre[n]))) {
        return p.concat(refactor(current[n], pre[n]));
      }
      if (typeof current[n] === 'object' && deepCompareObj(current[n], pre[n])) {
          // 如果前后值深度比较后相同, 则不进行处理
          return p;
      }
      return p.concat({opt: 'update', data: n, pre: pre[n], new: current[n]});
    }
    return p;
  }, []);
}

const compareArray = (current = [], pre = [], type, names, omitNames, id = 'id', refactor) => {
  const changes = pre.reduce((p, n) => {
    if(current.findIndex(d => d[id] === n[id]) < 0) {
      return p.concat({opt: 'delete', data: {...n, type}, type});
    }
    return p;
  }, []);
  return current.reduce((p, n) => {
    if (pre.findIndex(c => c[id] === n[id]) < 0) {
      return p.concat({opt: 'add', data: n, type});
    } else {
      const cData = n;
      const pData = pre[pre.findIndex(c => c[id] === n[id])];
      let baseChanged;
      const baseChanges = compareObj(cData, pData, names, omitNames, refactor);
      if (baseChanges.length > 0) {
        baseChanged = {
          changeNames: baseChanges.map(c => c.data),
          before: names ? _.pick(pData, names) : pData,
          after:  names ? _.pick(cData, names) : cData,
        }
      }
      if (baseChanged) {
        return p.concat({
          type,
          opt: 'update',
          data: {
            [id]: cData[id],
            ...baseChanged,
          },
        });
      }
      return p;
    }
  }, [...changes]);
}

// 根据变更信息生成SQL
export const getChanges = (changes, currentDataSource, lang) => {
  return _getDataByChanges(changes, currentDataSource, lang);
}

// 根据变更信息生成提示信息
export const getMessageByChanges = (changes, dataSource, lang) => {
  // const getLangString = (type, name) => {
  //   if (type === 'entity' || type === 'view') {
  //     return `tableBase.${name}`;
  //   } else if (type === 'index') {
  //     if (name === 'defKey') {
  //       return 'tableHeaders.indexesName';
  //     } else if (name === 'unique') {
  //       return 'tableHeaders.indexIsUnique';
  //     } else if (name === 'comment') {
  //       return 'tableHeaders.indexComment';
  //     }
  //     return `tableHeaders.${name}`;
  //   }
  //   return `tableHeaders.${name}`;
  // }
  // return changes.reduce((c, n) => {
  //   const parent = n.parent?.[0] || initParent;
  //   if (n.opt === 'update') {
  //     // return c.concat((n.data?.changes || []).reduce((a, b) => {
  //     //   if (b.changes) {
  //     //     return a.concat(getMessageByChanges(b.changes, {
  //     //       defName: `${parent?.defName || parent?.defKey}.${n.data?.oldData?.defName || n.data?.oldData?.defKey}`
  //     //     }, 'fieldDefKey'));
  //     //   }
  //     //   // 1. 修改表[表代码/表名称]，代码：[OLD -> NEW]
  //     //   return c.concat(`${FormatMessage.string({id: `versionData.${n.opt}Data`})}${FormatMessage.string({id: `versionData.${n.type === 'index.field' ? 'indexField' : n.type}`})}[${parent ? `${parent?.defName || parent?.defKey}.` : ''}${n.data?.oldData?.[id || 'defName'] || n.data?.oldData?.defKey}], ${FormatMessage.string({id: `${getLangString(n.type, b.type)}`})}: [${b.pre} -> ${b.new}]`);
  //     //   //return a.concat(`${FormatMessage.string({id: `versionData.${n.opt}Data`})}${parent ? `${FormatMessage.string({id: `versionData.${parent.type}`})}[${parent?.defName || parent?.defKey}]` : ''}${FormatMessage.string({id: `versionData.${n.type === 'index.field' ? 'indexField' : n.type}`})}[${n.data?.oldData?.[id || 'defName'] || n.data?.oldData?.defKey}][${FormatMessage.string({id: `${getLangString(n.type, b.type)}`})}][${b.pre}===>${b.new}]`);
  //     // }, []));
  //     return c.concat((n.data?.changes || []).reduce((a, b) => {
  //       return a.concat(b.changes ? [] : `${FormatMessage.string({id: `versionData.${n.opt}Data`})}${FormatMessage.string({id: `versionData.${n.type === 'index.field' ? 'indexField' : n.type}`})}[${parent ? `${parent?.defName || parent?.defKey}.` : ''}${n.data?.oldData?.[id || 'defName'] || n.data?.oldData?.defKey}], ${FormatMessage.string({id: `${getLangString(n.type, b.type)}`})}: [${b.pre} -> ${b.new}]`)
  //           .concat(getMessageByChanges(b.changes || [], {
  //             defName: parent ? `${parent?.defName || parent?.defKey}.${n.data?.oldData?.defName || n.data?.oldData?.defKey}` : `${n.data?.oldData?.defName || n.data?.oldData?.defKey}`
  //           }, 'fieldDefKey'));
  //     }, []));
  //    // return c.concat(`${FormatMessage.string({id: `versionData.${n.opt}Data`})}${FormatMessage.string({id: `versionData.${n.type === 'index.field' ? 'indexField' : n.type}`})}[${parent ? `${parent?.defName || parent?.defKey}.` : ''}${n.data?.oldData?.[id || 'defName'] || n.data?.oldData?.defKey}], ${FormatMessage.string({id: `${getLangString(n.type, b.type)}`})}: [${b.pre} -> ${b.new}]`);
  //   } else if (n.opt === 'delete') {
  //     return c.concat(`${FormatMessage.string({id: `versionData.${n.opt}Data`})}${FormatMessage.string({id: `versionData.${n.type === 'index.field' ? 'indexField' : n.type}`})}:${parent ? `${parent?.defName || parent?.defKey}.` : ''}${n.data?.[id || 'defName'] || n.data?.defKey}`);
  //   } else {
  //     // 新增字段:表名称.字段名 数据类型
  //     return c.concat(`${FormatMessage.string({id: `versionData.${n.opt}Data`})}${FormatMessage.string({id: `versionData.${n.type === 'index.field' ? 'indexField' : n.type}`})}:${parent ? `${parent?.defName || parent?.defKey}.` : ''}${n.data?.current?.[id || 'defName'] || n.data?.current?.defKey}${(n.data?.current?.type && parent) ? ` ${n.data?.current?.type}` : ''}`);
  //   }
  // },  []);
  try {
    const code = _.get(dataSource, 'profile.default.db', dataSource.profile?.dataTypeSupports[0]?.id);
    const allTemplate = _.get(dataSource, 'profile.codeTemplates', []);
    const codeTemplate = allTemplate.filter(t => t.applyFor === code)[0] || {};
    const sqlSeparator = _.get(dataSource, 'profile.sql.delimiter', ';');
    // const DDLToggleCase = dataSource?.profile?.DDLToggleCase || '';
    // if (DDLToggleCase) {
    //   return DDLToggleCase === 'U' ? sqlString.toLocaleUpperCase() : sqlString.toLocaleLowerCase();
    // }
    return _getTemplateString(codeTemplate.message || _getDefaultTemplate(code, 'message', dataSource, lang), {
      changes,
      separator: sqlSeparator,
    }, false, dataSource, code);
  } catch (e) {
    return JSON.stringify(e.message, null, 2);
  }
};

// 主键变更：按字段 id 比较，单纯改字段名不算主键变更
const calcPkChanged = (currentFields = [], preFields = [], key = 'id', name = 'defKey') => {
  const pick = fields => fields.filter(f => f.primaryKey);
  const current = pick(currentFields);
  const pre = pick(preFields);
  if (current.length === pre.length && current.every(c => pre.some(p => p[key] === c[key]))) {
    return null;
  }
  return {before: pre.map(f => f[name]), after: current.map(f => f[name])};
};

// 库里读到的默认值和模型里的写法不同（引号、类型转换、括号、数值精度），归一化后再比较
const normalizeDefault = (field) => {
  if (field.autoIncrement) return '';
  let value = field.defaultValue === null || field.defaultValue === undefined
    ? '' : String(field.defaultValue).trim();
  if (/^nextval\(/i.test(value)) return '';
  value = value.replace(/::[\w\s."[\]]+(\([\d,\s]*\))?$/, '').trim();
  while (/^\([\s\S]*\)$/.test(value)) value = value.slice(1, -1).trim();
  const quoted = /^N?'([\s\S]*)'$/i.exec(value);
  if (quoted) value = quoted[1].replace(/''/g, "'");
  if (value !== '' && /^[+-]?\d+(\.\d+)?$/.test(value)) return String(Number(value));
  if (quoted) return value;
  value = value.toLocaleLowerCase();
  if (value === 'null') return '';
  if (/^(now\(\)|current_timestamp(\(\d*\))?|sysdate|getdate\(\)|localtimestamp(\(\d*\))?)$/.test(value)) {
    return 'current_timestamp';
  }
  return value;
};

// 只用于比较的字段：一侧没有提供某个属性（如自定义元数据）时，不当作差异
const alignFields = (fields, others) => {
  const unknown = v => v === null || v === undefined;
  return fields.map((f) => {
    const other = others.find(o => o.defKey === f.defKey) || f;
    const bool = (name, calc) => (unknown(other[name]) ? null : calc);
    return {
      ...f,
      defName: f.defName || '',
      comment: f.comment || '',
      primaryKey: bool('primaryKey', !!f.primaryKey),
      // 主键在库里总是非空
      notNull: bool('notNull', !!(f.notNull || f.primaryKey)),
      defaultValue: 'defaultValue' in other ? normalizeDefault(f) : null,
    };
  });
};
const symmetricAlign = (current, pre) => {
  // 任一侧缺失的属性，两侧都置为 null
  const c = alignFields(current, pre);
  const p = alignFields(pre, current);
  const names = ['primaryKey', 'notNull', 'defaultValue'];
  const blank = (list, others) => list.map((f) => {
    const other = others.find(o => o.defKey === f.defKey);
    return names.reduce((r, n) => (other && other[n] === null ? {...r, [n]: null} : r), f);
  });
  return [blank(c, p), blank(p, c)];
};

export const simplePackageChanges = (currentDataSource, preDataSource, db, needRefactor) => {
  const setNull = (data) => {
    if (data.length > 0) {
      return data;
    }
    return null;
  };
  const ignoreCase = (data) => {
    // 忽略名字和类型的大小写
    const parseNumber = (d) => {
      const n = parseInt(d, 10);
      if (isNaN(n)) {
        return d;
      }
      return n;
    }
    return data.map(d => {
      const fields = (d.fields || []).map(f => {
        return {
          ...f,
          defKey: f.defKey?.toLocaleLowerCase(),
          originDefKey: f.defKey,
          originType: f.type,
          type: f.type?.toLocaleLowerCase(),
          len: f.len === null ? '' : parseNumber(f.len),
          scale: f.scale === null ? '' : parseNumber(f.scale),
        }
      });
      return {
        ...d,
        defKey: d.defKey?.toLocaleLowerCase(),
        originDefKey: d.defKey,
        fields,
        indexes: id2FieldDefKey(d.indexes, d.fields || []),
      }
    })
  };
  // dbType 默认按工程默认数据库转换，比对时要跟随所连接的数据库
  const transformField = (f, source, code) => {
    const temp = _transform(f, source, code);
    return {...f, ...temp, dbType: temp.type || f.type};
  };
  const currentDb = db || _.get(currentDataSource, 'profile.default.db', currentDataSource.profile?.dataTypeSupports[0]?.id);
  const currentData = ignoreCase(currentDataSource.entities.map(e => {
    return {
      ...e,
      fields: (e.fields || [])
          .map(f => transformField(f, currentDataSource, currentDb))
    }
  }));
  const currentDbData = currentDataSource.profile?.dataTypeSupports?.filter(d => d.id === currentDb)[0];
  const preDb = preDataSource.profile?.dataTypeSupports?.filter(d => d?.defKey?.toLocaleLowerCase() === currentDbData?.defKey?.toLocaleLowerCase())[0]?.id
      || _.get(preDataSource, 'profile.default.db', preDataSource.profile?.dataTypeSupports[0]?.id);
  const preData = ignoreCase(needRefactor ? (preDataSource.entities || []).map(e => {
    return {
      ...e,
      fields: (e.fields || [])
          .map(f => transformField(f, preDataSource, preDb))
    }
  }) : preDataSource.entities);
  const type = 'entity';
  const changes = [];
   preData.forEach((p) => {
    if(currentData.findIndex(d => d.defKey === p.defKey) < 0) {
      changes.push({opt: 'delete', data: {...p, type}, type});
    }
  });
  return currentData.reduce((p, n) => {
    if (preData.findIndex(c => c.defKey === n.defKey) < 0) {
      return p.concat({opt: 'add', data: {...n, type}, type});
    } else {
      const cData = n;
      const pData = preData[preData.findIndex(c => c.defKey === n.defKey)];
      // 1.比较基础信息
      let baseChanged, fieldChanged;
      const baseNames = ['defKey', 'defName', 'comment'];
      const baseChanges = compareObj(cData, pData, baseNames);
      if (baseChanges.length > 0) {
        baseChanged = {
          changeNames: baseChanges.map(c => c.data),
          before: _.pick({
            ...pData,
            defKey: pData.originDefKey,
          }, baseNames),
          after:  _.pick({
            ...cData,
            defKey: cData.originDefKey,
          }, baseNames)
        }
      }
      // 2.字段调整
      const [cFields, pFields] = symmetricAlign(cData.fields, pData.fields);
      const fieldsChange = compareArray(cFields, pFields, 'field',
          ['defName', 'comment', 'type', 'len', 'scale', 'primaryKey', 'notNull', 'defaultValue'], [], 'defKey');
      const known = list => list.every(f => f.primaryKey !== null);
      const pkChanged = known(cFields) && known(pFields)
        ? calcPkChanged(cData.fields, pData.fields, 'defKey', 'originDefKey') : null;
      if (fieldsChange.length > 0) {
        fieldChanged = {
          fieldAdded: setNull(fieldsChange.filter(c => c.opt === 'add').map(c => {
            const index = cData.fields.findIndex(f => f.defKey === c.data.defKey);
            return {
              ...cData.fields[index],
              index,
              defKey: c.data.originDefKey,
              type: c.data.originType,
              beforeFieldKey: cData.fields[index + 1]?.originDefKey || null,
              afterFieldKey: cData.fields[index - 1]?.originDefKey || null,
            }
          })),
          fieldRemoved: setNull(fieldsChange.filter(c => c.opt === 'delete').map(c => ({
            ...pData.fields.find(f => f.defKey === c.data.defKey),
            defKey: c.data.originDefKey,
            type: c.data.originType,
          }))),
          fieldModified: setNull(fieldsChange.filter(c => c.opt === 'update').map(c => {
            const cFIndex = (cData.fields || []).findIndex(f => f.defKey === c.data.defKey);
            const cF = (cData.fields || [])[cFIndex];
            const pFIndex = (pData.fields || []).findIndex(f => f.defKey === c.data.defKey);
            const pF =  (pData.fields || [])[pFIndex];
            // 部分数据库读不到自增信息，任一侧标记自增就保留，避免 MODIFY 时丢掉自增
            const autoIncrement = !!(cF.autoIncrement || pF.autoIncrement);
            return {
              ...c.data,
              defKey: cF.originDefKey || c.defKey,
              // 只是大小写不同的字段名不算改名，两侧都用库里的写法
              after: {
                ...cF,
                defKey: pF.originDefKey,
                autoIncrement,
                type: cF.originType,
              },
              before: {
                ...pF,
                defKey: pF.originDefKey,
                autoIncrement,
                type: pF.originType,
              }
            }
          }))
        }
      }
      if (baseChanged || fieldChanged) {
        return p.concat({
          type,
          opt: 'update',
          data: {
            id: cData.id,
            preDefKey: pData.originDefKey,
            pkChanged,
            baseInfo: _.pick({
              ...cData,
              defKey: cData.originDefKey
            }, baseNames),
            baseChanged: baseChanged || null,
            fieldAdded: null,
            fieldRemoved: null,
            fieldModified: null,
            propAdded: null,
            propRemoved: null,
            propModified: null,
            refEntityAdd: null,
            refEntityRemoved: null,
            indexAdded: null,
            indexRemoved: null,
            indexModified: null,
            ...fieldChanged,
            fullFields: (cData.fields || []).map(f => ({
              ...f,
              defKey:f.originDefKey,
              type: f.originType,
            })),
            newIndexes: cData.indexes || [],
            preFields: pData.fields || [],
          },
        });
      }
      return p;
    }
  }, changes).map(d => {
    if (d.opt !== 'update') {
      return {
        ...d,
        data: {
          ...d.data,
          defKey: d.data.originDefKey,
          fields: (d.data.fields || []).map(f => {
            return {
              ...f,
              defKey: f.originDefKey,
              type: f.originType,
            }
          })
        }
      }
    }
    return d;
  });
};

const id2FieldDefKey = (indexes = [], fields) => {
  return indexes.map(i => {
    return {
      ...i,
      fields: (i.fields || []).map(f => {
        const refFieldIndex = fields.findIndex(field => field.id === f.fieldDefKey);
        if(refFieldIndex > -1) {
          return {
            ...f,
            fieldDefKey: fields[refFieldIndex].defKey,
          };
        }
        return f;
      }),
    }
  })
}

export const packageChanges = (currentDataSource, preDataSource, db) => {
  const assembling = (current = [], pre = [], type) => {
    const setNull = (data) => {
      if (data.length > 0) {
        return data;
      }
      return null;
    };
    const refactorData = (d, c) => {
      const fields = refactorEntityFields(d.fields || [], c, db);
      const viewData = {};
      if (d.refEntities && d.refEntities.length > 0) {
        viewData.refEntities = (c.entities || [])
            .filter(e => d.refEntities.includes(e.id)).map(e => e.defKey);
      }
      return {
        ...d,
        fields,
        indexes: id2FieldDefKey(d.indexes, fields),
        ...viewData,
      }
    }
    const currentData = current.map(d => refactorData(d, currentDataSource));
    const preData = pre.map(d => refactorData(d, preDataSource));
    const changes = [];
    const allData = preData.reduce((p, n) => {
      if(p.findIndex(d => d.id === n.id) < 0) {
        changes.push({opt: 'delete', data: {...n, type}, type});
        return p.concat(n);
      }
      return p;
    }, [...currentData]);
    return currentData.reduce((p, n) => {
      if (preData.findIndex(c => c.id === n.id) < 0) {
        return p.concat({opt: 'add', data: {...n, type}, type});
      } else {
        const cData = n;
        const pData = preData[preData.findIndex(c => c.id === n.id)];
        // 1.比较基础信息
        // 'comment', 'defKey', 'defName'
        let baseChanged, propChanged, fieldChanged, refEntityChanged, indexChanged;
        const baseNames = ['comment', 'defKey', 'defName'];
        const baseChanges = compareObj(cData, pData, baseNames);
        if (baseChanges.length > 0) {
          baseChanged = {
            before: _.pick(pData, baseNames),
            after:  _.pick(cData, baseNames)
          }
        }
        // 2.字段调整
        const fieldsChange = compareArray(cData.fields, pData.fields, 'field', null, ['refDictData', 'extProps', 'domainData', 'uiHintData', 'notes',
          'attr1', 'attr2', 'attr3', 'attr4', 'attr5', 'attr6', 'attr7', 'attr8', 'attr9', 'baseType', 'baseTypeData']);
        if (fieldsChange.length > 0) {
          fieldChanged = {
            fieldAdded: setNull(fieldsChange.filter(c => c.opt === 'add').map(c => {
              const index = cData.fields.findIndex(f => f.id === c.data.id);
              return {
                ...c.data,
                index,
                beforeFieldKey: cData.fields[index + 1]?.defKey || null,
                afterFieldKey: cData.fields[index - 1]?.defKey || null,
              }
            })),
            fieldRemoved: setNull(fieldsChange.filter(c => c.opt === 'delete').map(c => c.data)),
            fieldModified: setNull(fieldsChange.filter(c => c.opt === 'update').map(c => c.data))
          }
        }
        // 3.扩展属性调整
        const propsChange = compareObj(cData.properties || {}, pData.properties || {});
        if (propsChange.length > 0) {
          propChanged = {
            propAdded: setNull(propsChange.filter(c => c.opt === 'add').map(c => {
              return {
                key: c.data,
                value: cData.properties[c.data],
              };
            })),
            propRemoved: setNull(propsChange.filter(c => c.opt === 'delete').map(c => {
              return {
                key: c.data,
                value: pData.properties[c.data],
              };
            })),
            propModified: setNull(propsChange.filter(c => c.opt === 'update').map(c => {
              return {
                before: {
                  key: c.data,
                  value: pData.properties[c.data],
                },
                after: {
                  key: c.data,
                  value: cData.properties[c.data],
                }
              };
            })),
          }
        }
        // 4.关联实体调整
        const refEntityChange = compareArray(cData.correlations || [], pData.correlations || [], type, [], [], 'refEntity');
        if (refEntityChange.length > 0) {
          refEntityChanged = {
            refEntityAdd: setNull(refEntityChange.filter(c => c.opt === 'add').map(c => {
              const data = allData[allData.findIndex(d => d.id === c.data.refEntity)];
              return _.pick(data, baseNames);
            })),
            refEntityRemoved: setNull(refEntityChange.filter(c => c.opt === 'delete').map(c => {
              const data = allData[allData.findIndex(d => d.id === c.data.refEntity)];
              return _.pick(data, baseNames);
            })),
          }
        }
        // 5. 索引调整indexes: Array(1)
        const indexChange = compareArray(cData.indexes || [],
            pData.indexes || [], type, baseNames.concat(['unique', 'fields']), [], 'id', (c, p) => {
          return compareArray(c, p, type);
        });
        if (indexChange.length > 0) {
          // 索引字段在 refactorData 中已经由 id 换成字段代码，并保持索引自己的字段顺序
          const calcIndexField = list => list.map(c => c.data);
          indexChanged = {
            indexAdded: setNull(calcIndexField(indexChange.filter(c => c.opt === 'add'))),
            indexRemoved: setNull(calcIndexField(indexChange.filter(c => c.opt === 'delete'))),
            indexModified: setNull(calcIndexField(indexChange.filter(c => c.opt === 'update'))),
          }
        }
        if (baseChanged || fieldChanged || propChanged || refEntityChanged || indexChanged) {
          return p.concat({
            type,
            opt: 'update',
            data: {
              id: cData.id,
              baseInfo: _.pick(cData, baseNames),
              baseChanged: baseChanged || null,
              fieldAdded: null,
              fieldRemoved: null,
              fieldModified: null,
              propAdded: null,
              propRemoved: null,
              propModified: null,
              refEntityAdd: null,
              refEntityRemoved: null,
              indexAdded: null,
              indexRemoved: null,
              indexModified: null,
              ...fieldChanged,
              ...propChanged,
              ...refEntityChanged,
              pkChanged: calcPkChanged(cData.fields, pData.fields),
              indexChanged: !!indexChanged,
              ...indexChanged,
              fullFields: cData.fields || [],
              newIndexes: cData.indexes || [],
            },
          });
        }
        return p;
      }
    }, [...changes]);
  };
  return assembling(currentDataSource.entities, preDataSource.entities, 'entity')
      .concat(assembling(currentDataSource.views, preDataSource.views, 'view'))
}

// ---------- 库比对脚本 ----------
// 数据库里没有字段 id，只能按名称比对，“改名”和“删旧建新”无法区分。
// 因此会丢数据或需要确认的语句（删字段、疑似改名、改主键）只以注释形式给出，由用户确认后执行。
const sameText = (a, b) => !!a && !!b && String(a).trim() === String(b).trim();
const renameScore = (removed, added, removedIndex, addedIndex) => {
  const typeText = f => [f.type, f.len, f.scale]
    .map(v => String(v === null || v === undefined ? '' : v).toLocaleLowerCase()).join();
  return (sameText(removed.defName, added.defName) ? 3 : 0)
    + (typeText(removed) === typeText(added) ? 2 : 0)
    + (removedIndex === addedIndex ? 1 : 0);
};
const matchRenames = (removed, added, preFields) => {
  const pairs = [];
  removed.forEach((r) => {
    const removedIndex = preFields.findIndex(f => f.originDefKey === r.defKey);
    added.forEach((a) => {
      const score = renameScore(r, a, removedIndex, a.index);
      if (score >= 3) pairs.push({removed: r, added: a, score});
    });
  });
  const result = [];
  pairs.sort((a, b) => b.score - a.score).forEach((p) => {
    if (!result.some(r => r.removed === p.removed || r.added === p.added)) result.push(p);
  });
  return result;
};

export const getCompareChanges = (changes, dataSource, db, lang) => {
  // 使用所连接数据库的模板，而不是工程默认数据库的模板
  const source = db ? {
    ...dataSource,
    profile: {
      ...dataSource.profile,
      default: {...(dataSource.profile?.default || {}), db},
    },
  } : dataSource;
  const asComment = (list) => {
    const lines = _getDataByChanges(list, source, lang).split('\n')
      .filter(l => l.trim() && !/^\s*(\/\*|--)/.test(l)).map(l => `-- ${l}`);
    return lines.length ? lines : ['-- （当前数据库的模板没有生成对应语句，请手工处理）'];
  };
  const update = data => ({type: 'entity', opt: 'update', data});
  const confirms = [];
  const active = [];
  const entities = changes.filter(c => c.type === 'entity');
  const deletes = entities.filter(c => c.opt === 'delete');
  const names = list => (list || []).map(f => f.defKey?.toLocaleLowerCase());
  entities.filter(c => c.opt === 'add').forEach((c) => {
    const current = names(c.data.fields);
    const similar = deletes.find((d) => {
      const pre = names(d.data.fields);
      const shared = current.filter(n => pre.includes(n)).length;
      return shared > 0 && shared / Math.max(current.length, pre.length) >= 0.8;
    });
    if (!similar) {
      active.push(c);
      return;
    }
    const baseInfo = {defKey: c.data.defKey, defName: c.data.defName, comment: c.data.comment};
    confirms.push([
      `-- 表 ${c.data.defKey} 可能由 ${similar.data.defKey} 改名而来（字段基本相同），未生成建表语句。`,
      '-- 如果是改名，执行：',
      ...asComment([update({
        baseInfo, baseChanged: {before: {...baseInfo, defKey: similar.data.defKey}, after: baseInfo},
      })]),
      '-- 如果是新表，执行：',
      ...asComment([c]),
    ]);
  });
  entities.filter(c => c.opt === 'update').forEach((c) => {
    // 表名只是大小写不同时，以库里的写法为准
    const table = c.data.preDefKey || c.data.baseInfo.defKey;
    const baseInfo = {...c.data.baseInfo, defKey: table};
    const added = c.data.fieldAdded || [];
    const removed = c.data.fieldRemoved || [];
    const renames = matchRenames(removed, added, c.data.preFields || []);
    const pending = renames.map(r => r.added);
    // AFTER 不能引用还没确认的字段，向前找最近的可用字段
    const position = (field) => {
      let index = field.index - 1;
      while (index >= 0 && pending.some(p => p.index === index)) index -= 1;
      return {...field, afterFieldKey: index < 0 ? null : c.data.fullFields[index].defKey};
    };
    const fieldAdded = added.filter(f => !pending.includes(f)).map(position);
    const fieldModified = c.data.fieldModified || [];
    if (c.data.baseChanged || fieldAdded.length || fieldModified.length) {
      active.push(update({
        ...c.data,
        baseInfo,
        baseChanged: c.data.baseChanged && {
          before: {...c.data.baseChanged.before, defKey: table},
          after: {...c.data.baseChanged.after, defKey: table},
        },
        fieldAdded,
        fieldModified,
        fieldRemoved: null,
        pkChanged: null,
      }));
    }
    renames.forEach((r) => {
      confirms.push([
        `-- 表 ${table}：字段 ${r.added.defKey} 可能由 ${r.removed.defKey} 改名而来。`,
        '-- 如果是改名，执行：',
        ...asComment([update({baseInfo, fieldModified: [{
          before: r.removed, after: {...r.removed, defKey: r.added.defKey},
        }]})]),
        '-- 如果是新增字段并删除旧字段（旧字段的数据会丢失），执行：',
        ...asComment([update({baseInfo, fieldAdded: [position(r.added)], fieldRemoved: [r.removed]})]),
      ]);
    });
    removed.filter(f => !renames.some(r => r.removed === f)).forEach((f) => {
      confirms.push([
        `-- 表 ${table}：字段 ${f.defKey} 只存在于数据库。确认不再需要（数据会丢失）后执行：`,
        ...asComment([update({baseInfo, fieldRemoved: [f]})]),
      ]);
    });
    if (c.data.pkChanged) {
      const {before, after} = c.data.pkChanged;
      confirms.push([
        `-- 表 ${table}：主键不一致，数据库为 (${before.join(',')})，模型为 (${after.join(',')})。确认数据满足唯一和非空后执行：`,
        ...asComment([update({baseInfo, pkChanged: c.data.pkChanged})]),
      ]);
    }
  });
  const parts = active.length ? [_getDataByChanges(active, source, lang)] : [];
  if (deletes.length) {
    const limit = 20;
    confirms.push([
      `-- 以下 ${deletes.length} 张表只存在于数据库，不会生成删除语句：`,
      `--   ${deletes.slice(0, limit).map(d => d.data.defKey).join(', ')}${deletes.length > limit ? ' 等' : ''}`,
    ]);
  }
  if (confirms.length) {
    parts.push(['/* --------------- 需要确认，默认不执行 --------------- */']
      .concat(confirms.map(c => c.join('\n'))).join('\n'));
  }
  return parts.join('\n\n');
};

export const getMaxVersion = (sortData) => {
  const numArray = sortData[0]?.name?.split('.');
  if (!numArray) {
    return 'v1.0.0';
  }
  return numArray.map((v, i) => {
    if (i === numArray.length - 1) {
      return `${parseInt(v, 10) + 1}`
    }
    return v;
  }).join('.');
}
