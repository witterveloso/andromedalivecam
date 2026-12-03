'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');const {WebSocketServer,WebSocket}=require('ws');
const {detectEncoders,findFFmpeg,PLATFORMS}=require('./encoder.cjs');const {handlePublish}=require('./publish.cjs');
const storage=require('./storage.cjs');const {createRelay}=require('./relay.cjs');const lan=require('./lan.cjs');const {createBroker}=require('./andromeda-rede.cjs');
// STUN público: permite que celular em 4G/5G e mesa atrás de roteador se encontrem sem servidor próprio.
const DEFAULT_ICE=[]; // sem STUN de terceiros: a Rede Andrômeda (turn.cjs) entrega STUN e TURN próprios
const CAM_PAGE=process.env.ANDROMEDA_CAM_PAGE||'https://witterveloso.github.io/andromedalivecam/';const {createAudit}=require('./audit.cjs');const {createLicense}=require('./license.cjs');const {version}=require('./package.json');
const {createCameraHub}=require('./camera-hub.cjs');const {createPontoHub}=require('./ponto-hub.cjs');const {createSlidesConverter}=require('./slides-convert.cjs');const {createAudioProxy}=require('./trilha-proxy.cjs');const {createCloudClient}=require('./cloud-client.cjs');
const {streamPreset}=require('./network.cjs');
const {createReceiverPool}=require('./receiver-pool.cjs');const {createTurn}=require('./turn.cjs');const preflight=require('./preflight.cjs');
// Arquivo JSON pequeno na pasta de dados (convites). Grava inteiro e com permissão só do usuário.
const jsonStore=file=>({load:()=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return []}},save:list=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file+'.tmp',JSON.stringify(list),{mode:0o600});fs.renameSync(file+'.tmp',file)}});
function createBridge({dataDir=process.env.ANDROMEDA_DATA_DIR||path.join(__dirname,'dados'),relayBrokers=(process.env.ANDROMEDA_RELAY_URLS||'').split(',').map(s=>s.trim()).filter(Boolean),camPage=CAM_PAGE,lanPort=lan.PORT,port=3180,ffmpeg=findFFmpeg(),spawnProcess=spawn,camPort=null,audit=createAudit({write:!process.env.NODE_TEST_CONTEXT}),license=createLicense()}={}){
 const token=crypto.randomBytes(32).toString('hex');const shared={active:null};let benchmarking=false;const receivers=createReceiverPool({ffmpeg});
 let iceServers=DEFAULT_ICE;try{if(process.env.ANDROMEDA_ICE_SERVERS)iceServers=JSON.parse(process.env.ANDROMEDA_ICE_SERVERS);if(!Array.isArray(iceServers))throw Error()}catch{throw Error('ANDROMEDA_ICE_SERVERS deve ser uma lista JSON')}
 // 4G/5G: retransmissão Andrômeda desta mesa (e a do servidor da Rede Andrômeda da empresa, se houver). ANDROMEDA_ICE_SERVERS (gateway próprio) tem prioridade.
 const firewall=require('./firewall.cjs');const checkFirewall=()=>firewall.check({maxAgeMs:0}).then(st=>{if(st.supported&&!st.unknown&&!st.allowed)audit.warn('cameras',st.blocked?'firewall-bloqueando':'firewall-sem-liberacao',st.message+' Em Convites → Rede móvel, clique em Liberar no firewall do Windows.')}).catch(()=>{});setTimeout(checkFirewall,4000).unref?.();
 const turn=createTurn({dataDir,directPort:lanPort,onEvent:(level,code,message)=>{audit.event(level,'cameras',code,message);if(code==='rede-andromeda-roteador'||code==='rede-pronta')startDirect().catch(()=>{});if(code==='rede-pronta'){checkFirewall();networkChanged().catch(e=>audit.warn('cameras','rede-local-falhou',e.message))}}});if(!process.env.ANDROMEDA_ICE_SERVERS){iceServers=()=>turn.servers();turn.start().catch(()=>{})}
 // Como os celulares chegam à mesa: internet (conexão direta Andrômeda pelo IP público da mesa, ou o servidor Andrômeda da empresa),
 // rede local (HTTPS no IP) ou gateway próprio. Nenhum serviço de terceiros no caminho (sem Cloudflare, sem MQTT público).
 // IP do Wi-Fi/cabo desta mesa: o mesmo que a Rede Andrômeda escolheu pela rota da internet (não a 1ª placa da lista, que pode ser
 // uma VPN ou adaptador virtual com IP público). Ordem dos endereços: esse primeiro.
 const lanIps=()=>{const list=lan.lanAddresses().map(a=>a.address),t=turn.status?.()?.lan;return list.includes(t)?[t,...list.filter(x=>x!==t)]:list};
 const modeFile=path.join(dataDir,'conexao-cameras.json');let link={mode:'internet',address:null};try{Object.assign(link,JSON.parse(fs.readFileSync(modeFile,'utf8')))}catch{}
 let lanServer=null,relay=null,brokers=relayBrokers,camPageNow=camPage;
 // Ponto de encontro só da empresa (servidor da Rede Andrômeda, ANDROMEDA_RELAY_URLS). Sem ele, a conexão é direta com esta mesa.
 let company=brokers.length&&/^wss:\/\//.test(brokers[0])?brokers[0]:'';const noRelay={watch(){},unwatch(){},status:()=>({invites:0,brokersUp:0,brokers:0}),reconnect:async()=>0,close(){}};
 // Rede Andrômeda (0.38): UMA chave liga esta mesa ao Servidor Andrômeda da empresa. Com ela, a câmera chega de qualquer rede
 // (Wi-Fi, 4G, 5G, mesma rede ou não) sem abrir portas no roteador e sem aviso de certificado. Ordem: chave colada pelo operador
 // (pasta de dados) → ANDROMEDA_REDE_KEY → chave embutida no instalador (ANDROMEDA_REDE_KEY_FILE, posta pelo programa).
 const redeFile=path.join(dataDir,'rede-andromeda.json'),redeKey=require('./rede-chave.cjs');let rede=null,redeSource='',redeError='';
 function readRede(){const tries=[['operador',()=>JSON.parse(fs.readFileSync(redeFile,'utf8')).key],['ambiente',()=>process.env.ANDROMEDA_REDE_KEY],['instalador',()=>process.env.ANDROMEDA_REDE_KEY_FILE&&fs.readFileSync(process.env.ANDROMEDA_REDE_KEY_FILE,'utf8')]];
  for(const [source,get] of tries){let k='';try{k=String(get()||'').trim()}catch{continue}if(!k)continue;try{return {cfg:redeKey.decode(k),source}}catch(e){redeError=e.message}}
  // Servidor Andrômeda padrão (como o vMix Call): o endereço vem no programa (rede-padrao.json) e nenhum segredo vai junto;
  // a mesa pede credenciais temporárias ao servidor. Sem ele no ar, a mesa segue pelos caminhos diretos.
  let url='';try{url=String(process.env.ANDROMEDA_REDE_URL||JSON.parse(fs.readFileSync(path.join(__dirname,'rede-padrao.json'),'utf8')).url||'').trim()}catch{}
  if(url)try{const u=new URL(url);if(/^https?:$/.test(u.protocol)&&!u.username&&!u.password)return {cfg:{origin:u.origin,host:u.hostname,broker:(u.protocol==='https:'?'wss://':'ws://')+u.host+'/mqtt',camPage:u.origin+'/cam/',padrao:true},source:'padrao'}}catch{}
  return null}
 let redeUp=false,credAt=0;
 {const r=readRede();if(r){rede=r.cfg;redeSource=r.source;brokers=[rede.broker];company=rede.broker;camPageNow=rede.camPage}}
 // Conexão direta Andrômeda: o celular abre o convite no endereço público desta mesa (portas abertas no roteador) e fala direto com ela.
 // Ordem do convite: IP público da mesa → servidor Andrômeda da empresa → Wi-Fi da mesa (só no mesmo Wi-Fi).
 const routes=new Map();let directCover='';const directOrigin=ip=>lanServer?'https://'+(ip.includes(':')?'['+ip+']':ip)+':'+lanServer.port:'';
 function inviteFor(key,page){if(link.mode!=='internet')return null;const pub=turn.publicAddress?.()||'',lanIp=lanIps()[0]||'',lanUrl=lanServer&&lanIp?directOrigin(lanIp)+'/cam/'+page+'#'+(page?'r=':'')+key:'';
  // Com a Rede Andrômeda, o convite vai sempre pelo servidor (funciona em qualquer rede, certificado público). A imagem continua
  // indo direto do celular para a mesa quando a rede deixa (mesmo Wi-Fi ou NAT aberto); a retransmissão do servidor é a reserva.
  const viaCompany=()=>{routes.set(key,{route:'empresa',lanUrl});return camPageNow+page+'#r='+key+'&p='+encodeURIComponent(company)};
  // Ordem (decisão do operador: "direto pelo 5G, servidor de reserva"): 1) direto confirmado (porta aberta / IP público / IPv6 liberado);
  // 2) Servidor Andrômeda no ar; 3) direto pelo IPv4 sem confirmação (porta informada à mão); 4) servidor como último recurso;
  // 5) Wi-Fi da mesa. IPv6 sem confirmação do roteador NUNCA passa na frente do Wi-Fi: celular sem IPv6 não abriria o link (0.41.1).
  const direct=lanServer&&pub&&directCover.split(',').includes(pub),pubV6=pub.includes(':'),viaDirect=()=>{routes.set(key,{route:'direta',lanUrl});return directOrigin(pub)+'/cam/'+page+'#'+(page?'r=':'')+key};
  // 0.41.3: com o Servidor Andrômeda no ar, a página da câmera abre SEMPRE por ele (certificado público: o celular não mostra
  // "Sua conexão não é particular"). O vídeo continua direto celular→mesa sempre que a rede deixa (WebRTC); o servidor só
  // apresenta um ao outro e retransmite quando a rede bloqueia. Sem servidor, segue a ordem dos caminhos diretos.
  if(company&&(rede?(!rede.padrao||redeUp):relay?.status().brokersUp!==0))return viaCompany();
  if(direct&&turn.directConfirmed?.())return viaDirect();
  if(direct&&!pubV6)return viaDirect();
  if(company)return viaCompany();
  if(lanUrl){routes.set(key,{route:'rede-local',lanUrl});return lanUrl}
  return null}
 const routeOf=url=>{const k=/[0-9a-f]{48}/.exec(String(url||''))?.[0];return k&&routes.get(k)||{route:link.mode==='lan'?'rede-local':'gateway'}};
 const cameraHub=createCameraHub({sessionToken:token,iceServers,onEvent:(level,code,message,data)=>audit.event(level,'cameras',code,message,data),inviteURL:key=>inviteFor(key,''),onInvite:key=>{if(link.mode==='internet')relay.watch(key)},onInviteEnd:key=>relay?.unwatch(key),store:jsonStore(path.join(dataDir,'convites-cameras.json'))});
 const makeRelay=()=>company?createRelay({hub:cameraHub,brokers,onEvent:(level,code,message)=>audit.event(level,'cameras',code,message)}):noRelay;relay=makeRelay();
 // PONTO: caminho próprio da direção até apresentador e repórter (convites, canal cifrado e conexão de áudio separados das câmeras).
 // Sempre pela internet: o app do ponto é a página ponto.html, ao lado do app da câmera.
 let pontoRelay=null;const pontoHub=createPontoHub({store:jsonStore(path.join(dataDir,'convites-ponto.json')),sessionToken:token,iceServers,onEvent:(level,code,message,data)=>audit.event(level,'ponto',code,message,data),inviteURL:key=>inviteFor(key,'ponto.html')||(lanServer?directOrigin(link.address||lanIps()[0]||'')+'/cam/ponto.html#r='+key:null),onInvite:key=>pontoRelay.watch(key),onInviteEnd:key=>pontoRelay?.unwatch(key)});
 const makePontoRelay=()=>!company?noRelay:createRelay({hub:pontoHub,brokers,onEvent:(level,code,message)=>audit.event(level,'ponto',code==='camera-sem-resposta'?'ponto-sem-resposta':code,code==='camera-sem-resposta'?'Celular do ponto parou de responder pela internet':message)});pontoRelay=makePontoRelay();
 if(rede&&!rede.padrao){turn.setNetwork({urls:rede.turnUrls,secret:rede.secret});audit.info('cameras','rede-andromeda','Rede Andrômeda ligada ('+redeSource+'): '+rede.origin+' · câmeras de qualquer rede, sem configurar o roteador')}
 else if(redeError)audit.warn('cameras','rede-andromeda-chave',redeError);
 // Servidor padrão: credenciais temporárias pedidas ao servidor (renovadas a cada 6 h; se ele cair, nova tentativa a cada minuto).
 async function pollPadrao(){if(!rede?.padrao||closed)return;const was=redeUp;
  try{const r=await fetch(rede.origin+'/credenciais',{method:'POST',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('HTTP '+r.status);const j=await r.json();if(!Array.isArray(j.iceServers))throw Error('resposta inválida');
   if(!rede?.padrao)return;turn.setNetwork({iceServers:j.iceServers});redeUp=true;credAt=Date.now();if(!was)audit.info('cameras','rede-andromeda','Servidor Andrômeda no ar ('+rede.origin+'): câmeras de qualquer rede, automático')}
  catch(e){redeUp=false;if(rede?.padrao)turn.setNetwork(null);if(was)audit.warn('cameras','rede-andromeda-fora','Servidor Andrômeda fora do ar ('+e.message+'): as câmeras seguem pelo Wi-Fi e pela conexão direta')}}
 const padraoTimer=setInterval(()=>{if(!redeUp||Date.now()-credAt>6*3600000)pollPadrao()},60000);padraoTimer.unref();setImmediate(pollPadrao);
 // Troca da chave com o programa aberto: refaz o ponto de encontro e a retransmissão; os convites já emitidos continuam (mesma chave
 // de convite) e passam a ser vigiados no servidor novo. Gere convites novos para o link apontar ao servidor.
 function setRede(key){
  const text=String(key||'').trim();let next=null;
  if(text){next=redeKey.decode(text);fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(redeFile,JSON.stringify({key:text}),{mode:0o600})}
  else{try{fs.unlinkSync(redeFile)}catch{}const r=readRede();if(r){next=r.cfg}}
  const keys=cameraHub.keys(),pkeys=pontoHub.keys?.()||[];relay.close();pontoRelay.close();
  rede=next;redeSource=text?'operador':next?readRede()?.source||'':'';redeError='';
  brokers=rede?[rede.broker]:relayBrokers;company=rede?rede.broker:(relayBrokers.length&&/^wss:\/\//.test(relayBrokers[0])?relayBrokers[0]:'');camPageNow=rede?rede.camPage:camPage;
  redeUp=false;turn.setNetwork(rede&&!rede.padrao?{urls:rede.turnUrls,secret:rede.secret}:null);if(rede?.padrao)pollPadrao();
  relay=makeRelay();pontoRelay=makePontoRelay();if(link.mode==='internet'){for(const k of keys)relay.watch(k);for(const k of pkeys)pontoRelay.watch(k)}
  audit.info('cameras','rede-andromeda',rede?'Rede Andrômeda ligada: '+rede.origin+' · câmeras de qualquer rede':'Rede Andrômeda desligada nesta mesa');
  return redeState()}
 const redeState=()=>({configured:!!rede&&(!rede.padrao||redeUp),padrao:!!rede?.padrao,origin:rede?.origin||'',source:redeSource,error:redeError,brokersUp:rede?relay.status().brokersUp:0});
 // PONTO pela conexão direta: as páginas do ponto e o canal /ponto-signal no mesmo endereço HTTPS da mesa.
 const PONTO_FILES={'/cam/ponto.html':['ponto.html','text/html; charset=utf-8'],'/cam/ponto.js':['ponto.js','text/javascript; charset=utf-8'],'/cam/ponto.css':['ponto.css','text/css'],'/cam/remoto.html':['remoto.html','text/html; charset=utf-8'],'/cam/remoto.js':['remoto.js','text/javascript; charset=utf-8'],'/cam/remoto.css':['remoto.css','text/css']};
 // Mesa remota (retorno do PGM, controle e mesa de áudio por link): ponto de encontro Andrômeda dentro desta mesa (/mqtt),
 // o mesmo do servidor da Rede Andrômeda. A mesa fala com ele pelo endereço local; quem abre o link, pela conexão direta.
 const deskBroker=createBroker({onEvent:(level,code,message)=>audit.event(level,'remoto',code,message)});
 const directWss=new WebSocketServer({noServer:true,maxPayload:64*1024,perMessageDeflate:false});
 const directHandler={
  request(req,res){const u=req.url.split('?')[0],f=PONTO_FILES[u];
   if(req.method==='POST'&&u==='/ponto/session'){readBody(req,res,1024,m=>{const info=pontoHub.lookup(String(m?.key||''));if(!info){json(res,{error:'Link do ponto expirado ou inválido. Peça outro à direção.'},403);return}json(res,{ok:true,...info})});return true}
   if(!f||req.method!=='GET')return false;
   res.writeHead(200,{'Content-Type':f[1],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Permissions-Policy':'camera=(), microphone=(self)','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src 'self' blob:; img-src 'self' data:; frame-ancestors 'none'"});
   fs.createReadStream(path.join(__dirname,'public','cam',f[0])).pipe(res);return true},
  upgrade(req,socket,head){if(req.url==='/mqtt'){deskBroker.upgrade(req,socket,head);return true}if(req.url!=='/ponto-signal')return false;directWss.handleUpgrade(req,socket,head,ws=>{const t=setTimeout(()=>ws.close(4001,'Identifique o ponto'),5000);ws.on('error',()=>{});ws.once('message',raw=>{clearTimeout(t);try{const m=JSON.parse(raw);if(m.type!=='join')throw Error();pontoHub.join(ws,String(m.key||''))}catch{ws.close(4001,'Convite inválido')}})});return true}};
 // Liga (ou refaz, quando o IP público muda) o endereço HTTPS da conexão direta: certificado cobrindo o IP público e os da rede local.
 let directBusy=Promise.resolve(),closed=false;
 function startDirect(){const run=async()=>{if(closed||link.mode!=='internet')return;const pub=turn.publicAddress?.()||'',ips=lanIps(),cover=[...new Set([pub,...ips].filter(Boolean))],want=cover.join(',');if(!cover.length)return;
   if(lanServer&&directCover===want)return;if(lanServer){await lanServer.close();lanServer=null}directCover='';
   try{lanServer=await lan.startLan({hub:cameraHub,dataDir,address:cover[0],port:lanPort,cover,handler:directHandler});if(closed){lanServer.close();lanServer=null;return}directCover=want;cameraHub.allowOrigins([...cover,'127.0.0.1'].map(directOrigin));
    audit.info('cameras','conexao-direta',pub?'Conexão direta Andrômeda: as câmeras chegam em '+directOrigin(pub)+' (Wi-Fi, 4G e 5G), sem servidores de terceiros':'Conexão direta Andrômeda no Wi-Fi da mesa ('+directOrigin(cover[0])+'). Para o 4G/5G, o roteador precisa abrir as portas '+lanPort+' e '+(turn.status().port||3478)+'.')}
   catch(e){audit.warn('cameras','conexao-direta-falhou','Conexão direta Andrômeda indisponível: '+(e.code==='EADDRINUSE'?'a porta '+lanPort+' está em uso por outro programa':e.message))}};
  return directBusy=directBusy.then(run,run)}
 // Convites que já existiam antes de o programa ser fechado continuam valendo (o mesmo link reconecta a câmera e o ponto).
 // Convites de câmera antigos não voltam (recepção removida na 0.42.0); os do PONTO continuam valendo.
 {try{fs.unlinkSync(path.join(dataDir,'convites-cameras.json'))}catch{}const m=pontoHub.restore();if(m)audit.info('ponto','convites-restaurados',m+' convite(s) de ponto continuam valendo')}
 // Troca de rede com o programa aberto: câmeras reconectam pelo endereço novo; no modo Rede local, se o IP antigo sumiu,
 // a mesa passa a atender pelo IP novo (os convites antigos apontam para o IP velho: gere convites novos).
 async function networkChanged(){
  if(link.mode==='lan'&&link.address&&!lan.lanAddresses().some(a=>a.address===link.address)){const old=link.address;await setLink({mode:'lan'});audit.warn('cameras','rede-local-trocada','Rede local: o IP '+old+' saiu; a mesa agora atende em '+(lanServer?.origin||'')+'. Gere convites novos para as câmeras.')}
  await relay.reconnect().catch(()=>{});await pontoRelay.reconnect().catch(()=>{});pontoHub.renegotiate();const n=cameraHub.renegotiate();if(n)audit.info('cameras','cameras-reconectando',n+' câmera(s) reconectando pelo endereço novo da mesa')}
 async function setLink(next){const mode=['internet','lan','gateway'].includes(next.mode)?next.mode:'internet';
  if(lanServer&&(mode==='gateway'||(mode==='lan'&&(link.mode!=='lan'||next.address!==link.address)))){await lanServer.close();lanServer=null;directCover=''}
  if(mode==='lan'){const addresses=lanIps();const address=next.address||addresses[0];if(!address)throw Error('Nenhuma rede local encontrada. Conecte o computador ao Wi-Fi ou ao cabo.');if(!lanServer){try{lanServer=await lan.startLan({hub:cameraHub,dataDir,address,port:lanPort,handler:directHandler});cameraHub.allowOrigins([])}catch(e){throw Error(e.code==='EADDRINUSE'?'A porta '+lanPort+' está em uso por outro programa.':'Não foi possível abrir a rede local: '+e.message)}}link={mode,address}}
  else{link={mode,address:null};if(mode==='internet')await startDirect()}
  try{fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(modeFile,JSON.stringify(link))}catch{}
  audit.info('cameras','modo-conexao','Conexão das câmeras: '+({internet:'internet (Wi-Fi, 4G, 5G)',lan:'rede local '+(lanServer?.origin||''),gateway:'gateway próprio'})[mode]);return linkState()}
 const linkState=()=>({...cameraHub.state(),mode:link.mode,lan:lanServer?{origin:lanServer.origin,fingerprint:lanServer.fingerprint}:null,lanAddresses:lan.lanAddresses(),relay:relay.status(),page:camPageNow,relayBrokers:brokers,company:company||null,rede:redeState(),direct:(()=>{const pub=turn.publicAddress?.()||'';return {port:lanServer?.port||lanPort,public:pub&&directCover.split(',').includes(pub)?directOrigin(pub):'',confirmed:!!turn.directConfirmed?.(),lan:lanServer&&link.mode==='internet'?directOrigin(lanIps()[0]||''):''}})(),turn:process.env.ANDROMEDA_ICE_SERVERS?{provider:'env',ready:true}:turn.status()});
 const audioProxy=createAudioProxy({agent:'AndromedaLive/'+version});
 const slides=createSlidesConverter({dataDir,onEvent:(level,code,message)=>audit.event(level,'slides',code,message)});
 audit.info('servico','ffmpeg',ffmpeg?'FFmpeg pronto':'FFmpeg ausente',{versao:version});
 const json=(res,data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))};
 const readBody=(req,res,limit,fn)=>{let text='';req.on('data',d=>{text+=d;if(text.length>limit)req.destroy()});req.on('end',async()=>{let data;try{data=JSON.parse(text||'{}')}catch{res.writeHead(400).end();return}try{await fn(data)}catch(e){json(res,{error:e.message},400)}})};if(process.env.ANDROMEDA_CAM_URL)cameraHub.configure(process.env.ANDROMEDA_CAM_URL);
 const cloud=process.env.ANDROMEDA_CLOUD_URL?createCloudClient({url:process.env.ANDROMEDA_CLOUD_URL,token:process.env.ANDROMEDA_CLOUD_TOKEN}):null;
 const hosts=new Set(['localhost:'+port,'127.0.0.1:'+port]);const origins=new Set([...hosts].map(x=>'http://'+x));
 const files={'/stage.js':'stage.js','/native-monitors.js':'native-monitors.js','/arte.js':'arte.js','/arte-modelos.js':'arte-modelos.js','/broadcast.js':'broadcast.js','/ponto-desk.js':'ponto-desk.js','/gc-playlist.js':'gc-playlist.js','/gc-modelos.js':'gc-modelos.js','/whip.js':'whip.js','/diagnostics.js':'diagnostics.js','/brand/andromeda-icon.png':'brand/andromeda-icon.png','/andromeda-ui.js':'andromeda-ui.js','/andromeda-ui.css':'andromeda-ui.css','/andromeda-pro.css':'andromeda-pro.css','/vendor/qrcode.js':'vendor/qrcode.js','/workspace-custom.js':'workspace-custom.js','/pro-ui.js':'pro-ui.js','/workspace-custom.css':'workspace-custom.css','/':'index.html','/index.html':'index.html','/live-client.js':'live-client.js','/live.css':'live.css','/blackmagic-client.js':'blackmagic-client.js','/operation.js':'operation.js','/cam-desk.js':'cam-desk.js','/composition.js':'composition.js','/effects.js':'effects.js','/program-audio.js':'program-audio.js','/remote-desk.js':'remote-desk.js','/vertical.js':'vertical.js','/rundown.js':'rundown.js','/slides.js':'slides.js','/slides-pptx.js':'slides-pptx.js','/trilha.js':'trilha.js','/tracking-worker.js':'tracking-worker.js','/pgm-quality.js':'pgm-quality.js','/fades.js':'fades.js','/commands.js':'commands.js','/arrange.js':'arrange.js','/syncprobe.js':'syncprobe.js','/mkvmux.js':'mkvmux.js','/engine.js':'engine.js','/preflight.js':'preflight.js','/cam/relay.js':'cam/relay.js'};
 // Leitor de PDF dos slides (pdf.js, embutido para funcionar sem internet): pasta inteira, com subpastas.
 (function walk(rel){try{for(const e of fs.readdirSync(path.join(__dirname,'public',rel),{withFileTypes:true})){const r=rel+'/'+e.name;if(e.isDirectory())walk(r);else files['/'+r]=r}}catch{/* pasta ausente */}})('vendor/pdfjs');
 (function walk(rel){try{for(const e of fs.readdirSync(path.join(__dirname,'public',rel),{withFileTypes:true})){const r=rel+'/'+e.name;if(e.isDirectory())walk(r);else files['/'+r]=r}}catch{/* pasta ausente */}})('vendor/mediapipe');
 for(const dir of ['fonts','brand']){try{for(const f of fs.readdirSync(path.join(__dirname,'public',dir)))files['/'+dir+'/'+f]=dir+'/'+f}catch{/* pasta ausente */}}
 const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
  if(!hosts.has(req.headers.host)||req.headers.origin&&!origins.has(req.headers.origin)){res.writeHead(403).end();return}
  if(cloud&&req.url.startsWith('/api/cam/')){if(req.method!=='GET'&&req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}const action=req.url.slice('/api/cam/'.length);if(!['status','config','invite','revoke'].includes(action)||!['GET','POST'].includes(req.method)||(action==='status')!==(req.method==='GET')){res.writeHead(404).end();return}const forward=async body=>{res.setHeader('Content-Type','application/json');try{const data=await cloud.request(action,body);if(action==='invite')receivers.stop(Number(body.slot));res.end(JSON.stringify(data))}catch(e){res.writeHead(502).end(JSON.stringify({error:'Gateway: '+e.message}))}};if(req.method==='GET'){forward();return}let body='';req.on('data',d=>{body+=d;if(body.length>4096)req.destroy()});req.on('end',()=>{try{forward(JSON.parse(body))}catch{res.writeHead(400).end()}});return}
  if(req.url==='/api/cam/status'&&req.method==='GET'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(linkState()));return}
  // Trilha: áudio de um link (rádio na internet, arquivo em um endereço) entregue pelo serviço local; o <audio> não envia cabeçalhos, então o token vai na URL.
  if(req.url.startsWith('/api/trilha/stream')&&req.method==='GET'){const u=new URL(req.url,'http://localhost');if(u.searchParams.get('t')!==token){res.writeHead(403).end();return}audioProxy.stream(req,res,u.searchParams.get('url'));return}
  // Slides: o que a mesa não abre sozinha (PPTX, PPT, ODP, KEY, DOCX…) vira PDF aqui, pelo PowerPoint ou pelo LibreOffice.
  if(req.url==='/api/slides/status'&&req.method==='GET'){slides.status().then(st=>json(res,st),()=>json(res,{powerpoint:false,libreoffice:false,ready:false}));return}
  if(req.url.startsWith('/api/slides/convert')&&req.method==='POST'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}
   const ext=new URL(req.url,'http://localhost').searchParams.get('ext')||'';
   slides.convert(req,ext).then(({file,cleanup})=>{let size=0;try{size=fs.statSync(file).size}catch{}res.writeHead(200,{'Content-Type':'application/pdf','Content-Length':size});const rs=fs.createReadStream(file);rs.pipe(res);const done=()=>cleanup();res.on('close',done);rs.on('error',()=>res.destroy())},e=>{if(res.headersSent||res.destroyed)return;json(res,{error:e.message==='NO_ENGINE'?'Para abrir este formato, instale o Microsoft PowerPoint ou o LibreOffice (gratuito), ou exporte a apresentação em PDF.':e.message,code:e.message==='NO_ENGINE'?'no-engine':'failed'},e.status||500)});return}
  if(req.url==='/api/preflight'&&req.method==='POST'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}readBody(req,res,8192,async m=>{const [destinations,disk]=await Promise.all([preflight.checkDestinations(Array.isArray(m.destinations)?m.destinations:[]),m.dir?Promise.resolve().then(()=>{try{return storage.checkDir(String(m.dir))}catch(e){return {error:e.message}}}):Promise.resolve(null)]);json(res,{machine:preflight.machineInfo(),ffmpeg:!!ffmpeg,destinations,disk})});return}
  if(req.url==='/api/benchmark'&&req.method==='POST'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}if(shared.active||benchmarking){json(res,{error:'Pare a transmissão antes de medir o computador.'},409);return}if(!ffmpeg){json(res,{error:'FFmpeg não encontrado.'},400);return}readBody(req,res,1024,async m=>{benchmarking=true;try{const {ENCODERS}=require('./encoder.cjs');const hardware=detectEncoders(ffmpeg).filter(e=>e!=='libx264');const vertical=m.vertical===true?{width:Number(m.verticalHeight)===1920?1080:720,height:Number(m.verticalHeight)===1920?1920:1280}:null;json(res,{...await preflight.chooseProfile({ffmpeg,x264Args:p=>ENCODERS.libx264(4000,p),hardware,vertical}),machine:preflight.machineInfo(),hardware})}finally{benchmarking=false}});return}
  if(req.url==='/api/turn'&&req.method==='GET'){json(res,turn.status());return}
  if(req.url==='/api/ponto/status'&&req.method==='GET'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}json(res,{...pontoHub.state(),relay:pontoRelay.status()});return}
  if(req.method==='POST'&&(req.url==='/api/ponto/invite'||req.url==='/api/ponto/revoke')){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}readBody(req,res,2048,m=>{if(req.url.endsWith('/invite')){const inv=pontoHub.invite(Number(m.slot),m.name);json(res,{...inv,...routeOf(inv.url)})}else{pontoHub.revoke(Number(m.slot));json(res,{ok:true})}});return}
  if(req.method==='POST'&&(req.url==='/api/whip/offer'||req.url==='/api/whip/stop')){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}readBody(req,res,80000,async m=>{const whip=require('./whip.cjs');if(req.url==='/api/whip/stop'){json(res,await whip.stop(m));return}try{const r=await whip.offer(m);json(res,r)}catch(e){audit.warn('saidas','whip-falhou',e.message);json(res,{error:e.message},502)}});return}
  // Firewall do Windows: estado nesta rede e liberação com um pedido de administrador (só o executável da mesa).
  if(req.url==='/api/firewall'&&req.method==='GET'){firewall.check().then(st=>json(res,st),()=>json(res,{supported:false}));return}
  if(req.url==='/api/firewall/fix'&&req.method==='POST'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}firewall.fix().then(r=>{audit.event(r.ok?'info':'warn','cameras',r.ok?'firewall-liberado':'firewall-falhou',r.ok?'Firewall do Windows liberado para as câmeras (todas as redes)':r.error);json(res,r)},e=>json(res,{ok:false,error:e.message}));return}
  if(req.url==='/api/ice'&&req.method==='GET'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}json(res,{iceServers:typeof iceServers==='function'?iceServers():iceServers});return}
  if(req.url==='/api/rede'&&req.method==='GET'){json(res,redeState());return}
  if(req.url==='/api/rede'&&req.method==='POST'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}readBody(req,res,4096,m=>json(res,setRede(m.key)));return}
  if(req.url==='/api/turn'&&req.method==='POST'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}readBody(req,res,4096,async m=>json(res,await turn.save(m)));return}
  if(req.url==='/api/cam/mode'&&req.method==='POST'){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}readBody(req,res,1024,async m=>json(res,await setLink(m)));return}
  // 0.42.0: recepção de câmeras de celular removida: não há mais convites de câmera.
  if(req.method==='POST'&&['/api/cam/config','/api/cam/invite','/api/cam/revoke'].includes(req.url)){json(res,{error:'A recepção de câmeras de celular (Andrômeda Cam) foi removida desta mesa.'},410);return}
  if(req.method==='POST'&&['/api/input/start','/api/input/stop','/api/input/preset'].includes(req.url)){
   if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}
   let body='',tooLarge=false;req.on('data',d=>{body+=d;if(body.length>2048){tooLarge=true;req.destroy()}});req.on('end',async()=>{if(tooLarge)return;res.setHeader('Content-Type','application/json');try{const input=JSON.parse(body||'{}');const receiver=receivers.get(input.slot);if(req.url.endsWith('/preset')){const st=receiver.status();if(!st.enabled||!st.host)throw Error('Ative a recepção antes de exportar o XML.');res.end(JSON.stringify({xml:streamPreset({host:st.host,port:st.port,key:st.key,quality:input.quality,slot:receivers.slotOf(input.slot)})}));return;}let out;if(req.url.endsWith('/start')){if(cloud)await cloud.request('revoke',{slot:receivers.slotOf(input.slot)});out=receivers.start(input);cameraHub.revoke(receivers.slotOf(input.slot));}else out=receiver.stop();res.end(JSON.stringify(out))}catch(e){res.writeHead(400).end(JSON.stringify({error:e.message}))}});return;
  }
  if(req.method==='POST'&&['/api/audit','/api/storage/check','/api/license'].includes(req.url)){if(req.headers['x-andromeda-token']!==token){res.writeHead(403).end();return}readBody(req,res,16384,m=>{
   if(req.url==='/api/audit'){audit.event(m.level,'mesa',m.code||'evento',m.message||'',m.data);res.writeHead(204).end()}
   else if(req.url==='/api/storage/check')json(res,storage.checkDir(m.dir));
   else{const st=license.activate(m.token);audit.info('licenca','ativada','Licença ativada: plano '+st.planName,{cliente:st.customer,vence:st.expires});json(res,st)}});return}
  if(req.method!=='GET'){res.writeHead(405).end();return}
  if(req.url.startsWith('/api/audit')){const u=new URL(req.url,'http://localhost');if(u.pathname==='/api/audit/export'){res.writeHead(200,{'Content-Type':'application/x-ndjson; charset=utf-8','Content-Disposition':'attachment; filename="andromeda-auditoria-'+audit.session+'.jsonl"'});res.end(audit.export());return}if(u.pathname==='/api/audit'){json(res,{events:audit.since(Number(u.searchParams.get('since'))||0),summary:audit.summary()});return}}
  if(req.url==='/api/storage'){storage.listVolumes().then(volumes=>json(res,{defaultDir:storage.defaultDir(),volumes}));return}
  if(req.url==='/api/license'){json(res,license.status());return}
  if(req.url==='/api/input/status'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({...receivers.get(6).status(),inputs:receivers.status(),maximum:8}));return}
  const inputURL=new URL(req.url,'http://localhost');if(['/api/input/video.mjpeg','/api/input/audio.pcm'].includes(inputURL.pathname)){try{const receiver=receivers.get(inputURL.searchParams.has('slot')?inputURL.searchParams.get('slot'):undefined);if(inputURL.pathname.endsWith('.mjpeg'))receiver.subscribe(res);else receiver.subscribeAudio(res);}catch(e){res.writeHead(400).end(e.message)}return}
  if(req.url==='/api/session'&&process.env.ANDROMEDA_DESK_KEY&&req.headers['x-andromeda-desk']!==process.env.ANDROMEDA_DESK_KEY){res.writeHead(403).end();return}
  if(req.url==='/api/session'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({token,ffmpegReady:!!ffmpeg,busy:!!shared.active,version,derive:true,encoders:detectEncoders(ffmpeg),platforms:Object.fromEntries(Object.entries(PLATFORMS).map(([id,p])=>[id,{name:p.name,example:p.example}])),license:license.status()}));return}
  if(req.url==='/favicon.ico'){res.writeHead(204).end();return}
  // Programa instalado: arquivos da mesa só para a janela do Andrômeda Live (chave por sessão posta pelo programa).
  if(process.env.ANDROMEDA_DESK_KEY&&req.headers['x-andromeda-desk']!==process.env.ANDROMEDA_DESK_KEY){res.writeHead(403,{'Content-Type':'text/plain; charset=utf-8'}).end('Andrômeda Live: a mesa abre somente dentro do programa instalado.');return}
  const name=files[req.url];if(!name){res.writeHead(404).end();return}
  res.setHeader('Content-Type',name.endsWith('.html')?'text/html; charset=utf-8':name.endsWith('.css')?'text/css; charset=utf-8':name.endsWith('.svg')?'image/svg+xml':name.endsWith('.png')?'image/png':name.endsWith('.woff2')?'font/woff2':name.endsWith('.wasm')?'application/wasm':/\.(bcmap|pfb|ttf|icc|tflite)$/.test(name)?'application/octet-stream':/(^|\/)(LICENSE[^/]*)$/.test(name)?'text/plain; charset=utf-8':'text/javascript; charset=utf-8');if(/^(fonts|brand|vendor\/pdfjs|vendor\/mediapipe)\//.test(name))res.setHeader('Cache-Control','public, max-age=86400');fs.createReadStream(path.join(__dirname,'public',name)).pipe(res);
 });
 const inputWss=new WebSocketServer({noServer:true,maxPayload:4096,perMessageDeflate:false});
 inputWss.on('connection',ws=>{const {EventEmitter}=require('node:events');const sinks=[];for(let slot=0;slot<10;slot++)for(const kind of [1,2]){const sink=new EventEmitter();Object.assign(sink,{destroyed:false,writableLength:0,writeHead(){},flushHeaders(){},end(){},destroy(){this.destroyed=true;this.emit('close')},write(data){if(ws.readyState!==WebSocket.OPEN||ws.bufferedAmount>2*1024*1024)return;if(kind===1){const start=data.indexOf(Buffer.from([255,216])),end=data.lastIndexOf(Buffer.from([255,217]));if(start<0||end<0)return;data=data.subarray(start,end+2);}ws.send(Buffer.concat([Buffer.from([slot,kind]),data]));}});sinks.push(sink);if(kind===1)receivers.get(slot).subscribe(sink);else receivers.get(slot).subscribeAudio(sink);}ws.on('error',()=>{});ws.on('close',()=>sinks.forEach(s=>s.destroy()));});
 const wss=new WebSocketServer({noServer:true,maxPayload:16*1024*1024,perMessageDeflate:false});
 server.on('upgrade',(req,socket,head)=>{if(req.url==='/mqtt'&&hosts.has(req.headers.host)&&(!req.headers.origin||origins.has(req.headers.origin))){deskBroker.upgrade(req,socket,head);return}if(req.url==='/inputs'&&hosts.has(req.headers.host)&&origins.has(req.headers.origin)&&req.headers['sec-websocket-protocol']==='andromeda.'+token){inputWss.handleUpgrade(req,socket,head,ws=>inputWss.emit('connection',ws));return}if(req.url==='/ponto-signal'&&hosts.has(req.headers.host)&&origins.has(req.headers.origin)){pontoHub.deskUpgrade(req,socket,head);return}if(req.url==='/camera-signal'){socket.destroy();return}/* 0.42.0: recepção de câmeras removida */if(req.url==='/publish-data'&&hosts.has(req.headers.host)&&(!req.headers.origin||origins.has(req.headers.origin))&&req.headers['sec-websocket-protocol']==='andromeda.'+token){/* canal de dados do Worker da mesa: o 1º texto é a chave da sessão de envio */wss.handleUpgrade(req,socket,head,ws=>{const t=setTimeout(()=>ws.close(4001,'Sem chave'),5000);ws.on('error',()=>{});ws.once('message',(raw,binary)=>{clearTimeout(t);const ch=!binary&&shared.dataChannels?.get(String(raw));if(!ch||!ch.attach(ws))ws.close(4001,'Chave inválida');else ws.send('ok')})});return}if(req.url!=='/publish'||!hosts.has(req.headers.host)||!origins.has(req.headers.origin)||req.headers['sec-websocket-protocol']!=='andromeda.'+token){socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');socket.destroy();return}wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req))});
 // Envio: uma codificação por formato de tela (16:9 e 9:16), em publish.cjs.
 wss.on('connection',ws=>handlePublish(ws,{ffmpeg,spawnProcess,audit,license,storage,shared}));
 server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'A porta '+port+' já está em uso. Feche a outra instância do Andromeda.':'Não foi possível iniciar o serviço local: '+e.code)});
 function shutdown(){closed=true;clearInterval(padraoTimer);directBusy.then(()=>lanServer?.close());turn.stop();deskBroker.close();for(const ws of directWss.clients)ws.terminate();cloud?.close();relay.close();pontoRelay.close();pontoHub.close();lanServer?.close();for(const ws of inputWss.clients)ws.terminate();inputWss.close();cameraHub.close();receivers.close();for(const ws of wss.clients)ws.close();wss.close();server.close()}
 return {server,wss,cameraHub,pontoHub,turn,audit,port,shutdown,setLink,ready:()=>link.mode==='lan'?setLink(link).catch(e=>{audit.warn('cameras','rede-local-falhou',e.message);return setLink({mode:'internet'})}):link.mode==='internet'?startDirect().then(()=>linkState()):Promise.resolve(linkState()),listen:()=>{if(camPort!==null)cameraHub.gateway.listen(camPort,'127.0.0.1');return server.listen(port,'127.0.0.1',()=>{console.log('Andromeda Live — saída real YouTube');console.log('Abra http://localhost:'+port);console.log(ffmpeg?'FFmpeg pronto. Inicie o envio pela mesa.':'FFmpeg ausente. Execute INSTALAR.bat ou configure FFMPEG_PATH.');console.log('Mantenha esta janela aberta. Ctrl+C para encerrar.');if(process.env.ANDROMEDA_OPEN_BROWSER==='1'&&process.platform==='win32'){const browser=spawn('cmd.exe',['/c','start','','http://localhost:'+port],{windowsHide:true,stdio:'ignore'});browser.on('error',()=>{})}})}};
}
if(require.main===module){const bridge=createBridge({camPort:3185});bridge.listen();bridge.ready();process.on('SIGINT',()=>{bridge.shutdown();setTimeout(()=>process.exit(),4000).unref()});process.on('SIGTERM',()=>{bridge.shutdown();setTimeout(()=>process.exit(),4000).unref()})}
module.exports={createBridge};
