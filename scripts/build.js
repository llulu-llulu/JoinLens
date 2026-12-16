'use strict';
const fs=require('node:fs');
const path=require('node:path');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const scripts=['vendor/papaparse.min.js','vendor/xlsx.mini.min.js','lib/engine.js','lib/report.js','lib/io.js','lib/demo.js','web/app.js'];
const licenses=['vendor/papaparse.LICENSE.txt','vendor/xlsx.LICENSE.txt'].map(file=>file+'\n'+read(file)).join('\n\n');
const html=read('web/index.html')
  .replace('/* CSS */',()=>read('web/style.css'))
  .replace('LICENSES',()=>licenses.replaceAll('&','&amp;').replaceAll('<','&lt;'))
  .replace('<!-- JS -->',()=>scripts.map(file=>'<script>\n'+read(file).replace(/<\/script/ig,'<\\/script')+'\n</script>').join('\n'));
const file=process.argv[2]||path.join(__dirname,'..','JoinLens.html');
fs.writeFileSync(file,html);
console.log('Built '+file);
