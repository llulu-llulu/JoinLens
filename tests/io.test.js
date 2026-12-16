'use strict';

const {test} = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('../vendor/xlsx.mini.min.js');
const {parse, csv, sheetNames} = require('../lib/io.js');
const readCSV = text => parse(Buffer.from(text), '企业.CSV');

function excel(tables) {
  const book = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(tables)) {
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    XLSX.utils.book_append_sheet(book, sheet, name);
  }
  return XLSX.write(book, {bookType: 'xlsx', type: 'buffer', compression: true});
}

test('CSV 保留字段首零和空格，回溯多行字段后的物理行号', () => {
  const t = readCSV('\uFEFF\r\n 代码 ,备注\r\n000003,"甲,乙\r\n""原文"""\r\n , \r\n 01 ,\r\n');
  assert.deepEqual(t, {
    headers: ['代码', '备注'], rows: [['000003', '甲,乙\r\n"原文"'], [' 01 ', '']],
    lines: [3, 6], sheets: [], sheet: '', encoding: 'UTF-8'
  });
});

test('TSV 支持引号内的制表符和独立换行，支持 UTF-16LE BOM', () => {
  const bytes = Buffer.from('\uFEFF代码\t备注\n"000005"\t"研发\t销售\r\n事业部"\n000007\t无', 'utf16le');
  const t = parse(bytes, '台账.tsv');
  assert.equal(t.encoding, 'UTF-16LE');
  assert.deepEqual(t.lines, [2, 4]);
  assert.deepEqual(t.rows, [['000005', '研发\t销售\r\n事业部'], ['000007', '无']]);
});

test('UTF-8 解码失败时读取 GB18030，显式 BOM 不回退', () => {
  const bytes = Buffer.from('b4fac2eb2cc4ea0a3030303030372c323032320a', 'hex');
  const t = parse(bytes, '代码.csv');
  assert.equal(t.encoding, 'GB18030');
  assert.deepEqual(t.headers, ['代码', '年']);
  assert.deepEqual(t.rows, [['000007', '2022']]);
  assert.throws(() => parse(Buffer.concat([Buffer.from('\uFEFF'), bytes]), '代码.csv'), /编码/);
});

test('拒绝空数据、缺失或重复表头、列错位与不完整引号，报出出错的物理行', () => {
  assert.throws(() => readCSV(''), /为空/);
  assert.throws(() => readCSV('\r\n \r\n'), /为空/);
  assert.throws(() => readCSV('id,年\n'), /只有表头/);
  assert.throws(() => readCSV('id,,年\n1,2,3'), /列.*为空/);
  assert.throws(() => readCSV('id, id\n1,2'), /重复/);
  assert.throws(() => readCSV('id,年\n1,"甲\n乙"\n\n000001,2023,额外'), /第 5 行.*列/);
  assert.throws(() => readCSV('id,年\r\n"1,2'), /第 2 行.*引号/);
  assert.throws(() => readCSV('id,年\r\n1,2\n3,4'), /换行符/);
  assert.throws(() => parse(Buffer.from('id\n1'), 'a.xls'), /xlsx/);
});

test('单列记录也可匹配，不猜测分隔符或类型', () => {
  const t = readCSV('标识\r00001\r\r1E05\rfalse');
  assert.deepEqual(t.rows, [['00001'], ['1E05'], ['false']]);
  assert.deepEqual(t.lines, [2, 4, 5]);
});

test('Excel 读取 000000 格式、保存的公式值、缺失列和真实工作表行号', () => {
  const book = excel({
    年报: [
      [], ['企业', '年份', '金额'],
      [{t: 'n', v: 8, z: '000000'}, 2023],
      [], ['000009', 2024, {t: 'n', f: '1+1', v: 2, z: '0.00'}]
    ],
    专利: [['企业代码', '申请年'], [' 000008 ', 2023]]
  });
  assert.deepEqual(sheetNames(book), ['年报', '专利']);
  assert.deepEqual(parse(book, '面板.xlsx'), {
    headers: ['企业', '年份', '金额'],
    rows: [['000008', '2023', ''], ['000009', '2024', '2.00']],
    lines: [3, 5], sheets: ['年报', '专利'], sheet: '年报', encoding: 'XLSX'
  });
  const other = parse(book, '面板.xlsx', '专利');
  assert.equal(other.sheet, '专利');
  assert.deepEqual(other.rows, [[' 000008 ', '2023']]);
  assert.throws(() => parse(book, '面板.xlsx', '空表'), /找不到工作表/);
});

test('首张工作表为空时仍可列出表名并选择有效工作表', () => {
  const bytes = excel({说明: [], 明细: [[null, '代码', '年'], [null, '001', 2023]]});
  assert.deepEqual(sheetNames(bytes), ['说明', '明细']);
  assert.throws(() => parse(bytes, 'a.xlsx'), /为空/);
  assert.deepEqual(parse(bytes, 'a.xlsx', '明细').rows, [['001', '2023']]);
});

test('拒绝伪装的 XLSX、缺少列名及未缓存的公式', () => {
  assert.throws(() => parse(Buffer.from('a,b\n1,2'), 'a.xlsx'), /XLSX/);
  const data = excel({
    缺失: [['id', '年'], [1, 2022, 8]],
    公式: [['id', '年'], [1, {t: 'n', f: '2022+1'}]]
  });
  assert.throws(() => parse(data, 'a.xlsx'), /第 2 行.*表头/);
  assert.throws(() => parse(data, 'a.xlsx', '公式'), /B2.*公式/);
});

test('保护单个文件、表宽、表长和解压大小上限，禁止静默截断', () => {
  assert.throws(() => parse(new Uint8Array(20 * 1024 ** 2 + 1), 'a.csv'), /20 MiB/);
  assert.throws(() => readCSV('id,'.repeat(256) + '第257列\n'), /256 列/);
  assert.throws(() => readCSV('id\n' + '1\n'.repeat(100001)), /10 万条/);
  const marked = Buffer.from(excel({演示: [['abc'], [1]]}));
  const central = marked.indexOf(Buffer.from('504b0102', 'hex'));
  marked.writeUInt32LE(64 * 1024 ** 2 + 1, central + 24);
  assert.throws(() => parse(marked, 'a.xlsx'), /64 MiB/);
});

test('导出带 UTF-8 BOM、可往返读取，转义前置空格、控制字符和全角公式字符', () => {
  const unsafe = ['=1+2', ' @sum(A3)', '+1', '-2', '\t=1', '\r=2', '＝3', '＠x', '＋2', '－3'];
  const safe = ['000003', '甲,"乙"\n丙', ' 文字', '无', ...Array(6).fill('')];
  const encoded = csv([unsafe.map((_, i) => '列' + i), unsafe, safe]);
  assert.ok(encoded.startsWith('\uFEFF'));
  assert.ok(encoded.includes('\r\n'));
  assert.deepEqual(readCSV(encoded).rows, [unsafe.map(v => "'" + v), safe]);
});
