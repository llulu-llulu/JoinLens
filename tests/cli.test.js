'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const {spawnSync} = require('node:child_process');
const io = require('../lib/io.js');

const cli = path.join(__dirname,'..','cli.js');
const example = file => path.join(__dirname,'..','examples',file);
const files = [example('finance.csv'),example('patents.csv'),'--left-keys','股票代码,年份',
  '--right-keys','证券代码,申请年度'];
const trial = ['--trim','--pad-code','--year','--aggregate-right','--filter','报表类型=合并报表'];
function setup(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'jl-cli-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const cwd = path.join(temp,'data');
  fs.mkdirSync(cwd);
  const file = name => path.join(cwd,name);
  const run = (...args) => {
    // Capture via regular files so the tests also run where child pipes are restricted.
    const out = path.join(temp,'stdout'), err = path.join(temp,'stderr');
    const stdout = fs.openSync(out,'w'), stderr = fs.openSync(err,'w');
    let result;
    try {
      result = spawnSync(process.execPath,[cli,...args],{cwd,stdio:['ignore',stdout,stderr]});
    } finally {
      fs.closeSync(stdout);
      fs.closeSync(stderr);
    }
    assert.ifError(result.error);
    return {status:result.status,stdout:fs.readFileSync(out,'utf8'),stderr:fs.readFileSync(err,'utf8')};
  };
  return {cwd,file,run};
}

test('命令行演示对比原始与试算的两种连接规模，默认不生成文件', t => {
  const {cwd,run} = setup(t);
  const {stdout,stderr,status} = run('--demo',...trial);
  assert.equal(status,0,stderr);
  assert.match(stdout,/合成示例/);
  assert.match(stdout,/49800 \| 30000/);
  assert.match(stdout,/48500 \| 29900/);
  assert.doesNotMatch(stdout,/报表类型|合并报表|000001/);
  assert.deepEqual(fs.readdirSync(cwd),[]);
});

test('从任意目录读取异名键，汇总与敏感异常明细分别保存', t => {
  const {file,run} = setup(t);
  const {status,stdout,stderr} = run(...files,'--expect','m:1',
    '--report','摘要 报告.md','--issues','异常.csv');
  assert.equal(status,0,stderr);
  assert.equal(stdout,fs.readFileSync(file('摘要 报告.md'),'utf8'));
  assert.match(stdout,/m:1/);
  assert.match(stdout,/左连接预计 14 行/);
  assert.doesNotMatch(stdout,/finance\.csv|patents\.csv|000001|S001|股票代码|证券代码/);
  const bytes = fs.readFileSync(file('异常.csv'));
  const {headers,rows} = io.parse(bytes,'issues.csv');
  const get = column => rows[0][headers.indexOf(column)];
  assert.equal(get('主表行号'),'2 / 3');
  assert.equal(get('副表行号'),'2 / 3 / 4');
  assert.equal(get('内连接行数'),'6');
  assert.equal(JSON.parse(get('副表原始键（JSON）')).length,3);
  assert.doesNotMatch(bytes.toString(),/S001|母公司报表/);
});

test('同一工作簿可按名称选择主副表，保持源文件不变', t => {
  const {file,run} = setup(t);
  const xlsx = require('../vendor/xlsx.mini.min.js');
  const workbook = xlsx.utils.book_new();
  for (const [name,rows] of [
    ['说明',[['忽略此页']]],
    ['财务',[['股票代码','年份'],[{t:'n',v:8,z:'000000'},2023],['000009',2023]]],
    ['治理',[['股票代码','年份'],['000008',2023]]]
  ]) xlsx.utils.book_append_sheet(workbook,xlsx.utils.aoa_to_sheet(rows),name);
  const data = Buffer.from(xlsx.write(workbook,{bookType:'xlsx',type:'buffer'}));
  fs.writeFileSync(file('panel.xlsx'),data);
  const {status,stdout,stderr} = run('panel.xlsx','panel.xlsx','--left-sheet','财务',
    '--right-sheet','治理','--left-keys','股票代码,年份','--expect','1:1');
  assert.equal(status,0,stderr);
  assert.match(stdout,/50\.00%/);
  assert.doesNotMatch(stdout,/panel|000008|000009/);
  assert.deepEqual(fs.readFileSync(file('panel.xlsx')),data);
});

test('同名键默认复用，格式碰撞可回查原写法，非键字段及筛选值不回显', t => {
  const {file,run} = setup(t);
  fs.writeFileSync(file('a.tsv'),'ID\t口径\n5\t保密=甲\n8\t其他\n');
  fs.writeFileSync(file('b.csv'),'ID,备注\n5,机密甲\n000005,机密乙\n');
  const {stdout,stderr,status} = run('a.tsv','b.csv','--left-keys','ID','--filter','口径=保密=甲',
    '--pad-code','--aggregate-right','--issues','collision.csv');
  assert.equal(status,0,stderr);
  assert.doesNotMatch(stdout,/保密|机密|000005/);
  const bytes = fs.readFileSync(file('collision.csv'));
  assert.doesNotMatch(bytes.toString(),/保密|机密/);
  const {rows,headers} = io.parse(bytes,'collision.csv');
  assert.equal(rows.length,1);
  const get = column => JSON.parse(rows[0][headers.indexOf(column)]);
  assert.deepEqual(get('键值（JSON）'),['000005']);
  assert.deepEqual(get('主表原始键（JSON）'),[['5']]);
  assert.deepEqual(get('副表原始键（JSON）'),[['5'],['000005']]);
});

test('输出目标已存在时拒绝覆盖，同一命令的另一个输出也不写入', t => {
  const {file,run} = setup(t);
  fs.writeFileSync(file('data.csv'),'keep');
  const fail = run(...files,'--report','new.md','--issues','data.csv');
  assert.equal(fail.status,1);
  assert.match(fail.stderr,/拒绝覆盖/);
  assert.equal(fs.readFileSync(file('data.csv'),'utf8'),'keep');
  assert.equal(fs.existsSync(file('new.md')),false);
  fs.writeFileSync(file('private.md'),'untouched');
  assert.equal(run(...files,'--report','private.md').status,1);
  assert.equal(fs.readFileSync(file('private.md'),'utf8'),'untouched');
});

test('错误用法、路径及非法表头均返回非零退出码，避免在错误信息中回显敏感值', t => {
  const {file,run} = setup(t);
  assert.match(run('--help').stdout,/--left-keys/);
  fs.writeFileSync(file('secret.csv'),'secret-ID,secret-ID\n1,2\n');
  for (const args of [
    ['--demo','secret.csv'], [...files,'--report'], [...files,'--issues','hidden.md'],
    [...files,'--expect','2:1'], [...files,'--year','--year'],
    ['missing.csv','secret.csv','--left-keys','secret-ID'],
    ['secret.csv','secret.csv','--left-keys','secret-ID']
  ]) {
    const {status,stdout,stderr} = run(...args);
    assert.equal(status,1);
    assert.equal(stdout,'');
    assert.match(stderr,/合表镜/);
    assert.doesNotMatch(stderr,/secret|missing|hidden/);
  }
});
