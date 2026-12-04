const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{once}=require('node:events');
const read=(...parts)=>fs.readFileSync(path.join(__dirname,'..',...parts),'utf8');
const shared=['index.html','cam.css','cam.js','manifest.json','relay.js','optics.js'];

test('GitHub Pages client and gateway client are the same files',()=>{
 for(const name of shared)assert.equal(read('docs',name),read('public','cam',name),name+' differs between docs/ and public/cam/');
 assert(fs.readFileSync(path.join(__dirname,'..','docs','icon.png')).equals(fs.readFileSync(path.join(__dirname,'..','public','cam','icon.png'))),'icon.png differs');
});

test('camera page stays within the gateway content security policy',()=>{
 const html=read('docs','index.html');
 assert(!/\sstyle=/.test(html),'inline style attributes are blocked by style-src self');
 assert(!/<script(?![^>]*\ssrc=)/.test(html),'inline scripts are blocked by script-src self');
 assert(!/https?:\/\//.test(html.replace(/xmlns="[^"]+"/g,'')),'the page must not depend on other hosts');
 assert(!/url\(|@import/.test(read('docs','cam.css')),'the stylesheet must not load external resources');
});

