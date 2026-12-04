'use strict';
/*
 * Autoridade de certificado própria da mesa (0.45): o celular confia nela uma vez (perfil no iPhone, certificado de CA no Android)
 * e, daí em diante, todo convite da Andrômeda Cam abre direto em HTTPS, sem a página "Sua conexão não é particular", mesmo
 * quando o IP da mesa muda (o certificado do endereço é refeito e assinado por ela). Nenhum serviço de terceiros.
 *
 * Segurança: a autoridade é restrita (Name Constraints) a endereços IP e a "localhost". Ela não consegue assinar nenhum site
 * com nome (banco, e-mail, redes sociais): mesmo se a chave da mesa vazasse, não serviria para se passar por esses sites.
 * A chave fica só no computador da mesa (arquivo com permissão 600); o celular recebe apenas o certificado público.
 */
const fs = require('node:fs'), path = require('node:path'), net = require('node:net'), nodeCrypto = require('node:crypto');
const x509 = require('@peculiar/x509'), { AsnConvert } = require('@peculiar/asn1-schema'), ax = require('@peculiar/asn1-x509');
x509.cryptoProvider.set(nodeCrypto.webcrypto);
const subtle = nodeCrypto.webcrypto.subtle;
const ALG = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', publicExponent: new Uint8Array([1, 0, 1]), modulusLength: 2048 };
const DAY = 86400000;

const serial = () => '01' + nodeCrypto.randomBytes(15).toString('hex');
const pemKey = async key => '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await subtle.exportKey('pkcs8', key)).toString('base64').match(/.{1,64}/g).join('\n') + '\n-----END PRIVATE KEY-----\n';
const importKey = pem => subtle.importKey('pkcs8', Buffer.from(pem.replace(/-----[^-]+-----|\s/g, ''), 'base64'), ALG, true, ['sign']);

// Só IPs (qualquer um, IPv4 e IPv6) e "localhost": nenhum nome de domínio.
function onlyIpConstraints() {
  const sub = gn => new ax.GeneralSubtree({ base: new ax.GeneralName(gn) });
  const nc = new ax.NameConstraints({ permittedSubtrees: new ax.GeneralSubtrees([sub({ iPAddress: '0.0.0.0/0' }), sub({ iPAddress: '::/0' }), sub({ dNSName: 'localhost' })]) });
  return new x509.Extension(ax.id_ce_nameConstraints, true, AsnConvert.serialize(nc));
}

// Carrega (ou cria na primeira vez) a autoridade desta mesa. Vale 10 anos; o celular confia nela uma vez só.
async function authority(dataDir) {
  const file = path.join(dataDir, 'autoridade-andromeda.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')), cert = new nodeCrypto.X509Certificate(saved.cert);
    if (cert.ca && Date.parse(cert.validTo) - Date.now() > 60 * DAY) return { ...saved, x509: cert };
  } catch { /* cria uma nova */ }
  const keys = await subtle.generateKey(ALG, true, ['sign', 'verify']), id = nodeCrypto.randomBytes(3).toString('hex').toUpperCase();
  const name = 'CN=Andromeda Live ' + id + ' (cameras da mesa), O=Andromeda Live', now = Date.now();
  const cert = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: serial(), name, notBefore: new Date(now - DAY), notAfter: new Date(now + 3650 * DAY), keys, signingAlgorithm: ALG,
    extensions: [new x509.BasicConstraintsExtension(true, 0, true), new x509.KeyUsagesExtension(x509.KeyUsageFlags.keyCertSign | x509.KeyUsageFlags.cRLSign, true),
      onlyIpConstraints(), await x509.SubjectKeyIdentifierExtension.create(keys.publicKey)]
  });
  const saved = { id, key: await pemKey(keys.privateKey), cert: cert.toString('pem') };
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(saved), { mode: 0o600 });
  return { ...saved, x509: new nodeCrypto.X509Certificate(saved.cert) };
}

// Certificado do endereço da mesa (IPs da rede e o IP público), assinado pela autoridade. 397 dias: dentro do limite do iPhone.
async function serverCertificate(ca, addresses) {
  const keys = await subtle.generateKey(ALG, true, ['sign', 'verify']), caKey = await importKey(ca.key), caCert = new x509.X509Certificate(ca.cert), now = Date.now();
  const names = [{ type: 'dns', value: 'localhost' }, { type: 'ip', value: '127.0.0.1' }, ...[...new Set(addresses)].map(a => net.isIP(a) ? { type: 'ip', value: a } : { type: 'dns', value: a })];
  const cert = await x509.X509CertificateGenerator.create({
    serialNumber: serial(), subject: 'CN=Andromeda Live (conexao direta), O=Andromeda Live', issuer: caCert.subject,
    notBefore: new Date(now - DAY), notAfter: new Date(now + 397 * DAY), publicKey: keys.publicKey, signingKey: caKey, signingAlgorithm: ALG,
    extensions: [new x509.BasicConstraintsExtension(false, undefined, true), new x509.KeyUsagesExtension(x509.KeyUsageFlags.digitalSignature | x509.KeyUsageFlags.keyEncipherment, true),
      new x509.ExtendedKeyUsageExtension([x509.ExtendedKeyUsage.serverAuth]), new x509.SubjectAlternativeNameExtension(names),
      await x509.AuthorityKeyIdentifierExtension.create(caCert), await x509.SubjectKeyIdentifierExtension.create(keys.publicKey)]
  });
  return { key: await pemKey(keys.privateKey), cert: cert.toString('pem') };
}

// Perfil de configuração do iPhone/iPad com o certificado da autoridade (instalar → ativar confiança em Ajustes).
function mobileconfig(ca) {
  const der = new nodeCrypto.X509Certificate(ca.cert).raw, h = nodeCrypto.createHash('sha256').update(der).digest('hex');
  const uuid = s => [s.slice(0, 8), s.slice(8, 12), '4' + s.slice(13, 16), '8' + s.slice(17, 20), s.slice(20, 32)].join('-').toUpperCase();
  const label = 'Andromeda Live ' + ca.id + ' (cameras da mesa)';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
<key>PayloadCertificateFileName</key><string>Andromeda-Live-${ca.id}.cer</string>
<key>PayloadContent</key><data>${der.toString('base64')}</data>
<key>PayloadDescription</key><string>Permite abrir a Andromeda Cam desta mesa sem aviso. Vale so para enderecos IP, nao para sites.</string>
<key>PayloadDisplayName</key><string>${label}</string>
<key>PayloadIdentifier</key><string>live.andromeda.cameras.${ca.id}.cert</string>
<key>PayloadType</key><string>com.apple.security.root</string>
<key>PayloadUUID</key><string>${uuid(h)}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
<key>PayloadDescription</key><string>Andromeda Cam: abrir a camera desta mesa direto, sem a pagina de aviso.</string>
<key>PayloadDisplayName</key><string>${label}</string>
<key>PayloadIdentifier</key><string>live.andromeda.cameras.${ca.id}</string>
<key>PayloadOrganization</key><string>Andromeda Live</string>
<key>PayloadRemovalDisallowed</key><false/>
<key>PayloadType</key><string>Configuration</string>
<key>PayloadUUID</key><string>${uuid(h.slice(32))}</string>
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`;
}

const caDer = ca => new nodeCrypto.X509Certificate(ca.cert).raw;
const caFingerprint = ca => new nodeCrypto.X509Certificate(ca.cert).fingerprint256;

module.exports = { authority, serverCertificate, mobileconfig, caDer, caFingerprint };
