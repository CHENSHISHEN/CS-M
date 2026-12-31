// 增量 DDL、库比对脚本、内置规则和旧模板升级：直接运行真实函数与真实内置模板
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const {spawnSync} = require('child_process');
const babel = require('@babel/core');

const ROOT = path.resolve(__dirname, '..');
const cache = new Map();
const load = (file) => {
  if (cache.has(file)) return cache.get(file).exports;
  const mod = {exports: {}};
  cache.set(file, mod);
  if (file.endsWith('.json')) {
    mod.exports = JSON.parse(fs.readFileSync(file, 'utf8'));
    return mod.exports;
  }
  const {code} = babel.transformFileSync(file, {
    babelrc: false, configFile: false, sourceType: 'module',
    presets: [[require.resolve('@babel/preset-env'), {targets: {node: 'current'}, modules: 'commonjs'}]],
    plugins: [require.resolve('@babel/plugin-proposal-optional-chaining')],
  });
  const localRequire = (name) => {
    if (!name.startsWith('.')) return require(name);
    const base = path.resolve(path.dirname(file), name);
    const found = ['', '.js', '/index.js'].map(s => base + s)
      .find(f => fs.existsSync(f) && fs.statSync(f).isFile());
    if (!found) throw new Error(`无法解析 ${name}（${file}）`);
    return load(found);
  };
  // eslint-disable-next-line no-new-func
  new Function('exports', 'require', 'module', code)(mod.exports, localRequire, mod);
  return mod.exports;
};
const lib = name => load(path.join(ROOT, 'src/lib', name));
const version = lib('datasource_version_util.js');
const utils = lib('utils.js');
const {upgradeBuiltin} = lib('template/upgradeBuiltin.js');
const empty = lib('template/empty.json');

const clone = v => JSON.parse(JSON.stringify(v));
const DB = Object.fromEntries(empty.profile.dataTypeSupports.map(s => [s.defKey, s.id]));
const DIALECTS = empty.profile.codeTemplates.filter(t => t.type === 'dbDDL')
  .map(t => empty.profile.dataTypeSupports.find(s => s.id === t.applyFor)?.defKey).filter(Boolean);
const TYPE = Object.fromEntries(empty.dataTypeMapping.mappings.map(m => [m.defKey, m.id]));
const field = (id, defKey, o = {}) => ({id, defKey, defName: defKey, comment: '', type: '', len: '', scale: '',
  primaryKey: false, notNull: false, autoIncrement: false, defaultValue: '', baseType: TYPE.string, ...o});
const table = (id, defKey, fields, o = {}) => ({id, type: 'P', defKey, defName: defKey, comment: '',
  properties: {}, indexes: [], correlations: [], fields, ...o});
const project = (entities, db = 'MYSQL') => {
  const d = clone(empty);
  d.entities = entities;
  d.views = [];
  d.profile.default.db = DB[db];
  return d;
};
const increment = (current, pre, db) => {
  const c = project(current, db);
  return version.getChanges(version.packageChanges(c, project(pre, db), DB[db]), c, 'zh');
};
// 去掉注释，只留会被执行的语句
const executable = sql => sql.split('\n').filter(l => !/^\s*(--|\/\*)/.test(l)).join('\n');

let passed = 0;
const failures = [];
const ok = (name, fn) => {
  try {
    fn();
    passed += 1;
  } catch (e) {
    failures.push(`${name}\n    ${e.message}`);
  }
};

const base = () => [table('A', 't', [
  field('1', 'id', {baseType: TYPE.int, primaryKey: true, notNull: true}),
  field('2', 'a', {len: 32}),
  field('3', 'b', {len: 32}),
])];

ok('内置模板与共用源文件一致', () => {
  const r = spawnSync(process.execPath, ['bin/sync-ddl-templates.js', '--check'], {cwd: ROOT, encoding: 'utf8'});
  assert.strictEqual(r.status, 0, `${r.stdout}${r.stderr}请运行 node bin/sync-ddl-templates.js`);
});

