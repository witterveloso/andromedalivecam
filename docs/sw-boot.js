'use strict';
// 0.47: a página fica guardada no celular e abre mesmo quando o GitHub não responde na rede móvel (ver sw.js).
// Arquivo próprio porque a página não pode ter script embutido (regra de segurança do servidor da câmera).
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(() => {});
