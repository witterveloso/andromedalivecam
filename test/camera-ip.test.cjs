'use strict';
// Câmera IP (0.53): a mesa busca o vídeo no endereço RTSP da câmera. Testes com FFmpeg de verdade: uma "câmera" de teste
// (test/rtsp-servidor.cjs, alimentada pelo FFmpeg) e o receptor da mesa buscando a imagem como numa câmera real.
const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter,once}=require('node:events'),{PassThrough}=require('node:stream'),{spawn,spawnSync}=require('node:child_process'),net=require('node:net');
const {createReceiver,rtspTarget,rtspProblem,rtspVideoInfo,rtspArgs}=require('../receiver.cjs');const {findFFmpeg}=require('../encoder.cjs');const {createRtspServer}=require('./rtsp-servidor.cjs');
const ffmpeg=findFFmpeg();const wait=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(fn,ms,what)=>{const end=Date.now()+ms;while(!fn()){if(Date.now()>end)throw Error('tempo esgotado: '+what);await wait(100)}};
const encoders=ffmpeg?spawnSync(ffmpeg,['-hide_banner','-encoders'],{encoding:'utf8'}).stdout||'':'';
function jpegSize(b){for(let i=2;i+9<b.length;){if(b[i]!==0xff){i++;continue}const m=b[i+1];if(m>=0xc0&&m<=0xc3)return {width:b.readUInt16BE(i+7),height:b.readUInt16BE(i+5)};if(m===0xd8||m===0x01||(m>=0xd0&&m<=0xd7)){i+=2;continue}i+=2+b.readUInt16BE(i+2)}return null}
function sinks(receiver){const out={last:null,audioBytes:0,peak:0};const sink=write=>{const s=new EventEmitter();Object.assign(s,{destroyed:false,writableLength:0,writeHead(){},flushHeaders(){},end(){},write});return s};
 receiver.subscribe(sink(d=>{const i=d.indexOf(Buffer.from([255,216])),j=d.lastIndexOf(Buffer.from([255,217]));if(i>=0&&j>i)out.last=Buffer.from(d.subarray(i,j+2))}));
 receiver.subscribeAudio(sink(d=>{out.audioBytes+=d.length;for(let i=0;i+1<d.length;i+=2)out.peak=Math.max(out.peak,Math.abs(d.readInt16LE(i)))}));return out}
// "Câmera": FFmpeg publicando no servidor RTSP de teste.
async function camera({size='1280x720',rate=25,video='libx264',audio='aac',user,password,udpOnly,path='/stream1'}={}){
 const server=createRtspServer({path,user,password,udpOnly});const port=await server.listen();let pub=null;
 const start=async()=>{const args=['-hide_banner','-loglevel','error','-re','-f','lavfi','-i','testsrc2=size='+size+':rate='+rate];if(audio)args.push('-f','lavfi','-i','sine=frequency=440:sample_rate='+(audio==='pcm_mulaw'?8000:48000));
  args.push('-c:v',video,...(video==='libx265'?['-x265-params','log-level=error']:[]),'-preset','ultrafast','-tune','zerolatency','-g',String(rate),'-pix_fmt','yuv420p');if(audio)args.push('-c:a',audio,...(audio==='pcm_mulaw'?['-ar','8000']:[]));
  args.push('-f','rtsp','-rtsp_transport','tcp','rtsp://127.0.0.1:'+port+path);pub=spawn(ffmpeg,args,{stdio:'ignore'});await until(()=>server.publishing,10000,'câmera de teste publicando')};
 const stop=async()=>{if(!pub)return;const p=pub;pub=null;const closed=once(p,'close');p.kill('SIGKILL');await closed};
 await start();return {server,port,url:'rtsp://127.0.0.1:'+port+path,start,stop,async close(){await stop();server.close()}};
}

