// 0.45: a Andrômeda Cam abre direto, sem "Sua conexão não é particular". A mesa tem uma autoridade de certificado própria (restrita a
// IPs), o certificado do endereço é assinado por ela e o convite abre em http:// na mesma porta, numa página que vai para o HTTPS
// quando o celular já confia, ou ensina a instalar (uma vez por celular).
const { test } = require('node:test'), assert = require('node:assert/strict'), http = require('node:http'), https = require('node:https'), tls = require('node:tls');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), { execFileSync } = require('node:child_process');
const { createCameraHub } = require('../camera-hub.cjs'), { startLan, certificateFor } = require('../lan.cjs'), autoridade = require('../autoridade.cjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'andromeda-ca-'));
const clean = dir => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* Windows */ } };
const req = (mod, url, opts = {}) => new Promise((resolve, reject) => {
  mod.get(url, { agent: false, ...opts }, res => { const chunks = []; res.on('data', d => chunks.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) })); }).on('error', reject);
});

test('autoridade da mesa: própria, guardada, restrita a IPs e assinando o certificado do endereço', async () => {
  const dir = tmp();
  try {
    const ca = await autoridade.authority(dir), again = await autoridade.authority(dir);
    assert.equal(again.cert, ca.cert, 'a mesma autoridade a cada abertura: o celular instala uma vez só');
    assert(ca.x509.ca, 'é autoridade (CA)');
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'autoridade-andromeda.json')).mode & 0o777, 0o600, 'chave só para o dono');
    assert(Date.parse(ca.x509.validTo) - Date.now() > 9 * 365 * 86400000, 'vale ~10 anos');

    const leaf = await certificateFor(dir, ['192.168.1.226', '203.0.113.7']), x = new crypto.X509Certificate(leaf.cert);
    assert(x.checkIssued(ca.x509) && x.verify(ca.x509.publicKey), 'assinado pela autoridade da mesa');
    assert(Date.parse(x.validTo) - Date.now() <= 398 * 86400000, 'dentro do limite de validade do iPhone (≤ 398 dias)');
    assert.match(x.subjectAltName, /IP Address:192\.168\.1\.226/); assert.match(x.subjectAltName, /IP Address:203\.0\.113\.7/);
    assert.match(x.toLegacyObject().ext_key_usage?.join(',') || '', /1\.3\.6\.1\.5\.5\.7\.3\.1/, 'uso: servidor TLS');

    // IP novo: certificado novo, mesma autoridade (o celular continua confiando).
    const leaf2 = await certificateFor(dir, ['10.0.0.9']);
    assert.notEqual(leaf2.fingerprint, leaf.fingerprint); assert(new crypto.X509Certificate(leaf2.cert).checkIssued(ca.x509));
    assert.equal((await autoridade.authority(dir)).cert, ca.cert);

    // Name Constraints: a autoridade não vale para sites com nome. OpenSSL recusa um certificado de "banco.example" assinado por ela.
    let openssl = true; try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); } catch { openssl = false; }
    if (openssl) {
      fs.writeFileSync(path.join(dir, 'ca.pem'), ca.cert); fs.writeFileSync(path.join(dir, 'ip.pem'), leaf.cert);
      const evil = await autoridade.serverCertificate(ca, ['banco.example']); fs.writeFileSync(path.join(dir, 'nome.pem'), evil.cert);
      assert.match(execFileSync('openssl', ['verify', '-CAfile', path.join(dir, 'ca.pem'), path.join(dir, 'ip.pem')]).toString(), /OK/);
      let refused = ''; try { execFileSync('openssl', ['verify', '-CAfile', path.join(dir, 'ca.pem'), path.join(dir, 'nome.pem')], { stdio: 'pipe' }); } catch (e) { refused = String(e.stdout) + String(e.stderr); }
      assert.match(refused, /name constraint|permitted subtree/i, 'nome de site fora da autoridade');
    }
  } finally { clean(dir); }
});

