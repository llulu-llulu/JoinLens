# 离线依赖与许可证

两项 JavaScript 库均取自上游发布包，保留原样。日常运行和测试无需安装依赖或访问 CDN。

| 用途 | 来源与版本 | 发布包内文件 | 当前文件 | 许可证 |
| --- | --- | --- | --- | --- |
| CSV、TSV 解析与安全导出 | [Papa Parse](https://github.com/mholt/PapaParse) [5.7.2 发布包](https://registry.npmjs.org/papaparse/-/papaparse-5.7.2.tgz) | `package/papaparse.min.js` | `papaparse.min.js` | [MIT](papaparse.LICENSE.txt)，Matthew Holt |
| XLSX 读取 | [SheetJS Community Edition](https://git.sheetjs.com/sheetjs/sheetjs) [0.20.3 官方发布包](https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz) | `package/dist/xlsx.mini.min.js` | `xlsx.mini.min.js` | [Apache-2.0](xlsx.LICENSE.txt)，SheetJS |

两份许可文本均取自对应发布包中的 `package/LICENSE`。若分发单个 HTML 文件，请一并保留完整许可文本。

## SHA-256

以下值由本次下载的原始文件计算，可复核归档与提取内容。

```text
06fa9b00eee7d9f606dcf1e2c1b3b3def321688f590191323b7fb96e7170241f  papaparse-5.7.2.tgz
8dc73fc3b00203e72d176e85b50938627c7b086e607c682e8d3c22c02bb99fe8  xlsx-0.20.3.tgz
d2009fd09efaec312e3174c4b6c91ea9b6bf7896cab171de79794d535cb1910a  papaparse.min.js
99aa68e4b42758b09828a46515f70369e5463458ab7a990189f641af2b8d9b4e  papaparse.LICENSE.txt
0cb353f830d7288385492c83d277b058ddeac664ca51cf1393aa1fd3e2b70939  xlsx.mini.min.js
4d2a38ac35cda06a555c84074a819d413339cd3691b822cae50f8f322fe01f64  xlsx.LICENSE.txt
```

## 读写约定

- 浏览器依次加载 `papaparse.min.js`、`xlsx.mini.min.js`、`../lib/io.js` 三个普通脚本即可使用 `window.JLIO`。Node.js 直接 `require('./lib/io.js')`。
- `parse(bytes, filename, sheetName?)` 接受 Uint8Array 或 Buffer。CSV 使用逗号，TSV 使用制表符。同一文件记录间的换行符应一致。文本优先按 UTF-8 解码，失败后尝试 GB18030，也支持 UTF-16LE/BE 的 BOM。遇到两种编码均可解码的少数情况，以 UTF-8 为准。
- `sheetNames(bytes)` 供 XLSX 选择工作表，默认读取第一张。按保存的显示格式读取单元格，包括隐藏行及隐藏列。请先确认格式、精度和公式缓存。程序不会重算公式，检测到未缓存公式或错误值时会提示先处理。已被 Excel 改写的长编号、丢失的前导零无法靠导入恢复。
- 首个非空行作表头，表头去两端空白，数据字段保留原文。全空或全空白的记录会跳过。行号从 1 开始，CSV 或 TSV 的多行记录指向起始物理行，XLSX 指向原工作表行。
- 每个文件上限 20 MiB，每表上限 10 万条数据、256 列、200 万个数据单元格。仅支持常规、未加密的 XLSX，压缩包内条目最多 4096 个，声明的解压体积合计上限 64 MiB。这些限制用于控制本地资源消耗，建议只处理来源可信的文件。
- `csv(rows)` 将二维数组转为带 UTF-8 BOM 的 CSV。可能触发电子表格公式的文本会加单引号前缀。使用 Excel 打开时，请通过“从文本/CSV”导入并将标识列指定为文本，以免前导零被 Excel 删去。
