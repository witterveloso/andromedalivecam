// Mesa atrás do roteador doméstico: gera o convite, espera a imagem chegar e mede se a câmera SEGURA a conexão por SEGURA_S segundos.
const R=require('path').join(__dirname,'..','..')+'/', D=__dirname, { chromium } = require('playwright'), fs=require('fs'), os=require('os'), path=require('path');
const { createBridge } = require(R+'server.cjs'), { createAudit } = require(R+'audit.cjs');
const HOLD=Number(process.env.SEGURA_S||60)*1000;
(async()=>{
  const events=[], audit=createAudit({write:false}), ev=audit.event.bind(audit);
  audit.event=(level,source,code,message,data)=>{events.push({t:Date.now(),code,message});return ev(level,source,code,message,data)};
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'mesa-'));
  const bridge=createBridge({dataDir,port:3180,audit,relayBrokers:['ws://203.0.113.5:34950/mqtt'],camPage:'https://203.0.113.5:3191/'});bridge.listen();await bridge.ready();
  const b=await chromium.launch({args:['--no-proxy-server']});const logs=[];let ok=false;
  try{
    const desk=await b.newPage();desk.on('pageerror',e=>logs.push('[mesa ERRO] '+e.message));
    await desk.goto('http://localhost:3180/');await desk.waitForFunction(()=>typeof liveTx!=='undefined',null,{timeout:20000});await desk.waitForTimeout(3000);
    const inv=await desk.evaluate(async()=>{const s=await(await fetch('/api/session')).json();return (await fetch('/api/cam/invite',{method:'POST',headers:{'X-Andromeda-Token':s.token,'Content-Type':'application/json'},body:JSON.stringify({slot:0,name:'CAM 1'})})).json()});
    fs.writeFileSync(path.join(D,'invite.txt'),inv.url);
    const frames=()=>desk.evaluate(async()=>{let n=0,mode='?';for(const [k,p] of camDesk.peers){if(!k.endsWith(':media'))continue;const s=await p.pc.getStats();let pair=null;s.forEach(x=>{if(x.type==='inbound-rtp'&&x.kind==='video')n+=x.framesDecoded||0;if(x.type==='candidate-pair'&&x.nominated&&x.state==='succeeded')pair=x});if(pair)mode=s.get(pair.localCandidateId)?.candidateType+'/'+s.get(pair.remoteCandidateId)?.candidateType}const el=media[0]?.element;return {n,mode,cloud:!!media[0]?.cloud,w:el?.videoWidth||0,t:el?.currentTime||0}});
    let first=0;for(let i=0;i<40&&!first;i++){await desk.waitForTimeout(1000);const f=await frames();if(f.n>0||f.cloud&&f.t>0)first=Date.now()}
    if(!first)throw Error('a imagem não chegou');
    console.log('[mesa] imagem chegou; segurando '+HOLD/1000+' s');
    const t0=Date.now();let fpsSum=0,samples=0,last=await frames(),stalls=0,maxStall=0,stallAt=0;
    while(Date.now()-t0<HOLD){await desk.waitForTimeout(2000);const f=await frames();const moving=f.cloud?f.t>last.t:f.n>last.n;fpsSum+=(f.n-last.n)/2;samples++;if(!moving){if(!stallAt)stallAt=Date.now();maxStall=Math.max(maxStall,Date.now()-stallAt)}else{if(stallAt)stalls++;stallAt=0}
      console.log('[mesa]',Math.round((Date.now()-t0)/1000)+'s',JSON.stringify(f));last=f}
    const drops=events.filter(e=>e.t>=first&&/camera-sem-resposta|camera-saiu/.test(e.code));
    console.log('[mesa] eventos:',JSON.stringify(events.filter(e=>e.t>=first-15000&&/camera|turn|ponto/.test(e.code)).map(e=>Math.round((e.t-first)/1000)+'s '+e.code)));
    const fps=fpsSum/Math.max(1,samples);console.log('[mesa] maior imagem parada: '+(maxStall/1000).toFixed(1)+' s, paradas: '+stalls+', média '+fps.toFixed(1)+' q/s');
    ok=!drops.length&&maxStall<8000&&(last.cloud||fps>=Number(process.env.FPS_MIN||15));
    console.log(ok?'[mesa] RESULTADO: CÂMERA SEGUROU A CONEXÃO':'[mesa] RESULTADO: CÂMERA CAIU ('+drops.map(e=>e.code).join(', ')+')');
  }catch(e){console.log('[mesa] FALHOU',e.message)}
  finally{console.log(logs.join('\n'));await b.close();bridge.shutdown();setTimeout(()=>process.exit(ok?0:1),500)}
})();
