import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadWorker, verifyLedger } from './ledger.mjs';
import { seal } from './crypto.mjs';
import { request as webRequest } from './docs/worker-protocol.js';
import { membershipData } from './chain.mjs';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function freePort() {
  const socket = createServer();
  const port = await listen(socket);
  await new Promise(resolve => socket.close(resolve));
  return port;
}

test('local and LAN inference, discovery, authentication and signed receipts', { timeout: 20000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'auin-test-'));
  const mock = createServer(async (req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'qwen3:0.6b', size: 100 }] }));
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    if (req.url === '/api/pull') return res.end('{"status":"success"}\n');
    if (req.url !== '/api/chat' || body.options.num_ctx !== 2048) { res.writeHead(400).end(); return; }
    res.write('{"message":{"content":"Hello"},"done":false}\n');
    res.end('{"message":{"content":" world"},"done":true,"eval_count":2,"eval_duration":1000000000}\n');
  });
  const children = [];
  t.after(async () => {
    await Promise.all(children.map(child => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exit = once(child, 'exit');
      child.kill();
      return exit;
    }));
    mock.closeAllConnections();
    await new Promise(resolve => mock.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  const ollama = await listen(mock);
  const port = await freePort();
  const workerPort = await freePort();
  const udp = createSocket('udp4');
  udp.bind(0, '127.0.0.1');
  await once(udp, 'listening');
  const discoveryPort = udp.address().port;
  await new Promise(resolve => udp.close(resolve));
  const key = randomBytes(32);
  const code = key.toString('base64url');
  const address = '127.0.0.1:' + workerPort;
  const origin = 'http://127.0.0.1:' + port;
  const env = { ...process.env, AUIN_PORT: port, AUIN_WORKER_PORT: workerPort, AUIN_DISCOVERY_PORT: discoveryPort,
    AUIN_OLLAMA_PORT: ollama, AUIN_PAIR_CODE: code, AUIN_DATA_DIR: directory };

  async function start(args, ready) {
    const child = spawn(process.execPath, ['auin.mjs', ...args], { env });
    children.push(child);
    let output = '';
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(output || 'Server startup timeout')), 5000);
      child.once('exit', value => { clearTimeout(timeout); reject(new Error('Process exited early ' + value + ' ' + output)); });
      child.stderr.on('data', chunk => { output += chunk; });
      child.stdout.on('data', chunk => {
        output += chunk;
        if (output.includes(ready)) { clearTimeout(timeout); resolve(); }
      });
    });
  }
  await Promise.all([start([], 'AUIN is ready'), start(['--worker'], 'Pairing code')]);
  const post = (path, value) => fetch(origin + path, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(value)
  });
  assert.match(await (await fetch(origin)).text(), /AI Network/);
  assert.equal((await (await fetch(origin + '/api/models')).json())[0].name, 'qwen3:0.6b');
  assert.ok((await (await fetch(origin + '/api/discover')).json()).some(peer => peer.address === address));
  assert.equal((await post('/api/peer', { address, code: randomBytes(32).toString('base64url') })).status, 401);
  const packet = { id: randomUUID() };
  packet.body = seal(key, '/info:' + packet.id, { at: Date.now(), value: null });
  const direct = () => fetch('http://' + address + '/info', { method: 'POST', body: JSON.stringify(packet) });
  assert.equal((await direct()).status, 200);
  assert.equal((await direct()).status, 401);
  assert.match(await (await post('/api/pull', { model: 'qwen3:0.6b' })).text(), /success/);

  const job = { model: 'qwen3:0.6b', messages: [{ role: 'user', content: 'hi' }] };
  for (const target of [{}, { address, code }]) {
    const response = await post('/api/chat', { ...job, ...target });
    assert.equal(response.status, 200);
    const events = (await response.text()).trim().split('\n').map(line => JSON.parse(line));
    assert.equal(events.filter(item => item.text).map(item => item.text).join(''), 'Hello world');
    assert.deepEqual(events.at(-1), { done: true, tokens: 2, rate: 2 });
  }
  const registry = await (await post('/api/sharing', { action: 'registry' })).json();
  assert.match(registry.id, /^0x[a-f0-9]{64}$/);
  assert.equal(membershipData('0x' + '1'.repeat(40), registry.id), '0xb7424c44' + '0'.repeat(24) + '1'.repeat(40) + registry.id.slice(2));
  assert.throws(() => membershipData('0x1234', registry.id));
  if (!registry.registry) {
    const rejected = await post('/api/sharing', { action: 'start-public', owner: '0x' + '1'.repeat(40) });
    assert.equal(rejected.status, 503);
    assert.equal((await (await post('/api/sharing', { action: 'status' })).json()).state, 'off');
  }

  const paired = await (await post('/api/peer', { address, code })).json();
  assert.equal(paired.receipts.jobs, 1);
  assert.equal((await loadWorker(directory)).summary().tokens, 2);
  const { publicKey } = JSON.parse(await readFile(join(directory, 'identity.json'), 'utf8'));
  const blocks = JSON.parse(await readFile(join(directory, 'receipts.json'), 'utf8'));
  assert.equal(verifyLedger(blocks, publicKey), true);
  blocks[0].tokens++;
  assert.equal(verifyLedger(blocks, publicKey), false);

  const standalone = children.find(child => child.spawnargs.includes('--worker'));
  const stopped = once(standalone, 'exit');
  standalone.kill();
  await stopped;
  const started = await (await post('/api/sharing', { action: 'start' })).json();
  assert.equal(started.mode, 'private');
  let sharing;
  for (let tries = 0; tries < 30; tries++) {
    sharing = await (await post('/api/sharing', { action: 'status' })).json();
    if (sharing.state === 'ready') break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(sharing.state, 'ready');
  assert.equal(sharing.code, undefined);
  const revealed = await (await post('/api/sharing', { action: 'reveal' })).json();
  assert.match(revealed.code, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await post('/api/peer', { address, code: revealed.code })).status, 200);
  await post('/api/sharing', { action: 'stop' });
  for (let tries = 0; tries < 30; tries++) {
    sharing = await (await post('/api/sharing', { action: 'status' })).json();
    if (sharing.state === 'off') break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(sharing.state, 'off');
  await start(['--web-worker'], 'Pairing code');
  const url = 'http://' + address;
  const preflight = origin => fetch(url + '/info', { method: 'OPTIONS', headers: {
    origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type'
  } });
  const publicSite = 'https://www.skinteractive.online';
  const allowed = await preflight(publicSite);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), publicSite);
  assert.equal((await preflight('https://unrelated.example')).status, 403);
  const webKey = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const webWorker = { url, key: webKey };
  const infoRequest = await webRequest(webWorker, '/info', null);
  const info = await infoRequest.read(await infoRequest.response.text());
  assert.equal(info.models[0].name, 'qwen3:0.6b');
  const chatRequest = await webRequest(webWorker, '/chat', job);
  const frames = [];
  for (const line of (await chatRequest.response.text()).trim().split('\n')) frames.push(await chatRequest.read(line));
  assert.equal(frames.filter(frame => frame.text).map(frame => frame.text).join(''), 'Hello world');
  assert.equal(frames.at(-1).done, true);
});
