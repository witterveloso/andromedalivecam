// Na "internet": o Servidor Andrômeda tudo-em-um (página do Andrômeda Cam em /cam/, ponto de encontro /mqtt e retransmissão
// STUN/TURN), exatamente o que a empresa roda. Nenhum outro servidor.
const R=require('path').join(__dirname,'..','..')+'/', fs=require('fs');
const { startRede } = require(R+'andromeda-rede.cjs');
(async()=>{
  await startRede({ port: 8443, bind: '0.0.0.0', tls:{key:fs.readFileSync(__dirname+'/key.pem'),cert:fs.readFileSync(__dirname+'/cert.pem')}, turnSecret: process.env.TURN_SECRET, turnPort: 3478, publicIp: '203.0.113.5', onEvent: (l,c,m) => console.log(l,c,m) });
  console.log('servidor andromeda pronto');
})();
