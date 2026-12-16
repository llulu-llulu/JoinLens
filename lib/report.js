(function (root, create) {
  if (typeof module === 'object' && module.exports) module.exports = create(require('./engine.js'));
  else root.JLReport = create(root.JLEngine);
})(globalThis, function (core) {
  'use strict';
  const fmt = n => n.toLocaleString('en-US');
  const pct = x => x==null?'—':(x*100).toFixed(2)+'%';
  function comparison(s, base) {
    return [
      ['主表行（含空键）',base.leftRows,s.leftRows],['副表行（含空键）',base.rightRows,s.rightRows],
      ['主表非空键去重数',base.leftDistinct,s.leftDistinct],['副表非空键去重数',base.rightDistinct,s.rightDistinct],
      ['主表已匹配行',base.matchedLeft,s.matchedLeft],['主表匹配率',pct(base.matchRate),pct(s.matchRate)],
      ['主表未匹配行（含空键）',base.missingLeft,s.missingLeft],['副表未匹配行（含空键）',base.missingRight,s.missingRight],
      ['仅因格式统一而匹配的主表行',base.recoveredLeft,s.recoveredLeft],
      ['主表空键行',base.invalidLeft,s.invalidLeft],['副表空键行',base.invalidRight,s.invalidRight],
      ['主表重复键组',base.dupLeft,s.dupLeft],['副表重复键组',base.dupRight,s.dupRight],
      ['多对多键组',base.manyManyKeys,s.manyManyKeys],['不符合预期关系的键组',base.violations,s.violations],
      ['同表内不同键归一到同一键的组数',base.collisions,s.collisions],
      ['重复匹配新增行',base.extraRows,s.extraRows],['预计左连接行',base.leftJoinRows,s.leftJoinRows],
      ['预计内连接行',base.innerRows,s.innerRows]
    ];
  }
  function advice(s,o) {
    const result=[];
    if(s.manyManyKeys) result.push('逐组检查两表的记录单位。多对多会为同一键生成主表条数与副表条数的乘积。');
    if(s.dupLeft && o.expect[0]==='1') result.push('主表存在重复键。优先检查报表口径、修订版本或是否少选了匹配列。');
    if(s.dupRight && o.expect[2]==='1') result.push('副表存在重复键。若一行代表一项申请，先核对申请号，再按研究口径汇总到企业年度。');
    if(s.invalidLeft+s.invalidRight) result.push('空键不会匹配。先回到原表补查，避免将缺失标识当成同一家企业。');
    if(s.missingLeft || s.missingRight) result.push('核对代码前导零、会计年度和样本覆盖期。未匹配不能直接解释为零值。');
    if(s.recoveredLeft) result.push('有 '+fmt(s.recoveredLeft)+' 条主表记录仅在统一格式后匹配成功，请复核调整前的代码和年度。');
    if(s.missingLeft>0 && s.extraRows>0 && s.innerRows===s.leftRows) result.push('内连接行数与主表相同，但漏配与增行恰好抵消，样本构成已经改变。');
    if(s.collisions) result.push('统一格式后，同表内多个原始键归到了一组。请逐组确认是否同一对象。');
    if(o.aggregateRight) result.push('副表仅模拟每个非空键一行。实际汇总前请确定计数、求和或其他口径。');
    if(o.expect[2]==='m' && s.extraRows) result.push('预期关系允许副表重复。请确认扩行后的统计单位，并评估主表记录被重复加权的影响。');
    if(!result.length) result.push('当前检查未发现需拦截的匹配问题。仍需人工确认观测单位与时间口径。');
    return result;
  }
  function rules(o) {
    return [
      o.leftFilter && ('主表仅保留 '+o.leftFilter.column+' = '+o.leftFilter.value),
      o.trim && '匹配列去首尾空白',o.padCode && '首键数字补足六位',o.year && '次键统一为四位年份',
      o.aggregateRight && '副表按非空键汇总至每组一行'
    ].filter(Boolean);
  }
  function text(report, baseline, meta) {
    const s=report.summary, o=report.options;
    const lines=['# 合表镜｜合并诊断记录','',meta.demo?'数据为合成示例，仅用于复现实验。':'数据为本次导入的本地文件。'];
    if(meta.sources) {
      const clean = x => JSON.stringify(x).replace(/[<>|&*_\x60\[\]\\!#]/g,c=>'&#'+c.charCodeAt(0)+';');
      lines.push('',...meta.sources.map((x,i)=>(i?'副表':'主表')+'　'+clean(x)),'',
        '匹配列　'+clean(o.leftKeys)+' → '+clean(o.rightKeys),'','试算规则　'+(rules(o).map(clean).join('，')||'原值精确匹配'));
    } else {
      lines.push('','口径试算　'+(rules(o).map((r,i)=>i===0&&o.leftFilter?'按指定值筛选主表':r).join('，')||'原值精确匹配'));
    }
    lines.push('','预期关系　'+o.expect+'（主表在左）。空键不匹配。','',
      '主表 '+fmt(s.leftRows)+' 行，重复匹配新增 '+fmt(s.extraRows)+' 行，左连接预计 '+fmt(s.leftJoinRows)+' 行。内连接另去掉未匹配的 '+fmt(s.missingLeft)+' 行，预计 '+fmt(s.innerRows)+' 行。','',
      '| 指标 | 原始 | 当前 |','| --- | ---: | ---: |',
      ...comparison(s,baseline.summary).map(r=>'| '+r.join(' | ')+' |'),'','## 复核建议','',
      ...advice(s,o).map(t=>'- '+t),'','## 计算口径','',
      '两侧键列按位置对应，区分大小写。任一分量为空或全空白即为空键，不与任何记录匹配。唯一性约束同时检查未匹配的非空键。每组内连接贡献 L × R 行，左连接贡献 L × max(1, R) 行。主表匹配率按行计算，不按唯一键计算。原始列使用相同键与预期关系，不进行任何试算。','',
      '本诊断只预测行数，不生成合并数据，不判断经济含义或因果关系。');
    return lines.join('\n')+'\n';
  }
  function detail(report, left, right, recoveredOnly=false) {
    const rows=[['关系','键值（JSON）','主表条数','副表条数_当前','副表条数_原始明细','左连接行数','内连接行数','重复匹配新增','违反关系','格式碰撞','主表行号','副表行号','主表原始键（JSON）','副表原始键（JSON）','格式找回主表行数']];
    const lc=report.options.leftKeys.map(k=>left.headers.indexOf(k));
    const rc=report.options.rightKeys.map(k=>right.headers.indexOf(k));
    const raw=(t,idx,cols)=>JSON.stringify(idx.map(i=>cols.map(c=>t.rows[i][c])));
    for (const g of report.groups) {
      if(recoveredOnly ? !g.recovered : (!g.violation && !g.extra && !g.collision && g.a && g.b)) continue;
      rows.push([core.labels[g.type],JSON.stringify(g.key),g.a,g.b,g.right.length,g.a+g.extra,g.joined,g.extra,g.violation?'是':'否',g.collision?'是':'否',
        g.left.map(i=>left.lines[i]).join(' / '),g.right.map(i=>right.lines[i]).join(' / '),raw(left,g.left,lc),raw(right,g.right,rc),g.recovered||0]);
    }
    return rows;
  }
  return {comparison,advice,rules,text,detail,pct};
});