test('endereço RTSP: validação, usuário e senha à parte, senha codificada e nunca no endereço mostrado',()=>{
 for(const bad of ['','http://192.168.0.2/cam','rtsp://',' rtsp://1.2.3.4/a b','rtsp://1.2.3.4/\nx','x'.repeat(1100)])assert.throws(()=>rtspTarget({url:bad}),String(bad).slice(0,20));
 const a=rtspTarget({url:'rtsp://192.168.0.20:554/cam/realmonitor?channel=1&subtype=0',user:'admin',password:'s@n#ha:1/?'});
 assert.equal(a.address,'rtsp://192.168.0.20:554/cam/realmonitor?channel=1&subtype=0');assert.equal(a.user,'admin');assert.equal(a.hasPassword,true);
 assert.equal(a.target,'rtsp://admin:s%40n%23ha%3A1%2F%3F@192.168.0.20:554/cam/realmonitor?channel=1&subtype=0');
 const b=rtspTarget({url:'rtsp://op:senha%40x@cam.igreja.example:8554/Streaming/Channels/101'});
 assert.equal(b.address,'rtsp://cam.igreja.example:8554/Streaming/Channels/101');assert.equal(b.user,'op');assert(b.target.includes('op:senha%40x@'));
 assert.equal(rtspTarget({url:'rtsp://velho:velha@10.0.0.9/live',user:'novo',password:'nova'}).target,'rtsp://novo:nova@10.0.0.9/live');
 assert.equal(rtspTarget({url:'rtsp://10.0.0.9/live'}).target,'rtsp://10.0.0.9/live');
 assert.match(rtspTarget({url:'rtsps://10.0.0.9:322/live'}).target,/^rtsps:/);
});

test('mensagens do FFmpeg em palavras de operador; formato da câmera; argumentos (TCP, até 1080p sem ampliar, até 30 q/s)',()=>{
 assert.equal(rtspProblem('[rtsp @ 0x1] method DESCRIBE failed: 401 Unauthorized').fatal,true);
 assert.match(rtspProblem('method DESCRIBE failed: 401 Unauthorized').message,/usuário ou a senha/);
 assert.match(rtspProblem('method DESCRIBE failed: 404 Not Found').message,/caminho/);
 assert.equal(rtspProblem('method SETUP failed: 461 Unsupported Transport').udp,true);
 assert.match(rtspProblem('Connection to tcp://10.0.0.9:554?timeout=0 failed: Connection refused').message,/porta RTSP/);
 assert.equal(rtspProblem('Connection refused').fatal,undefined);
 assert.match(rtspProblem('Connection timed out').message,/não respondeu/);
 assert.match(rtspProblem('Failed to resolve hostname camera.igreja: Name or service not known').message,/nome/);
 const info=rtspVideoInfo("Input #0, rtsp, from 'rtsp://...':\n  Stream #0:0: Video: hevc (Main), yuvj420p(pc), 2560x1440, 20 fps, 20 tbr, 90k tbn\n  Stream #0:1: Audio: pcm_alaw, 8000 Hz, mono, s16, 64 kb/s\n");
 assert.deepEqual(info,{codec:'H.265',width:2560,height:1440,fps:20,audio:'pcm_alaw'});
 const args=rtspArgs('rtsp://u:p@10.0.0.9/live','tcp');assert.deepEqual(args.slice(args.indexOf('-rtsp_transport'),args.indexOf('-rtsp_transport')+2),['-rtsp_transport','tcp']);
 assert.equal(args[args.indexOf('-i')+1],'rtsp://u:p@10.0.0.9/live');assert.match(args.join(' '),/scale='min\(1920,iw\)':'min\(1080,ih\)':force_original_aspect_ratio=decrease/);
 assert.equal(args[args.indexOf('-fpsmax')+1],'30');assert(args.includes('-max_interleave_delta'));
});

