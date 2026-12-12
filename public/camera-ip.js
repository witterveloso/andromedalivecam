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
 +'<div style="flex-basis:100%;font-size:11px;line-height:1.7"><p>O endereço RTSP fica no manual da câmera ou no aplicativo do fabricante (procure por “RTSP”). Endereços comuns, confira no manual da sua:</p>'
 +'<p>Intelbras e Dahua: <code>rtsp://IP:554/cam/realmonitor?channel=1&amp;subtype=0</code> · Hikvision: <code>rtsp://IP:554/Streaming/Channels/101</code> · outras: veja “RTSP” no menu de rede da câmera.</p>'
 +'<p>A câmera precisa estar na mesma rede deste computador ou, pela internet, com a porta RTSP aberta no roteador do local (ou endereço DDNS). A imagem chega em até 1920×1080 e 30 q/s, com o som da câmera; se a câmera cair, a mesa reconecta sozinha.</p>'
 +'<p style="color:#acaec3">A senha fica só na memória do programa: não é gravada neste computador nem nos registros. Câmeras IP e entradas Blackmagic somam até 8 entradas de rede.</p></div>';
bmPanel.after(ipPanel);for(let i=0;i<10;i++)$('#ipSlot').add(new Option('CAM '+(i+1),i));
const ipSlot=()=>Number($('#ipSlot').value);
const ip={pending:false,typedFor:null};
const IP_STORE='andromeda.cameraIp.v1';
function ipSaved(){try{return JSON.parse(localStorage.getItem(IP_STORE)||'{}')||{}}catch{return {}}}
function ipRemember(slot,url,user){try{const all=ipSaved();all[slot]={url,user};localStorage.setItem(IP_STORE,JSON.stringify(all))}catch{/* sem armazenamento: só não lembra */}}
function ipMessage(t){$('#ipStatus').textContent=t}
// Endereço colado com usuário e senha (rtsp://admin:senha@IP/...): separa nos campos, para a senha não ficar à vista no endereço.
function ipSplitCredentials(){const field=$('#ipUrl');let u;try{u=new URL(field.value.trim())}catch{return}if(!/^rtsps?:$/.test(u.protocol)||(!u.username&&!u.password))return;
 const dec=v=>{try{return decodeURIComponent(v)}catch{return v}};if(u.username)$('#ipUser').value=dec(u.username);if(u.password)$('#ipPass').value=dec(u.password);u.username='';u.password='';field.value=u.toString();}
$('#ipUrl').addEventListener('change',ipSplitCredentials);$('#ipUrl').addEventListener('paste',()=>setTimeout(ipSplitCredentials,0));
function ipFill(slot){const st=bm.inputs[slot]?.status,saved=ipSaved()[slot];
 if(st?.mode==='rtsp'&&st.rtsp){$('#ipUrl').value=st.rtsp.address;$('#ipUser').value=st.rtsp.user||'';$('#ipPass').value='';$('#ipPass').placeholder=st.rtsp.hasPassword?'guardada no programa':''}
 else{$('#ipUrl').value=saved?.url||'';$('#ipUser').value=saved?.user||'';$('#ipPass').value='';$('#ipPass').placeholder=''}
 ip.typedFor=slot;}
$('#ipSlot').onchange=()=>{ipFill(ipSlot());ipPaint()};
function ipDescribe(st){
 if(st.receiving){const c=st.camera,parts=['Recebendo'];if(c?.width)parts.push(c.width+'×'+c.height);if(c?.codec)parts.push(c.codec);if(c?.fps)parts.push(String(c.fps).replace('.',',')+' q/s');parts.push(st.audio?'com som':'sem som');return parts.join(' · ')+(st.reconnects?' · reconexões: '+st.reconnects:'')}
 return st.message||'Conectando…';}
function ipPaint(){const slot=ipSlot(),st=bm.inputs[slot]?.status;
 for(let i=0;i<10;i++){const s=bm.inputs[i]?.status,opt=$('#ipSlot').options[i];const label='CAM '+(i+1)+(s?.enabled?(s.mode==='rtsp'?' · câmera IP'+(s.receiving?' ●':' …'):' · Blackmagic'):'');if(opt.textContent!==label)opt.textContent=label}
 if(!st){ipMessage('Consultando o serviço local…');return}
 const mine=st.mode==='rtsp',live=mine&&st.enabled,busyRtmp=st.enabled&&!mine;
 for(const id of ['ipUrl','ipUser','ipPass'])$('#'+id).disabled=live||ip.pending;
 $('#ipStart').disabled=live||busyRtmp||ip.pending;$('#ipStop').disabled=!live||ip.pending;
 if(ip.pending)return;
 if(live&&!$('#ipUrl').value&&document.activeElement?.closest?.('.ip-panel')!==ipPanel)ipFill(slot);
 if(busyRtmp)ipMessage('CAM '+(slot+1)+' está recebendo uma entrada Blackmagic. Escolha outro canal ou pare a entrada Blackmagic.');
 else if(live)ipMessage('CAM '+(slot+1)+' · '+st.rtsp.address+' · '+ipDescribe(st));
 else if(mine&&st.phase==='error')ipMessage('CAM '+(slot+1)+' · '+st.message);
 else ipMessage('CAM '+(slot+1)+' livre. Cole o endereço RTSP da câmera e clique em Conectar câmera.');}
$('#ipStart').onclick=async()=>{const slot=ipSlot();if(slot>=(config?.limit||10)){ipMessage('Aumente o número de canais visíveis em Câmera → Configurações gerais → Câmeras.');return}
 ipSplitCredentials();const url=$('#ipUrl').value.trim(),user=$('#ipUser').value.trim(),password=$('#ipPass').value;
 if(!/^rtsps?:\/\/\S+/i.test(url)){ipMessage('Cole o endereço da câmera, começando com rtsp:// (exemplo: rtsp://192.168.0.20:554/stream1).');$('#ipUrl').focus();return}
 ip.pending=true;ipPaint();ipMessage('CAM '+(slot+1)+' · conectando à câmera…');
 try{await bmRequest('start',{slot,mode:'rtsp',url,user,password});$('#ipPass').value='';$('#ipPass').placeholder=password?'guardada no programa':'';ipRemember(slot,url,user);
  if(typeof dropCamera==='function'&&camDesk.cameras.has(slot))dropCamera(slot);bmBind(slot);await bmRefresh();log('Câmera IP conectada no CAM '+(slot+1)+'.');}
 catch(e){ipMessage(e.message)}finally{ip.pending=false;ipPaint()}};
$('#ipStop').onclick=async()=>{const slot=ipSlot();ip.pending=true;ipPaint();try{await bmRequest('stop',{slot});bmUnbind(slot);await bmRefresh()}catch(e){ipMessage(e.message)}finally{ip.pending=false;ipPaint()}};
// Atalho em Fontes de câmera, ao lado do das entradas Blackmagic.
const ipConfigure=document.createElement('button');ipConfigure.textContent='Configurar câmeras IP (RTSP)';ipConfigure.onclick=()=>{mediaDialog.close();ipPanel.scrollIntoView({behavior:'smooth',block:'center'});$('#ipUrl').focus()};bmConfigure.after(ipConfigure);
ipFill(ipSlot());setInterval(()=>{if(ip.typedFor!==ipSlot())ipFill(ipSlot());ipPaint()},1000);setTimeout(()=>{ipFill(ipSlot());ipPaint()},300);
