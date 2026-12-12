'use strict';
const {vpnCandidate}=require('./network.cjs');
const os=require('node:os'),crypto=require('node:crypto');const {spawn}=require('node:child_process');
function localAddresses(){let interfaces={};try{interfaces=os.networkInterfaces()}catch{}return Object.entries(interfaces).flatMap(([name,items])=>(items||[]).filter(x=>x.family==='IPv4'&&!x.internal).map(x=>({name,address:x.address,vpnCandidate:vpnCandidate({name,address:x.address})}))).concat([{name:'Somente este computador (teste)',address:'127.0.0.1'}]);}
class JpegParser{
 constructor(onFrame){this.buffer=Buffer.alloc(0);this.onFrame=onFrame}
 push(data){this.buffer=Buffer.concat([this.buffer,data]);if(this.buffer.length>4*1024*1024){this.buffer=Buffer.alloc(0);return}while(true){let start=this.buffer.indexOf(Buffer.from([0xff,0xd8]));if(start<0){this.buffer=this.buffer.subarray(Math.max(0,this.buffer.length-1));return}if(start>0)this.buffer=this.buffer.subarray(start);const end=this.buffer.indexOf(Buffer.from([0xff,0xd9]),2);if(end<0)return;this.onFrame(this.buffer.subarray(0,end+2));this.buffer=this.buffer.subarray(end+2)}}
}

/* ---------- Câmera IP (0.53) ----------
 * A mesa busca o vídeo no endereço RTSP da câmera (rtsp://IP:554/caminho), com usuário e senha se a câmera pedir.
 * A senha só existe na memória deste serviço: o estado que vai para a tela mostra o endereço sem senha. */