ok('14 种数据库都能生成增量脚本', () => {
  assert.strictEqual(DIALECTS.length, 14);
  DIALECTS.forEach((db) => {
    const next = base();
    next[0].fields.push(field('4', 'added', {len: 8}));
    const sql = increment(next, base(), db);
    assert.ok(/ALTER TABLE[\s\S]*added/.test(sql), `${db}: ${sql}`);
    assert.ok(!/没有默认模板|undefined|\[object/.test(sql), `${db}: ${sql}`);
  });
});

ok('PostgreSQL 系：默认值与非空语句带列名', () => {
  ['PostgreSQL', 'HighGo', 'Kingbase', 'GaussDB'].forEach((db) => {
    const pre = base();
    Object.assign(pre[0].fields[1], {notNull: true, defaultValue: "'x'"});
    const next = base();
    next[0].fields[1].defaultValue = "'y'";
    const sql = increment(next, pre, db);
    assert.ok(sql.includes("ALTER TABLE t ALTER COLUMN a SET DEFAULT 'y';"), sql);
    assert.ok(sql.includes('ALTER TABLE t ALTER COLUMN a DROP NOT NULL;'), sql);
    assert.ok(!/ALTER COLUMN (SET|DROP)/.test(sql), sql);
  });
});

ok('改类型使用新类型', () => {
  const next = base();
  Object.assign(next[0].fields[1], {baseType: TYPE.int, len: ''});
  assert.ok(increment(next, base(), 'PostgreSQL').includes('ALTER COLUMN a TYPE INTEGER USING a::INTEGER;'));
});

ok('SQLServer 默认值使用约束语法', () => {
  const next = base();
  next[0].fields[1].defaultValue = "'y'";
  const sql = increment(next, base(), 'SQLServer');
  assert.ok(sql.includes("ADD DEFAULT 'y' FOR [a];"), sql);
  assert.ok(!/ALTER COLUMN \[a\][^;]*DEFAULT/.test(sql), sql);
});

ok('主键变更不遗漏，单纯改名不算主键变更', () => {
  const next = base();
  Object.assign(next[0].fields[1], {primaryKey: true, notNull: true});
  assert.ok(/DROP PRIMARY KEY,\s+ADD PRIMARY KEY \(`id`,`a`\)/.test(increment(next, base(), 'MYSQL')));
  assert.ok(increment(next, base(), 'PostgreSQL').includes('ADD PRIMARY KEY (id,a);'));
  DIALECTS.forEach((db) => {
    assert.ok(/主键|PRIMARY KEY/.test(increment(next, base(), db)), `${db} 遗漏主键变更`);
  });
  const renamed = base();
  renamed[0].fields[0].defKey = 'pid';
  assert.ok(!/PRIMARY KEY/.test(increment(renamed, base(), 'MYSQL')));
});

ok('索引：只删除、改顺序、随字段改名', () => {
  const index = fields => [{id: 'i', defKey: 'ix', unique: false, fields: fields.map((f, i) => ({id: `x${i}`, fieldDefKey: f}))}];
  const pre = base();
  pre[0].indexes = index(['2', '3']);
  assert.ok(increment(base(), pre, 'MYSQL').includes('DROP INDEX ix ON t;'));
  assert.ok(increment(base(), pre, 'PostgreSQL').includes('DROP INDEX ix;'));
  const reordered = base();
  reordered[0].indexes = index(['3', '2']);
  assert.ok(increment(reordered, pre, 'MYSQL').includes('CREATE INDEX ix ON t(`b`,`a`);'));
  const renamed = base();
  renamed[0].indexes = index(['2', '3']);
  renamed[0].fields[1].defKey = 'a2';
  assert.ok(!/INDEX/.test(increment(renamed, pre, 'MYSQL')), '字段改名不需要重建索引');
});

ok('扩展属性：前后值正确并给出提示', () => {
  const pre = base();
  pre[0].properties = {'partitioned by': 'dt string'};
  const next = base();
  next[0].properties = {'partitioned by': 'month string'};
  const c = project(next, 'Hive');
  const changes = version.packageChanges(c, project(pre, 'Hive'), DB.Hive);
  assert.strictEqual(changes[0].data.propModified[0].before.value, 'dt string');
  assert.strictEqual(changes[0].data.propModified[0].after.value, 'month string');
  assert.ok(/需人工处理.*partitioned by.*dt string.*month string/.test(version.getChanges(changes, c, 'zh')));
});

ok('新增表：不带 DROP TABLE，包含索引', () => {
  const next = base().concat(table('N', 't_new', [field('n1', 'a', {len: 8})],
    {indexes: [{id: 'i', defKey: 'ix_n', unique: true, fields: [{id: 'x', fieldDefKey: 'n1'}]}]}));
  DIALECTS.forEach((db) => {
    const sql = increment(next, base(), db);
    assert.ok(/create table/i.test(sql) && !/drop\s+table/i.test(sql), `${db}: ${sql}`);
  });
  assert.ok(increment(next, base(), 'MYSQL').includes('CREATE UNIQUE INDEX ix_n ON t_new(`a`);'));
});

ok('Hive 建表语句没有占位符', () => {
  const create = properties => utils._getTemplateString(
    empty.profile.codeTemplates.find(t => t.applyFor === DB.Hive).createTable,
    {entity: {...table('H', 't', [
      {...field('1', 'amt'), type: 'double', len: 18, scale: 2},
      {...field('2', 'dt'), type: 'string'},
    ]), properties}}, false, project([], 'Hive'));
  const plain = create({});
  assert.ok(!/\[|\]|xxx|请在/.test(plain), plain);
  assert.ok(plain.includes('`amt` decimal(18,2)') && plain.includes('stored as orc'), plain);
  assert.ok(!/partitioned|location|external/.test(plain), plain);
  const full = create({'partitioned by': '(dt string)', location: '/data/t', external: 'true', 'stored as': 'parquet'});
  assert.ok(full.includes('create external table') && full.includes('partitioned by (`dt` string)')
    && full.includes("location '/data/t'") && full.includes('stored as parquet'), full);
  assert.strictEqual(full.match(/`dt`/g).length, 1, '分区字段不应同时出现在普通字段里');
});

// ---------- 库比对 ----------
const dbField = (defKey, o = {}) => ({...field(`db-${defKey}`, defKey, {baseType: '', type: 'varchar', len: 32, defName: ''}), ...o});
const modelField = (id, defKey, o = {}) => field(id, defKey, {baseType: '', type: 'VARCHAR', len: 32, defName: '', ...o});
const compare = (model, meta, db = 'PostgreSQL') => {
  const c = project(model, 'MYSQL');
  const changes = version.simplePackageChanges(c, {...c, entities: meta}, DB[db], true);
  return {changes, sql: version.getCompareChanges(changes, c, DB[db], 'zh')};
};

ok('库比对：等价写法不算差异', () => {
  [['0', '0.00'], ["'N/A'", "'N/A'::character varying"], ['CURRENT_TIMESTAMP', 'now()'], ["''", ''],
    ['', "nextval('t_id_seq'"], ['1', '((1))'], ['', 'NULL'], ['FALSE', 'false']].forEach(([a, b]) => {
    const {changes} = compare([table('A', 'T', [modelField('1', 'A', {defaultValue: a})])],
      [table('B', 't', [dbField('a', {defaultValue: b})], {defName: 'T'})]);
    assert.strictEqual(changes.length, 0, `${a} 与 ${b}: ${JSON.stringify(changes[0]?.data.fieldModified)}`);
  });
  // 主键在库里总是非空
  assert.strictEqual(compare([table('A', 't', [modelField('1', 'a', {primaryKey: true})])],
    [table('B', 't', [dbField('a', {primaryKey: true, notNull: true})])]).changes.length, 0);
});

ok('库比对：识别主键、非空、默认值差异', () => {
  [['primaryKey', true], ['notNull', true], ['defaultValue', "'x'"]].forEach(([name, value]) => {
    const {changes} = compare([table('A', 't', [modelField('1', 'a', {[name]: value})])], [table('B', 't', [dbField('a')])]);
    assert.ok(changes[0]?.data.fieldModified[0].changeNames.includes(name), `${name} 差异未识别`);
  });
});

ok('库比对：自定义元数据没有提供的属性不算差异', () => {
  const meta = dbField('a');
  delete meta.primaryKey;
  delete meta.notNull;
  delete meta.defaultValue;
  const model = modelField('1', 'a', {primaryKey: true, notNull: true, defaultValue: "'x'"});
  assert.strictEqual(compare([table('A', 't', [model])], [table('B', 't', [meta])]).changes.length, 0);
});

ok('库比对：改名、删字段、改主键只以注释给出', () => {
  const {sql} = compare(
    [table('A', 't', [modelField('1', 'id'), modelField('2', 'new_c', {defName: '名称'}), modelField('3', 'k', {primaryKey: true, notNull: true})])],
    [table('B', 't', [dbField('id'), dbField('old_c', {defName: '名称'}), dbField('k', {notNull: true}), dbField('gone', {type: 'int4', len: ''})])]);
  const run = executable(sql);
  assert.ok(!/DROP|new_c|PRIMARY KEY/.test(run), run);
  assert.ok(sql.includes('-- ALTER TABLE t RENAME COLUMN old_c TO new_c;'), sql);
  assert.ok(sql.includes('-- ALTER TABLE t DROP COLUMN gone;'), sql);
  assert.ok(sql.includes('-- ALTER TABLE t ADD PRIMARY KEY (k);'), sql);
});

ok('库比对：疑似改名的表不建新表，也不删除库里的表', () => {
  const cols = make => [make('a'), make('b')];
  const {sql} = compare([table('A', 'new_t', cols(k => modelField(k, k)))],
    [table('B', 'old_t', cols(k => dbField(k))), table('C', 'other', [dbField('z')])]);
  assert.ok(!/TABLE/.test(executable(sql)), sql);
  assert.ok(sql.includes('-- ALTER TABLE old_t RENAME TO new_t;'), sql);
});

ok('库比对：使用所连接数据库的语法和类型', () => {
  const {sql} = compare([table('A', 't', [modelField('1', 'a'), field('2', 'n', {baseType: TYPE.int})])],
    [table('B', 't', [dbField('a')])], 'PostgreSQL');
  assert.ok(sql.includes('ALTER TABLE t ADD COLUMN n INTEGER;'), sql);
});

ok('库比对：AFTER 不引用待确认的字段，自增不会丢', () => {
  const {sql} = compare(
    [table('A', 't', [modelField('1', 'id', {type: 'INT', len: '', comment: '新说明'}), modelField('2', 'new_c', {defName: '名称'}), modelField('3', 'x', {type: 'INT', len: ''})])],
    [table('B', 't', [dbField('id', {type: 'INT', len: '', autoIncrement: true}), dbField('old_c', {defName: '名称'})])], 'MYSQL');
  const run = executable(sql);
  assert.ok(/ADD COLUMN `x`[^\n]*AFTER `id`/.test(run), run);
  assert.ok(/MODIFY COLUMN `id`[^\n]*AUTO_INCREMENT/.test(run), run);
});

// ---------- 内置规则 ----------
const RULE = {pk: '2BAB122B-8811-40BB-89F3-CDC24B5862D3', fk: 'DE8F8598-5D53-4727-A837-7816C2AF99D9', time: 'D330BCC3-DBAB-4677-8C5A-A301003A5878'};
const check = (entities, id, ruleId, db = 'MYSQL') => utils.execCheck(project(entities, db), id)
  .checkResult.filter(r => r.ruleId === ruleId);

ok('规则：主键命名为 id 且自增', () => {
  const run = (key, o) => check([table('A', 't', [field('1', key, {primaryKey: true, ...o})])], 'A', RULE.pk)[0];
  assert.strictEqual(run('id', {baseType: TYPE.int, autoIncrement: true}).result, true);
  assert.strictEqual(run('id', {baseType: TYPE.int}).result, false);
  assert.strictEqual(run('code', {baseType: TYPE.int, autoIncrement: true}).result, false);
});

ok('规则：时间字段接受 TIMESTAMP 与 DATETIME', () => {
  const run = (type, db) => check([table('A', 't', [field('1', 'ct', {defName: '创建时间', baseType: type})])], 'A', RULE.time, db)[0].result;
  assert.strictEqual(run(TYPE.date, 'PostgreSQL'), true);
  assert.strictEqual(run(TYPE.date, 'MYSQL'), true);
  assert.strictEqual(run(TYPE.string, 'MYSQL'), false);
});

ok('规则：外键命名能区分对错', () => {
  const run = key => check([
    table('A', 'orders', [field('1', key)], {correlations: [{myField: '1', refEntity: 'B', refField: 'b1', myRows: 'n', refRows: '1'}]}),
    table('B', 'customer', [field('b1', 'id')]),
  ], 'A', RULE.fk)[0].result;
  assert.strictEqual(run('customer_id'), true);
  assert.strictEqual(run('wrong_name'), false);
});

ok('规则：执行出错与不符合规范分开', () => {
  const d = project(base());
  d.namingRules = [{id: 'bad', enable: true, applyObjectType: 'P', applyFieldType: 'entity', controlIntensity: 'F', programCode: 'return data.none.x;'}];
  const [r] = utils.execCheck(d, 'A').checkResult;
  assert.strictEqual(r.result, false);
  assert.ok(r.error);
});

// ---------- 旧工程升级 ----------
ok('旧工程：替换未改过的内置模板，保留用户改过的', () => {
  const sample = lib('template/电商商城.pdma.json');
  const id = name => sample.profile.dataTypeSupports.find(s => s.defKey === name).id;
  const custom = clone(sample);
  const find = (d, name) => d.profile.codeTemplates.find(t => t.applyFor === id(name));
  find(custom, 'MYSQL').update += '\n-- 我的修改';
  const next = upgradeBuiltin(custom, empty);
  const builtin = name => empty.profile.codeTemplates.find(t => t.applyFor === DB[name]);
  assert.strictEqual(find(next, 'PostgreSQL').update, builtin('PostgreSQL').update);
  assert.strictEqual(find(next, 'Hive').createTable, builtin('Hive').createTable);
  assert.ok(find(next, 'MYSQL').update.endsWith('-- 我的修改'));
  assert.strictEqual(upgradeBuiltin(next, empty), next, '再次打开不应再有改动');
});

failures.forEach(f => console.log(`FAIL ${f}`));
console.log(`${passed} 通过, ${failures.length} 失败`);
if (failures.length) process.exit(1);
