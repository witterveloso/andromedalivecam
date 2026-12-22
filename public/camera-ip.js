'use strict';
/* Câmeras IP (RTSP), 0.53: a mesa busca o vídeo no endereço RTSP da câmera (câmera de igreja, PTZ, câmera de segurança).
 * A imagem entra no canal escolhido pelo mesmo caminho das entradas Blackmagic (blackmagic-client.js): o serviço local
 * busca a câmera com o FFmpeg e manda imagem e som para a mesa. A senha vai só para o serviço local, que a guarda na
 * memória; este computador lembra o endereço e o usuário de cada canal, nunca a senha. */
const ipPanel=document.createElement('section');ipPanel.className='transport-panel bm-panel ip-panel';
ipPanel.innerHTML='<div style="flex-basis:100%"><strong>Câmeras IP (RTSP) · câmera de igreja, PTZ ou de segurança</strong><p id="ipStatus" role="status">Escolha o canal e cole o endereço RTSP da câmera.</p></div>'
 +'<label>Canal de destino<select id="ipSlot"></select></label>'
 +'<label style="flex:1 1 320px">Endereço RTSP<input id="ipUrl" type="url" spellcheck="false" autocomplete="off" placeholder="rtsp://192.168.0.20:554/stream1" style="flex:1;min-width:0"></label>'
 +'<label>Usuário<input id="ipUser" autocomplete="off" spellcheck="false" style="width:120px"></label>'
 +'<label>Senha<input id="ipPass" type="password" autocomplete="new-password" style="width:120px"></label>'
 +'<button id="ipStart">Conectar câmera</button><button id="ipStop" disabled>Desconectar</button>'
 // PTZ (0.57): o mesmo canal recebe a imagem pelo RTSP e manda os comandos de movimento pelo VISCA sobre IP (ptz.js).
 +'<div class="ip-ptz" style="flex-basis:100%;display:flex;flex-wrap:wrap;gap:8px;align-items:end"><label>Controle PTZ<select id="ipPtz"><option value="nenhum">Nenhum</option><option value="sony">VISCA sobre IP (Sony, porta 52381)</option><option value="udp">VISCA UDP (porta 1259)</option></select></label>'
 +'<label>IP da câmera<input id="ipPtzHost" autocomplete="off" spellcheck="false" placeholder="192.168.0.20" style="width:140px"></label><label>Porta<input id="ipPtzPort" type="number" min="1" max="65535" style="width:84px"></label>'
 +'<button id="ipPtzTest" type="button">Testar movimento</button><small id="ipPtzStatus" role="status" style="flex:1 1 240px"></small></div>'
 +'<div style="flex-basis:100%;font-size:11px;line-height:1.7"><p>O endereço RTSP fica no manual da câmera ou no aplicativo do fabricante (procure por “RTSP”). Endereços comuns, confira no manual da sua:</p>'
 +'<p>Intelbras e Dahua: <code>rtsp://IP:554/cam/realmonitor?channel=1&amp;subtype=0</code> · Hikvision: <code>rtsp://IP:554/Streaming/Channels/101</code> · outras: veja “RTSP” no menu de rede da câmera.</p>'
 +'<p>A câmera precisa estar na mesma rede deste computador ou, pela internet, com a porta RTSP aberta no roteador do local (ou endereço DDNS). A imagem chega em até 1920×1080 e 30 q/s, com o som da câmera; se a câmera cair, a mesa reconecta sozinha.</p>'
 +'<p style="color:#acaec3">A senha fica só na memória do programa: não é gravada neste computador nem nos registros. Câmeras IP e entradas Blackmagic somam até 8 entradas de rede.</p></div>';
