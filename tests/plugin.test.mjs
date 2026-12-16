import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { apply, inject } from '../index.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const params = {
  leftName: 'examples/finance.csv', rightName: 'examples/patents.csv',
  leftKeys: ['股票代码', '年份'], rightKeys: ['证券代码', '申请年度'], expect: '1:1',
};
const trialOptions = {
  trim: true, padCode: true, year: true, aggregateRight: true,
  leftFilter: { column: '报表类型', value: '合并报表' },
};
const signal = new AbortController().signal;

// Local, read-only DSH service doubles. The opt-in test below uses the actual DSH SDK profile.
function fixture() {
  const reads = [];
  const agent = {};
  const ctx = {
    tools: { register: tool => { ctx.tool = tool; } },
    skills: { register: skill => { ctx.skill = skill; } },
    workingDirectory: {
      defaultDirectory: root,
      async ensure(owner, cancel) {
        assert.equal(owner, agent);
        cancel.throwIfAborted();
        return root;
      },
    },
    fs: {
      async resolve(file, opts) {
        opts.signal.throwIfAborted();
        return { file: path.resolve(file) };
      },
      processPath: target => target.file,
      async lstat() { return { type: 'file' }; },
      async readBytes(target, cancel, maxBytes) {
        assert.equal(maxBytes, 20 * 1024 * 1024);
        cancel.throwIfAborted();
        reads.push(path.relative(root, target.file));
        return readFileSync(target.file);
      },
    },
  };
  apply(ctx);
  return { ctx, reads, run: (args, exec = {}) => ctx.tool.execute(args, { signal, agent, ...exec }) };
}

test('插件同时注册可发现的 Skill 和工具，演示不触碰会话文件', async () => {
  const { ctx, run } = fixture();
  assert.deepEqual(inject, ['tools', 'skills', 'fs', 'workingDirectory']);
  assert.equal(ctx.tool.name, 'joinlens_audit');
  assert.equal(ctx.skill.name, 'joinlens');
  assert.match(ctx.skill.content, /joinlens_audit/u);
  ctx.workingDirectory = ctx.fs = null;
  const output = await run({ demo: true });
  assert.match(output, /合成/u);
  assert.match(output, /49,800/u);
  assert.deepEqual(ctx.tool.output.render({}, output), [{ type: 'text', text: output }]);
});

test('只读指定的两份文件，结果隐去路径、表头、键值和明细', async () => {
  const { run, reads } = fixture();
  const result = await run(Object.freeze({ ...params }));
  assert.deepEqual(reads, [path.normalize(params.leftName), path.normalize(params.rightName)]);
  assert.match(result, /左连接预计 14 行/u);
  assert.match(result, /44\.44%/u);
  assert.doesNotMatch(result, /finance|patents|股票代码|申请年度|000001|S001|母公司报表/u);
  const trial = await run({ ...params, trim: true, year: true, padCode: true });
  assert.match(trial, /77\.78%/u);
  assert.match(trial, /预计 12 行/u);
});

test('筛选与汇总试算适用于演示及真实文件，结果不回显筛选条件', async () => {
  const { run, reads } = fixture();
  const demo = await run({ demo: true, ...trialOptions });
  assert.deepEqual(reads, []);
  assert.match(demo, /左连接预计 30,000 行/u);
  assert.match(demo, /预计 29,900 行/u);
  const local = await run({ ...params, ...trialOptions });
  assert.match(local, /左连接预计 8 行/u);
  assert.match(local, /预计 6 行/u);
  for (const result of [demo, local]) {
    assert.match(result, /重复匹配新增 0 行/u);
    assert.doesNotMatch(result, /报表类型|合并报表/u);
  }
});

test('在任何读取前拒绝无效或不明确的参数', async () => {
  const { ctx, run } = fixture();
  let accessed = false;
  ctx.workingDirectory.ensure = () => { accessed = true; return root; };
  const invalid = [
    { demo: true }, { expect: 'arbitrary' }, { year: 'true' },
    { leftKeys: [] }, { rightKeys: ['x'] }, { leftKeys: ['x', 'x'] },
    { rightKeys: [null, 'x'] }, { rightSheet: 'Sheet1' }, { leftFilter: {} },
    { aggregateRight: 1 }, { leftFilter: { column: 'x', value: [] } },
    { leftFilter: { column: 'x', value: 'v', operator: '>' } }, { leftFilter: null },
    { leftKeys: ['x'], rightKeys: ['x'], year: true },
    { leftKeys: [...'abcdefg'], rightKeys: [...'abcdefg'] },
    ...['x.pdf', '../x.csv', 'a/../../x.csv', '/x.csv', '~/.x.csv', 'C:\\x.csv',
        'https://example.com/x.csv', 'x\0.csv', 'x\\..\\x.csv'].map(rightName => ({ rightName })),
  ];
  for (const item of invalid) {
    await assert.rejects(run({ ...params, ...item }));
  }
  assert.equal(accessed, false);
});

