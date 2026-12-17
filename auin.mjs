import http from 'node:http';
import dgram from 'node:dgram';
import { fork } from 'node:child_process';
import { hostname, homedir, networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { pairingKey, seal, open } from './crypto.mjs';
import { loadWorker } from './ledger.mjs';
import { registryInfo, confirmedMembership } from './chain.mjs';

const privateWeb = process.argv.includes('--web-worker');
const workerMode = privateWeb || process.argv.includes('--worker');
const kiosk = process.env.AUIN_KIOSK === '1';
let sharedWorker;
let shareError;
let consoleWorker;
const workerDirectory = process.env.AUIN_DATA_DIR || join(homedir(), '.auin');
const getConsoleWorker = () => consoleWorker ??= loadWorker(workerDirectory).catch(error => {
  consoleWorker = undefined;
  throw error;
});
function sharingStatus(reveal = false) {
  return {
    state: sharedWorker?.state ?? 'off', mode: sharedWorker?.mode, error: shareError,
    ...(reveal && sharedWorker?.state === 'ready' ? {
      code: sharedWorker.code,
      addresses: Object.values(networkInterfaces()).flat()
        .filter(entry => entry.family === 'IPv4' && !entry.internal)
        .map(entry => entry.address + ':' + workerPort)
    } : {})
  };
}

function startSharing(mode = 'private', owner, workerId) {
  if (sharedWorker) return;
  const code = makeCode();
  const child = fork(fileURLToPath(import.meta.url), ['--worker'], {
    env: { ...process.env, AUIN_PAIR_CODE: code }, silent: true, windowsHide: true
  });
  const worker = { child, code, mode, state: 'starting' };
  const revalidate = mode === 'public' ? setInterval(async () => {
    try {
      const active = await confirmedMembership(owner, workerId);
      if (!active && sharedWorker === worker) {
        stopSharing();
        shareError = 'Public membership was removed. Sharing stopped.';
      }
    } catch { /* Preserve the last confirmed state during an RPC outage. */ }
  }, 60_000) : undefined;
  sharedWorker = worker;
  shareError = undefined;
  child.stdout.resume();
  child.stderr.pipe(process.stderr, { end: false });
  child.on('message', message => {
    if (message === 'ready' && worker.state === 'starting') worker.state = 'ready';
  });
  const clear = () => {
    clearInterval(revalidate);
    if (sharedWorker !== worker) return;
    if (worker.state !== 'stopping') shareError = 'Sharing stopped. Check if another worker is already using the port.';
    sharedWorker = undefined;
  };
  child.once('error', clear);
  child.once('exit', clear);
}

function stopSharing() {
  if (!sharedWorker) return;
  sharedWorker.state = 'stopping';
  sharedWorker.child.kill();
}
const port = Number(process.env.AUIN_PORT || 7272);
const workerPort = Number(process.env.AUIN_WORKER_PORT || 7273);
const discoveryPort = Number(process.env.AUIN_DISCOVERY_PORT || 7274);
const ollama = 'http://127.0.0.1:' + Number(process.env.AUIN_OLLAMA_PORT || 11434);
const marker = 'auin-discovery-v1';
const modelPattern = /^[A-Za-z0-9_./:-]{1,150}$/;
const uiOrigin = 'http://127.0.0.1:' + port;
const reasoningPresets = new Set(['qwen3:0.6b', 'qwen3:1.7b', 'qwen3:8b', 'qwen3:14b']);
const downloadableModel = /^[A-Za-z0-9][A-Za-z0-9_.-]*(?:\/[A-Za-z0-9][A-Za-z0-9_.-]*)?(?::[A-Za-z0-9][A-Za-z0-9_.-]*)?$/;
const makeCode = () => randomBytes(32).toString('base64url');
const assets = new Map(await Promise.all([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/style.css', 'style.css', 'text/css; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/assets/plex-sans.woff2', 'assets/plex-sans.woff2', 'font/woff2'],
  ['/assets/plex-mono.woff2', 'assets/plex-mono.woff2', 'font/woff2'],
  ['/assets/grain.svg', 'assets/grain.svg', 'image/svg+xml']
].map(async ([route, file, type]) => [
  route, { type, content: await readFile(new URL('./public/' + file, import.meta.url)) }
])));

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(res, value, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function readBody(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 400_000) throw new RequestError(413, 'Request too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw new RequestError(400, 'Invalid JSON.'); }
}

function server(handler) {
  return http.createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff');
    try { await handler(req, res); }
    catch (error) {
      if (res.destroyed) return;
      if (res.headersSent) { res.destroy(); return; }
      json(res, { error: error.status ? error.message : 'Request failed. Check the AUIN console.' }, error.status || 500);
      if (!error.status) console.error(error);
    }
  });
}

