'use strict';
// 0.45: convite da Andrômeda Cam sem "Sua conexão não é particular". Chromium de verdade, sem ignorar erros de certificado:
//  1) celular que ainda não confia na mesa: o convite (http) mostra a página de instalação, não o aviso do navegador;
//  2) celular com a autoridade da mesa instalada (repositório de certificados do sistema, como no iPhone/Android): abre direto em HTTPS.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { execFileSync } = require('node:child_process');
let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('SKIP: Playwright ausente'); process.exit(0); }
try { execFileSync('certutil', ['-H'], { stdio: 'ignore' }); } catch (e) { if (e.code === 'ENOENT') { console.log('SKIP: certutil (NSS) ausente'); process.exit(0); } }
const { createCameraHub } = require('../camera-hub.cjs'), { startLan } = require('../lan.cjs'), autoridade = require('../autoridade.cjs');

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-entrada-')), hub = createCameraHub({ sessionToken: 't' });
  const lan = await startLan({ hub, dataDir: dir, address: '127.0.0.1', port: 0 }), ca = await autoridade.authority(dir);
  const inv = hub.invite(0, 'CAM 1'), url = lan.entry + '/cam/#' + inv.key;
  const errors = [];
  let browser;
  try {
    // 1) Sem confiar: página de instalação da Andrômeda (nada de aviso do navegador).
    const home1 = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
    browser = await chromium.launch({ env: { ...process.env, HOME: home1 }, args: ['--no-proxy-server'] });
    let p = await (await browser.newContext({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(url); await p.waitForSelector('#setup:not([hidden])', { timeout: 8000 });
    assert.equal(new URL(p.url()).protocol, 'http:', 'continua na página de entrada');
    assert(await p.isVisible('#ios'), 'passo a passo do iPhone'); assert(await p.isVisible('a[href="/andromeda-ca.mobileconfig"]'));
    assert.match(await p.textContent('#ios'), new RegExp('Andromeda Live ' + ca.id));
    await p.click('#retry'); await p.waitForSelector('#notYet:not([hidden])');
    assert.match(await p.textContent('#notYet'), /ainda não confia/);
    await browser.close();

    // 2) Autoridade instalada no aparelho (NSS, o repositório do sistema no Linux): abre direto, em HTTPS, sem aviso.
    const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'home-')), db = path.join(home2, '.pki', 'nssdb'), caFile = path.join(dir, 'ca.pem');
    fs.mkdirSync(db, { recursive: true }); fs.writeFileSync(caFile, ca.cert);
    execFileSync('certutil', ['-N', '-d', 'sql:' + db, '--empty-password']);
    execFileSync('certutil', ['-A', '-d', 'sql:' + db, '-n', 'Andromeda Live ' + ca.id, '-t', 'C,,', '-i', caFile]);
    browser = await chromium.launch({ env: { ...process.env, HOME: home2 }, args: ['--no-proxy-server'] });
    p = await (await browser.newContext({ permissions: ['camera', 'microphone'] })).newPage();
    p.on('pageerror', e => errors.push(e.message));
    const t0 = Date.now();
    await p.goto(url); await p.waitForURL(/^https:\/\//, { timeout: 8000 });
    const ms = Date.now() - t0;
    assert.equal(new URL(p.url()).origin, lan.origin, 'mesmo endereço da mesa, agora em HTTPS');
    await p.waitForLoadState('load');
    assert.equal(await p.evaluate(() => typeof cam === 'object' ? cam.key : null), inv.key, 'a câmera recebeu o convite (a página tira a chave da barra depois de ler)');
    assert(await p.evaluate(() => window.isSecureContext), 'contexto seguro: câmera e microfone liberados');
    assert(await p.evaluate(() => !!navigator.mediaDevices?.getUserMedia), 'getUserMedia disponível');
    assert(!(await p.content()).includes('Primeira vez neste celular'), 'não mostrou a instalação');
    assert.deepEqual(errors, [], 'sem erros na página');
    console.log('PASS: convite sem confiança → página de instalação (iPhone); autoridade instalada → Andrômeda Cam direto em HTTPS em ' + ms + ' ms, contexto seguro');
  } catch (e) { console.error('FALHOU', e.message, errors); process.exitCode = 1; }
  finally { await browser?.close(); await lan.close(); hub.close(); process.exit(process.exitCode || 0); }
})();
