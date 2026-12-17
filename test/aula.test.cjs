const {test}=require('node:test');const assert=require('node:assert/strict');const A=require('../public/aula-compose.js');
const inside=(b,W=1920,H=1080)=>b.x>=-0.5&&b.y>=-0.5&&b.x+b.w<=W+0.5&&b.y+b.h<=H+0.5;
test('ajustes inválidos voltam ao padrão e ficam dentro dos limites',()=>{const s=A.normalize({layout:'xyz',shape:'oval',size:999,border:-4,borderColor:'red',zoom:'abc',countdown:7,name:'a\u0000b'.repeat(40)});
 assert.equal(s.layout,'canto');assert.equal(s.shape,'redonda');assert.equal(s.size,40);assert.equal(s.border,0);assert.equal(s.borderColor,'#6C4CFF');assert.equal(s.zoom,2);assert.equal(s.countdown,3);assert.equal(s.name.length,48);assert(!s.name.includes('\u0000'))});
test('câmera redonda e quadrada são 1:1, retangular 16:9; redonda é um círculo',()=>{const r=A.camShape(A.normalize({shape:'redonda'}),400),q=A.camShape(A.normalize({shape:'quadrada',radius:0}),400),t=A.camShape(A.normalize({shape:'retangular'}),400);
 assert.equal(r.h,400);assert.equal(r.r,200);assert.equal(q.h,400);assert.equal(q.r,0);assert.equal(t.h,225)});
test('slide em tela cheia com o professor no canto escolhido',()=>{for(const corner of ['nw','ne','sw','se']){const l=A.layout({layout:'canto',corner,size:20,margin:4},1920,1080,16/9);
 assert.deepEqual([l.screen.x,l.screen.y,l.screen.w,l.screen.h],[0,0,1920,1080]);assert(inside(l.cam));assert.equal(l.cam.w,384);
 assert.equal(l.cam.x<960,corner.endsWith('w'));assert.equal(l.cam.y<540,corner.startsWith('n'))}});
test('todos os layouts e formatos cabem na imagem, com telas 16:9, 16:10 e ultrawide',()=>{for(const layout of A.LAYOUTS.map(l=>l.id))for(const shape of ['redonda','quadrada','retangular'])for(const aspect of [16/9,16/10,21/9,4/3]){
 const l=A.layout({layout,shape,size:40,margin:10},1920,1080,aspect);assert(inside(l.cam),layout+' '+shape+' cam');if(!l.screen.tilt)assert(inside(l.screen),layout+' '+shape+' screen');
 if(l.screen.alpha>0&&!l.screen.tilt)assert(Math.abs(l.screen.w/l.screen.h-aspect)<1e-6,'screen keeps its aspect')}});
test('lado a lado não sobrepõe tela e professor',()=>{for(const shape of ['redonda','quadrada','retangular']){const l=A.layout({layout:'lado',shape},1920,1080,16/9);assert(l.screen.x+l.screen.w<=l.cam.x+0.5)}});
test('diagonal 3D: a tela gira para o lado do professor, com perspectiva',()=>{const e=A.layout({layout:'diagonal',direction:'esquerda',angle:24},1920,1080,16/9),d=A.layout({layout:'diagonal',direction:'direita',angle:24},1920,1080,16/9);
 assert.equal(e.screen.tilt,24);assert.equal(d.screen.tilt,-24);assert(e.cam.x>e.screen.x+e.screen.w/2);assert(d.cam.x<d.screen.x);
 const {strips,corners}=A.tiltStrips(e.screen,64);assert.equal(strips.length,64);const left=corners[3][1]-corners[0][1],right=corners[2][1]-corners[1][1];assert(right<left,'far edge is shorter');
 for(let i=1;i<strips.length;i++)assert(Math.abs(strips[i].x-(strips[i-1].x+strips[i-1].w))<1e-6,'strips are contiguous');assert(strips.every(s=>s.w>0&&s.h>0))});
test('troca de layout é suave: o meio do caminho fica entre os dois',()=>{const a=A.layout({layout:'canto'},1920,1080,16/9),b=A.layout({layout:'professor'},1920,1080,16/9),m=A.mix(a,b,A.ease(.5));
 assert(m.cam.w>a.cam.w&&m.cam.w<b.cam.w);assert.equal(A.ease(0),0);assert.equal(A.ease(1),1);assert.deepEqual(A.mix(a,b,1),b)});
test('zoom no ponto clicado não sai da imagem e o clique volta para a imagem da tela',()=>{const c=A.zoomCrop(.98,.02,2);assert.deepEqual(c,{x:.5,y:0,w:.5,h:.5});assert.deepEqual(A.zoomCrop(.5,.5,1),{x:0,y:0,w:1,h:1});
 const rect={x:100,y:100,w:800,h:450,alpha:1};assert.deepEqual(A.screenPoint(500,325,rect),{u:.5,v:.5});assert.equal(A.screenPoint(50,50,rect),null);assert.deepEqual(A.screenPoint(500,325,rect,c),{u:.75,v:.25})});
test('atalhos 1…7 (só o número) seguem a ordem dos botões; 8 e 9 passam o slide; 0 limpa',()=>{assert.deepEqual(['1','2','3','4','5','6','7'].map(A.layoutForKey),A.LAYOUTS.map(l=>l.id));assert.equal(A.layoutForKey('8'),null);
 assert.deepEqual(['1','7','8','9','0'].map(A.keyAction),[A.LAYOUTS[0].id,A.LAYOUTS[6].id,'anterior','proximo','limpar']);assert.equal(A.keyAction('x'),null)});
test('clique no monitor controla a tela por padrão, e as opções antigas continuam valendo',()=>{assert.equal(A.CLICKS[0][0],'controlar');assert.equal(A.normalize({}).clickAction,'controlar');
 for(const v of ['zoom','holofote','nada','controlar'])assert.equal(A.normalize({clickAction:v}).clickAction,v);assert.equal(A.normalize({clickAction:'outro'}).clickAction,'controlar')});

test('servidor entrega os arquivos do Gravar aula e tudo que o index.html pede', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const root = path.join(__dirname, '..');
  const server = fs.readFileSync(path.join(root, 'server.cjs'), 'utf8');
  const html = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
  const listed = new Set([...server.matchAll(/'(\/[^']+)':'[^']+'/g)].map(m => m[1]));
  const wanted = [...html.matchAll(/(?:src|href)="(\/[^"?#]+)/g)].map(m => m[1]).filter(u => !/^\/(fonts|brand|vendor)\//.test(u));
  for (const f of ['/aula-compose.js', '/aula.js', '/aula.css']) assert.ok(listed.has(f), f + ' fora da lista do servidor');
  assert.deepEqual(wanted.filter(u => !listed.has(u)), [], 'arquivos do index.html que o servidor não entrega');
});
