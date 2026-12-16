#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const service = require('./lib/service');
const report = require('./lib/report');

const help = `合表镜 · 本地合并诊断
  node cli.js --demo
  node cli.js examples/finance.csv examples/patents.csv --left-keys 股票代码,年份 --right-keys 证券代码,申请年度

  --left-keys 列名列表     1 至 6 列，英文逗号分隔
  --right-keys 列名列表    默认采用与主表相同的列名及顺序
  --left-sheet 工作表名    指定主表 XLSX 工作表，默认第一张
  --right-sheet 工作表名   指定副表 XLSX 工作表，默认第一张
  --expect 1:1             主表对副表关系，可选 1:1、1:m、m:1、m:m
  --filter 列名=值         按原值精确筛选主表，例如 --filter 报表类型=合并报表
  --trim                   匹配列去除首尾空白
  --pad-code               第一个键的一至五位数字左补零至六位
  --year                   第二个键按支持的日期或年份格式转换
  --aggregate-right        模拟副表每个非空键一行
  --report 新文件.md       保存终端显示的汇总，不含键值和文件名
  --issues 新文件.csv      导出当前异常组，含原始键与行号，注意保密

默认只打印汇总，不改写输入文件。详见 docs/CLI.md。
`;

class CliError extends Error {}
function check(ok, message) {
  if (!ok) throw new CliError(message);
}

function parse(argv) {
  const flags = ['--demo','--trim','--pad-code','--year','--aggregate-right'];
  const named = ['--left-keys','--right-keys','--left-sheet','--right-sheet',
    '--expect','--filter','--report','--issues'];
  const args = new Map(), files = [];
  for (let i=0; i<argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') { files.push(...argv.slice(i+1)); break; }
    if (!arg.startsWith('-')) { files.push(arg); continue; }
    check(!args.has(arg), '同一个参数只能指定一次。');
    if (flags.includes(arg)) args.set(arg,true);
    else {
      check(named.includes(arg), '无法识别参数，请运行 node cli.js --help。');
      const value = argv[++i];
      check(value && !value.startsWith('--'), '参数 '+arg+' 缺少值。');
      args.set(arg,value);
    }
  }
  const options = {
    demo:args.has('--demo'), trim:args.has('--trim'), padCode:args.has('--pad-code'),
    year:args.has('--year'), aggregateRight:args.has('--aggregate-right'),
    expect:args.get('--expect') || '1:1'
  };
  check(['1:1','1:m','m:1','m:m'].includes(options.expect), '预期关系可选 1:1、1:m、m:1 或 m:m。');
  if (options.demo) {
    check(!files.length && ![...args.keys()].some(k => /^--(left|right)-/.test(k)),
      '--demo 自带两张表和匹配列，请省略文件、工作表和键名。');
  } else {
    check(files.length===2 && args.has('--left-keys'), '请提供主表、副表和 --left-keys，或使用 --demo。');
    check(files.every(f=>/\.(csv|tsv|xlsx)$/i.test(f)), '支持 CSV、TSV 或 XLSX 文件。');
    [options.leftName,options.rightName] = files;
    for (const side of ['left','right']) {
      const sheet = args.get('--'+side+'-sheet');
      check(!sheet || /\.xlsx$/i.test(options[side+'Name']), '只有 XLSX 文件可以指定工作表。');
      options[side+'Sheet'] = sheet;
      const keys = (args.get('--'+side+'-keys') || args.get('--left-keys')).split(',').map(s=>s.trim());
      check(keys.length<=6 && keys.every(Boolean) && new Set(keys).size===keys.length,
        '每侧应指定 1 至 6 个互不重复的列名。');
      options[side+'Keys'] = keys;
    }
    check(options.leftKeys.length===options.rightKeys.length, '两侧匹配列数量须相同。');
    check(!options.year || options.leftKeys.length>=2, '--year 需要将年份设为第二个键。');
  }
  if (args.has('--filter')) {
    const expression = args.get('--filter'), pos = expression.indexOf('=');
    const column = expression.slice(0,pos).trim();
    check(pos>0 && column, '请使用 --filter 列名=值。');
    options.leftFilter = {column,value:expression.slice(pos+1)};
  }
  return {options, summary:args.get('--report'), issues:args.get('--issues')};
}

function read(name) {
  const stat = fs.statSync(name);
  check(stat.isFile(), '请指定普通文件。');
  check(stat.size<=20*1024**2, '单个文件不能超过 20 MiB。');
  return fs.readFileSync(name);
}

function checkOutput(file, suffix) {
  if (!file) return;
  check(file.toLowerCase().endsWith(suffix), '输出文件扩展名应为 '+suffix+'。');
  check(!fs.lstatSync(file,{throwIfNoEntry:false}), '输出文件已存在，拒绝覆盖。请换用新文件名。');
  check(fs.statSync(path.dirname(file)).isDirectory(), '输出目录不存在。');
}

function main(argv) {
  if (!argv.length || (argv.length===1 && ['--help','-h'].includes(argv[0]))) {
    process.stdout.write(help);
    return;
  }
  const {options,summary,issues} = parse(argv);
  checkOutput(summary,'.md');
  checkOutput(issues,'.csv');
  const a = options.demo ? null : read(options.leftName);
  const b = options.demo ? null : read(options.rightName);
  const run = service.run(a,b,options);
  const text = report.text(run.result,run.base,{demo:options.demo});
  const csv = issues && require('./lib/io').csv(report.detail(run.result,run.left,run.right));
  // Exclusive creation also guards against a destination appearing after preflight.
  const write = (file,data) => fs.writeFileSync(file,data,{flag:'wx',mode:0o600});
  if (summary) write(summary,text);
  if (issues) write(issues,csv);
  process.stdout.write(text);
}

try {
  main(process.argv.slice(2));
} catch (error) {
  // Parser and filesystem exceptions can contain private paths or column names.
  const errors = {
    ENOENT:'找不到输入文件或输出目录。', EACCES:'没有读写权限，请检查目录和文件。',
    EEXIST:'输出文件已存在，拒绝覆盖。', ENOSPC:'磁盘空间不足，导出可能不完整。'
  };
  const message = error instanceof CliError ? error.message :
    errors[error.code] || '诊断或导出失败。请核对文件格式、表头、工作表、匹配列及筛选值，可在离线工作台查看详细提示。';
  process.stderr.write('合表镜　'+message+'\n');
  process.exitCode = 1;
}