// Os campos são buscados dentro do próprio painel: o relógio de 1 s continua certo mesmo no instante em que o Personalizar
// tira o painel da página para mudar de lugar (antes: "Cannot read properties of null (reading 'value')").
const ipEl=s=>ipPanel.querySelector(s)||document.querySelector(s);
bmPanel.after(ipPanel);for(let i=0;i<10;i++)ipEl('#ipSlot').add(new Option('CAM '+(i+1),i));
const ipSlot=()=>Number(ipEl('#ipSlot').value);
const ip={pending:false,typedFor:null};
const IP_STORE='andromeda.cameraIp.v1';
function ipSaved(){try{return JSON.parse(localStorage.getItem(IP_STORE)||'{}')||{}}catch{return {}}}
function ipRemember(slot,url,user){try{const all=ipSaved();all[slot]={url,user};localStorage.setItem(IP_STORE,JSON.stringify(all))}catch{/* sem armazenamento: só não lembra */}}
function ipMessage(t){ipEl('#ipStatus').textContent=t}
// Endereço colado com usuário e senha (rtsp://admin:senha@IP/...): separa nos campos, para a senha não ficar à vista no endereço.
function ipSplitCredentials(){const field=ipEl('#ipUrl');let u;try{u=new URL(field.value.trim())}catch{return}if(!/^rtsps?:$/.test(u.protocol)||(!u.username&&!u.password))return;
 const dec=v=>{try{return decodeURIComponent(v)}catch{return v}};if(u.username)ipEl('#ipUser').value=dec(u.username);if(u.password)ipEl('#ipPass').value=dec(u.password);u.username='';u.password='';field.value=u.toString();}
ipEl('#ipUrl').addEventListener('change',ipSplitCredentials);ipEl('#ipUrl').addEventListener('paste',()=>setTimeout(ipSplitCredentials,0));
function ipFill(slot){const st=bm.inputs[slot]?.status,saved=ipSaved()[slot];
 if(st?.mode==='rtsp'&&st.rtsp){ipEl('#ipUrl').value=st.rtsp.address;ipEl('#ipUser').value=st.rtsp.user||'';ipEl('#ipPass').value='';ipEl('#ipPass').placeholder=st.rtsp.hasPassword?'guardada no programa':''}
 else{ipEl('#ipUrl').value=saved?.url||'';ipEl('#ipUser').value=saved?.user||'';ipEl('#ipPass').value='';ipEl('#ipPass').placeholder=''}
 ip.typedFor=slot;ipPtzFill(slot);}
ipEl('#ipSlot').onchange=()=>{ipFill(ipSlot());ipPaint()};
function ipDescribe(st){
 if(st.receiving){const c=st.camera,parts=['Recebendo'];if(c?.width)parts.push(c.width+'×'+c.height);if(c?.codec)parts.push(c.codec);if(c?.fps)parts.push(String(c.fps).replace('.',',')+' q/s');parts.push(st.audio?'com som':'sem som');return parts.join(' · ')+(st.reconnects?' · reconexões: '+st.reconnects:'')}
 return st.message||'Conectando…';}
function ipPaint(){const slot=ipSlot(),st=bm.inputs[slot]?.status;ipPtzPaint(slot);
 for(let i=0;i<10;i++){const s=bm.inputs[i]?.status,opt=ipEl('#ipSlot').options[i];const label='CAM '+(i+1)+(s?.enabled?(s.mode==='rtsp'?' · câmera IP'+(s.receiving?' ●':' …'):' · Blackmagic'):'');if(opt.textContent!==label)opt.textContent=label}
 if(!st){ipMessage('Consultando o serviço local…');return}
 const mine=st.mode==='rtsp',live=mine&&st.enabled,busyRtmp=st.enabled&&!mine;
 for(const id of ['ipUrl','ipUser','ipPass'])ipEl('#'+id).disabled=live||ip.pending;
 ipEl('#ipStart').disabled=live||busyRtmp||ip.pending;ipEl('#ipStop').disabled=!live||ip.pending;
 if(ip.pending)return;
 if(live&&!ipEl('#ipUrl').value&&document.activeElement?.closest?.('.ip-panel')!==ipPanel)ipFill(slot);
 if(busyRtmp)ipMessage('CAM '+(slot+1)+' está recebendo uma entrada Blackmagic. Escolha outro canal ou pare a entrada Blackmagic.');
 else if(live)ipMessage('CAM '+(slot+1)+' · '+st.rtsp.address+' · '+ipDescribe(st));
 else if(mine&&st.phase==='error')ipMessage('CAM '+(slot+1)+' · '+st.message);
 else ipMessage('CAM '+(slot+1)+' livre. Cole o endereço RTSP da câmera e clique em Conectar câmera.');}
