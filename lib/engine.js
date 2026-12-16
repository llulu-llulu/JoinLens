// The two front ends share this deterministic, dependency-free engine.
(function (root, create) {
  if (typeof module === 'object' && module.exports) module.exports = create();
  else root.JLEngine = create();
})(globalThis, function () {
  'use strict';

  const labels = {
    mm:'多对多', oneMany:'一对多', manyOne:'多对一', one:'一对一',
    onlyLeft:'仅主表', onlyRight:'仅副表', invalidLeft:'主表空键', invalidRight:'副表空键'
  };
  function normalize(value, j, options) {
    let s = value == null ? '' : String(value);
    if (options.trim) s = s.trim();
    if (j === 0 && options.padCode && /^\d{1,5}$/.test(s)) s = s.padStart(6,'0');
    if (j === 1 && options.year) {
      const yr = /^((?:19|20)\d{2})(?:年|\.0+)$/.exec(s);
      if (yr) return yr[1];
      const d = /^((?:19|20)\d{2})([-/])(\d{1,2})\2(\d{1,2})$/.exec(s);
      if (d) {
        const date = new Date(Date.UTC(+d[1], +d[3]-1, +d[4]));
        if (date.getUTCMonth() === +d[3]-1 && date.getUTCDate() === +d[4]) return d[1];
      }
    }
    return s;
  }
  function positions(table, keys) {
    if (!table || !Array.isArray(table.rows) || !Array.isArray(table.headers))
      throw Error('无法识别表格。请检查文件和表头。');
    if (new Set(keys).size !== keys.length) throw Error('同一侧的匹配列不能重复。');
    return keys.map(k => {
      const i = table.headers.indexOf(k);
      if (i < 0) throw Error('找不到指定的匹配列，请检查列名和工作表。');
      return i;
    });
  }
  function audit(left, right, options) {
    const {leftKeys, rightKeys, expect='1:1', leftFilter, aggregateRight=false} = options;
    if (!Array.isArray(leftKeys) || !Array.isArray(rightKeys) || !leftKeys.length ||
        leftKeys.length !== rightKeys.length) throw Error('请为两张表指定相同数量的匹配列。');
    if (options.year && leftKeys.length < 2) throw Error('年份试算需要将年份设为第二个键。');
    if (!['1:1','m:1','1:m','m:m'].includes(expect)) throw Error('不支持该预期关系。');
    const li = positions(left, leftKeys), ri = positions(right, rightKeys);
    const filterIndex = leftFilter ? positions(left,[leftFilter.column])[0] : -1;
    const index = new Map();
    const groups = [];
    // Recovery is measured against exact keys, for the SAME surviving left rows.
    const rawRight = options.trim || options.year || options.padCode ? new Set() : null;
    const summary = {
      leftRows:0, rightRows:right.rows.length, rawRightRows:right.rows.length, excludedLeft:0,
      matchedLeft:0, matchedRight:0, invalidLeft:0, invalidRight:0,
      innerRows:0, extraRows:0, manyManyKeys:0, dupLeft:0, dupRight:0, rawDupRight:0,
      leftDistinct:0, rightDistinct:0, matchedKeys:0, violations:0,
      collisions:0, recoveredLeft:0, changedLeft:0, changedRight:0, issueGroups:0, expandedKeys:0
    };
    function scan(table, columns, side) {
      const isLeft = side==='left';
      const suffix = isLeft?'Left':'Right';
      for (let i=0; i<table.rows.length; i++) {
        const row = table.rows[i];
        if (isLeft) {
          if (leftFilter && row[filterIndex] !== leftFilter.value) {
            summary.excludedLeft++; continue;
          }
          summary.leftRows++;
        }
        const raw = columns.map(c => String(row[c] ?? ''));
        const key = raw.map((v,j)=>normalize(v,j,options));
        const invalid = key.some(v=>!v.trim());
        const id = JSON.stringify(key);
        if (rawRight && !isLeft && !invalid) rawRight.add(JSON.stringify(raw));
        let g = invalid ? undefined : index.get(id);
        if (!g) {
          g = {key, left:[], right:[], invalid, collision:false};
          groups.push(g);
          if (!invalid) index.set(id,g);
        }
        if (invalid) summary['invalid'+suffix]++;
        if (key.some((v,j)=>v!==raw[j])) summary['changed'+suffix]++;
        // Detect distinct spellings coalescing WITHIN a source, even before roll-up.
        if (g[side].length && columns.some((c,j)=>String(table.rows[g[side][0]][c]??'') !== raw[j])) {
          g.collision = true;
        }
        g[side].push(i);
      }
    }
    scan(left,li,'left'); scan(right,ri,'right');
    if (!summary.leftRows && leftFilter) throw Error('所选口径没有保留任何主表记录，请检查筛选值。');

    for (const g of groups) {
      const a=g.left.length, rawB=g.right.length;
      const b=aggregateRight && rawB && !g.invalid ? 1 : rawB;
      g.a=a; g.b=b;
      summary.rightRows -= rawB-b;
      g.type = g.invalid ? (a?'invalidLeft':'invalidRight') :
        !a?'onlyRight':!b?'onlyLeft': a>1 ? (b>1?'mm':'manyOne') : b>1?'oneMany':'one';
      g.extra=a*Math.max(0,b-1);
      g.joined=a*b;
      g.violation=!!((expect[0]==='1' && a>1) || (expect[2]==='1' && b>1));
      if (g.invalid) { summary.issueGroups++; continue; }
      if (a) summary.leftDistinct++;
      if (b) summary.rightDistinct++;
      if (a>1) summary.dupLeft++;
      if (b>1) summary.dupRight++;
      if (rawB>1) summary.rawDupRight++;
      if (g.type==='mm') summary.manyManyKeys++;
      if (g.collision) summary.collisions++;
      if (g.violation) summary.violations++;
      if (g.extra) summary.expandedKeys++;
      if (!a || !b || g.violation || g.collision || g.extra) summary.issueGroups++;
      if (a && b) {
        if (rawRight) {
          g.recovered=0;
          for(const i of g.left) {
            const raw=li.map(c=>String(left.rows[i][c]??''));
            if(!rawRight.has(JSON.stringify(raw))) g.recovered++;
          }
          summary.recoveredLeft+=g.recovered;
        }
        summary.matchedKeys++;
        summary.matchedLeft+=a; summary.matchedRight+=b;
        summary.innerRows+=g.joined; summary.extraRows+=g.extra;
      }
    }
    summary.leftJoinRows=summary.leftRows+summary.extraRows;
    summary.missingLeft=summary.leftRows-summary.matchedLeft;
    summary.missingRight=summary.rightRows-summary.matchedRight;
    summary.leftDuplicates=summary.leftRows-summary.invalidLeft-summary.leftDistinct;
    summary.matchRate=summary.leftRows?summary.matchedLeft/summary.leftRows:null;
    // Stable source order breaks ties in the list of largest expansions.
    groups.sort((a,b)=>b.extra-a.extra || Number(b.violation)-Number(a.violation) ||
      Number(b.collision)-Number(a.collision) || Number(a.type==='one')-Number(b.type==='one'));
    return {summary,groups,options:{...options,expect}};
  }
  return {audit,normalize,labels};
});
