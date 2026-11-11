const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');
const express = require('express');
const { configureHttps } = require('./https-only');

let server;
let directory;
let certificate;
let port;

beforeAll(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'hris-synthetic-tls-'));
  const openssl = process.env.OPENSSL_BIN || (process.platform === 'win32'
    ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'usr', 'bin', 'openssl.exe')
    : 'openssl');
  const config = path.join(directory, 'openssl.cnf');
  fs.writeFileSync(config, '[req]\ndistinguished_name=dn\n[dn]\n');
  execFileSync(openssl, [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-config', config,
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
    '-keyout', path.join(directory, 'key.pem'), '-out', path.join(directory, 'cert.pem'),
  ], { stdio: 'pipe', windowsHide: true, timeout: 10000 });
  certificate = fs.readFileSync(path.join(directory, 'cert.pem'));
  const app = express();
  configureHttps(app, { FORCE_HTTPS: 'true' });
  app.use(express.json());
  app.all('/synthetic', (req, res) => res.json({
    encrypted: req.socket.encrypted, method: req.method, received: req.body,
  }));
  server = https.createServer({
    key: fs.readFileSync(path.join(directory, 'key.pem')),
    cert: certificate, minVersion: 'TLSv1.2',
  }, app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;
}, 15000);

afterAll(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  if (directory) {
    for (const name of ['key.pem', 'cert.pem', 'openssl.cnf']) {
      const file = path.join(directory, name);
      if (fs.existsSync(file)) fs.unlinkSync(file);
    }
    fs.rmdirSync(directory);
  }
});

function send(method, trustCertificate = true) {
  return new Promise((resolve, reject) => {
    const body = method === 'POST' ? JSON.stringify({ example: 'synthetic-only' }) : '';
    const req = https.request({
      hostname: '127.0.0.1', port, path: '/synthetic', method,
      ...(trustCertificate ? { ca: certificate } : {}),
      rejectUnauthorized: true, agent: false, timeout: 5000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    }, response => {
      const transport = {
        encrypted: response.socket.encrypted, authorized: response.socket.authorized,
        protocol: response.socket.getProtocol(), cipher: response.socket.getCipher(),
      };
      let data = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { data += chunk; });
      response.on('end', () => resolve({ ...transport, status: response.statusCode, body: JSON.parse(data) }));
      response.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('Synthetic TLS test timed out.')));
    req.on('error', reject);
    req.end(body);
  });
}

test.each(['GET', 'POST'])('%s travels through verified TLS with encryption on both endpoints', async method => {
  const result = await send(method);
  expect(result).toMatchObject({
    status: 200, encrypted: true, authorized: true, body: { encrypted: true, method },
  });
  expect(['TLSv1.2', 'TLSv1.3']).toContain(result.protocol);
  expect(result.cipher.standardName).toMatch(/^TLS_/);
  if (method === 'POST') expect(result.body.received).toEqual({ example: 'synthetic-only' });
});

test('rejects a certificate that the client does not trust', async () => {
  await expect(send('GET', false)).rejects.toMatchObject({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' });
});