ipEl('#ipStart').onclick=async()=>{const slot=ipSlot();if(slot>=(config?.limit||10)){ipMessage('Aumente o número de canais visíveis em Câmera → Configurações gerais → Câmeras.');return}
 ipSplitCredentials();const url=ipEl('#ipUrl').value.trim(),user=ipEl('#ipUser').value.trim(),password=ipEl('#ipPass').value;
 if(!/^rtsps?:\/\/\S+/i.test(url)){ipMessage('Cole o endereço da câmera, começando com rtsp:// (exemplo: rtsp://192.168.0.20:554/stream1).');ipEl('#ipUrl').focus();return}
 ip.pending=true;ipPaint();ipMessage('CAM '+(slot+1)+' · conectando à câmera…');
 try{await bmRequest('start',{slot,mode:'rtsp',url,user,password});ipEl('#ipPass').value='';ipEl('#ipPass').placeholder=password?'guardada no programa':'';ipRemember(slot,url,user);
  if(typeof dropCamera==='function'&&camDesk.cameras.has(slot))dropCamera(slot);bmBind(slot);await bmRefresh();log('Câmera IP conectada no CAM '+(slot+1)+'.');}
 catch(e){ipMessage(e.message)}finally{ip.pending=false;ipPaint()}};
ipEl('#ipStop').onclick=async()=>{const slot=ipSlot();ip.pending=true;ipPaint();try{await bmRequest('stop',{slot});bmUnbind(slot);await bmRefresh()}catch(e){ipMessage(e.message)}finally{ip.pending=false;ipPaint()}};
/* ---------- PTZ (0.57): controle de movimento da câmera pelo VISCA sobre IP, no mesmo canal ----------
 * Guardado por canal neste computador (protocolo, IP e porta; o VISCA não tem senha). Com o protocolo escolhido, o serviço local
 * passa a aceitar comandos para esse canal; quem move a câmera é o painel Controle de câmera (ptz.js), só com o controle ativo. */
const PTZ_STORE='andromeda.ptz.v1',PTZ_PORTS={sony:52381,udp:1259};
function ptzConfigAll(){try{return JSON.parse(localStorage.getItem(PTZ_STORE)||'{}')||{}}catch{return {}}}
function ptzConfigOf(slot){const c=ptzConfigAll()[slot];return c&&PTZ_PORTS[c.protocol]&&c.host?{protocol:c.protocol,host:c.host,port:Number(c.port)||PTZ_PORTS[c.protocol]}:null}
function ptzConfigSet(slot,cfg){try{const all=ptzConfigAll();if(cfg)all[slot]=cfg;else delete all[slot];localStorage.setItem(PTZ_STORE,JSON.stringify(all))}catch{/* sem armazenamento: só não lembra */}}
const ipPtzState={pending:false,note:'',noteFor:null};
// O IP da câmera costuma ser o mesmo do endereço RTSP: a mesa preenche, o operador confere.
function ipPtzHostFromRtsp(){try{const u=new URL(ipEl('#ipUrl').value.trim());return /^rtsps?:$/.test(u.protocol)?u.hostname:''}catch{return ''}}
function ipPtzFill(slot){const all=ptzConfigAll()[slot]||{};ipEl('#ipPtz').value=PTZ_PORTS[all.protocol]?all.protocol:'nenhum';ipEl('#ipPtzHost').value=all.host||'';ipEl('#ipPtzPort').value=all.port||'';ipEl('#ipPtzPort').dataset.auto=all.port?'':'1';ipPtzState.note='';ipPtzPaint(slot)}
function ipPtzRead(){const protocol=ipEl('#ipPtz').value;if(!PTZ_PORTS[protocol])return {protocol:'nenhum'};let host=ipEl('#ipPtzHost').value.trim();if(!host){host=ipPtzHostFromRtsp();ipEl('#ipPtzHost').value=host}
 let port=Number(ipEl('#ipPtzPort').value);if(!port||ipEl('#ipPtzPort').dataset.auto==='1'){port=PTZ_PORTS[protocol];ipEl('#ipPtzPort').value=port;ipEl('#ipPtzPort').dataset.auto='1'}return {protocol,host,port}}