const RTSP_MAX={width:1920,height:1080,fps:30};
function rtspTarget({url,user,password}={}){
 const raw=String(url??'').trim();
 if(!raw)throw Error('Informe o endereço RTSP da câmera.');
 if(raw.length>1024||/[\s\u0000-\u001f\u007f]/.test(raw))throw Error('Endereço RTSP inválido: tire os espaços.');
 let u;try{u=new URL(raw)}catch{throw Error('Endereço RTSP inválido. Exemplo: rtsp://192.168.0.20:554/stream1')}
 if(!/^rtsps?:$/.test(u.protocol))throw Error('O endereço da câmera IP começa com rtsp://');
 if(!u.hostname)throw Error('Falta o IP ou o nome da câmera no endereço.');
 const decode=v=>{try{return decodeURIComponent(v)}catch{return v}};
 const field=(given,fromUrl)=>{const v=String(given!==undefined&&given!==null&&given!==''?given:decode(fromUrl));if(v.length>128||/[\u0000-\u001f\u007f]/.test(v))throw Error('Usuário ou senha inválidos.');return v};
 const name=field(user,u.username),pass=field(password,u.password);
 u.username='';u.password='';
 const address=u.toString(),target=new URL(address);
 if(name){target.username=encodeURIComponent(name);target.password=encodeURIComponent(pass)}
 return {address,user:name,hasPassword:!!pass,target:target.toString()};
}
// O que o FFmpeg disse, em palavras para quem opera a mesa. fatal: tentar de novo não resolve (e senha errada repetida
// pode bloquear o usuário na câmera).
function rtspProblem(stderr){
 const s=String(stderr||'');
 if(/failed: 401|401 Unauthorized|authorization failed/i.test(s))return {fatal:true,message:'A câmera recusou o usuário ou a senha. Confira e conecte de novo (várias tentativas erradas podem bloquear o usuário na câmera).'};
 if(/failed: 403|403 Forbidden/i.test(s))return {fatal:true,message:'A câmera negou o acesso a esse vídeo. Confira se o usuário tem permissão de ver a câmera.'};
 if(/failed: 404|404 Not Found|Stream not found/i.test(s))return {fatal:true,message:'A câmera não tem vídeo nesse caminho. Confira o final do endereço, depois da porta (o manual da câmera traz o caminho RTSP).'};
 if(/failed: 461|Unsupported transport/i.test(s))return {udp:true,message:'A câmera não aceita vídeo por TCP; tentando por UDP.'};
 if(/Protocol not found|Unsupported protocol/i.test(s))return {fatal:true,message:'Este tipo de endereço não é aceito. Use um endereço que comece com rtsp://'};
 if(/matches no streams|does not contain any stream|no video/i.test(s))return {fatal:true,message:'Esse endereço não tem vídeo (só áudio ou dados). Use o endereço do vídeo da câmera.'};
 if(/Connection refused/i.test(s))return {message:'A câmera recusou a conexão nessa porta. Confira a porta RTSP (normalmente 554) e se o RTSP está ligado na câmera.'};
 if(/Failed to resolve|Name or service not known|No such host|nodename nor servname|Unknown host|getaddrinfo/i.test(s))return {message:'Não encontrei esse nome na rede. Confira o IP ou o nome da câmera.'};
 if(/timed out|timeout|No route to host|Network is unreachable|Host is unreachable/i.test(s))return {message:'A câmera não respondeu. Confira o IP, se ela está ligada e na mesma rede da mesa (ou com a porta aberta na internet).'};
 if(/Invalid data found|could not find codec parameters/i.test(s))return {message:'A câmera respondeu, mas o vídeo chegou com defeito.'};
 return {message:'A conexão com a câmera caiu.'};
}
// Formato do vídeo da câmera, tirado da descrição que o FFmpeg imprime ao abrir o endereço.
function rtspVideoInfo(text){
 const v=/Stream #0:\d+[^:]*: Video: ([a-z0-9_]+)[^\n]*?(\d{2,5})x(\d{2,5})(?:[^\n]*?([\d.]+) fps)?/i.exec(String(text||''));
 if(!v)return null;
 const a=/Stream #0:\d+[^:]*: Audio: ([a-z0-9_]+)/i.exec(String(text));
 return {codec:{h264:'H.264',hevc:'H.265',mjpeg:'MJPEG',mpeg4:'MPEG-4'}[v[1].toLowerCase()]||v[1].toUpperCase(),width:Number(v[2]),height:Number(v[3]),fps:v[4]?Math.round(Number(v[4])*100)/100:null,audio:a?a[1]:null};
}
function rtspArgs(target,transport){
 return ['-hide_banner','-loglevel','info','-nostats','-nostdin',
  '-rtsp_transport',transport,'-allowed_media_types','video+audio',
  '-fflags','+genpts+discardcorrupt','-flags','low_delay','-probesize','1000000','-analyzeduration','1000000','-i',target,
  // Imagem: até 1920×1080 sem ampliar câmera menor (nem distorcer a em pé), até 30 q/s sem repetir quadro de câmera a 25 q/s.
  '-map','0:v:0','-an','-vf',`scale='min(${RTSP_MAX.width},iw)':'min(${RTSP_MAX.height},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`,
  '-fpsmax',String(RTSP_MAX.fps),'-c:v','mjpeg','-q:v','5','-threads','2','-f','image2pipe','pipe:1',
  // Som: a câmera pode ter AAC, G.711 ou nenhum. Vai em PCM; uma imagem mínima (16×16, 1 q/s) mantém a saída válida sem som,
  // e o limite de intercalação (0,1 s) impede o som de esperar por essa imagem.
  '-map','0:v:0','-map','0:a:0?','-filter:v','fps=1,scale=16:16','-c:v','rawvideo','-c:a','pcm_s16le','-ar','48000','-ac','2','-max_interleave_delta','100000','-f','nut','pipe:3'];
}