function signalFor(res, limit) {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  return AbortSignal.any([controller.signal, AbortSignal.timeout(limit)]);
}

async function* lines(stream) {
  let pending = '';
  const decoder = new TextDecoder();
  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, newline);
      pending = pending.slice(newline + 1);
      if (line.trim()) yield line;
    }
    if (pending.length > 2_000_000) throw new Error('Oversize stream frame.');
  }
  pending += decoder.decode();
  if (pending.trim()) yield pending;
}

async function writeLine(res, line, signal) {
  if (!res.write(line + '\n')) await once(res, 'drain', { signal });
}

async function engine(path, signal, body) {
  let response;
  try {
    response = await fetch(ollama + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new RequestError(503, 'Ollama is unavailable or the request timed out. Start Ollama on the selected computer.');
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new RequestError(502, 'Ollama rejected the request. Check that the model is installed and fits in memory.');
  }
  return response;
}

async function models(signal) {
  const response = await engine('/api/tags', signal);
  return (await response.json()).models
    .filter(model => !model.name.endsWith('-cloud') && modelPattern.test(model.name))
    .map(({ name, size }) => ({ name, size }));
}

function validatedChat(value) {
  if (!modelPattern.test(value?.model ?? '') || !Array.isArray(value.messages) ||
      value.messages.length < 1 || value.messages.length > 40 ||
      value.messages.some(item => !item || !['user', 'assistant'].includes(item.role) ||
        typeof item.content !== 'string' || item.content.length > 24000) ||
      value.messages.reduce((total, item) => total + item.content.length, 0) > 60000 ||
      value.messages.at(-1).role !== 'user') throw new RequestError(400, 'Invalid chat request or conversation too long.');
  const context = Number(value.context);
  return {
    model: value.model, messages: value.messages.map(({ role, content }) => ({ role, content })),
    stream: true, keep_alive: '5m',
    ...(reasoningPresets.has(value.model) ? { think: value.reasoning === true } : {}),
    options: { num_ctx: [1024, 2048, 4096, 8192].includes(context) ? context : 2048, num_predict: 768 }
  };
}

let generating = false;
async function* generate(value, signal, worker) {
  const body = validatedChat(value);
  if (generating) throw new RequestError(429, 'This computer is already generating a reply.');
  generating = true;
  try {
    if (!(await models(signal)).some(model => model.name === body.model)) throw new RequestError(404, 'That model is unavailable.');
    const response = await engine('/api/chat', signal, body);
    for await (const line of lines(response.body)) {
      const token = JSON.parse(line);
      if (token.error) throw new RequestError(502, 'Ollama stopped generating. Check its console for details.');
      if (token.message?.content) yield { text: token.message.content };
      if (token.message?.thinking) yield { thinking: token.message.thinking };
      if (token.done) {
        const tokens = token.eval_count || 0;
        let receiptWarning;
        if (worker) {
          try { await worker.record(tokens); }
          catch (error) { console.error(error); receiptWarning = 'Worker could not save the contribution receipt.'; }
        }
        yield { done: true, tokens, rate: token.eval_duration ? tokens * 1e9 / token.eval_duration : 0, receiptWarning };
        return;
      }
    }
    throw new Error('Response ended before completion.');
  } finally { generating = false; }
}

async function streamEvents(res, events, signal, encode = JSON.stringify) {
  try {
    for await (const event of events) {
      if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
      await writeLine(res, encode(event), signal);
    }
    res.end();
  } catch (error) {
    if (res.destroyed) return;
    if (!res.headersSent) res.writeHead(error.status || 502, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' });
    res.end(encode({ error: error.status ? error.message : 'The generation was interrupted.' }) + '\n');
  }
}

async function discover() {
  const peers = new Map();
  const socket = dgram.createSocket('udp4');
  const challenge = randomUUID();
  try {
    socket.bind(0);
    await once(socket, 'listening');
    socket.setBroadcast(true);
    socket.on('message', (packet, from) => {
      if (packet.length > 1024 || peers.size >= 50) return;
      try {
        const peer = JSON.parse(packet);
        if (peer.marker !== marker || peer.challenge !== challenge || typeof peer.name !== 'string' ||
            !Number.isInteger(peer.port) || peer.port < 1 || peer.port > 65535) return;
        const address = from.address + ':' + peer.port;
        peers.set(address, { name: peer.name.slice(0, 80), address });
      } catch { /* Ignore unrelated packets. */ }
    });
    const destinations = new Set(['255.255.255.255', '127.0.0.1']);
    for (const entry of Object.values(networkInterfaces()).flat()) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      const mask = entry.netmask.split('.').map(Number);
      destinations.add(entry.address.split('.').map((value, index) => Number(value) | (255 ^ mask[index])).join('.'));
    }
    const packet = JSON.stringify({ marker, challenge });
    for (const host of destinations) socket.send(packet, discoveryPort, host, () => {});
    await new Promise(resolve => setTimeout(resolve, 850));
    return [...peers.values()];
  } finally { socket.close(); }
}

async function remote(address, code, path, value, signal) {
  const [ip, port, extra] = String(address).split(':');
  if (!isIPv4(ip) || !/^\d{1,5}$/.test(port ?? '') || +port < 1 || +port > 65535 || extra !== undefined) {
    throw new RequestError(400, 'Enter a worker IPv4 address and port, such as 192.168.1.10:7273.');
  }
  let key;
  try { key = pairingKey(code); } catch (error) { throw new RequestError(400, error.message); }
  const id = randomUUID();
  let result;
  try {
    result = await fetch('http://' + ip + ':' + port + path, {
      method: 'POST', redirect: 'error', signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, body: seal(key, path + ':' + id, { at: Date.now(), value }) })
    });
  } catch { throw new RequestError(503, 'Cannot reach the worker. Check its address and firewall.'); }
  if ([401, 429].includes(result.status) && result.headers.get('content-type')?.startsWith('application/json')) {
    await result.body?.cancel();
    throw new RequestError(result.status, result.status === 401 ?
      'Pairing failed. Check the code and both computer clocks.' : 'Worker authentication queue is full.');
  }
  let index = 0;
  return { result, decode: line => open(key, id + ':' + index++, line) };
}

