'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {audit, normalize} = require('../lib/engine');
const demo = require('../lib/demo');
const report = require('../lib/report');
const service = require('../lib/service');

const keys = {leftKeys:['id','year'], rightKeys:['id','year']};
const align = {trim:true, padCode:true, year:true};
const trial = {...align, aggregateRight:true, leftFilter:{column:'报表类型', value:'合并报表'}};
function table(rows) {
  return {headers:['id','year'], rows, lines:rows.map((_, i) => i+2)};
}
function counts(summary, expected) {
  for (const [metric, n] of Object.entries(expected)) assert.equal(summary[metric], n, metric);
}
function checkTotals({summary:s, groups}) {
  // The join size is an observation count, independent of the number of unique keys.
  assert.equal(s.leftRows, s.matchedLeft + s.missingLeft);
  assert.equal(s.rightRows, s.matchedRight + s.missingRight);
  assert.equal(s.leftRows, s.leftDistinct + s.leftDuplicates + s.invalidLeft);
  assert.equal(s.innerRows, s.matchedLeft + s.extraRows);
  assert.equal(s.leftJoinRows, s.innerRows + s.missingLeft);
  assert.equal(s.leftJoinRows, groups.reduce((total,g) => total + g.a * Math.max(1,g.b), 0));
  assert.equal(s.rawRightRows, groups.reduce((total,g) => total + g.right.length, 0));
  assert.equal(s.matchRate, s.leftRows ? s.matchedLeft / s.leftRows : null);
}

test('合成案例区分企业年度、主表行与匹配膨胀，试算后仍需核查 100 行', () => {
  const {left,right,options} = demo.build();
  const original = audit(left,right,options);
  const normalized = audit(left,right,{...options,...align});
  const simulated = audit(left,right,{...options,...trial});
  [original,normalized,simulated].forEach(checkTotals);
  counts(original.summary,{
    leftDistinct:30000, leftRows:30500, rightRows:49400, dupLeft:500, manyManyKeys:500,
    matchedLeft:29200, missingLeft:1300, extraRows:19300, leftJoinRows:49800, innerRows:48500
  });
  // Recovered matches also add duplicate pairs when patent details remain unaggregated.
  counts(normalized.summary,{
    changedLeft:0, changedRight:2400, missingLeft:100, manyManyKeys:500, leftJoinRows:51000
  });
  counts(simulated.summary,{
    excludedLeft:500, leftRows:30000, leftDistinct:30000, rightRows:29900,
    manyManyKeys:0, extraRows:0, leftJoinRows:30000, innerRows:29900, missingLeft:100
  });
  assert.equal(report.pct(simulated.summary.matchRate),'99.67%');
});

test('小样本 CSV 内连接总行数未变，实际增行与漏配各 5 行', () => {
  const read = file => readFileSync(path.join(__dirname,'..','examples',file));
  const {left,right,base,result} = service.run(read('finance.csv'),read('patents.csv'),{
    leftName:'finance.csv', rightName:'patents.csv',
    leftKeys:['股票代码','年份'], rightKeys:['证券代码','申请年度'], ...trial
  });
  [base,result].forEach(checkTotals);
  counts(base.summary,{
    leftRows:9, rightRows:11, invalidLeft:1, invalidRight:1, extraRows:5,
    missingLeft:5, innerRows:9, leftJoinRows:14, manyManyKeys:1
  });
  counts(result.summary,{
    leftRows:8, rightRows:8, matchedLeft:6, missingLeft:2, changedRight:3, extraRows:0
  });
  const detail = report.detail(base,left,right);
  assert.equal(detail.length, base.summary.issueGroups+1);
  const row = Object.fromEntries(detail[0].map((name,i) => [name,detail[1][i]]));
  assert.equal(row['关系'],'多对多');
  assert.equal(row['主表行号'],'2 / 3');
  assert.equal(row['副表行号'],'2 / 3 / 4');
  assert.equal(row['重复匹配新增'],4);
  assert.equal(row['内连接行数'],6);
});

test('日期严格校验闰日、月份、日数和分隔符，格式转换只作用于指定键位', () => {
  for (const s of ['2020-02-29','2020/2/9','2020.00',' 2020年 ']) {
    assert.equal(normalize(s,1,align),'2020');
  }
  for (const s of ['2021-02-29','1900-02-29','2020-13-01','2020/0/1','2020-2-0',
    '2020-4-31','2020-2/8','2020.5','2020年度','A2020年','2020-01-01T08:30']) {
    assert.equal(normalize(s,1,align),s);
  }
  assert.equal(normalize(' 7 ',0,align),'000007');
  assert.equal(normalize(' 7 ',0,{padCode:true}),' 7 ');
  assert.equal(normalize('7',1,align),'7');
  assert.equal(normalize('2020年',2,align),'2020年');
  for (const s of ['12A','0000123','1.0','１２','']) assert.equal(normalize(s,0,align),s);
});

test('纯空白、缺列与 null 分别保留行号，空键既不互配也不汇总', () => {
  const t = table([['　','2022'],['','2022'],['x',null],['x'],['0','0']]);
  const result = audit(t,t,{...keys,...align,aggregateRight:true});
  checkTotals(result);
  counts(result.summary,{leftRows:5,rightRows:5,invalidLeft:4,invalidRight:4,innerRows:1,
    leftJoinRows:5,issueGroups:8,violations:0,dupLeft:0,dupRight:0});
  assert.equal(report.detail(result,t,t).length,9);
  const empty = audit(table([]),t,keys);
  checkTotals(empty);
  assert.equal(report.pct(empty.summary.matchRate),'—');
});

