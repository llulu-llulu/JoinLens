/* Shared by the offline workbench and the command-line tool. */
;(function (root, make) {
  if (typeof module === 'object' && module.exports) {
    module.exports = make(require('../vendor/papaparse.min.js'), require('../vendor/xlsx.mini.min.js'));
  } else {
    root.JLIO = make(root.Papa, root.XLSX);
  }
})(globalThis, function (Papa, XLSX) {
  'use strict';

  const MAX_BYTES = 20 * 1024 ** 2;
  const MAX_ROWS = 100000, MAX_COLS = 256, MAX_CELLS = 2000000;
  const tooWide = '每张表最多支持 256 列，请仅保留分析所需的列。';

  function checkedBytes(input) {
    const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
    if (!(bytes instanceof Uint8Array)) throw new Error('请传入文件的二进制内容。');
    if (!bytes.byteLength) throw new Error('文件为空，请检查原文件。');
    if (bytes.byteLength > MAX_BYTES) throw new Error('单个文件不能超过 20 MiB，请拆分数据后重试。');
    return bytes;
  }

  function decode(bytes) {
    const [a, b, c] = bytes;
    let encodings = ['UTF-8', 'GB18030'];
    if (a === 0xff && b === 0xfe) encodings = ['UTF-16LE'];
    if (a === 0xfe && b === 0xff) encodings = ['UTF-16BE'];
    if (a === 0xef && b === 0xbb && c === 0xbf) encodings = ['UTF-8'];
    for (const encoding of encodings) {
      try {
        const text = new TextDecoder(encoding, {fatal: true}).decode(bytes);
        if (!text.includes('\0')) return {text, encoding};
      } catch {
        // Try the next candidate only when there is no explicit BOM.
      }
    }
    throw new Error('无法识别文本编码，请另存为 UTF-8 的 CSV 或 TSV。');
  }

  // Check record boundaries before Papa Parse allocates large rows. Quoted
  // line breaks count towards source line numbers, but never split a record.
  function checkRecords(text, delimiter) {
    let quoted = false, columns = 1, line = 1, newline = '';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') { i++; continue; }
        if (!quoted && i && ![delimiter, '\r', '\n'].includes(text[i - 1])) {
          throw new Error(`第 ${line} 行的双引号位置错误，请用双引号包住整个字段。`);
        }
        quoted = !quoted;
      } else if (!quoted && c === delimiter) {
        if (++columns > MAX_COLS) throw new Error(tooWide);
      } else if (c === '\n' || c === '\r') {
        const eol = c === '\r' && text[i + 1] === '\n' ? '\r\n' : c;
        i += eol.length - 1;
        if (!quoted) {
          if (newline && newline !== eol) throw new Error(`第 ${line} 行的换行符不一致，请统一换行格式后重试。`);
          newline = eol;
          columns = 1;
        }
        line++;
      }
    }
    return newline || '\n';
  }

  function parseText(bytes, delimiter, append) {
    const {text, encoding} = decode(bytes);
    let line = 1, start = 0;
    Papa.parse(text, {
      delimiter,
      newline: checkRecords(text, delimiter),
      fastMode: false,
      step({data, errors, meta}) {
        if (errors.length) throw new Error(`第 ${line} 行的引号未闭合或转义错误，请检查原文件。`);
        append(data, line);
        const breaks = text.slice(start, meta.cursor).match(/\r\n?|\n/g);
        line += breaks ? breaks.length : 0;
        start = meta.cursor;
      }
    });
    return {sheets: [], sheet: '', encoding};
  }

  // Bound the declared size of a normal XLSX archive before inflating it.
  // This is a resource guard for local data, not validation of untrusted ZIPs.
  function checkArchive(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const invalid = '无法读取 XLSX，请使用未加密的标准 .xlsx 工作簿，或另存为 CSV。';
    const u32 = offset => view.getUint32(offset, true);
    const u16 = offset => view.getUint16(offset, true);
    if (bytes.length < 22 || u32(0) !== 0x04034b50) throw new Error(invalid);
    let end = bytes.length - 22;
    const min = Math.max(0, end - 65535);
    while (end >= min && u32(end) !== 0x06054b50) end--;
    if (end < min || u32(end + 4)) throw new Error(invalid);
    const count = u16(end + 10);
    let pos = u32(end + 16), size = 0;
    if (!count || count > 4096) throw new Error(invalid);
    for (let i = 0; i < count; i++) {
      if (pos + 46 > end || u32(pos) !== 0x02014b50 || (u16(pos + 8) & 1)) throw new Error(invalid);
      size += u32(pos + 24);
      if (size > 64 * 1024 ** 2) throw new Error('工作簿解压后超过 64 MiB，请将所需工作表单独另存为 CSV。');
      pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32);
    }
    if (pos > end) throw new Error(invalid);
  }

  function workbook(bytes, options) {
    checkArchive(bytes);
    let book;
    try {
      book = XLSX.read(bytes, {type: 'array', ...options});
    } catch {
      throw new Error('XLSX 解析失败，请检查文件是否完整，或另存为 CSV。');
    }
    if (!book.SheetNames?.length) throw new Error('工作簿中没有可读取的工作表。');
    return book;
  }

  function sheetNames(input) {
    return workbook(checkedBytes(input), {bookSheets: true}).SheetNames;
  }

  function parseExcel(bytes, sheetName, append) {
    const book = workbook(bytes, {
      sheets: sheetName || 0, dense: true, nodim: true, cellHTML: false,
      cellText: true, sheetStubs: true, cellFormula: true
    });
    const sheets = book.SheetNames;
    const sheet = sheetName || sheets[0];
    if (!sheets.includes(sheet)) throw new Error(`找不到工作表“${sheet}”，请检查表名。`);
    const cells = book.Sheets[sheet]?.['!data'];
    if (!cells) throw new Error('工作表为空或无法读取，请选择其他工作表。');
    if (cells.length > 1048576) throw new Error('工作表行号超出 Excel 范围，请检查原文件。');
    let first = -1, width = 0;
    cells.forEach((row, r) => {
      if (!row) return;
      // Use the effective width of the header, ignoring empty styled columns.
      const values = [];
      if (row.length > 16384) throw new Error(tooWide);
      row.forEach((cell, c) => {
        if (!cell) return;
        if (cell.t === 'e' || (cell.f && (cell.t === 'z' || cell.v == null))) {
          const address = XLSX.utils.encode_cell({r, c});
          throw new Error(`单元格 ${address} 含错误值或未缓存的公式。请先在 Excel 中重新计算，确认无误后粘贴为值。`);
        }
        if (cell.t !== 'z') values[c] = String(cell.w ?? cell.v ?? '');
      });
      const left = values.findIndex(v => v != null && v.trim() !== '');
      if (left < 0) return;
      let last = values.length - 1;
      while (last > left && !values[last]?.trim()) last--;
      if (first < 0) {
        first = left;
        width = last - left + 1;
        if (width > MAX_COLS) throw new Error(tooWide);
      }
      if (left < first || last >= first + width) {
        throw new Error(`第 ${r + 1} 行有数据列超出表头范围，请补全表头。`);
      }
      append(Array.from({length: width}, (_, i) => values[first + i] ?? ''), r + 1);
    });
    return {sheets, sheet, encoding: 'XLSX'};
  }

  function parse(input, filename, sheetName) {
    const bytes = checkedBytes(input);
    const ext = /\.(csv|tsv|xlsx)$/i.exec(filename)?.[1].toLowerCase();
    if (!ext) throw new Error('请导入 .csv、.tsv 或 .xlsx 文件。');
    if (sheetName && ext !== 'xlsx') throw new Error('只有 XLSX 文件可以指定工作表。');
    let headers;
    const rows = [], lines = [];
    function append(values, line) {
      if (values.every(value => !value.trim())) return;
      if (!headers) {
        headers = values.map(value => value.trim());
        const seen = new Set();
        headers.forEach((name, i) => {
          if (!name) throw new Error(`第 ${line} 行第 ${i + 1} 列表头为空，请填写列名。`);
          if (seen.has(name)) throw new Error(`第 ${line} 行表头“${name}”重复，请使用唯一的列名。`);
          seen.add(name);
        });
        return;
      }
      if (values.length !== headers.length) {
        throw new Error(`第 ${line} 行有 ${values.length} 列，表头有 ${headers.length} 列。请检查分隔符和引号。`);
      }
      if (rows.length >= MAX_ROWS || (rows.length + 1) * headers.length > MAX_CELLS) {
        throw new Error('每张表最多支持 10 万条数据、200 万个数据单元格。请缩小范围后重试。');
      }
      rows.push(values);
      lines.push(line);
    }
    const meta = ext === 'xlsx' ? parseExcel(bytes, sheetName, append)
      : parseText(bytes, ext === 'tsv' ? '\t' : ',', append);
    if (!headers) throw new Error('数据为空，请检查表头与数据行。');
    if (!rows.length) throw new Error('只有表头，没有数据行。请检查原文件或切换工作表。');
    return {headers, rows, lines, ...meta};
  }

  function csv(data) {
    // Quote all cells and neutralize formula-like text, including full-width
    // operators and leading whitespace, before anyone opens the file in Excel.
    return '\uFEFF' + Papa.unparse(data, {
      quotes: true, newline: '\r\n',
      escapeFormulae: /^[\s\x00-\x1f\u200b-\u200f]*[=+\-@\t\r\n＝＋－＠]/u
    });
  }

  return {parse, csv, sheetNames};
});