test('sem servidor de verdade: senha nunca no estado; recusa da porta tenta de novo com espera crescente; câmera muda é reiniciada; parar cancela',async()=>{
 const children=[];function spawnMock(cmd,args){const p=new EventEmitter();p.args=args;p.stdout=new PassThrough();p.stderr=new PassThrough();p.stdin=new PassThrough();p.stdio=[p.stdin,p.stdout,p.stderr,new PassThrough()];p.kill=()=>{if(!p.dead){p.dead=true;queueMicrotask(()=>p.emit('close',0))}};if(args.includes('-rtsp_transport'))children.push(p);return p}
 const r=createReceiver({ffmpeg:'mock',spawnProcess:spawnMock,rtspConnectMs:300,rtspStallMs:200,rtspRetryMaxMs:400});
 try{const st=r.start({mode:'rtsp',url:'rtsp://10.0.0.9:554/live',user:'admin',password:'Segredo#1'});
  assert.equal(st.mode,'rtsp');assert.equal(st.rtsp.address,'rtsp://10.0.0.9:554/live');assert(!JSON.stringify(st).includes('Segredo'));assert(children[0].args.includes('rtsp://admin:Segredo%231@10.0.0.9:554/live'));
  children[0].stderr.write('Connection to tcp://10.0.0.9:554 failed: Connection refused\n');children[0].kill();await wait(20);
  assert.equal(r.status().enabled,true);assert.equal(r.status().phase,'recovering');assert.match(r.status().message,/porta RTSP.*Tentando de novo/);
  await until(()=>children.length===2,3000,'nova tentativa');children[1].kill();await wait(20);assert.match(r.status().message,/A conexão com a câmera caiu\. Tentando de novo em 1 s\./);
  await until(()=>children.length===3,3000,'terceira tentativa');assert.match(r.status().message,/Tentando de novo…/);
  // Sem resposta: o vigia mata e tenta de novo.
  await until(()=>children[2].dead,2000,'vigia da conexão');assert.match(r.status().message,/não respondeu/);
  await until(()=>children.length===4,3000,'quarta tentativa');children[3].stdout.write(Buffer.from([255,216,1,255,217]));assert(r.status().receiving);assert.equal(r.status().message,'Recebendo vídeo da câmera IP');
  // Imagem parou: reinicia e conta a recuperação.
  await until(()=>children[3].dead,2000,'vigia da imagem');await until(()=>children.length===5,3000,'reconexão');assert.equal(r.status().reconnects,1);
  // Já mostrou imagem: caminho sumido (câmera reiniciando) não desiste; senha recusada desiste.
  children[4].stderr.write('method DESCRIBE failed: 404 Not Found\n');children[4].kill();await wait(20);assert.equal(r.status().enabled,true);
  await until(()=>children.length===6,3000,'tenta depois do 404');children[5].stderr.write('method DESCRIBE failed: 401 Unauthorized\n');children[5].kill();await wait(20);
  assert.equal(r.status().enabled,false);assert.equal(r.status().phase,'error');
  // TCP recusado (461): passa para UDP.
  r.start({mode:'rtsp',url:'rtsp://10.0.0.9/live'});children[6].stderr.write('method SETUP failed: 461 Unsupported Transport\n');children[6].kill();await until(()=>children.length===8,2000,'UDP');
  assert.deepEqual(children[7].args.slice(children[7].args.indexOf('-rtsp_transport'),children[7].args.indexOf('-rtsp_transport')+2),['-rtsp_transport','udp']);assert.equal(r.status().rtsp.transport,'udp');
  r.stop();const n=children.length;await wait(600);assert.equal(children.length,n);assert.equal(r.status().enabled,false);
  // Parar e conectar logo em seguida (trocar o endereço) funciona mesmo com o FFmpeg anterior ainda fechando.
  r.start({mode:'rtsp',url:'rtsp://10.0.0.9/a'});const busy=children.at(-1);busy.kill=()=>{busy.dead=true;setTimeout(()=>busy.emit('close',0),150)};r.stop();
  r.start({mode:'rtsp',url:'rtsp://10.0.0.9/b'});assert.equal(children.at(-1),busy);await until(()=>children.length===n+2,2000,'nova câmera depois do fechamento');assert(children.at(-1).args.includes('rtsp://10.0.0.9/b'));
 }finally{r.close()}
});

test('espera entre tentativas cresce (1 s, 2 s, 4 s…) até o limite, e volta a 1 s depois de a câmera mostrar imagem',async()=>{
 const children=[];function spawnMock(cmd,args){const p=new EventEmitter();p.args=args;p.stdout=new PassThrough();p.stderr=new PassThrough();p.stdin=new PassThrough();p.stdio=[p.stdin,p.stdout,p.stderr,new PassThrough()];p.kill=()=>{if(!p.dead){p.dead=true;queueMicrotask(()=>p.emit('close',0))}};if(args.includes('-rtsp_transport'))children.push(p);return p}
 const r=createReceiver({ffmpeg:'mock',spawnProcess:spawnMock,rtspConnectMs:60000,rtspStallMs:60000});
 try{r.start({mode:'rtsp',url:'rtsp://10.0.0.9/live'});const msgs=[];
  for(let i=0;i<3;i++){await until(()=>children.length===i+1,6000,'tentativa '+(i+1));children[i].stderr.write('Connection refused\n');children[i].kill();await wait(20);msgs.push(/em (\d+) s/.exec(r.status().message)[1])}
  assert.deepEqual(msgs,['1','2','4']);await until(()=>children.length===4,6000,'quarta tentativa');children[3].stdout.write(Buffer.from([255,216,1,255,217]));children[3].kill();await wait(20);
  assert.match(r.status().message,/em 1 s/);assert.equal(r.status().reconnects,1);
 }finally{r.close()}
});

