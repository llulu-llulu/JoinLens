# 合表镜 JoinLens

**为什么 3 万个企业年度，合表后变成了近 5 万行？** 合表镜在合并之前预测行数，把重复匹配和漏配拆开计算，并把异常定位到原始记录。支持 DeepSeek Harness、离线浏览器和命令行。

[下载离线工作台 ZIP](https://github.com/llulu-llulu/JoinLens/raw/refs/tags/v1.0.0/downloads/JoinLens-offline-1.0.0.zip) · [DeepSeek Harness 插件](https://github.com/llulu-llulu/JoinLens/raw/refs/tags/v1.0.0/downloads/dsh-plugin-joinlens-1.0.0.tgz) · [40 秒演示](https://github.com/llulu-llulu/JoinLens/raw/refs/tags/v1.0.0/media/JoinLens-demo.mp4) · [两页项目介绍](https://github.com/llulu-llulu/JoinLens/blob/v1.0.0/media/JoinLens-guide.pdf)

![合表镜工作台。合成案例中财务主表有 30,500 行，左连接专利申请表后预计有 49,800 行，其中 500 组多对多匹配。](https://raw.githubusercontent.com/llulu-llulu/JoinLens/refs/tags/v1.0.0/media/workbench.png)

> 内置示例均为合成数据。下载 ZIP 后解压，双击其中的 `JoinLens.html` 即可试用。程序不会向外部上传表格或修改源文件。

## 先用一分钟看懂结果

1. 用现代桌面浏览器打开 `JoinLens.html`。示例在本机生成，无需模型、网络、账号或安装包。若当前文件夹没有 HTML，使用 Node.js 18+ 运行 `node scripts/build.js` 即可生成。
2. 点击第一行的「看原行」。同一企业同一年的两条不同口径财务记录与三项申请配成六行。以主表的两行为起点，重复匹配额外增加四行。
3. 单独打开「统一匹配键格式」。补零、去首尾空白和统一年份让 1,200 条主表记录找到对应专利。每条对应两项申请，左连接反而再多 1,200 行。
4. 再打开「筛选主表记录」和「按匹配键汇总副表」，或还原后点「试算全部示例规则」。此时左连接有 30,000 行，内连接只有 29,900 行。点「仅主表」核查剩下的 100 条，点「格式找回」检查新匹配。点击「导出结果」保存诊断报告与明细。
5. 导入自己的两份 CSV、TSV 或 XLSX，核对匹配列的顺序、预期关系和观测单位。每次检查一对表。多源合表时，按实际合并顺序，将上一步经确认的结果作为下一步主表。

## 在 DeepSeek Harness 里使用

已用 `@deepseek-ai/dsh@0.3.0-rc.3`、Node.js 24.22.3、pnpm 11.28.5 验证。插件安装会修改所选配置。已装好这两个命令时，在包含 `package.json` 的项目目录中执行以下命令。

```sh
dsh plugin --profile web add .
dsh web --dump-config
dsh web
```

也可将第一条命令中的点替换为独立安装包 `dsh-plugin-joinlens-1.0.0.tgz` 的绝对路径。只需选一种方式安装。重新打开对应配置的本地会话，模型需在宿主中另行配置。

> /joinlens 请用内置合成数据演示。解释为什么财务主表左连接专利明细后会增行。再仅试算去首尾空白、代码补到六位、年度格式统一。请给出两次预计行数和漏配数。

- [插件安装、真实文件用法、权限与卸载](docs/HARNESS.md)
- [命令行用法与输出格式](docs/CLI.md)
- [产品取舍、方法与可复核案例](docs/METHOD.md)
- [试用任务与记录表](docs/PILOT.md)
- [开源依赖、版本、许可证与完整性](vendor/README.md)

## 案例如何复现

企业年度面板常用到财务、数字化转型、公司治理与专利申请等多源数据。为让每一行都能解释，本版聚焦财务与专利两表。**所有随附数字均来自合成数据，未使用真实企业记录。**

| 合成案例的口径 | 主表行 | 左连接行 | 内连接行 | 主表未匹配行 |
| --- | ---: | ---: | ---: | ---: |
| 按原值匹配 | 30,500 | 49,800 | 48,500 | 1,300 |
| 仅统一格式 | 30,500 | 51,000 | 50,900 | 100 |
| 仅筛选合并报表并按键汇总副表 | 30,000 | 30,000 | 28,700 | 1,300 |
| 同时采用三项试算 | 30,000 | 30,000 | 29,900 | 100 |

未匹配的原因可能是没有申请、数据覆盖不全或代码变动。保持缺失并回查来源。所有试算都只预测样本量，不会替研究者决定保留哪类报表、选用哪个统计指标或直接写回数据。

## 数据与使用边界

- 离线工作台不发送网络请求。上传到模型的风险取决于宿主和其他工具。插件仅向宿主返回汇总与建议，调用参数可能含文件名、列名和筛选值。敏感项目建议用离线工作台。报告含文件名和试算口径，清单含原始键与行号，请在共享前核查。
- 文件上限 20 MiB，单表最多 10 万行、256 列、200 万个数据单元格。只处理可信文件。XLSX 读取已保存的显示值，建议先重算公式、确认日期格式和代码位数。CSV 优先按 UTF-8 解码，失败后尝试 GB18030。
- 原始匹配严格区分大小写及首尾空白。空键不相配。左右按列顺序映射 1 至 6 列。仅预测等值左连接与内连接。缺失匹配规则与 pandas、Stata 等软件可能不同，详见方法说明。

## 复现实验

无需安装运行时依赖。下面的基础命令来自插件根目录。

```sh
node cli.js --demo
node --test tests/*.test.*
python3 tests/verify_sql.py
node scripts/build.js
```

SQLite 对照仅需 Python 3 标准库。浏览器回归测试 `python3 tests/browser.py` 另需 Playwright、Chromium 和 openpyxl。官方 DSH 集成测试需已有对应宿主，命令见插件指南。未验证在线模型自主选择工具的准确率。尚未收集外部试用反馈。

本包使用 [DeepSeek Harness 插件接口](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.zh.md)、[Papa Parse](https://github.com/mholt/PapaParse) 和 [SheetJS CE](https://git.sheetjs.com/sheetjs/sheetjs)。上游库保留原许可。