async function* proxyChat(remoteCall) {
  const { result, decode } = await remoteCall;
  for await (const line of lines(result.body)) {
    let event;
    try { event = decode(line); }
    catch { throw new RequestError(502, 'Worker reply failed authentication.'); }
    yield event;
    if (event.done || event.error) return;
  }
  throw new RequestError(502, 'Worker disconnected before completing the reply.');
}

if (workerMode) {
  const code = process.env.AUIN_PAIR_CODE || makeCode();
  const key = pairingKey(code);
  const worker = await loadWorker(workerDirectory);
  const seen = new Map();
  const origins = new Set(['https://skinteractive.online', 'https://www.skinteractive.online', 'https://auin-docs.vercel.app']);
  const httpWorker = server(async (req, res) => {
    if (privateWeb && req.headers.origin) {
      if (!origins.has(req.headers.origin)) throw new RequestError(403, 'Origin is not allowed.');
      res.setHeader('access-control-allow-origin', req.headers.origin);
      res.setHeader('vary', 'Origin');
      if (req.method === 'OPTIONS' && ['/info', '/chat'].includes(req.url)) {
        res.setHeader('access-control-allow-methods', 'POST');
        res.setHeader('access-control-allow-headers', 'content-type');
        res.writeHead(204).end();
        return;
      }
    }
    if (req.method !== 'POST' || !['/info', '/chat'].includes(req.url)) throw new RequestError(404, 'Unknown worker endpoint.');
    const packet = await readBody(req);
    const now = Date.now();
    for (const [id, expiry] of seen) if (expiry <= now) seen.delete(id);
    let value;
    try {
      if (typeof packet?.id !== 'string' || !/^[a-f0-9-]{36}$/.test(packet.id) || seen.has(packet.id)) throw new Error();
      const wrapped = open(key, req.url + ':' + packet.id, packet.body);
      if (!Number.isSafeInteger(wrapped.at) || Math.abs(wrapped.at - now) > 60_000) throw new Error();
      value = wrapped.value;
      if (seen.size >= 4096) throw new RequestError(429, 'Worker authentication queue is full.');
      seen.set(packet.id, wrapped.at + 60_001);
    } catch (error) { throw new RequestError(error.status || 401, error.status ? error.message : 'Pairing failed.'); }
    let index = 0;
    const encode = event => seal(key, packet.id + ':' + index++, event);
    const signal = signalFor(res, req.url === '/info' ? 5000 : 300_000);
    if (req.url === '/chat') return streamEvents(res, generate(value, signal, worker), signal, encode);
    let info;
    try { info = { id: worker.id, name: hostname(), models: await models(signal), receipts: worker.summary() }; }
    catch (error) { info = { error: error.status ? error.message : 'Worker model list failed.' }; }
    res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' });
    res.end(encode(info));
  });
  httpWorker.listen(workerPort, privateWeb ? '127.0.0.1' : '0.0.0.0');
  await once(httpWorker, 'listening');
  const socket = dgram.createSocket('udp4');
  socket.on('error', error => console.error('Discovery unavailable. Use the worker address manually.', error.message));
  socket.on('message', (packet, from) => {
    if (packet.length > 256) return;
    try {
      const query = JSON.parse(packet);
      if (query.marker !== marker || !/^[a-f0-9-]{36}$/.test(query.challenge)) return;
      const reply = JSON.stringify({ marker, challenge: query.challenge, name: hostname(), port: workerPort });
      socket.send(reply, from.port, from.address, () => {});
    } catch { /* Ignore unrelated packets. */ }
  });
  if (!privateWeb) socket.bind(discoveryPort);
  process.send?.('ready');
  if (process.send) process.on('disconnect', () => process.exit(0));
  if (privateWeb) console.log('Private web worker at http://127.0.0.1:' + workerPort);
  console.log('AUIN worker port ' + workerPort + (privateWeb ? '' : ' | Discovery UDP ' + discoveryPort) + '\nPairing code: ' + code);
  for (const entry of Object.values(networkInterfaces()).flat()) {
    if (entry.family === 'IPv4' && !entry.internal) console.log('Worker address: ' + entry.address + ':' + workerPort);
  }
} else {
  const web = server(async (req, res) => {
    if (req.headers.host !== '127.0.0.1:' + port || (req.headers.origin && req.headers.origin !== uiOrigin)) {
      throw new RequestError(403, 'Open AUIN using ' + uiOrigin);
    }
    res.setHeader('content-security-policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    const asset = assets.get(req.url);
    if (req.method === 'GET' && asset) {
      res.writeHead(200, { 'content-type': asset.type });
      const content = req.url === '/' && kiosk ?
        asset.content.toString().replace('<body>', '<body class="kiosk" data-kiosk="true">') : asset.content;
      return res.end(content);
    }
    if (req.method === 'GET' && req.url === '/api/cloud-status' && kiosk) {
      try { return json(res, JSON.parse(await readFile(join(workerDirectory, 'cloud-status.json'), 'utf8'))); }
      catch { return json(res, { message: 'Device activation starts after a permanent installation.' }); }
    }
    if (req.method === 'GET' && req.url === '/api/discover') return json(res, await discover());
    if (req.method === 'GET' && req.url === '/api/models') return json(res, await models(signalFor(res, 5000)));
    if (req.method !== 'POST' || req.headers.origin !== uiOrigin ||
        req.headers['content-type']?.split(';')[0] !== 'application/json') throw new RequestError(404, 'Unknown endpoint.');
    const data = await readBody(req);
    if (req.url === '/api/sharing') {
      if (data.action === 'start') startSharing();
      if (data.action === 'registry') {
        const worker = await getConsoleWorker();
        return json(res, registryInfo(worker.id));
      }
      if (data.action === 'start-public') {
        if (sharedWorker) throw new RequestError(409, 'Stop the current sharing session to change modes.');
        const worker = await getConsoleWorker();
        const id = registryInfo(worker.id).id;
        let active;
        try { active = await confirmedMembership(data.owner, id); }
        catch (error) { throw new RequestError(503, error.message); }
        if (!active) throw new RequestError(409, 'No confirmed membership yet. Approve Join in your wallet and wait for a safe block.');
        startSharing('public', data.owner, id);
      }
      if (data.action === 'stop') stopSharing();
      return json(res, sharingStatus(data.action === 'reveal'));
    }
    const signal = signalFor(res, req.url === '/api/peer' ? 8000 : 300_000);
    if (req.url === '/api/chat') {
      const events = data.address ? proxyChat(remote(data.address, data.code, '/chat', { model: data.model, messages: data.messages, context: data.context, reasoning: data.reasoning }, signal)) : generate(data, signal);
      return streamEvents(res, events, signal);
    }
    if (req.url === '/api/peer') {
      const { result, decode } = await remote(data.address, data.code, '/info', null, signal);
      let info;
      try { info = decode(await result.text()); }
      catch { throw new RequestError(502, 'Worker reply failed authentication.'); }
      if (info.error) throw new RequestError(503, info.error);
      return json(res, info);
    }
    if (req.url === '/api/pull' && typeof data.model === 'string' && data.model.length <= 150 && downloadableModel.test(data.model) && !data.model.endsWith('-cloud')) {
      const downloadSignal = signalFor(res, 3_600_000);
      async function* download() {
        const response = await engine('/api/pull', downloadSignal, { model: data.model, stream: true });
        for await (const line of lines(response.body)) {
          const item = JSON.parse(line);
          if (item.error) throw new RequestError(502, 'Model download failed. Check Ollama and available disk space.');
          yield { status: item.status, total: item.total, completed: item.completed, done: item.status === 'success' };
          if (item.status === 'success') return;
        }
        throw new Error('Download ended early.');
      }
      return streamEvents(res, download(), downloadSignal);
    }
    throw new RequestError(404, 'Unknown endpoint.');
  });
  web.listen(port, '127.0.0.1', () => console.log('AUIN is ready at ' + uiOrigin));
}