test('格式碰撞只统计同表内部不同写法，副表汇总后仍保留碰撞和原明细行号', () => {
  const left = table([['000007','2020'],['000008','2020']]);
  const right = table([['7','2020'],['000007','2020年'],['8','2020'],['8','2020']]);
  right.lines = [3,8,12,13];
  const before = audit(left,right,{...keys,...align});
  const after = audit(left,right,{...keys,...align,aggregateRight:true});
  [before,after].forEach(checkTotals);
  counts(before.summary,{collisions:1, dupRight:2, extraRows:2});
  counts(after.summary,{collisions:1, rawDupRight:2, dupRight:0, extraRows:0, issueGroups:1});
  const [header,row] = report.detail(after,left,right);
  assert.equal(row[header.indexOf('副表行号')],'3 / 8');
  assert.equal(row[header.indexOf('格式碰撞')],'是');
  assert.equal(row[header.indexOf('副表条数_原始明细')],2);
});

test('主表筛选在格式转换之前按原值精确执行，试算和导出不改输入', () => {
  const left = table([['1','2020','母公司报表'],['000001','2020','合并报表'],
    ['1','2020','合并报表 '],['2','2020','合并报表']]);
  left.headers.push('报表类型');
  const right = table([['1','2020年'],['1','2020年']]);
  const options = {...keys,...trial};
  const original = structuredClone({left,right,options});
  const result = audit(left,right,options);
  checkTotals(result);
  counts(result.summary,{excludedLeft:2,leftRows:2,collisions:0,matchedLeft:1,missingLeft:1});
  assert.deepEqual(result.groups.find(g => g.b).left,[1]);
  report.detail(result,left,right);
  assert.deepEqual({left,right,options},original);
});

test('唯一性检查覆盖未匹配的非空键，放宽预期不改变实际连接行数', () => {
  const fixture = ids => table([...ids].map(id => [id,'2020']));
  const left = fixture('aabbcdd');
  const right = fixture('aabccff');
  for (const [expect,violations] of [['1:1',5],['1:m',3],['m:1',3],['m:m',0]]) {
    const result = audit(left,right,{...keys,expect});
    checkTotals(result);
    counts(result.summary,{violations,manyManyKeys:1,dupLeft:3,dupRight:3,
      matchedLeft:5,innerRows:8,leftJoinRows:10,extraRows:3,missingRight:2});
    assert.equal(report.detail(result,left,right).length,result.summary.issueGroups+1);
  }
});

test('只计算组规模即可预测超过 32 位整数范围的连接行数', () => {
  const side = table(Array(65536).fill(['同一企业','2019']));
  const result = audit(side,side,keys);
  checkTotals(result);
  assert.equal(result.groups.length,1);
  counts(result.summary,{innerRows:2**32,leftJoinRows:2**32,extraRows:2**32-65536});
});

test('键列表缺失、重复、长度不符、无效关系和空筛选均明确报错', () => {
  const t = table([['abc','2023']]);
  for (const [bad, msg] of [
    [{leftKeys:[]},/匹配列/], [{rightKeys:['id']},/匹配列/],
    [{rightKeys:['id','id']},/重复/], [{leftKeys:['id','unknown']},/匹配列/],
    [{leftKeys:['id'],rightKeys:['id'],year:true},/年份/],
    [{expect:'1:2'},/关系/], [{leftFilter:{column:'id',value:'无'}},/主表/]
  ]) assert.throws(() => audit(t,t,{...keys,...bad}),msg);
});

test('给模型的摘要省略路径、列名和明细，本地导出保留原文件物理行号', () => {
  const options = {leftName:'private-one.csv',rightName:'private-two.csv',
    leftKeys:['secretA'],rightKeys:['secretB']};
  const leftBytes = Buffer.from('secretA,note\nTICKER-A,"hidden\ntext"\n\nTICKER-B,other\n');
  const rightBytes = Buffer.from('secretB,note\nTICKER-A,hidden\n');
  const summary = service.inspect(leftBytes,rightBytes,options);
  assert.doesNotMatch(summary,/private|secret|TICKER|hidden|other/);
  assert.match(summary,/50\.00%/);
  const {result,left,right,base} = service.run(leftBytes,rightBytes,options);
  const [header,row] = report.detail(result,left,right);
  assert.equal(row[header.indexOf('主表行号')],'5');
  assert.deepEqual(JSON.parse(row[header.indexOf('键值（JSON）')]),['TICKER-B']);
  const md = report.text(result,base,{sources:['<img>.csv','![x](file).csv']});
  assert.doesNotMatch(md,/<img>|!\[x\]|TICKER/);
});

test('仅对筛选保留且原值确实未匹配的主表行计入格式找回', () => {
  const left=table([['1','2020','保留'],['000001','2020','保留'],['1','2020','排除'],['2','2020','保留']]);
  left.headers.push('范围');
  const right=table([['000001','2020'],['2','2020']]);
  const trial=audit(left,right,{...keys,padCode:true,leftFilter:{column:'范围',value:'保留'}});
  counts(trial.summary,{recoveredLeft:1,matchedLeft:3,collisions:1});
  const rows=report.detail(trial,left,right,true);
  assert.equal(rows.length,2);
  assert.equal(rows[1].at(-1),1);
  assert.equal(JSON.parse(rows[1][12]).length,2);
});

test('预期一对多仍需提示统计单位和重复加权', () => {
  const r=audit(table([['A','2020']]),table([['A','2020'],['A','2020']]),{...keys,expect:'1:m'});
  assert.equal(r.summary.violations,0);
  assert.match(report.advice(r.summary,r.options).join(''),/重复加权/);
});
