# 在 DeepSeek Harness 使用合表镜

在对话框输入 `/joinlens` 选择工作流。模型调用 `joinlens_audit`，本地程序负责读取和计算。合表镜会给出预计行数、重复键组数、未匹配情况和复核建议。它不会修改原表或生成已合并的数据。

## 安装

已用 Node.js 24.22.3、pnpm 11.28.5 和 `@deepseek-ai/dsh@0.3.0-rc.3` 验证。DeepSeek Harness 仍处于开发预览阶段。若已安装兼容的 `dsh` 和 `pnpm`，可直接跳到第二步。

1. 安装对应版本的 Node.js 后，如需全局安装两个命令，可运行以下命令。该操作需要访问 npm，会改动当前 Node 环境的全局包。

   ```sh
   npm install --global @deepseek-ai/dsh@0.3.0-rc.3 pnpm@11.28.5
   ```

2. 在解压后含 `package.json`、`index.mjs` 和 `cordis.patch.yml` 的插件目录中运行以下命令。安装会更新 `web` 配置，并链接本地目录。请保留这个目录。

   ```sh
   dsh plugin --profile web add .
   dsh web --dump-config
   ```

   输出中应出现 `# == dsh-plugin-joinlens` 和 `id: joinlens`。如从别处安装，可将点号换成带引号的绝对目录路径，如 `dsh plugin --profile web add "/home/me/joinlens"`。配置检查只验证加载层。

3. 重新启动 Web 配置，新建本地会话，选择存放两份表格的工作目录。使用包内小样本时请选择插件目录。模型对话需自行在 Harness 配置可用模型。插件本身不需要密钥。

   ```sh
   dsh web
   ```

## 先用两个例子核对结果

**大样本演示**不读取会话文件。把下一行发给 Harness。

> /joinlens 用内置合成数据演示。哪类重复会让左连接的行数增加？请解释该先核对什么。

预期主表 30,500 行，副表 49,400 行，左连接 49,800 行，内连接 48,500 行。500 组多对多匹配是需要重点复核的对象。新增 19,300 行并不代表增加了同等数量的独立观测。

**小样本复核**使用两份合成 CSV，便于逐行手算。

> /joinlens 主表 examples/finance.csv 用股票代码、年份，副表 examples/patents.csv 用证券代码、申请年度。预期一对一。先用原值检查，再试算去掉键首尾空白、短数字代码补至六位、年度格式统一。只看汇总。

| 口径 | 主表匹配行 | 主表匹配率 | 左连接 | 内连接 |
| --- | ---: | ---: | ---: | ---: |
| 原值 | 4 / 9 | 44.44% | 14 | 9 |
| 三项格式试算 | 7 / 9 | 77.78% | 14 | 12 |

原值下，第一组企业年度在主表有 2 行，副表有 3 行，会配出 6 行，增加 4 行。另一组从 1 行配出 2 行，又增加 1 行。格式试算只让 3 个原先未匹配的主表行各找到一条记录，所以左连接总数保持不变。

**再试一种研究口径**，确认留在样本里的观测单位。可以接着问下面这句。

> /joinlens 继续用刚才的小样本和三条格式规则。主表只保留“报表类型”等于“合并报表”的行，副表模拟每个非空企业年度汇总至一行。这次还会增行吗？

主表从 9 行变成 8 行，其中 6 行匹配。左连接预计 8 行，内连接预计 6 行。匹配率变成 75.00%，分母变了，不能据此断定清洗质量下降。

## 工具参数

`joinlens_audit` 是模型调用的工具名。演示参数是 `{"demo":true}`。直接检查文件时，下面是一份可复用的参数示例。

```json
{
  "leftName": "examples/finance.csv",
  "rightName": "examples/patents.csv",
  "leftKeys": ["股票代码", "年份"],
  "rightKeys": ["证券代码", "申请年度"],
  "expect": "1:1",
  "trim": false,
  "padCode": false,
  "year": false
}
```

- 两侧均需显式填写 1 至 6 个互不重复的列名，按位置一一对应。工作簿可用 `leftSheet` 和 `rightSheet` 选择工作表，默认读第一张。
- `expect` 按主表对副表填写，支持 `1:1`、`m:1`、`1:m`、`m:m`，默认 `1:1`。写 `1` 的一侧应具有唯一键。
- 三个格式开关默认为关。`trim` 对所有键去首尾空白，`padCode` 仅将首键的 1 至 5 位数字左补零至六位，`year` 仅归一第二个键中支持的年份和日期格式。请先确认第一列是六位代码、第二列是年度，再决定是否启用后两项。试算会同时保留原值结果作对照。
- 只在明确给定单个筛选值后使用 `"leftFilter":{"column":"报表类型","value":"合并报表"}`。它按原始文本精确筛选主表。`"aggregateRight":true` 模拟每个非空副表键只留一行，仅估计样本量，不计算专利数等指标。两项均默认关闭，均可与 `demo:true` 搭配。

## 数据边界和权限

- 工具在本地使用 Harness 的 `ctx.workingDirectory` 与 `ctx.fs`，只打开参数指定的两份 CSV、TSV 或 XLSX。需要当前会话工作目录下的相对路径。拒绝绝对路径、上级目录、符号链接和非普通文件。单文件上限 20 MiB，每表最多 10 万条数据、256 列、200 万个数据单元格。
- 工具不联网、不写文件、不运行命令。返回给模型的报告不包含文件路径、表头、键值或行明细。读取和解析异常经过处理。若遇到笼统的格式提示，可以在离线工作台查看详细原因。
- **对话仍可能交给所配置的模型服务。** 对话内容、调用参数中的文件名、列名、工作表名、筛选值及返回的汇总可能被模型或宿主记录。工具无法限制其他插件或模型另行调用文件工具。涉密或受限数据请使用离线工作台，并遵循所在机构的数据规定。仅在可信目录使用经核实的文件。
- 若看不到 `/joinlens`，请确认启动的是安装过插件的 `web` 配置，重启后打开新会话。如有同名项目 Skill，请排查覆盖。也可直接在对话中要求模型调用 `joinlens_audit`，并传入 `{"demo":true}`。

## 验证与卸载

在插件目录执行 `node --test tests/plugin.test.mjs` 可验证工具注册、指标、错误处理和文件访问约束。要验证真实 Harness，先确保 `dsh` 和 `pnpm` 都能在终端直接运行，再在 macOS 或 Linux 执行以下命令。

```sh
JOINLENS_DSH_TEST=1 node --test tests/plugin.test.mjs
```

集成测试在临时 `DSH_HOME` 安装到 `sdk` 配置，校验配置层和 Skill 注册，用 `ctx.tools.execute` 调用演示与两份 CSV，随后卸载。该路径无需 API Key，未测试在线模型的选用工具行为。

要从日常使用的 Web 配置卸载，请运行以下命令，然后重启 Harness。

```sh
dsh plugin --profile web remove dsh-plugin-joinlens
```

## 官方参考

[组合包与安装](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.zh.md) · [工具规范](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cookbook/adding-a-tool.zh.md) · [Skill 注册](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/skills.zh.md) · [文件系统](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/fs/fs/README.zh.md) · [安全说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/SAFETY.zh.md)