test('câmera IP de verdade: 1080p H.264 com senha (caracteres especiais), G.711, 25 q/s sem repetir quadro; senha e caminho errados param com aviso',{timeout:60000},async t=>{
 if(!ffmpeg)return t.skip('FFmpeg ausente');const cam=await camera({size:'1920x1080',rate:25,audio:'pcm_mulaw',user:'admin',password:'s@n#ha:1'});const r=createReceiver({ffmpeg});const out=sinks(r);
 try{const st=r.start({mode:'rtsp',url:cam.url,user:'admin',password:'s@n#ha:1'});assert(!JSON.stringify(st).includes('s@n'));
  await until(()=>r.status().frames>10&&out.audioBytes>48000,20000,'imagem e som da câmera IP');const f0=r.status().frames,t0=Date.now();await wait(3000);const fps=(r.status().frames-f0)/((Date.now()-t0)/1000);
  const s=r.status();assert.deepEqual(jpegSize(out.last),{width:1920,height:1080});assert(fps>21&&fps<27.5,'q/s '+fps);
  assert.deepEqual({codec:s.camera.codec,width:s.camera.width,height:s.camera.height,fps:s.camera.fps,audio:s.camera.audio},{codec:'H.264',width:1920,height:1080,fps:25,audio:'pcm_mulaw'});
  assert(s.audio);assert(out.peak>500,'pico '+out.peak);assert(!JSON.stringify(s).includes('s@n'));
  r.stop();const tries=cam.server.stats.unauthorized;r.start({mode:'rtsp',url:cam.url,user:'admin',password:'errada'});
  await until(()=>!r.status().enabled,10000,'parar com senha errada');assert.match(r.status().message,/usuário ou a senha/);await wait(1500);assert(cam.server.stats.unauthorized-tries<=2,'tentativas com senha errada: '+(cam.server.stats.unauthorized-tries));
  r.start({mode:'rtsp',url:cam.url.replace('/stream1','/nao-existe'),user:'admin',password:'s@n#ha:1'});await until(()=>!r.status().enabled,10000,'parar com caminho errado');assert.match(r.status().message,/caminho/);
 }finally{r.close();await cam.close()}
});

test('câmera que cai e volta: a mesa reconecta sozinha; câmera menor não é ampliada; sem som não atrapalha; 60 q/s vira 30',{timeout:60000},async t=>{
 if(!ffmpeg)return t.skip('FFmpeg ausente');const cam=await camera({size:'1280x720',rate:60,audio:null});const r=createReceiver({ffmpeg,rtspRetryMaxMs:1500});const out=sinks(r);
 try{r.start({mode:'rtsp',url:cam.url});await until(()=>r.status().frames>10,20000,'imagem');const f0=r.status().frames,t0=Date.now();await wait(3000);const fps=(r.status().frames-f0)/((Date.now()-t0)/1000);
  assert(fps>24&&fps<31.5,'q/s '+fps);assert.deepEqual(jpegSize(out.last),{width:1280,height:720});assert.equal(r.status().audio,false);assert.equal(r.status().camera.audio,null);
  await cam.stop();await wait(1200);assert.equal(r.status().enabled,true);await cam.start();
  const before=r.status().frames;await until(()=>r.status().frames>before+10,20000,'imagem depois da queda');assert(r.status().reconnects>=1);assert.equal(r.status().enabled,true);
 }finally{r.close();await cam.close()}
});

test('câmera que só aceita UDP, câmera H.265 e câmera em pé (9:16) chegam inteiras',{timeout:90000},async t=>{
 if(!ffmpeg)return t.skip('FFmpeg ausente');
 {const cam=await camera({udpOnly:true,audio:'aac'});const r=createReceiver({ffmpeg});const out=sinks(r);
  try{r.start({mode:'rtsp',url:cam.url});await until(()=>r.status().frames>10,20000,'imagem por UDP');assert.equal(r.status().rtsp.transport,'udp');assert.deepEqual(jpegSize(out.last),{width:1280,height:720});await until(()=>out.audioBytes>19200,10000,'som por UDP')}finally{r.close();await cam.close()}}
 if(/libx265/.test(encoders)){const cam=await camera({video:'libx265',audio:null});const r=createReceiver({ffmpeg});const out=sinks(r);
  try{r.start({mode:'rtsp',url:cam.url});await until(()=>r.status().frames>10,25000,'imagem H.265');assert.equal(r.status().camera.codec,'H.265');assert.deepEqual(jpegSize(out.last),{width:1280,height:720})}finally{r.close();await cam.close()}}
 else t.diagnostic('FFmpeg sem libx265: parte H.265 não testada aqui');
 {const cam=await camera({size:'1080x1920',rate:30,audio:null});const r=createReceiver({ffmpeg});const out=sinks(r);
  try{r.start({mode:'rtsp',url:cam.url});await until(()=>r.status().frames>10,20000,'imagem em pé');const size=jpegSize(out.last);assert.equal(size.height,1080);assert(Math.abs(size.width-608)<=2,'largura '+size.width)}finally{r.close();await cam.close()}}
});