test('拒绝链接、跨出工作目录的别名、超大文件和远程执行', async () => {
  const { ctx, run, reads } = fixture();
  await assert.rejects(run(params, { host: { id: 'remote' } }), /本地/u);
  ctx.fs.lstat = async () => ({ type: 'symlink' });
  await assert.rejects(run(params), /符号链接/u);
  ctx.fs.lstat = async () => ({ type: 'file', size: 20 * 1024 * 1024 + 1 });
  await assert.rejects(run(params), /20 MiB/u);
  ctx.fs.lstat = async () => ({ type: 'file' });
  ctx.fs.processPath = ({ file }) => file.endsWith('.csv') ? path.resolve(root, '../private/file.csv') : file;
  await assert.rejects(run(params), /符号链接/u);
  assert.deepEqual(reads, []);
});

test('读取和解析失败不回显原始异常，取消后不会读第二份文件', async () => {
  const { ctx, run } = fixture();
  await assert.rejects(run({ ...params, leftKeys: ['private-column', '年份'] }),
    error => !error.message.includes('private-column') && /匹配列/u.test(error.message));
  ctx.fs.readBytes = async () => { throw new Error('private-path/private-cell'); };
  await assert.rejects(run(params), error => !error.message.includes('private'));
  const ac = new AbortController();
  let calls = 0;
  ctx.fs.readBytes = async () => { calls++; ac.abort(); return new Uint8Array(); };
  await assert.rejects(run(params, { signal: ac.signal }), { name: 'AbortError' });
  assert.equal(calls, 1);
});

if (process.env.JOINLENS_DSH_TEST === '1') {
  test('官方 DSH 安装、配置合成、Skill 发现、工具执行和卸载', () => {
    const home = mkdtempSync(path.join(tmpdir(), 'joinlens-dsh-'));
    const dsh = (...args) => execFileSync('dsh', args, {
      env: { ...process.env, DSH_HOME: home },
      cwd: root, encoding: 'utf8', timeout: 45000, maxBuffer: 8 * 1024 ** 2,
      input: '', stdio: ['pipe', 'pipe', 'pipe'],
    });
    try {
      dsh('plugin', '--profile', 'sdk', 'add', root);
      assert.match(dsh('sdk', '--dump-config'), /# == dsh-plugin-joinlens/u);
      const modulePath = path.join(home, 'probe.mjs');
      const patchPath = path.join(home, 'probe.patch.yml');
      writeFileSync(modulePath, `
        import assert from 'node:assert/strict';
        export const name = 'joinlens-probe';
        export const inject = ['tools', 'skills', 'fs', 'workingDirectory'];
        export async function apply(ctx) {
          assert.equal((await ctx.skills.get('joinlens')).name, 'joinlens');
          const args = [{ demo: true }, ${JSON.stringify(params)}, ${JSON.stringify({ ...params, ...trialOptions })}];
          const calls = args.map((a, i) => ({
            type: 'tool-call', id: 'demo-' + i, name: 'joinlens_audit', arguments: JSON.stringify(a)
          }));
          const { results } = await ctx.tools.execute({ calls, signal: AbortSignal.timeout(10000) });
          for (const { result } of results) assert.equal(result.isError, false);
          assert.match(results[0].result.value, /49,800/u);
          assert.match(results[1].result.value, /44[.]44%/u);
          assert.match(results[2].result.value, /左连接预计 8 行/u);
          assert.doesNotMatch(results[2].result.value, /报表类型|合并报表/u);
          console.log('JOINLENS_DSH_OK');
        }
      `);
      writeFileSync(patchPath, '- insert:\n    - id: joinlens-probe\n      name: ' + JSON.stringify(modulePath) + '\n');
      assert.match(dsh('sdk', '--patch', patchPath), /JOINLENS_DSH_OK/u);
      dsh('plugin', '--profile', 'sdk', 'remove', 'dsh-plugin-joinlens');
      assert.doesNotMatch(dsh('sdk', '--dump-config'), /# == dsh-plugin-joinlens/u);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
}