function createReceiver({ffmpeg,spawnProcess=spawn,stallTimeoutMs=15000,rtspStallMs=8000,rtspConnectMs=15000,rtspRetryMaxMs=10000}={}){
 let child=null,enabled=false,retry=null,host=null,port=1935,phase='stopped',message='Recepção desligada',frames=0,lastFrame=0,lastImage=null,key='bmcam-'+crypto.randomBytes(12).toString('hex');const clients=new Set(),audioClients=new Set();let lastAudio=0,reconnects=0,lastRecovery=null;
 let mode='rtmp',rtsp=null,transport='tcp',attempt=0,camera=null,lastProblem=null,connectedOnce=false;
 const status=()=>({enabled,mode,reconnects,lastRecovery,phase:phase==='receiving'&&Date.now()-lastFrame>4000?'waiting':phase,message,frames,lastFrameAt:lastFrame,receiving:!!lastFrame&&Date.now()-lastFrame<4000,host,port,key,server:host?`rtmp://${host}:${port}/live`:null,addresses:localAddresses(),codec:mode==='rtsp'?(camera?.codec||null):'H.264',audio:Date.now()-lastAudio<2000,...(mode==='rtsp'&&rtsp?{rtsp:{address:rtsp.address,user:rtsp.user,hasPassword:rtsp.hasPassword,transport},camera}:{})});
 function emit(frame){lastImage=Buffer.from(frame);frames++;lastFrame=Date.now();phase='receiving';lastProblem=null;connectedOnce=true;message=mode==='rtsp'?'Recebendo vídeo da câmera IP':'Vídeo Blackmagic recebido';const part=Buffer.concat([Buffer.from('--andromeda\r\nContent-Type: image/jpeg\r\nContent-Length: '+frame.length+'\r\n\r\n'),frame,Buffer.from('\r\n')]);for(const res of clients){if(res.destroyed){clients.delete(res);continue}if(res.writableLength<1024*1024)res.write(part)}}
 function launch(){if(!enabled||child)return;const rtspRun=mode==='rtsp';phase=rtspRun?'connecting':'waiting';if(rtspRun)message=lastProblem?lastProblem+' Tentando de novo…':'Conectando à câmera IP…';else message='Aguardando envio do Blackmagic Camera';lastFrame=0;lastImage=null;let stderr='',info='';const parser=new JpegParser(emit);
 const args=rtspRun?rtspArgs(rtsp.target,transport):['-hide_banner','-loglevel','warning','-nostdin','-fflags','+genpts','-probesize','1000000','-analyzeduration','1000000','-listen','1','-i',`rtmp://${host}:${port}/live/${key}`,'-map','0:v:0','-an','-vf','scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2','-r','30','-c:v','mjpeg','-q:v','5','-threads','2','-f','image2pipe','pipe:1','-map','0:v:0','-map','0:a:0?','-c','copy','-f','nut','pipe:3'];
 child=spawnProcess(ffmpeg,args,{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe','pipe']});const process=child;let killTimer=null,recovering=false,killReason=null,runFrames=0;const startedAt=Date.now();
 const kill=reason=>{recovering=true;killReason=reason;process.kill('SIGTERM');killTimer=setTimeout(()=>{if(child===process)process.kill('SIGKILL')},2000);killTimer.unref()};
 const watchdog=setInterval(()=>{if(!enabled||child!==process||recovering)return;
  if(rtspRun){if(!lastFrame&&Date.now()-startedAt>rtspConnectMs)kill({message:'A câmera não respondeu em '+Math.round(rtspConnectMs/1000)+' segundos. Confira o IP, se ela está ligada e na mesma rede da mesa (ou com a porta aberta na internet).'});else if(lastFrame&&Date.now()-lastFrame>rtspStallMs)kill({message:'A câmera parou de mandar imagem por '+Math.round(rtspStallMs/1000)+' segundos.'});return}
  if(!lastFrame||Date.now()-lastFrame<stallTimeoutMs)return;recovering=true;reconnects++;lastRecovery='Sem quadros por '+Math.round(stallTimeoutMs/1000)+' segundos; receptor reiniciado';phase='recovering';message=lastRecovery;process.kill('SIGTERM');killTimer=setTimeout(()=>{if(child===process)process.kill('SIGKILL')},2000);killTimer.unref();},Math.min(1000,rtspRun?Math.min(rtspStallMs,rtspConnectMs):stallTimeoutMs));watchdog.unref();
 process.on('close',()=>{clearInterval(watchdog);clearTimeout(killTimer)});
 const audioDecoder=spawnProcess(ffmpeg,['-hide_banner','-loglevel','error',...(rtspRun?['-probesize','32768','-analyzeduration','0']:[]),'-i','pipe:0','-map','0:a:0','-vn','-ac','2','-ar','48000','-c:a','pcm_s16le','-f','s16le','pipe:1'],{shell:false,windowsHide:true,stdio:['pipe','pipe','ignore']});let audioClosed=false;audioDecoder.on('error',()=>audioClosed=true);audioDecoder.on('close',()=>audioClosed=true);audioDecoder.stdin.on('error',()=>audioClosed=true);process.stdio[3].on('data',data=>{if(!audioClosed){if(audioDecoder.stdin.writableLength<1024*1024)audioDecoder.stdin.write(data);else{audioClosed=true;audioDecoder.kill()}}});process.on('close',()=>{audioDecoder.stdin.end();audioDecoder.kill();lastAudio=0});
 audioDecoder.stdout.on('data',data=>{lastAudio=Date.now();for(const res of audioClients){if(!res.destroyed&&res.writableLength<192000)res.write(data);else{res.destroy();audioClients.delete(res)}}});
 process.stdout.on('data',data=>{const before=frames;parser.push(data);runFrames+=frames-before});process.stderr.on('data',data=>{const text=data.toString();stderr=(stderr+text).slice(-4096);if(rtspRun&&!camera){info=(info+text).slice(-16384);if(/Stream mapping:|Output #0/.test(info))camera=rtspVideoInfo(info.split(/Output #0/)[0])}});process.on('error',()=>{enabled=false;phase='error';message='Não foi possível iniciar o receptor FFmpeg.'});
 process.on('close',()=>{if(child===process)child=null;lastFrame=0;lastImage=null;if(process.superseded){if(enabled&&!child)launch();return}if(!enabled)return;
  if(rtspRun){
   const problem=killReason||rtspProblem(stderr);
   // Endereço que já mostrou imagem nesta conexão: caminho sumido ou acesso negado é passageiro (câmera reiniciando, gravador
   // trocando a gravação), então a mesa continua tentando. Senha recusada continua parando: repetir pode bloquear o usuário.
   if(problem.fatal&&(!connectedOnce||/senha/.test(problem.message))){enabled=false;phase='error';message=problem.message;return}
   if(problem.udp){if(transport==='udp'){enabled=false;phase='error';message='A câmera recusou o vídeo por TCP e por UDP. Confira o RTSP no menu da câmera.';return}transport='udp';phase='connecting';message=problem.message;retry=setTimeout(launch,200);retry.unref();return}
   if(runFrames>0){reconnects++;attempt=0;lastRecovery=problem.message+' Reconectando.'}else attempt++;
   const delay=Math.min(rtspRetryMaxMs,1000*2**Math.max(0,attempt-1));camera=null;lastProblem=problem.message;
   phase='recovering';message=problem.message+' Tentando de novo em '+Math.max(1,Math.round(delay/1000))+' s.';retry=setTimeout(launch,delay);retry.unref();return}
  if(/Address already in use|Error number -10048|Cannot assign requested address/i.test(stderr)){enabled=false;phase='error';message='Endereço ou porta indisponível. Escolha o IP correto e uma porta livre.';return}phase='waiting';message='Aguardando conexão ou reconexão da câmera';retry=setTimeout(launch,400);retry.unref()});
 }
 // Parar e ativar de novo em seguida (ex.: trocar o endereço da câmera IP): o FFmpeg anterior ainda pode estar fechando;
 // a nova recepção começa assim que ele fechar.
 function start(input){if(!ffmpeg)throw Error('FFmpeg não encontrado. Execute INSTALAR.bat.');if(enabled)throw Error('Pare a recepção atual antes de alterar o endereço.');
  if(input?.mode==='rtsp'){const target=rtspTarget(input);mode='rtsp';rtsp=target;transport=input.transport==='udp'?'udp':'tcp';attempt=0;camera=null;lastProblem=null;connectedOnce=false;host=null;port=null;enabled=true;frames=0;reconnects=0;lastRecovery=null;if(!child)launch();return status()}
  const addresses=localAddresses().map(x=>x.address);if(!addresses.includes(input.host))throw Error('Selecione um endereço IPv4 deste computador.');const requested=Number(input.port);if(!Number.isInteger(requested)||requested<1024||requested>65535||[3180,3181].includes(requested))throw Error('Use uma porta entre 1024 e 65535, diferente de 3180 e 3181.');mode='rtmp';rtsp=null;camera=null;host=input.host;port=requested;enabled=true;frames=0;reconnects=0;lastRecovery=null;if(!child)launch();return status()}
 function stop(){enabled=false;clearTimeout(retry);phase='stopped';message='Recepção desligada';lastFrame=0;lastImage=null;const running=child;if(running){running.superseded=true;running.kill('SIGTERM');const kill=setTimeout(()=>{if(child===running)running.kill('SIGKILL')},2000);kill.unref()}return status()}
 function subscribe(res){res.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=andromeda','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.flushHeaders();clients.add(res);res.on('close',()=>clients.delete(res));if(lastImage&&status().receiving){res.write(Buffer.concat([Buffer.from('--andromeda\r\nContent-Type: image/jpeg\r\nContent-Length: '+lastImage.length+'\r\n\r\n'),lastImage,Buffer.from('\r\n')]))}}
 function subscribeAudio(res){res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store'});res.flushHeaders();audioClients.add(res);res.on('close',()=>audioClients.delete(res))}
 function close(){for(const res of audioClients)res.end();audioClients.clear();stop();for(const res of clients)res.end();clients.clear()}
 return {status,start,stop,subscribe,subscribeAudio,close};
}
module.exports={createReceiver,JpegParser,localAddresses,rtspTarget,rtspProblem,rtspVideoInfo,rtspArgs,RTSP_MAX};
