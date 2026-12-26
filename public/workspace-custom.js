'use strict';
(()=>{
 /*
  * Mesa personalizável (layout v3).
  * Operação: grade livre de 48 colunas por 48 linhas, que ocupa uma tela. Cada painel tem posição e tamanho próprios:
  * em "Personalizar", arraste pelo título para mover e pelo canto para mudar o tamanho (ou use as setas; Shift muda o tamanho).
  * Um painel solto sobre outro empurra o outro para baixo. As demais páginas mantêm painéis em fluxo (largura total ou meia).
  * Layouts v2 salvos são ignorados: o padrão novo tem monitores menores.
  */
 const key='andromeda.workspace.black-piano.v1',COLS=48,ROWS=48,MIN_W=6,MIN_H=4,GAP=8;
 const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e};
 const grid=make('div','free-grid');
 operation.classList.add('custom-workspace','free-workspace');operation.append(grid);
 // Segunda tela: painéis marcados para ela vivem numa janela própria (no programa instalado, abre no outro monitor).
 // Com a janela fechada eles ficam guardados aqui, ocultos, e continuam funcionando.
 const secondHolder=make('div','second-holder');secondHolder.hidden=true;document.body.append(secondHolder);
 const pages={operation:grid,configuration,transmission,effects:effectsPage,ajuste:ajustePage,second:secondHolder};
 const pageNames={operation:'Operação',second:'Segunda tela',configuration:'Câmera',transmission:'Transmissão',effects:'FUNÇÕES',ajuste:'AJUSTE'};
 // Gaveta da Operação (layout Estúdio): os painéis de apoio (mixer, VT, trilha, controle de câmera, intercom) ficam em abas
 // presas embaixo da tela. Um clique abre o painel por cima da mesa; outro clique (ou Esc) recolhe. A superfície de corte
 // (monitores, câmeras, comandos, CUT/AUTO/T-bar) cabe inteira numa tela, sem rolagem, como numa mesa de corte física.
 const DRAWER_KEY='andromeda.drawer.v1';
 const drawer=make('div','op-drawer'),drawerBody=make('div','op-drawer-body'),drawerTabs=make('div','op-drawer-tabs');
 drawer.setAttribute('aria-label','Painéis de apoio da Operação');drawerTabs.setAttribute('role','tablist');drawer.append(drawerBody,drawerTabs);operation.append(drawer);drawer.hidden=true;
 pages.drawer=drawerBody;pageNames.drawer='Gaveta · abas da Operação';
 // 0.47.1: aba da barra fica VERMELHA enquanto o que ela controla está no AR (VT, trilha, intercom aberto, tracking ligado).
 const ON_AIR={vt:['vt'],trilha:['trilha'],intercom:['intercom'],camctl:['tracking']};
 const tabOnAir=id=>{try{if(id==='camctl')return !!window.andromedaTracking?.info?.()?.on;const C=window.andromedaCommands?.COMMANDS||[];return (ON_AIR[id]||[]).some(c=>{const cmd=C.find(x=>x.id===c);return !!cmd?.on?.()})}catch{return false}};
 setInterval(()=>{for(const b of drawerTabs.querySelectorAll('.op-drawer-tab')){const on=tabOnAir(b.dataset.tool);if(b.classList.contains('on-air')!==on){b.classList.toggle('on-air',on);b.title=on?'No AR':''}}},250);
 let drawerOpen=null;try{drawerOpen=localStorage.getItem(DRAWER_KEY)||null}catch{/* sem armazenamento */}
 function paintDrawer(){const list=items.filter(i=>i.page==='drawer'&&!i.operatorHidden).sort((a,b)=>a.order-b.order);drawer.hidden=(!list.length&&!editing)||!operationVisible();
  if(drawerOpen&&!list.some(i=>i.id===drawerOpen))drawerOpen=null;
  const foot=$('.sim-footer'),ft=foot?foot.getBoundingClientRect().top:window.innerHeight;drawer.style.bottom=Math.max(0,Math.round(window.innerHeight-ft))+'px';
  drawerTabs.replaceChildren(...list.map(item=>{const b=make('button','op-drawer-tab',item.title);b.type='button';b.setAttribute('role','tab');b.setAttribute('aria-selected',String(item.id===drawerOpen));b.dataset.tool=item.id;
   b.addEventListener('pointerdown',e=>startTabDrag(item,b,e));
   if(editing){const x=make('span','op-drawer-remove','✕');x.title='Tirar da Operação (fica em Funções)';x.setAttribute('aria-label','Tirar '+item.title+' da Operação');x.addEventListener('pointerdown',e=>e.stopPropagation());x.onclick=e=>{e.stopPropagation();sendToFunctions(item)};b.append(x)}
   b.onclick=()=>{if(tabDragged){tabDragged=false;return}drawerOpen=drawerOpen===item.id?null:item.id;try{localStorage.setItem(DRAWER_KEY,drawerOpen||'')}catch{/* sem armazenamento */}paintDrawer();requestAnimationFrame?.(()=>fitContents())};return b}));
  if(editing)drawerTabs.append(make('span','op-drawer-drop','Solte aqui um painel para levar à barra · arraste uma aba para a mesa'));const close=make('button','op-drawer-close','Recolher ▾');close.type='button';close.hidden=!drawerOpen;close.onclick=()=>{drawerOpen=null;try{localStorage.setItem(DRAWER_KEY,'')}catch{/* sem armazenamento */}paintDrawer()};drawerTabs.append(close);
  for(const item of items)item.shell.classList.toggle('drawer-active',item.page==='drawer'&&item.id===drawerOpen);
  drawer.classList.toggle('open',!!drawerOpen)}
 const operationVisible=()=>!operation.hidden&&getComputedStyle(operation).display!=='none';
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&drawerOpen&&!e.target?.closest?.('input,select,textarea')){drawerOpen=null;try{localStorage.setItem(DRAWER_KEY,'')}catch{/* sem armazenamento */}paintDrawer()}});
 setInterval(()=>{const hide=(!items.some(i=>i.page==='drawer'&&!i.operatorHidden)&&!editing)||!operationVisible();if(drawer.hidden!==hide)paintDrawer()},500);
 const definitions=[['preview','Preview',$('#monPreview'),'operation','half'],['program','PGM / AR',programCard,'operation','half'],['cameras','Câmeras',multiview,'operation','full'],['cut','Corte e transições',controls,'operation','full'],['bus','Comandos',bus,'operation','full'],['layers','Áudio master',fxQuick,'operation','full'],['vt','VT · Playlist',typeof vtPanel!=='undefined'?vtPanel:null,'operation','full'],['camctl','Controle de câmera',typeof camCtlPanel!=='undefined'?camCtlPanel:null,'operation','full'],['trilha','Trilha · Música de fundo',window.trilhaPanel||null,'operation','full'],['aula','Gravar aula',window.aulaPanel||null,'operation','full'],['intercom','Intercom',intercom,'operation','full'],['audio','Mixer de áudio',audioPanel,'operation','full'],['camera-links','Convites Andromeda Cam',camSettings,'configuration','full'],['blackmagic','Entradas Blackmagic',bmPanel,'configuration','full'],['ipcam','Câmeras IP (RTSP)',typeof ipPanel!=='undefined'?ipPanel:null,'configuration','full'],['transport','Codificador',transportPanel,'transmission','full'],['destinations','Destinos',$('.stream-panel'),'transmission','full'],['events','Eventos',$('.events'),'configuration','full'],['fx-editor','Ajustes GC / PiP',$('.effects-editor'),'ajuste','half'],['fx-preview','Prévia dos efeitos',$('.effects-preview'),'ajuste','half'],['remote','Mesa na nuvem',$('.remote-panel'),'configuration','full']];
 // [coluna, linha, largura, altura] na grade de 48 × 48 (uma tela).
 const PRESETS={
  // Estúdio (padrão 0.37): uma tela só, como uma mesa de corte. PREVIEW e PGM grandes, áudio master ao lado; câmeras e corte
  // embaixo; Comandos à direita. Mixer, VT, Trilha, Controle de câmera e Intercom vão para a gaveta de abas.
  // Estúdio (padrão 0.45, desenho do operador): PREVIEW e PGM lado a lado, câmeras embaixo; áudio master e Comandos à direita.
  // Ajustes de apoio (VT, Trilha, Mixer) ficam na barra de baixo e entram em cena com um clique. Corte e transições, posições,
  // controle de câmera e intercom ficam em Funções (voltam para a Operação com um toque). Todo ajuste novo entra na barra.
  estudio:{name:'Estúdio · padrão Andrômeda (recomendado)',rects:{preview:[0,0,17,22],program:[17,0,17,22],layers:[34,0,14,17],cameras:[0,22,34,26],bus:[34,17,14,31]},drawer:['vt','trilha','audio'],funcoes:['cut','camctl','intercom'],newTo:'drawer'},
  piano:{name:'Broadcast',rects:{preview:[0,0,20,22],program:[20,0,20,22],layers:[40,0,8,22],cut:[0,42,48,6],cameras:[0,22,32,20],bus:[32,22,16,20],audio:[0,48,28,18],intercom:[28,48,20,18],vt:[0,66,20,22],camctl:[20,66,28,22],trilha:[0,88,48,28]}},
  // Padrão: comandos à esquerda, PREVIEW e PGM no meio, áudio master à direita.
  padrao:{name:'Padrão · monitores menores',rects:{bus:[0,0,13,18],preview:[13,0,12,18],program:[25,0,12,18],layers:[37,0,11,18],cameras:[0,18,48,21],cut:[0,39,48,9],audio:[0,48,28,18],intercom:[28,48,20,18],vt:[0,66,20,22],camctl:[20,66,28,22],trilha:[0,88,48,28]}},
  cameras:{name:'Câmeras em destaque',rects:{cameras:[0,0,30,28],preview:[30,0,18,14],program:[30,14,18,14],cut:[0,28,48,9],bus:[0,37,24,11],layers:[24,37,24,11],audio:[0,48,28,18],intercom:[28,48,20,18],vt:[0,66,30,16],camctl:[30,66,18,16]}},
  // Duas telas: comandos, monitores, áudio, corte e VT no monitor principal; câmeras, mixer e intercom na segunda tela.
  duas:{name:'Duas telas · câmeras e mixer na segunda tela',rects:{bus:[0,0,13,18],preview:[13,0,12,18],program:[25,0,12,18],layers:[37,0,11,18],cut:[0,18,48,9],vt:[0,27,30,16],camctl:[30,27,18,16]},second:{cameras:[0,0,48,30],audio:[0,30,28,18],intercom:[28,30,20,18]}},
  grandes:{name:'Monitores grandes',rects:{preview:[0,0,24,26],program:[24,0,24,26],cameras:[0,26,48,13],cut:[0,39,48,9],bus:[0,48,24,11],layers:[24,48,24,11],audio:[0,59,28,18],intercom:[28,59,20,18],vt:[0,77,30,16],camctl:[30,77,18,16]}},
  // Gravar aula (0.55): perfil prático para o professor. O painel Gravar aula fica grande à esquerda (monitor da aula, que já é o
  // que vai ser gravado, captura e controle da tela, layouts e câmera); à direita só os Comandos, inteiros, e o áudio master.
  // PREVIEW e PGM ficam na gaveta (o monitor da aula já mostra a imagem final).
  aula:{name:'Gravar aula · tela do computador e professor',rects:{aula:[0,0,32,48],bus:[32,0,16,36],layers:[32,36,16,12]},drawer:['preview','program','cameras','vt','trilha','audio'],funcoes:['cut','camctl','intercom'],newTo:'drawer'},
 };
 // Painéis que só entram na Operação quando o modelo pede: nos outros modelos ficam em Funções (voltam para a Operação com um toque).
 const OPTIONAL=['aula']; // 0.58.1: o painel VU Studio Pro saiu (layout salvo com ele continua valendo, sem o painel)
 let items=definitions.filter(d=>d[2]).map(([id,title,content,page,width],order)=>{const shell=make('section','dock-panel');shell.dataset.tool=id;shell.dataset.home=page;const header=make('div','dock-handle',title);const size=make('span','free-size');header.append(size);const grip=make('span','free-resize free-resize-se');grip.dataset.corner='se';grip.title='Arraste para mudar o tamanho';const corners=['nw','ne','sw'].map(c=>{const g=make('span','free-resize free-resize-'+c);g.dataset.corner=c;g.title='Arraste para mudar o tamanho';return g});const back=make('button','dock-back','↩ Voltar para a Operação');back.type='button';back.title='Leva este ajuste para a barra de baixo da Operação';header.append(back);if(!['preview','program'].includes(id)){const rm=make('button','dock-remove','✕');rm.type='button';rm.title='Tirar da Operação (fica em Funções)';rm.setAttribute('aria-label','Tirar '+title+' da Operação');header.append(rm)}shell.append(header,content,grip,...corners);return {id,title,shell,header,size,grip,corners,page,width,order,rect:null,defaultPage:page,defaultWidth:width}});
 // Mover os nós existentes, nunca recriar mídia ou áudio. O monitor de chave do PiP fica no painel de camadas.
 items.find(i=>i.id==='layers')?.shell.append(keyPanel);
 // Monitores: a imagem ocupa o espaço que o painel dá (encaixe por CSS, sem medir e sem realimentação) vezes a escala
 // escolhida pelo operador. Antes, cada novo cálculo encolhia a imagem um pouco, até o mínimo.
 const SCALE_MIN=25,SCALE_MAX=100,SCALE_STEP=5;
 for(const [id,monId] of [['preview','monPreview'],['program','monProgram']]){const item=items.find(i=>i.id===id),mon=item?.shell.querySelector('#'+monId);if(!item||!mon)continue;mon.style.width='';
  const fit=make('div','mon-fit');mon.before(fit);fit.append(mon);item.scale=SCALE_MAX;
  const ctl=make('span','mon-scale'),minus=make('button','','−'),out=make('output','',''),plus=make('button','','+');minus.type=plus.type='button';
  minus.setAttribute('aria-label','Diminuir a imagem de '+item.title);plus.setAttribute('aria-label','Aumentar a imagem de '+item.title);ctl.append(minus,out,plus);item.header.insertBefore(ctl,item.size);
  for(const b of [minus,plus])b.addEventListener('pointerdown',e=>e.stopPropagation());
  minus.onclick=()=>setScale(item,item.scale-SCALE_STEP);plus.onclick=()=>setScale(item,item.scale+SCALE_STEP);item.scaleOut=out}
 rightStage.remove();monitors.remove();
 const byId=id=>items.find(i=>i.id===id);
 function setScale(item,v){item.scale=Math.min(SCALE_MAX,Math.max(SCALE_MIN,Math.round(v/SCALE_STEP)*SCALE_STEP));paintScale(item);paintRows();save()}
 function paintScale(item){if(!item.scaleOut)return;item.shell.style.setProperty('--mon-scale',String(item.scale/100));item.scaleOut.textContent=item.scale+'%'}
 const GRID_PAGES=['operation','second'],onGrid=item=>GRID_PAGES.includes(item.page);
 const opItems=(page='operation')=>items.filter(i=>i.page===page);
 const bottomRow=(except,page=except?.page==='second'?'second':'operation')=>Math.max(0,...opItems(page).filter(i=>i!==except&&i.rect).map(i=>i.rect.y+i.rect.h));
 function applyPreset(name){const preset=PRESETS[name];for(const item of items){if(item.scaleOut)item.scale=SCALE_MAX;item.operatorHidden=false;const r=preset.rects[item.id],r2=preset.second?.[item.id];if(r){item.page='operation';item.rect={x:r[0],y:r[1],w:r[2],h:r[3]};}else if(r2){item.page='second';item.rect={x:r2[0],y:r2[1],w:r2[2],h:r2[3]};}else if(preset.drawer?.includes(item.id)){item.page='drawer';item.rect=null;}else if(preset.funcoes?.includes(item.id)){item.page='effects';item.rect=null;}else if(OPTIONAL.includes(item.id)){item.page='effects';item.rect=null;}else if(preset.newTo==='drawer'&&item.defaultPage==='operation'){item.page='drawer';item.rect=null;}else{item.page=item.defaultPage;item.width=item.defaultWidth;if(item.page==='operation')item.rect={x:0,y:bottomRow(item),w:COLS,h:12};}item.order=definitions.findIndex(d=>d[0]===item.id);}}
 const panel=make('section','layout-settings');
 panel.innerHTML='<h2>Personalizar a mesa</h2><p>Na Operação, cada painel tem o tamanho e o lugar que você quiser. Toque em <b>Personalizar</b> no topo: arraste o painel pelo título para mover e pelo canto inferior direito para mudar o tamanho. Com o título selecionado, as setas movem e Shift + setas mudam o tamanho. A grade tem 48 colunas e 48 linhas por tela. <b>Dois monitores:</b> escolha <b>Segunda tela</b> na coluna Página de um painel (ou o modelo <b>Duas telas</b>) e toque em <b>Abrir segunda tela</b>; no programa instalado ela abre sozinha no outro monitor, e lá também dá para arrastar os painéis. Os ajustes ficam salvos neste computador e não mudam o sinal do AR.</p><div class="layout-actions"><button id="layoutEdit">Editar posições</button><label>Modelo <select id="layoutPreset"></select></label><span class="layout-save"><input id="layoutName" maxlength="40" placeholder="Nome do layout" aria-label="Nome do layout para salvar"><button id="layoutSave">Salvar layout</button><button id="layoutDelete">Excluir</button></span><button id="layoutSecond">Abrir segunda tela</button><button id="layoutPack">Juntar painéis</button><button id="layoutRestore">Restaurar padrão</button><button id="layoutExport">Exportar layout</button><label>Importar layout <input id="layoutImport" type="file" accept="application/json,.json"></label></div><div class="layout-head" aria-hidden="true"><span>Painel</span><span>Página</span><span>Coluna · Linha</span><span>Largura · Altura</span><span>Ordem · imagem</span></div><div id="layoutRows"></div><p id="layoutMessage" role="status"></p>';
 configuration.prepend(panel);
 const editBar=make('div','free-editbar');editBar.setAttribute('role','toolbar');editBar.setAttribute('aria-label','Personalizar a mesa');
 editBar.innerHTML='<strong>Personalizando</strong><span class="free-editbar-grab" title="Arraste para tirar esta caixa da frente · duplo clique volta ao lugar" aria-hidden="true">⠿</span><span>Título: mover · cantos: tamanho · setas e Shift + setas no teclado · arraste esta caixa pelo ⠿ · Esc conclui</span><label>Modelo <select id="freePreset"></select></label><span class="layout-save"><input id="freeName" maxlength="40" placeholder="Nome do layout" aria-label="Nome do layout para salvar"><button id="freeSave">Salvar layout</button><button id="freeDelete">Excluir</button></span><button id="freeSecond">Abrir segunda tela</button><button id="freePack">Juntar painéis</button><button id="freeRestore">Restaurar padrão</button><button id="freeDone" class="free-done">Concluir</button>';
 operation.prepend(editBar);editBar.hidden=true;
 // 0.45: a caixa Personalizando pode ser arrastada (pelo ⠿ ou por qualquer parte sem botão), para não ficar sobre um ajuste.
 // A posição fica salva neste computador; duplo clique no ⠿ devolve ao lugar de sempre.
 {const posKey='andromeda.editbar.pos.v1';let pos=null,grab=null,downOnGrab=false;try{pos=JSON.parse(localStorage.getItem(posKey)||'null')}catch{pos=null}
  const fit=()=>{if(!pos||editBar.hidden){if(!pos){editBar.style.left=editBar.style.top=editBar.style.bottom=editBar.style.transform=editBar.style.width=''}return}if(pos.w)editBar.style.width=Math.min(pos.w,innerWidth-8)+'px';const w=editBar.offsetWidth,h=editBar.offsetHeight;pos.x=Math.max(4,Math.min(innerWidth-w-4,pos.x));pos.y=Math.max(4,Math.min(innerHeight-h-4,pos.y));Object.assign(editBar.style,{left:pos.x+'px',top:pos.y+'px',bottom:'auto',transform:'none'})};
  editBar.addEventListener('pointerdown',e=>{if(e.button!==0||e.target.closest('button,select,input,label,a,textarea'))return;const r=editBar.getBoundingClientRect();downOnGrab=!!e.target.closest('.free-editbar-grab');grab={dx:e.clientX-r.left,dy:e.clientY-r.top,id:e.pointerId,w:Math.ceil(r.width)};editBar.classList.add('moving');editBar.setPointerCapture?.(e.pointerId);e.preventDefault()});
  editBar.addEventListener('pointermove',e=>{if(!grab)return;pos={x:e.clientX-grab.dx,y:e.clientY-grab.dy,w:pos?.w||grab.w};fit()});
  const drop=()=>{if(!grab)return;grab=null;editBar.classList.remove('moving');try{localStorage.setItem(posKey,JSON.stringify(pos))}catch{}};
  editBar.addEventListener('pointerup',drop);editBar.addEventListener('pointercancel',drop);
  editBar.addEventListener('dblclick',()=>{if(!downOnGrab)return;pos=null;try{localStorage.removeItem(posKey)}catch{}fit()});
  addEventListener('resize',fit);new MutationObserver(fit).observe(editBar,{attributes:true,attributeFilter:['hidden']});
  window.andromedaEditBar={position:()=>pos&&{...pos},reset:()=>{pos=null;try{localStorage.removeItem(posKey)}catch{}fit()}}}
 const visibilityButton=make('button','','Itens visíveis');
 visibilityButton.type='button';editBar.insertBefore(visibilityButton,editBar.querySelector('#freeDone'));
 const chooser=make('dialog','operator-visibility');chooser.setAttribute('aria-label','Itens visíveis');
 document.body.append(chooser);
 visibilityButton.onclick=()=>{
   chooser.replaceChildren(make('h2','','Itens visíveis'));
   function group(title,entries){
     const field=make('fieldset');field.append(make('legend','',title));chooser.append(field);
     for(const [name,visible,change] of entries){
       const label=make('label'),box=make('input');box.type='checkbox';box.checked=visible;
       box.onchange=()=>change(box.checked);label.append(box,document.createTextNode(name));field.append(label);
     }
   }
   group('Painéis',items.map(item=>[item.title,!item.operatorHidden,show=>{
     item.operatorHidden=!show;render();save(true);
   }]));
   const prod=window.andromedaCommands;
   if(prod)group('Botões de Comandos',prod.COMMANDS.map(c=>[c.name(),!prod.layout().hidden.includes(c.id),show=>prod.setVisible(c.id,show)]));
   const done=make('button','','Concluir');done.type='button';done.onclick=()=>chooser.close();chooser.append(done);chooser.showModal();
 };

 // Layouts gravados pelo operador: um nome por arrumação (ex.: "Culto domingo", "Entrevista"), até 20.
 const SAVED_KEY='andromeda.layouts.v1',SAVED_MAX=20;
 let savedLayouts=[];try{const list=JSON.parse(localStorage.getItem(SAVED_KEY)||'[]');if(Array.isArray(list))savedLayouts=list.filter(l=>l&&typeof l.name==='string'&&l.data).slice(0,SAVED_MAX)}catch{/* sem armazenamento */}
 let currentModel='estudio';
 function paintModels(){for(const id of ['layoutPreset','freePreset']){const sel=$('#'+id);sel.replaceChildren();const ready=document.createElement('optgroup');ready.label='Prontos';for(const [key,p] of Object.entries(PRESETS))ready.append(new Option(p.name,key));sel.append(ready);
   if(savedLayouts.length){const mine=document.createElement('optgroup');mine.label='Meus layouts';savedLayouts.forEach((l,i)=>mine.append(new Option(l.name,'meu:'+i)));sel.append(mine)}
   if(!currentModel.startsWith('meu:')&&!PRESETS[currentModel]){const custom=new Option('Personalizado (não salvo)','');custom.disabled=true;sel.prepend(custom)}
   sel.value=currentModel}
  for(const id of ['layoutDelete','freeDelete'])$('#'+id).disabled=!currentModel.startsWith('meu:');
  const saved=savedLayouts[Number(currentModel.slice(4))];for(const id of ['layoutName','freeName'])if(document.activeElement!==$('#'+id))$('#'+id).value=currentModel.startsWith('meu:')&&saved?saved.name:''}
 function storeSaved(){try{localStorage.setItem(SAVED_KEY,JSON.stringify(savedLayouts));return true}catch{return false}}
 function saveNamed(input){const name=input.value.replace(/\s+/g,' ').trim().slice(0,40);if(!name){input.focus();$('#layoutMessage').textContent='Dê um nome ao layout para salvar.';flash('Dê um nome ao layout.');return}
  const data=JSON.parse(JSON.stringify(snapshot())),i=savedLayouts.findIndex(l=>l.name.toLowerCase()===name.toLowerCase());
  if(i<0&&savedLayouts.length>=SAVED_MAX){flash('Limite de '+SAVED_MAX+' layouts: exclua um antes.');return}
  if(i>=0)savedLayouts[i]={name,data,at:Date.now()};else savedLayouts.push({name,data,at:Date.now()});
  const ok=storeSaved();currentModel='meu:'+(i>=0?i:savedLayouts.length-1);paintModels();
  const text=ok?(i>=0?'Layout "'+name+'" atualizado.':'Layout "'+name+'" salvo. Ele aparece em Modelo → Meus layouts.'):'Armazenamento indisponível: use Exportar layout.';$('#layoutMessage').textContent=text;flash(text);
  window.andromedaAudit?.('info','layout-salvo','Layout salvo: '+name)}
 function useSaved(index){const l=savedLayouts[index];if(!l)return;applying=true;try{applyPreset('piano');load(l.data);currentModel='meu:'+index;settle(null);render();save();paintModels();$('#layoutMessage').textContent='Layout aplicado: '+l.name+'.';flash('Layout aplicado: '+l.name+'.')}catch(e){$('#layoutMessage').textContent='Layout "'+l.name+'" inválido: '+e.message}finally{applying=false}}
 function deleteSaved(){if(!currentModel.startsWith('meu:'))return;const i=Number(currentModel.slice(4)),l=savedLayouts[i];if(!l)return;savedLayouts.splice(i,1);storeSaved();currentModel='';paintModels();$('#layoutMessage').textContent='Layout "'+l.name+'" excluído. A mesa continua com a arrumação atual.';flash('Layout "'+l.name+'" excluído.')}
 const flashBox=make('span','free-flash');flashBox.setAttribute('role','status');let flashTimer=null;editBar.append(flashBox);
 function flash(text){flashBox.textContent=text;clearTimeout(flashTimer);flashTimer=setTimeout(()=>{flashBox.textContent=''},4000)}
 const navButton=make('button','','PERSONALIZAR');navButton.id='layoutNavButton';navButton.onclick=()=>{openWorkspace('operation');setEditing(!editing)};nav.append(navButton);
 let editing=false,drag=null,rowPx=20;
 function snapshot(){return {version:3,items:items.map(({id,page,width,order,rect,scale,operatorHidden})=>({id,page,width,order,rect,operatorHidden:!!operatorHidden,...(scale?{scale}:{})}))}}
 function validRect(r){return r===null||(r&&[r.x,r.y,r.w,r.h].every(Number.isInteger)&&r.x>=0&&r.y>=0&&r.y<1000&&r.w>=MIN_W&&r.h>=MIN_H&&r.h<=400&&r.x+r.w<=COLS)}
 function validate(data){/* 0.45.7: painel que deixou de existir (ex.: Posições de câmera) é ignorado, sem perder o layout salvo. */if(Array.isArray(data?.items))data.items=data.items.filter(r=>byId(r.id));if(data?.version!==3||!Array.isArray(data.items)||!data.items.length||data.items.length>items.length)throw Error('Layout inválido');const seen=new Set();for(const r of data.items){if(!byId(r.id)||seen.has(r.id)||!pages[r.page]||!['half','full'].includes(r.width)||!Number.isFinite(r.order)||!validRect(r.rect)||(r.page==='operation'&&!r.rect)||(r.scale!==undefined&&!(Number.isInteger(r.scale)&&r.scale>=SCALE_MIN&&r.scale<=SCALE_MAX)))throw Error('Painel inválido');seen.add(r.id)}return data}
 function load(data){validate(data);for(const r of data.items){const item=byId(r.id);Object.assign(item,{operatorHidden:r.operatorHidden===true,page:item.defaultPage==='ajuste'&&r.page==='effects'?'ajuste':r.page,width:r.width,order:r.order,rect:r.rect&&{...r.rect}});if(item.scaleOut)item.scale=r.scale||SCALE_MAX}
  // Página Câmera: o convite do Andrômeda Cam vem sempre antes das entradas Blackmagic, mesmo com layout salvo de outra versão.
  const camLinks=byId('camera-links'),bmItem=byId('blackmagic');if(camLinks&&bmItem&&camLinks.page===bmItem.page&&camLinks.order>bmItem.order)camLinks.order=bmItem.order-.5
  // 0.53: layout salvo antes das câmeras IP: o painel novo entra logo depois das entradas Blackmagic.
  const ipItem=byId('ipcam');if(ipItem&&bmItem&&bmItem.page!=='operation'&&!data.items.some(r=>r.id==='ipcam')){ipItem.page=bmItem.page;ipItem.order=bmItem.order+.5}}
 let applying=false;
 function save(keepModel=false){if(!keepModel&&!applying&&currentModel){currentModel='';paintModels()}try{localStorage.setItem(key,JSON.stringify({...snapshot(),model:currentModel}));$('#layoutMessage').textContent='Layout salvo neste computador.'}catch{$('#layoutMessage').textContent='Armazenamento indisponível. Exporte o layout para guardar.'}}
 const overlap=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
 // O painel movido fica onde foi solto; quem estiver embaixo dele desce o necessário.
 function settle(moved){for(const pg of moved?[moved.page]:GRID_PAGES){const placed=moved?[moved]:[];const rest=opItems(pg).filter(i=>i!==moved&&i.rect).sort((a,b)=>a.rect.y-b.rect.y||a.rect.x-b.rect.x);for(const item of rest){let hit;while((hit=placed.find(p=>overlap(item.rect,p.rect))))item.rect.y=hit.rect.y+hit.rect.h;placed.push(item)}}}
 // Sobe cada painel até encostar no de cima: remove buracos sem trocar a ordem.
 function pack(){for(const pg of GRID_PAGES){const done=[];for(const item of opItems(pg).filter(i=>i.rect).sort((a,b)=>a.rect.y-b.rect.y||a.rect.x-b.rect.x)){while(item.rect.y>0&&!done.some(p=>overlap({...item.rect,y:item.rect.y-1},p.rect)))item.rect.y--;done.push(item)}}}
 function fitRows(){const top=grid.getBoundingClientRect().top+(window.scrollY||0),footer=$('.sim-footer')?.getBoundingClientRect().height||32,tabs=drawer.hidden?0:drawerTabs.getBoundingClientRect().height,available=window.innerHeight-top-footer-tabs-12;rowPx=Math.max(11,Math.floor(available/ROWS*100)/100);grid.style.setProperty('--free-row',rowPx+'px')}
 function place(item){let r=item.rect;
  if(item.page==='operation' && !editing && currentModel==='piano'){
   const visible=opItems().filter(i=>!i.operatorHidden&&i.rect);
   let empty=0;
   for(let y=0;y<r.y;y++) if(!visible.some(i=>i.rect.y<=y && y<i.rect.y+i.rect.h))empty++;
   r={...r,y:r.y-empty};
  }
 item.shell.style.gridArea=(r.y+1)+' / '+(r.x+1)+' / span '+r.h+' / span '+r.w;item.size.textContent=r.w+' × '+r.h}
 function render(){grid.classList.toggle('piano-desk',currentModel==='piano');fitRows();items.sort((a,b)=>a.order-b.order);
  for(const item of items){item.shell.hidden=!!item.operatorHidden;item.shell.dataset.width=item.width;item.shell.dataset.page=item.page;if(item.page==='operation'){if(!item.rect)item.rect={x:0,y:bottomRow(item),w:COLS,h:12};place(item);item.header.tabIndex=editing?0:-1;grid.append(item.shell)}else if(item.page==='second'){if(!item.rect)item.rect={x:0,y:bottomRow(item),w:COLS,h:12};place(item);item.header.tabIndex=editing?0:-1;(second?second.grid:secondHolder).append(item.shell)}else{item.shell.style.gridArea='';item.header.removeAttribute('tabindex');pages[item.page].append(item.shell)}}
  for(const item of items)paintScale(item);paintRows();paintSecond();paintDrawer();requestAnimationFrame?.(()=>{fitRows();fitSecond();fitContents()})}
 function numberInput(label,value,min,max,onchange){const input=make('input');input.type='number';input.min=min;input.max=max;input.step=1;input.value=value;input.setAttribute('aria-label',label);input.onchange=()=>{const v=Math.round(Number(input.value));if(Number.isFinite(v))onchange(Math.min(max,Math.max(min,v)))};return input}
 function paintRows(){const rows=$('#layoutRows');rows.replaceChildren();
  for(const item of items){const row=make('div','layout-row'),label=make('strong','',item.title),page=make('select'),where=make('div','layout-pair'),size=make('div','layout-pair'),order=make('div','layout-pair');
   page.setAttribute('aria-label','Página de '+item.title);for(const [id,title] of Object.entries(pageNames))page.add(new Option(title,id));page.value=item.page;
   page.onchange=()=>{item.page=page.value;if(onGrid(item)){item.rect={x:0,y:bottomRow(item),w:COLS,h:12}}else item.order=Math.max(...items.map(i=>i.order))+1;render();save()};
   if(onGrid(item)&&item.rect){const r=item.rect;const set=(k,v)=>{r[k]=v;if(k==='w')r.x=Math.min(r.x,COLS-r.w);if(k==='x')r.x=Math.min(v,COLS-r.w);settle(item);render();save()};
    where.append(numberInput('Coluna de '+item.title,r.x+1,1,COLS-r.w+1,v=>set('x',v-1)),numberInput('Linha de '+item.title,r.y+1,1,400,v=>set('y',v-1)));
    size.append(numberInput('Largura de '+item.title+' em colunas',r.w,MIN_W,COLS,v=>set('w',v)),numberInput('Altura de '+item.title+' em linhas',r.h,MIN_H,120,v=>set('h',v)));}
   else{const width=make('select');width.setAttribute('aria-label','Largura de '+item.title);width.add(new Option('Largura total','full'));width.add(new Option('Meia largura','half'));width.value=item.width;width.onchange=()=>{item.width=width.value;render();save()};size.append(width);where.append(make('small','','em fluxo'));
    for(const [delta,text] of [[-1,'↑'],[1,'↓']]){const b=make('button','',text);b.setAttribute('aria-label',(delta<0?'Subir ':'Descer ')+item.title);b.onclick=()=>{const group=items.filter(i=>i.page===item.page),target=group[group.indexOf(item)+delta];if(target){[target.order,item.order]=[item.order,target.order];render();save()}};order.append(b)}}
   if(item.scaleOut){const sel=make('select');sel.setAttribute('aria-label','Tamanho da imagem de '+item.title);for(let v=SCALE_MAX;v>=SCALE_MIN;v-=SCALE_STEP)sel.add(new Option('Imagem '+v+'%',String(v)));sel.value=String(item.scale);sel.onchange=()=>setScale(item,Number(sel.value));order.append(sel)}
   row.append(label,page,where,size,order);rows.append(row)}}
 // Monitores e câmeras se ajustam ao tamanho do painel: a imagem inteira em 16:9, sem rolagem.
 function chrome(shell,el){let extra=0,node=el;while(node&&node!==shell){const parent=node.parentElement;if(!parent)break;const cs=getComputedStyle(parent),column=cs.display.includes('flex')?cs.flexDirection.startsWith('column'):true;for(const c of parent.children){if(c===node||c.hidden)continue;const s=getComputedStyle(c);if(s.position==='absolute'||s.position==='fixed'||s.display==='none')continue;if(column)extra+=c.getBoundingClientRect().height}extra+=(parseFloat(cs.paddingTop)||0)+(parseFloat(cs.paddingBottom)||0)+(parseFloat(cs.rowGap)||0);node=parent}return extra}
 const freeMode=()=>window.innerWidth>900;
 function fitCameras(){const item=byId('cameras'),mv=multiview?.querySelector('.mv-grid');if(!item||!mv)return;if(!onGrid(item)||(item.page==='operation'&&!freeMode())){mv.style.gridTemplateColumns='';mv.style.maxWidth='';return}
  const n=[...mv.children].filter(c=>!c.hidden).length||1,W=item.shell.clientWidth-24,H=item.shell.clientHeight-chrome(item.shell,mv)-20;let best={c:Math.min(5,n),t:0};
  for(let c=1;c<=n;c++){if(currentModel==="piano" && c!==Math.min(n,5))continue;const r=Math.ceil(n/c),t=Math.min((W-(c-1)*GAP)/c,((H-(r-1)*GAP)/r)*16/9);if(t>best.t+.5)best={c,t}}
  const t=Math.max(90,best.t);mv.style.gridTemplateColumns='repeat('+best.c+',minmax(0,1fr))';mv.style.maxWidth=Math.floor(best.c*t+(best.c-1)*GAP+24)+'px'}
 // Preview e PGM lado a lado com a mesma altura ficam do mesmo tamanho: o limite vem da caixa de encaixe
 // (que não depende do tamanho da imagem), então medir de novo nunca muda o resultado.
 function fitContents(){try{const boxes=['preview','program'].map(id=>{const item=byId(id),fit=item?.shell.querySelector('.mon-fit');return {item,fit,w:fit?Math.min(fit.clientWidth,fit.clientHeight*16/9):0}});
  const [a,b]=boxes,same=a.item?.page==='operation'&&b.item?.page==='operation'&&a.item.rect&&b.item.rect&&a.item.rect.y===b.item.rect.y&&a.item.rect.h===b.item.rect.h&&a.w>0&&b.w>0;
  for(const box of boxes)box.fit?.style.setProperty('--mon-max',same?Math.floor(Math.min(a.w,b.w))+'px':'100000px');fitCameras()}catch{/* DOM emulado */}}
 if(typeof ResizeObserver==='function'){const ro=new ResizeObserver(()=>fitContents());for(const id of ['preview','program','cameras'])ro.observe(byId(id).shell)}
 window.addEventListener('resize',()=>{paintDrawer();fitRows();fitContents()});
 let lastCount=-1;setInterval(()=>{const n=$$('.mv-cell').filter(c=>!c.hidden).length;if(n!==lastCount){lastCount=n;fitContents()}},1000);
 // Arrastar: título move, canto redimensiona. A grade mostra o encaixe enquanto arrasta.
 function cell(item){const g=item?.page==='second'&&second?second.grid:grid,r=g.getBoundingClientRect();return {cw:(r.width+GAP)/COLS,rh:item?.page==='second'&&second?second.rowPx:rowPx}}
 function startGesture(item,mode,e){if(!editing||!onGrid(item)||e.button!==0)return;e.preventDefault();const {cw,rh}=cell(item);drag={item,mode,corner:e.currentTarget?.dataset?.corner||'se',px:e.clientX,py:e.clientY,start:{...item.rect},cw,rh};item.shell.classList.add('free-active');e.currentTarget.setPointerCapture?.(e.pointerId)}
 function overBar(e){if(drawer.hidden)return false;const r=drawerTabs.getBoundingClientRect();return e.clientY>=r.top-6&&e.clientY<=r.bottom+6}
 function moveGesture(e){if(!drag)return;if(drag.mode==='move'&&drag.item.page==='operation'){drag.bar=overBar(e);drawer.classList.toggle('drop-target',drag.bar);item_shell_dim(drag.item,drag.bar)}const {item,mode,start,cw,rh}=drag,dx=Math.round((e.clientX-drag.px)/cw),dy=Math.round((e.clientY-drag.py)/rh),r=item.rect;
  if(mode==='move'){r.x=Math.min(COLS-r.w,Math.max(0,start.x+dx));r.y=Math.max(0,start.y+dy)}else{const c=drag.corner;// 0.45: os 4 cantos mudam o tamanho; o canto oposto fica parado.
   if(c.includes('w')){r.x=Math.min(start.x+start.w-MIN_W,Math.max(0,start.x+dx));r.w=start.w+(start.x-r.x)}else r.w=Math.min(COLS-r.x,Math.max(MIN_W,start.w+dx));
   if(c.includes('n')){r.y=Math.min(start.y+start.h-MIN_H,Math.max(0,start.y+dy));r.h=start.h+(start.y-r.y)}else r.h=Math.max(MIN_H,start.h+dy)}place(item);if(mode==='size')fitContents()}
 function item_shell_dim(item,on){item.shell.classList.toggle('to-bar',!!on)}
 function endGesture(){if(!drag)return;const {item,bar}=drag;drag=null;item.shell.classList.remove('free-active');item_shell_dim(item,false);drawer.classList.remove('drop-target');if(bar){sendToBar(item);return}settle(item);render();save()}
 for(const item of items){item.header.addEventListener('pointerdown',e=>startGesture(item,'move',e));for(const g of [item.grip,...item.corners])g.addEventListener('pointerdown',e=>{e.stopPropagation();startGesture(item,'size',e)});
  for(const el of [item.header,item.grip,...item.corners]){el.addEventListener('pointermove',moveGesture);el.addEventListener('pointerup',endGesture);el.addEventListener('pointercancel',endGesture)}
  item.header.addEventListener('keydown',e=>{if(!editing||!onGrid(item))return;const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!d)return;e.preventDefault();e.stopPropagation();const r=item.rect;
   if(e.shiftKey){r.w=Math.min(COLS-r.x,Math.max(MIN_W,r.w+d[0]));r.h=Math.max(MIN_H,r.h+d[1])}else{r.x=Math.min(COLS-r.w,Math.max(0,r.x+d[0]));r.y=Math.max(0,r.y+d[1])}settle(item);render();save();item.header.focus()})}
 function setEditing(on){editing=on;document.body.classList.toggle('layout-editing',editing);second?.doc.body.classList.toggle('layout-editing',editing);editBar.hidden=!editing;navButton.setAttribute('aria-pressed',String(editing));$('#layoutEdit').textContent=editing?'Concluir edição':'Editar posições';render();fitRows()}
 function usePreset(name){applying=true;try{applyPreset(name);settle(null);render();save()}finally{applying=false}$('#layoutMessage').textContent='Modelo aplicado: '+PRESETS[name].name+'.'}
 // ---------- Segunda tela (dois monitores) ----------
 // Os painéis são MOVIDOS para a janela da segunda tela (nada é recriado: vídeo, áudio e canvas seguem funcionando) e o
 // código da mesa continua achando cada elemento: as buscas do documento principal também olham a segunda janela.
 let second=null;const SECOND_NAME='andromeda-segunda-tela';
 const qs=Document.prototype.querySelector,qsa=Document.prototype.querySelectorAll,gid=Document.prototype.getElementById;
 document.querySelector=function(sel){return qs.call(document,sel)||(second?qs.call(second.doc,sel):null)};
 document.querySelectorAll=function(sel){const a=qsa.call(document,sel);if(!second)return a;const b=qsa.call(second.doc,sel);return b.length?[...a,...b]:a};
 document.getElementById=function(id){return gid.call(document,id)||(second?gid.call(second.doc,id):null)};
 const secondNotice=make('div','second-notice');secondNotice.setAttribute('role','status');secondNotice.hidden=true;
 const noticeText=make('span'),noticeOpen=make('button','','Abrir segunda tela');noticeOpen.type='button';secondNotice.append(noticeText,noticeOpen);grid.before(secondNotice);
 function paintSecond(){const n=opItems('second').length,open=!!second;secondNotice.hidden=!n||open;noticeText.textContent=n+(n===1?' painel está':' painéis estão')+' na segunda tela, que está fechada: '+opItems('second').map(i=>i.title).join(', ')+'.';
  for(const id of ['layoutSecond','freeSecond']){const b=gid.call(document,id);if(b)b.textContent=open?'Fechar segunda tela':'Abrir segunda tela'}}
 function fitSecond(){if(!second)return;const h=second.win.innerHeight||900;second.rowPx=Math.max(18,Math.floor((h-16)/ROWS*100)/100);second.grid.style.setProperty('--free-row',second.rowPx+'px')}
 // Teclas na segunda janela valem como na principal (CUT, AUTO, atalhos), menos quando se digita num campo.
 function forwardKey(e){const t=e.target;if(t?.closest?.('input,select,textarea,[contenteditable="true"]')&&!/^F([1-9]|1[0-2])$/.test(e.key))return;const ev=new KeyboardEvent('keydown',{key:e.key,code:e.code,ctrlKey:e.ctrlKey,shiftKey:e.shiftKey,altKey:e.altKey,metaKey:e.metaKey,repeat:e.repeat,bubbles:true,cancelable:true});ev.andromedaSource=e.view||e.target.ownerDocument?.defaultView;document.body.dispatchEvent(ev);if(ev.defaultPrevented)e.preventDefault()}
 function openSecond(){if(second&&!second.win.closed){second.win.focus();return true}
  const win=window.open('',SECOND_NAME,'width=1600,height=900');if(!win){flash('O sistema bloqueou a janela da segunda tela. Permita janelas novas e tente de novo.');return false}
  const doc=win.document;doc.open();doc.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><base href="'+location.origin+'/"><title>Andrômeda Live · Segunda tela</title></head><body></body></html>');doc.close();
  for(const n of qsa.call(document,'link[rel="stylesheet"], style'))doc.head.append(doc.importNode(n,true));
  for(const a of document.documentElement.attributes)if(a.name!=='lang')doc.documentElement.setAttribute(a.name,a.value);
  doc.body.className=document.body.className+' second-screen';const g=doc.createElement('div');g.className='free-grid second-grid';const bar=doc.createElement('div');bar.className='second-bar';bar.textContent='ANDRÔMEDA LIVE · SEGUNDA TELA';doc.body.append(bar,g);
  second={win,doc,grid:g,rowPx:20};
  win.addEventListener('keydown',forwardKey,true);win.addEventListener('resize',()=>{fitSecond();fitContents()});
  win.addEventListener('pagehide',()=>closeSecond(false));
  render();window.andromedaAudit?.('info','segunda-tela','Segunda tela aberta: '+opItems('second').map(i=>i.title).join(', '));return true}
 // Fechou (pelo botão ou pela própria janela): os painéis voltam para o documento principal, guardados e funcionando.
 function closeSecond(closeWindow=true){if(!second)return;const s=second;second=null;for(const it of opItems('second'))secondHolder.append(document.adoptNode(it.shell));if(closeWindow&&!s.win.closed)s.win.close();render()}
 addEventListener('pagehide',()=>{if(second&&!second.win.closed)second.win.close()});
 setInterval(()=>{if(second&&second.win.closed)closeSecond(false)},1000);
 for(const b of [noticeOpen])b.onclick=()=>openSecond();
 for(const id of ['layoutSecond','freeSecond'])gid.call(document,id).onclick=()=>{if(second)closeSecond();else{if(!opItems('second').length){applying=true;try{applyPreset('duas');settle(null);currentModel='duas';save();paintModels()}finally{applying=false}}openSecond()}};
 window.andromedaSecondScreen={open:openSecond,close:closeSecond,get window(){return second?.win||null}};
 $('#layoutEdit').onclick=()=>{if(!editing)openWorkspace('operation');setEditing(!editing)};
 $('#freeDone').onclick=()=>setEditing(false);
 for(const id of ['layoutPreset','freePreset'])$('#'+id).onchange=e=>{const v=e.target.value;if(v.startsWith('meu:'))useSaved(Number(v.slice(4)));else if(PRESETS[v]){currentModel=v;usePreset(v);paintModels()}};
 for(const [input,button] of [['layoutName','layoutSave'],['freeName','freeSave']]){$('#'+button).onclick=()=>saveNamed($('#'+input));$('#'+input).addEventListener('keydown',e=>{e.stopPropagation();if(e.key==='Enter'){e.preventDefault();saveNamed($('#'+input))}})}
 for(const id of ['layoutDelete','freeDelete'])$('#'+id).onclick=deleteSaved;
 for(const id of ['layoutPack','freePack'])$('#'+id).onclick=()=>{pack();render();save()};
 for(const id of ['layoutRestore','freeRestore'])$('#'+id).onclick=()=>{currentModel='estudio';usePreset('estudio');paintModels()};
 document.addEventListener('keydown',e=>{if(editing&&e.key==='Escape')setEditing(false)});
 $('#layoutExport').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot(),null,2)],{type:'application/json'}));const a=make('a');a.href=url;a.download='andromeda-layout.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
 $('#layoutImport').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>50000)throw Error('Arquivo muito grande');load(JSON.parse(await f.text()));render();save()}catch(err){$('#layoutMessage').textContent='Não importado: '+err.message}finally{e.target.value=''}};
 applyPreset('estudio');let currentDefault='estudio';
 try{const saved=localStorage.getItem(key);if(saved){const d=JSON.parse(saved);load(d);currentModel=typeof d.model==='string'?d.model:'';
  if(currentModel==='piano'&&byId('cut')?.rect?.y===22&&byId('cameras')?.rect?.y===28){
    for(const id of ['cut','cameras','bus']){const [x,y,w,h]=PRESETS.piano.rects[id];byId(id).rect={x,y,w,h}}
  }
  // Quem estava com o Padrão antigo (comandos e áudio empilhados à direita) passa ao Padrão novo; layout mexido pelo operador fica como está.
  const OLD={preview:[0,0,16,22],program:[16,0,16,22],bus:[32,0,16,11],layers:[32,11,16,11]},same=(id,r)=>{const x=byId(id)?.rect;return !!x&&x.x===r[0]&&x.y===r[1]&&x.w===r[2]&&x.h===r[3]};
  if(Object.entries(OLD).every(([id,r])=>same(id,r))){const novo=PRESETS.padrao.rects;for(const id of ['bus','preview','program','layers',...(same('cameras',[0,22,48,17])?['cameras']:[])]){const r=novo[id];byId(id).rect={x:r[0],y:r[1],w:r[2],h:r[3]}}}
  // 0.55: quem estava com o Gravar aula da 0.54 sem mexer (PREVIEW e PGM apertando os Comandos) passa ao novo, uma vez.
  const AULA54={aula:[0,0,32,48],preview:[32,0,16,12],program:[32,12,16,12],layers:[32,24,16,12],bus:[32,36,16,12]};
  if(currentModel==='aula'&&Object.entries(AULA54).every(([id,r])=>same(id,r)))applyPreset('aula');
  // Controle de câmera maior (preview ao lado): quem ainda tem o tamanho antigo do VT e do controle passa ao novo.
  const OLD2={vt:[0,66,30,16],camctl:[30,66,18,16]};if(Object.entries(OLD2).every(([id,r])=>same(id,r))){const novo=PRESETS.padrao.rects;for(const id of ['vt','camctl']){const r=novo[id];byId(id).rect={x:r[0],y:r[1],w:r[2],h:r[3]}}}
  // 0.37: quem usava um modelo pronto sem mexer (Broadcast ou Padrão) passa ao Estúdio uma vez; layout personalizado fica como está.
  try{if(!localStorage.getItem('andromeda.layout.estudio.v1')){localStorage.setItem('andromeda.layout.estudio.v1','1');if(currentModel==='piano'||currentModel==='padrao'){applyPreset('estudio');currentModel='estudio'}}}catch{/* sem armazenamento */}
 }else{try{localStorage.setItem('andromeda.layout.estudio.v1','1')}catch{/* sem armazenamento */}}}catch{applyPreset('estudio');currentModel='estudio'}
 if(currentModel.startsWith('meu:')&&!savedLayouts[Number(currentModel.slice(4))])currentModel='';
 // Modelo pronto sem mexer (o operador não alterou nada): segue sempre a arrumação mais nova daquele modelo (ex.: Posições de câmera na 0.37.3).
 if(PRESETS[currentModel]){const hidden=new Map(items.map(i=>[i.id,i.operatorHidden])),scales=new Map(items.map(i=>[i.id,i.scale]));applying=true;try{applyPreset(currentModel);for(const i of items){i.operatorHidden=!!hidden.get(i.id);if(i.scaleOut&&scales.get(i.id))i.scale=scales.get(i.id)}}finally{applying=false}}
 settle(null);render();paintModels();
 // A barra do topo termina de se montar depois deste script: medir de novo quando a página assenta.
 window.addEventListener('load',()=>{paintDrawer();fitRows();fitContents()});setTimeout(()=>{paintDrawer();fitRows();fitContents()},400);

 // ---------- 0.45: barra de ajustes, Funções e arrastar ----------
 // Todo ajuste de apoio vive na barra de baixo da Operação: fica oculto e entra em cena com um clique. No Personalizar, um painel
 // arrastado pelo título até a barra vai para ela; uma aba da barra arrastada para a mesa volta a ser painel. O ✕ tira o ajuste da
 // Operação e o guarda em Funções, de onde ele volta com "Voltar para a Operação".
 function sendToBar(item){if(drawerOpen===item.id)drawerOpen=null;item.operatorHidden=false;item.page='drawer';item.rect=null;item.order=Math.max(...items.map(i=>i.order))+1;render();save();flash(item.title+' está na barra de ajustes.');window.andromedaAudit?.('info','layout-barra',item.title+' na barra de ajustes')}
 function sendToFunctions(item){if(drawerOpen===item.id)drawerOpen=null;item.operatorHidden=false;item.page='effects';item.rect=null;item.order=Math.max(...items.map(i=>i.order))+1;render();save();flash(item.title+' saiu da Operação: para voltar, Funções → Voltar para a Operação.');window.andromedaAudit?.('info','layout-funcoes',item.title+' guardado em Funções')}
 window.andromedaWorkspace={rect:id=>{const i=byId(id);return i?.rect?{...i.rect}:null},sendToBar:id=>{const i=byId(id);if(i)sendToBar(i)},sendToFunctions:id=>{const i=byId(id);if(i)sendToFunctions(i)},where:id=>{const i=byId(id);return i?(i.operatorHidden?'hidden':i.page):null},setEditing:on=>setEditing(on),dropOnGrid:(id,x,y)=>{const i=byId(id);if(i)placeOnGrid(i,x,y)}};
 function placeOnGrid(item,x,y){const w=Math.min(COLS,16),h=14;if(drawerOpen===item.id)drawerOpen=null;item.operatorHidden=false;item.page='operation';item.rect={x:Math.min(COLS-w,Math.max(0,x)),y:Math.max(0,y),w,h};settle(item);render();save();flash(item.title+' voltou para a mesa.')}
 for(const item of items){const rm=item.header.querySelector('.dock-remove'),back=item.header.querySelector('.dock-back');
  for(const b of [rm,back])b?.addEventListener('pointerdown',e=>e.stopPropagation());
  if(rm)rm.onclick=e=>{e.stopPropagation();sendToFunctions(item)};back.onclick=e=>{e.stopPropagation();sendToBar(item)}}
 // Aba da barra arrastada (só no Personalizar) para a mesa: vira painel onde foi solta.
 let tabDrag=null,tabDragged=false;const ghost=make('div','bar-ghost');ghost.hidden=true;document.body.append(ghost);
 function startTabDrag(item,tab,e){if(!editing||e.button!==0)return;tabDrag={item,tab,x:e.clientX,y:e.clientY,moved:false};tab.setPointerCapture?.(e.pointerId)}
 document.addEventListener('pointermove',e=>{if(!tabDrag)return;if(!tabDrag.moved&&Math.hypot(e.clientX-tabDrag.x,e.clientY-tabDrag.y)<6)return;tabDrag.moved=true;ghost.hidden=false;ghost.textContent=tabDrag.item.title;ghost.style.left=e.clientX+12+'px';ghost.style.top=e.clientY-28+'px';const r=grid.getBoundingClientRect();grid.classList.toggle('drop-target',e.clientY<r.bottom&&e.clientY>r.top&&!overBar(e))});
 document.addEventListener('pointerup',e=>{if(!tabDrag)return;const {item,moved}=tabDrag;tabDrag=null;ghost.hidden=true;grid.classList.remove('drop-target');if(!moved)return;tabDragged=true;setTimeout(()=>{tabDragged=false},0);
  const r=grid.getBoundingClientRect();if(e.clientY<r.top||overBar(e))return;const {cw}=cell(item),x=Math.floor((e.clientX-r.left)/cw)-8,y=Math.floor((e.clientY-r.top)/rowPx)-1;placeOnGrid(item,x,y)});
 // Funções: o que saiu da Operação (painéis e botões de Comandos) volta daqui.
 const funcs=make('section','funcs-return');funcs.innerHTML='<h2>FUNÇÕES · fora da tela de Operação</h2><p>Ajustes tirados da tela de Operação ficam aqui, funcionando. Toque em <b>Voltar para a Operação</b> e o ajuste volta para a barra de baixo; no <b>Personalizar</b>, arraste a aba da barra para a mesa se quiser o painel fixo na tela. Para tirar um ajuste da Operação: Personalizar → ✕ no título do painel.</p><div class="funcs-list"></div>';
 effectsPage.prepend(funcs);
 function paintFuncs(){const list=funcs.querySelector('.funcs-list'),rows=[];
  for(const item of items.filter(i=>i.page==='effects'||i.operatorHidden)){const b=make('button','','Voltar para a Operação');b.type='button';b.onclick=()=>sendToBar(item);const row=make('div','funcs-row');row.append(make('strong','',item.title),make('small','',item.operatorHidden?'oculto':'painel'),b);rows.push(row)}
  const prod=window.andromedaCommands;if(prod)for(const c of prod.COMMANDS.filter(c=>prod.layout().hidden.includes(c.id))){const b=make('button','','Voltar aos Comandos');b.type='button';b.onclick=()=>{prod.setVisible(c.id,true);paintFuncs()};const row=make('div','funcs-row');row.append(make('strong','',c.name()),make('small','','botão de Comandos'),b);rows.push(row)}
  if(!rows.length)rows.push(make('p','funcs-empty','Tudo está na Operação.'));
  const sig=rows.map(r=>r.textContent).join('|');if(list.dataset.sig!==sig){list.dataset.sig=sig;list.replaceChildren(...rows)}}
 // 0.45.7: AJUSTE guarda GC, logotipo, arte e janela; FUNÇÕES guarda o que fica fora da Operação (corte e transições,
 // controle de câmera, intercom), com "Voltar para a Operação".
 function arrangeEffects(){const head=ajustePage.querySelector('.effects-header'),bench=ajustePage.querySelector('.effects-workbench'),arte=ajustePage.querySelector('.ajuste-arte');
  const fxShells=items.filter(i=>i.page==='ajuste').map(i=>i.shell),opShells=items.filter(i=>i.page==='effects').map(i=>i.shell);
  const wantA=[head,bench,...fxShells,arte].filter(Boolean),nowA=[...ajustePage.children].filter(c=>wantA.includes(c));
  if(nowA.length!==wantA.length||nowA.some((c,k)=>c!==wantA[k]))ajustePage.append(...wantA);
  const want=[funcs,...opShells],now=[...effectsPage.children].filter(c=>want.includes(c));
  if(now.length!==want.length||now.some((c,k)=>c!==want[k]))effectsPage.append(...want)}
 const baseRender=render;render=function(){baseRender();arrangeEffects();paintFuncs()};arrangeEffects();
 setInterval(()=>{if(!effectsPage.hidden)paintFuncs()},1000);paintFuncs();

 // T-bar horizontal: o arrasto é relativo (clicar no trilho não corta) e os extremos se alternam.
 const wrap=$('.tbar-wrap'),track=$('.tbar-track'),native=$('#tbar');wrap.classList.add('lever-wrap');track.hidden=true;
 const lever=make('div','transition-lever');lever.tabIndex=0;lever.setAttribute('role','slider');lever.setAttribute('aria-label','T-bar de transição');lever.setAttribute('aria-orientation','horizontal');lever.setAttribute('aria-valuemin','0');lever.setAttribute('aria-valuemax','100');
 lever.innerHTML='<div class="lever-scale"><span>0</span><span>25</span><span>50</span><span>75</span><span>100</span></div><div class="lever-rail"><div class="lever-fill"></div><div class="lever-grip"><i></i><i></i><i></i></div></div><output class="lever-readout">0%</output>';wrap.append(lever);const hint=make('small','lever-hint','Arraste o T-bar · setas ajustam · fim do curso conclui');wrap.append(hint);
 let physical=0,reverse=false,gesture=null,manual=false;
 function paintLever(){lever.style.setProperty('--lever-pos',physical.toFixed(2));lever.setAttribute('aria-valuenow',String(Math.round(state.progress*100)));lever.setAttribute('aria-valuetext',Math.round(state.progress*100)+'% da transição');lever.querySelector('output').textContent=Math.round(state.progress*100)+'%';lever.setAttribute('aria-disabled',String(state.busy))}
 const previousProgress=setProgress;setProgress=function(p){previousProgress(p);if(!manual)physical=(reverse?1-p:p)*100;paintLever()};
 function move(value){if(state.busy)return;physical=Math.min(100,Math.max(0,value));const p=reverse?1-physical/100:physical/100;manual=true;try{native.value=p*100;native.oninput({target:native});if(p>=1){reverse=!reverse;gesture=null}}finally{manual=false}paintLever()}
 // O curso útil é a largura do trilho menos a do punho, medida na hora do gesto.
 const travel=()=>{const rail=lever.querySelector('.lever-rail'),grip=lever.querySelector('.lever-grip');return Math.max(40,rail.getBoundingClientRect().width-grip.getBoundingClientRect().width)};
 lever.onpointerdown=e=>{if(state.busy||e.button!==0)return;e.preventDefault();gesture={x:e.clientX,start:physical,travel:travel()};lever.setPointerCapture(e.pointerId);lever.focus()};lever.onpointermove=e=>{if(gesture)move(gesture.start+(e.clientX-gesture.x)/gesture.travel*100)};for(const name of ['pointerup','pointercancel','lostpointercapture'])lever.addEventListener(name,()=>gesture=null);
 lever.onkeydown=e=>{const steps={ArrowRight:1,ArrowUp:1,ArrowLeft:-1,ArrowDown:-1,PageUp:10,PageDown:-10};if(!(e.key in steps)&&!['Home','End',' '].includes(e.key))return;e.preventDefault();e.stopPropagation();if(e.key===' ')return;move(e.key==='Home'?0:e.key==='End'?100:physical+steps[e.key])};
 const prevSync=sync;sync=function(){prevSync();paintLever()};paintLever();
})();
