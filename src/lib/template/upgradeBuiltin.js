import legacy from './builtin-legacy.json';
import {builtinHash} from './builtin-hash';

// 每个工程都保存着自己的模板和规则副本。打开旧工程时，把“与历史内置版本完全一致”的
// 文本换成当前内置版本；用户改过的内容指纹对不上，一律保留。没有需要替换的内容时返回原对象。
export const upgradeBuiltin = (dataSource, builtin) => {
  const current = builtin?.profile?.codeTemplates;
  if (!dataSource?.profile || !current) return dataSource;
  const dialectOf = (source, id) => ((source.profile.dataTypeSupports || [])
    .find(s => s.id === id)?.defKey || '').toLocaleLowerCase();
  const latest = {};
  current.filter(t => t.type === 'dbDDL').forEach((t) => {
    latest[dialectOf(builtin, t.applyFor)] = t;
  });
  let changed = false;
  const codeTemplates = (dataSource.profile.codeTemplates || []).map((t) => {
    const dialect = t.type === 'dbDDL' ? dialectOf(dataSource, t.applyFor) : '';
    const target = dialect && latest[dialect];
    const known = target && legacy.templates[dialect];
    if (!known) return t;
    const replaced = Object.keys(known).filter(key => t[key] && target[key]
      && t[key] !== target[key] && known[key].includes(builtinHash(t[key])));
    if (!replaced.length) return t;
    changed = true;
    return replaced.reduce((p, key) => ({...p, [key]: target[key]}), t);
  });
  const latestRules = builtin.namingRules || [];
  const namingRules = (dataSource.namingRules || []).map((rule) => {
    const known = legacy.rules[rule.id];
    const target = known && latestRules.find(r => r.id === rule.id);
    if (!target || target.programCode === rule.programCode
      || !known.includes(builtinHash(rule.programCode))) return rule;
    changed = true;
    return {...rule, programCode: target.programCode};
  });
  if (!changed) return dataSource;
  return {
    ...dataSource,
    ...(dataSource.namingRules ? {namingRules} : {}),
    profile: {...dataSource.profile, codeTemplates},
  };
};