test('certificado avulso de antes da 0.45 é trocado por um assinado pela autoridade', async () => {
  const dir = tmp();
  try {
    const selfsigned = require('selfsigned');
    const pem = await selfsigned.generate([{ name: 'commonName', value: 'velho' }], { keySize: 2048, extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip: '10.1.1.1' }] }] });
    fs.writeFileSync(path.join(dir, 'certificado-rede-local.json'), JSON.stringify({ key: pem.private, cert: pem.cert, fingerprint: 'velho' }));
    const now = await certificateFor(dir, ['10.1.1.1']), ca = await autoridade.authority(dir);
    assert.notEqual(now.fingerprint, 'velho'); assert(new crypto.X509Certificate(now.cert).checkIssued(ca.x509));
  } finally { clean(dir); }
});

test('uma porta só: HTTPS confiável pela autoridade e convite em http com a página de entrada e o certificado para instalar', async () => {
  const dir = tmp(), hub = createCameraHub({ sessionToken: 't' });
  let lan;
  try {
    lan = await startLan({ hub, dataDir: dir, address: '127.0.0.1', port: 0 });
    const ca = await autoridade.authority(dir);
    assert.equal(lan.entry, 'http://127.0.0.1:' + lan.port);

    // HTTPS: o celular que confia na autoridade abre sem aviso (rejectUnauthorized ligado, só com a autoridade da mesa).
    const ok = await req(https, lan.origin + '/andromeda-ok', { ca: ca.cert });
    assert.equal(ok.status, 204); assert.equal(ok.headers['access-control-allow-origin'], '*');
    assert.equal((await req(https, lan.origin + '/health', { ca: ca.cert })).body.toString(), '{"ok":true}');
    // Sem a autoridade, o mesmo endereço é recusado (é o aviso que o celular mostraria).
    await assert.rejects(req(https, lan.origin + '/health'), /self.signed|unable to verify|certificate/i);
    const peer = await new Promise((resolve, reject) => { const s = tls.connect({ host: '127.0.0.1', port: lan.port, ca: ca.cert, servername: undefined }, () => { resolve(s.getPeerX509Certificate()); s.end(); }); s.on('error', reject); });
    assert(peer.checkIssued(ca.x509));

    // http na mesma porta: página de entrada (qualquer caminho do convite), perfil do iPhone e certificado do Android.
    const page = await req(http, lan.entry + '/cam/');
    assert.equal(page.status, 200); assert.match(page.headers['content-type'], /text\/html/); assert.equal(page.headers['cache-control'], 'no-store');
    const html = page.body.toString();
    assert.match(html, /Primeira vez neste celular/); assert.match(html, /andromeda-ok/); assert.match(html, new RegExp('Andromeda Live ' + ca.id));
    assert.doesNotMatch(html, /\{\{(ID|FP)\}\}/, 'campos preenchidos');
    assert.match(page.headers['content-security-policy'], /connect-src https:/);
    assert.equal((await req(http, lan.entry + '/cam/ponto.html')).status, 200, 'PONTO também passa pela entrada');

    const profile = await req(http, lan.entry + '/andromeda-ca.mobileconfig');
    assert.equal(profile.headers['content-type'], 'application/x-apple-aspen-config');
    const xml = profile.body.toString(), der = Buffer.from(/<key>PayloadContent<\/key><data>([^<]+)<\/data>/.exec(xml)[1], 'base64');
    assert.equal(new crypto.X509Certificate(der).fingerprint256, ca.x509.fingerprint256, 'perfil leva a autoridade desta mesa');
    assert.match(xml, /com\.apple\.security\.root/);
    const crt = await req(http, lan.entry + '/andromeda-ca.crt');
    assert.equal(crt.headers['content-type'], 'application/x-x509-ca-cert');
    assert.equal(new crypto.X509Certificate(crt.body).fingerprint256, ca.x509.fingerprint256);
    assert.doesNotMatch(profile.body.toString() + crt.body.toString('latin1'), /PRIVATE KEY/, 'a chave nunca sai da mesa');

    // Em http não passa nada da câmera: sinal e API ficam só no HTTPS.
    assert.equal((await req(http, lan.entry + '/health')).body.toString().includes('{"ok":true}'), false, 'http só tem a página de entrada');
    const post = await new Promise((resolve, reject) => { const r = http.request(lan.entry + '/signal', { method: 'POST' }, res => { res.resume(); resolve(res.statusCode); }); r.on('error', reject); r.end(); });
    assert.equal(post, 405);
  } finally { await lan?.close(); hub.close(); clean(dir); }
});
