(function (root, create) {
  if (typeof module === 'object' && module.exports) module.exports = create();
  else root.JLDemo = create();
})(globalThis, function () {
  'use strict';
  const leftKeys = ['股票代码','年份'], rightKeys = ['证券代码','申请年度'];
  function table(headers) {return {headers,rows:[],lines:[],sheets:[],sheet:'',encoding:'UTF-8'};}
  function add(t, ...row) {t.lines.push(t.rows.length+2);t.rows.push(row);}
  function build() {
    const left = table([...leftKeys,'报表类型','营业收入_万元']);
    const right = table([...rightKeys,'申请号','专利类型']);
    for(let i=0;i<30000;i++){
      const code=String(1+Math.floor(i/10)).padStart(6,'0');
      const year=String(2014+i%10);
      // Fixed permutation distributes duplicate keys across firms and years.
      const slot=(i*17+Math.floor(i/60))%60;
      const revenue=800+((i*367)%10349);
      add(left,code,year,'合并报表',String(revenue));
      if(slot===0) add(left,code,year,'母公司报表',String(Math.round(revenue*.69)));
      if (slot===55 && i<6000) continue; // no counterpart for 100 firm-years
      let id=code, date=year;
      if(i<24000){
        if(slot===10) id=String(Number(code));
        if(slot===11) date=year+'年';
        if(slot===12) id=' '+code;
      }
      const n=slot<6?3:slot<33?2:1;
      for(let k=0;k<n;k++) add(right,id,date,'S'+String(i*10+k+1).padStart(7,'0'),
        ['发明','实用新型','外观设计'][(k+i)%3]);
    }
    return {left,right,options:{leftKeys:[...leftKeys],rightKeys:[...rightKeys],expect:'1:1'}};
  }
  return {build};
});
