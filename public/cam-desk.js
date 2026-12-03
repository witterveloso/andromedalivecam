'use strict';
/*
 * Recepção de câmeras de celular (Andrômeda Cam): REMOVIDA na 0.42.0, a pedido do operador.
 * Este arquivo só mantém o nome "camDesk" vazio para as partes da mesa que perguntam se há câmera de celular num canal
 * (Blackmagic/USB, monitores). Nenhum convite, QR, sinalização, intercom ou recepção de vídeo de celular existe mais.
 */
const camDesk = Object.freeze({ socket: null, peers: new Map(), cameras: new Map(), iceServers: [], mic: null, talking: false, enabled: false, ac: null, silence: null });