test('câmera que não responde: vigia desiste da tentativa e tenta de novo, sem travar',{timeout:20000},async t=>{
 if(!ffmpeg)return t.skip('FFmpeg ausente');const mute=net.createServer(sock=>{/* aceita e fica calado; no Windows a conexão cortada pela mesa chega como ECONNRESET */sock.on('error',()=>{})});await new Promise(r=>mute.listen(0,'127.0.0.1',r));
 const r=createReceiver({ffmpeg,rtspConnectMs:2000,rtspRetryMaxMs:1000});
 try{r.start({mode:'rtsp',url:'rtsp://127.0.0.1:'+mute.address().port+'/live'});await until(()=>/não respondeu em 2 segundos/.test(r.status().message),8000,'aviso de câmera calada');assert.equal(r.status().enabled,true);assert.equal(r.status().phase,'recovering')}
 finally{r.close();mute.close()}
});

test('pela mesa: câmera IP no CAM 4 junto com Blackmagic; estado sem senha; uma porta não conta para as câmeras IP',{timeout:60000},async t=>{
 if(!ffmpeg)return t.skip('FFmpeg ausente');const {createBridge}=require('../server.cjs'),{WebSocket}=require('ws');
 const cam=await camera({audio:'aac',user:'igreja',password:'Culto@2026'});const bridge=createBridge({port:3187});let ws;bridge.listen();await once(bridge.server,'listening');
 try{const base='http://127.0.0.1:3187',session=await(await fetch(base+'/api/session')).json();
  const post=(action,data)=>fetch(base+'/api/input/'+action,{method:'POST',headers:{'Content-Type':'application/json','X-Andromeda-Token':session.token},body:JSON.stringify(data)});
  assert.equal((await fetch(base+'/api/input/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({slot:3,mode:'rtsp',url:cam.url})})).status,403);
  const bad=await post('start',{slot:3,mode:'rtsp',url:'http://127.0.0.1/x'});assert.equal(bad.status,400);assert.match((await bad.json()).error,/rtsp:\/\//);
  const ok=await post('start',{slot:3,mode:'rtsp',url:cam.url,user:'igreja',password:'Culto@2026'});assert.equal(ok.status,200);const st=await ok.json();assert.equal(st.slot,3);assert.equal(st.mode,'rtsp');
  assert.equal((await post('start',{slot:1,host:'127.0.0.1',port:19611})).status,200);
  const frames=new Map(),audio=new Map();ws=new WebSocket('ws://127.0.0.1:3187/inputs','andromeda.'+session.token,{origin:base});ws.on('message',(d,binary)=>{if(!binary)return;const slot=d[0],kind=d[1];if(kind===1)frames.set(slot,Buffer.from(d.subarray(2)));else audio.set(slot,(audio.get(slot)||0)+d.length-2)});await once(ws,'open');
  await until(()=>frames.has(3)&&(audio.get(3)||0)>19200,20000,'imagem e som da câmera IP pela mesa');assert.deepEqual(jpegSize(frames.get(3)),{width:1280,height:720});
  const text=await(await fetch(base+'/api/input/status')).text(),all=JSON.parse(text);assert(!text.includes('Culto'));
  assert.equal(all.inputs[3].mode,'rtsp');assert.equal(all.inputs[3].rtsp.address,cam.url);assert.equal(all.inputs[3].rtsp.user,'igreja');assert.equal(all.inputs[3].receiving,true);assert.equal(all.inputs[1].mode,'rtmp');
  assert.equal((await post('preset',{slot:3})).status,400);
  assert.equal((await post('stop',{slot:3})).status,200);await wait(300);assert.equal(JSON.parse(await(await fetch(base+'/api/input/status')).text()).inputs[3].enabled,false);
 }finally{ws?.close();bridge.shutdown();await cam.close()}
});