async function ipPtzApply(slot,test){const cfg=ipPtzRead();ptzConfigSet(slot,cfg.protocol==='nenhum'?null:cfg);ipPtzState.noteFor=slot;
 if(cfg.protocol!=='nenhum'&&!cfg.host){ipPtzState.note='Informe o IP da câmera para o controle PTZ.';ipPtzPaint(slot);return}
 if(!window.andromedaPtz){ipPtzState.note='Controle PTZ ainda carregando…';ipPtzPaint(slot);return}
 ipPtzState.pending=true;ipPtzState.note=test?'Testando: a câmera deve girar um pouco e voltar…':'';ipPtzPaint(slot);
 try{const r=test?await andromedaPtz.test(slot):await andromedaPtz.connect(slot);
  ipPtzState.note=cfg.protocol==='nenhum'?'Controle PTZ desligado neste canal.':test?(r.answered?'A câmera respondeu: girou e voltou. Opere pelo painel Controle de câmera.':'A câmera não respondeu. Confira o IP, a porta e se o VISCA sobre IP está ligado no menu de rede da câmera.'):'Controle PTZ pronto no CAM '+(slot+1)+'. Opere pelo painel Controle de câmera.'}
 catch(e){ipPtzState.note=e.message}finally{ipPtzState.pending=false;ipPtzPaint(slot)}}
function ipPtzPaint(slot){const on=ipEl('#ipPtz').value!=='nenhum';ipEl('#ipPtzHost').disabled=ipEl('#ipPtzPort').disabled=!on||ipPtzState.pending;ipEl('#ipPtzTest').disabled=!on||ipPtzState.pending;ipEl('#ipPtz').disabled=ipPtzState.pending;
 const live=window.andromedaPtz?.state(slot),text=ipPtzState.noteFor===slot&&ipPtzState.note?ipPtzState.note:!on?'Sem controle de movimento: escolha VISCA se a câmera for PTZ de rede.':live?.connected?(live.answering?'Controle PTZ ligado · a câmera está respondendo.':'Controle PTZ ligado · '+live.host+':'+live.port):'Escolha o protocolo, confira o IP e clique em Testar movimento.';
 if(ipEl('#ipPtzStatus').textContent!==text)ipEl('#ipPtzStatus').textContent=text}
ipEl('#ipPtz').onchange=()=>{ipEl('#ipPtzPort').dataset.auto='1';ipPtzApply(ipSlot(),false)};
ipEl('#ipPtzHost').onchange=()=>ipPtzApply(ipSlot(),false);
ipEl('#ipPtzPort').onchange=()=>{ipEl('#ipPtzPort').dataset.auto='';ipPtzApply(ipSlot(),false)};
ipEl('#ipPtzTest').onclick=()=>ipPtzApply(ipSlot(),true);
// Atalho em Fontes de câmera, ao lado do das entradas Blackmagic.
const ipConfigure=document.createElement('button');ipConfigure.textContent='Configurar câmeras IP (RTSP)';ipConfigure.onclick=()=>{mediaDialog.close();ipPanel.scrollIntoView({behavior:'smooth',block:'center'});ipEl('#ipUrl').focus()};bmConfigure.after(ipConfigure);
ipFill(ipSlot());setInterval(()=>{if(ip.typedFor!==ipSlot())ipFill(ipSlot());ipPaint()},1000);setTimeout(()=>{ipFill(ipSlot());ipPaint()},300);
