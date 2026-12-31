// 把 src/lib/template/CodeTemplate 下的共用模板写入内置工程文件。
// 用法: node bin/sync-ddl-templates.js          写入
//       node bin/sync-ddl-templates.js --check  只检查是否已同步,不一致时退出码为 1
const fs = require('fs');
const path = require('path');

const dir = path.resolve(__dirname, '../src/lib/template');
const read = name => fs.readFileSync(path.join(dir, 'CodeTemplate', name), 'utf8').trim();
const increment = read('increment-update.dot');
const hiveCreate = read('hive-create-table.dot');
// empty.json 是新工程的来源;教学管理系统是工程缺少模板时的兜底来源
const files = ['empty.json', '教学管理系统.pdma.json'];
const check = process.argv.includes('--check');
let stale = 0;

files.forEach((name) => {
  const file = path.join(dir, name);
  const text = fs.readFileSync(file, 'utf8');
  const data = JSON.parse(text);
  const dialects = {};
  data.profile.dataTypeSupports.forEach((s) => { dialects[s.id] = s.defKey; });
  const templates = data.profile.codeTemplates.filter(t => t.type === 'dbDDL' && dialects[t.applyFor]);
  const message = templates.find(t => dialects[t.applyFor] === 'MYSQL').message;
  templates.forEach((t) => {
    const dialect = dialects[t.applyFor];
    t.update = increment.replace('__DIALECT__', () => dialect);
    // 变更说明与数据库无关,没有维护过的数据库沿用 MYSQL 的说明模板
    if (!t.message) t.message = message;
    if (dialect === 'Hive') t.createTable = hiveCreate;
  });
  const next = JSON.stringify(data, null, 2) + (text.endsWith('\n') ? '\n' : '');
  if (next === text) return;
  stale += 1;
  if (!check) fs.writeFileSync(file, next);
  console.log(`${check ? '未同步' : '已更新'}: ${name}`);
});
if (check && stale) process.exit(1);
