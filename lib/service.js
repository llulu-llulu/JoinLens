'use strict';
const engine = require('./engine');
const demo = require('./demo');
const report = require('./report');
function run(leftBytes,rightBytes,options={}) {
  let left,right;
  const o={expect:'1:1',...options};
  if(o.demo) {
    const data=demo.build();
    left=data.left; right=data.right;
    o.leftKeys=data.options.leftKeys; o.rightKeys=data.options.rightKeys;
  } else {
    const io=require('./io');
    left=io.parse(leftBytes,o.leftName,o.leftSheet);
    right=io.parse(rightBytes,o.rightName,o.rightSheet);
  }
  const base=engine.audit(left,right,{leftKeys:o.leftKeys,rightKeys:o.rightKeys,expect:o.expect});
  const result=report.rules(o).length ? engine.audit(left,right,o) : base;
  return {left,right,result,base};
}
function inspect(a,b,options) {
  const {result,base}=run(a,b,options);
  return report.text(result,base,{demo:!!options.demo});
}
module.exports={run,inspect};
